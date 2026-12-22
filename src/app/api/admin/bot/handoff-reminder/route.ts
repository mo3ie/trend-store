import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { getLivePageToken } from "@/services/messengerBot";
import { sendMessengerTag } from "@/services/meta";
import { notifyAdmins } from "@/lib/notify";
import { getAuthUser, isAdmin } from "@/lib/authUser";

export const maxDuration = 60;
export const runtime = "nodejs";

/*
 * Make sure no customer who needed a human is left hanging.
 *
 * Two kinds of "unanswered" get a one-time follow-up here:
 *   1. open «موظف» handoffs (messenger_support) — the bot acked them and pinged
 *      admins, but nobody replied;
 *   2. people who sent a SHEIN cart link but never got a price (a quote failed /
 *      the resolver was down) — these are NOT in the support table because they
 *      never pressed the button, so they'd otherwise slip through entirely.
 *
 * Messenger forbids a normal message after 24h, so the follow-up uses the
 * HUMAN_AGENT tag — valid for 7 days from the customer's OWN last message. We
 * therefore gate each recipient on their real last inbound time, not on a table
 * row's age, and send only while still inside that window. Each person is
 * reminded at most once (messenger_support.reminded_at guard), and cart-link
 * senders are recorded in the support inbox so staff can follow up too.
 *
 * Runs daily from cron and on demand from the «تذكير تلقائي للكل» button.
 * Auth = CRON_SECRET (cron) or a logged-in admin (button).
 */

const REMINDER =
  "السلام عليكم 🌟 عذراً على التأخير بالرد. فريق محل ترند متواجد الحين — كيف نقدر نساعدك؟ 🤝\n\n" +
  "لو لسه محتاج حساب سعر سلة شي إن، أعد إرسال الرابط وإحنا نحسبه لك فوراً، أو اكتب استفسارك وإحنا في الخدمة.";

// 6.9 days — a safety margin under Meta's hard 7-day human-agent window.
const WINDOW_MS = 6.9 * 86_400_000;

async function authed(req: NextRequest): Promise<boolean> {
  const secret = (process.env.CRON_SECRET || "").trim();
  if (secret && (req.headers.get("authorization") || "") === `Bearer ${secret}`) return true;
  const user = await getAuthUser().catch(() => null);
  return !!(user && (await isAdmin(user.id)));
}

type Cand = { psid: string; page_id: string; lastIn: number; reason: "handoff" | "cart" };

async function run() {
  const now = Date.now();
  const since7 = new Date(now - 7 * 86_400_000).toISOString();
  const byPsid = new Map<string, Cand>();

  // (1) open handoffs not yet reminded. created_at ≈ when they asked for a human.
  const { data: handoffs } = await supabaseAdmin
    .from("messenger_support")
    .select("psid, page_id, created_at, reminded_at")
    .eq("status", "open").is("reminded_at", null).limit(200);
  for (const r of handoffs || []) {
    byPsid.set(String(r.psid), {
      psid: String(r.psid), page_id: String(r.page_id),
      lastIn: new Date(r.created_at as string).getTime(), reason: "handoff",
    });
  }

  // (2) cart-link senders in the last 7 days — keep only those with NO quote.
  const { data: msgs } = await supabaseAdmin
    .from("messenger_messages")
    .select("psid, page_id, text, created_at")
    .eq("dir", "in").gte("created_at", since7)
    .order("created_at", { ascending: false }).limit(3000);
  const isCart = (t: string) => /https?:\/\//i.test(t) && /(shein|onelink|page\.link|\/cart)/i.test(t);
  const linkLatest = new Map<string, { page_id: string; t: number }>();
  for (const m of msgs || []) {
    if (!isCart(String(m.text || ""))) continue;
    const psid = String(m.psid);
    if (!linkLatest.has(psid)) linkLatest.set(psid, { page_id: String(m.page_id), t: new Date(m.created_at as string).getTime() });
  }
  const linkPsids = [...linkLatest.keys()];
  const quoted = new Set<string>();
  for (let i = 0; i < linkPsids.length; i += 200) {
    const { data: ql } = await supabaseAdmin.from("shein_quote_log").select("psid").in("psid", linkPsids.slice(i, i + 200));
    for (const r of ql || []) quoted.add(String(r.psid));
  }
  for (const [psid, info] of linkLatest) {
    if (quoted.has(psid)) continue; // already priced — not unanswered
    const ex = byPsid.get(psid);
    if (ex) { ex.lastIn = Math.max(ex.lastIn, info.t); continue; } // refine window to real msg
    byPsid.set(psid, { psid, page_id: info.page_id, lastIn: info.t, reason: "cart" });
  }

  // Which candidates already have a support row (and whether already reminded).
  const candPsids = [...byPsid.keys()];
  const reminded = new Set<string>();
  const existsInSupport = new Set<string>();
  for (let i = 0; i < candPsids.length; i += 200) {
    const { data: sup } = await supabaseAdmin.from("messenger_support").select("psid, reminded_at").in("psid", candPsids.slice(i, i + 200));
    for (const r of sup || []) { existsInSupport.add(String(r.psid)); if (r.reminded_at) reminded.add(String(r.psid)); }
  }

  // Send one HUMAN_AGENT reminder per eligible candidate.
  const results: { psid: string; ok: boolean; reason: string; error?: string }[] = [];
  const tokenCache: Record<string, string | null> = {};
  const nowIso = new Date().toISOString();
  for (const c of byPsid.values()) {
    if (reminded.has(c.psid)) continue;                                   // already reminded once
    if (now - c.lastIn >= WINDOW_MS) { results.push({ psid: c.psid, ok: false, reason: c.reason, error: "outside_7d" }); continue; }
    if (!(c.page_id in tokenCache)) tokenCache[c.page_id] = await getLivePageToken(c.page_id).catch(() => null);
    const tok = tokenCache[c.page_id];
    if (!tok) { results.push({ psid: c.psid, ok: false, reason: c.reason, error: "no_token" }); continue; }
    try {
      await sendMessengerTag(c.page_id, c.psid, REMINDER, tok);
      if (existsInSupport.has(c.psid)) {
        await supabaseAdmin.from("messenger_support").update({ reminded_at: nowIso, updated_at: nowIso }).eq("psid", c.psid);
      } else {
        // Record cart-link senders in the inbox so staff can follow up, and so the
        // reminded_at guard stops a second reminder.
        await supabaseAdmin.from("messenger_support").insert({
          psid: c.psid, page_id: c.page_id, status: "open",
          last_text: "أرسل رابط سلة ولم يُسعّر — بانتظار المتابعة",
          reminded_at: nowIso, updated_at: nowIso,
        });
      }
      results.push({ psid: c.psid, ok: true, reason: c.reason });
    } catch (e) {
      results.push({ psid: c.psid, ok: false, reason: c.reason, error: e instanceof Error ? e.message.slice(0, 140) : "send_failed" });
    }
  }

  // Re-ping the shop with the real backlog (the owner is the bottleneck, not the bot).
  const { count } = await supabaseAdmin
    .from("messenger_support").select("psid", { count: "exact", head: true }).eq("status", "open");
  if (count && count > 0) {
    await notifyAdmins({
      type: "bot",
      title: "💬 محادثات تنتظر ردّك",
      body: `عندك ${count} محادثة مسنجر مفتوحة بانتظار رد موظف — افتح صندوق الدعم وردّ عليهم.`,
      link: "/admin/support",
      important: true,
    }).catch(() => {});
  }

  const sent = results.filter((r) => r.ok);
  return {
    ok: true,
    candidates: byPsid.size,
    sent: sent.length,
    sent_cart: sent.filter((r) => r.reason === "cart").length,
    sent_handoff: sent.filter((r) => r.reason === "handoff").length,
    open_total: count || 0,
    results,
  };
}

export async function POST(req: NextRequest) {
  if (!(await authed(req))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json(await run());
}

// Vercel cron calls GET.
export async function GET(req: NextRequest) {
  if (!(await authed(req))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json(await run());
}
