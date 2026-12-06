import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { getLivePageToken } from "@/services/messengerBot";
import { sendMessengerTag } from "@/services/meta";
import { notifyAdmins } from "@/lib/notify";
import { getAuthUser, isAdmin } from "@/lib/authUser";

export const maxDuration = 60;
export const runtime = "nodejs";

/*
 * Make sure no "talk to a human" request sits unanswered.
 *
 * When a customer asks for a human the bot already acknowledges them and pings
 * the admins — but if the shop is slow, the thread goes quiet and the customer
 * feels ignored. Messenger forbids a normal message after 24h, so the only
 * compliant follow-up is the HUMAN_AGENT tag (valid for 7 days). This route:
 *   1. sends ONE gentle reminder to each still-open handoff inside the 7-day
 *      window that hasn't been reminded yet (reminded_at guard — never spams),
 *   2. re-pings the admins with the current open-handoff count.
 *
 * Runs daily from cron, and can be triggered on demand. Auth = CRON_SECRET,
 * same as the other cron routes.
 */

const REMINDER =
  "السلام عليكم 🌟 عذراً على التأخير بالرد. فريق محل ترند متواجد الحين — كيف نقدر نساعدك؟ 🤝\n\n" +
  "تقدر ترسل رابط سلة شي إن لحساب سعرها فوراً، أو تكتب استفسارك وإحنا في الخدمة.";

// Allowed either by the cron secret (scheduled run) or by a logged-in admin
// (the "send reminders now" button in /admin/support).
async function authed(req: NextRequest): Promise<boolean> {
  const secret = (process.env.CRON_SECRET || "").trim();
  if (secret && (req.headers.get("authorization") || "") === `Bearer ${secret}`) return true;
  const user = await getAuthUser().catch(() => null);
  return !!(user && (await isAdmin(user.id)));
}

async function run() {
  // Inside Meta's 7-day human-agent window (6.8d guard keeps us safely under it)
  // and not reminded before.
  const cutoff = new Date(Date.now() - 6.8 * 86_400_000).toISOString();
  const { data: rows } = await supabaseAdmin
    .from("messenger_support")
    .select("psid, page_id, name, created_at")
    .eq("status", "open")
    .is("reminded_at", null)
    .gte("created_at", cutoff)
    .order("created_at", { ascending: false })
    .limit(50);
  const open = rows || [];

  const results: { psid: string; ok: boolean; error?: string }[] = [];
  const tokenCache: Record<string, string | null> = {};
  for (const r of open) {
    const pid = String(r.page_id);
    if (!(pid in tokenCache)) tokenCache[pid] = await getLivePageToken(pid).catch(() => null);
    const tok = tokenCache[pid];
    if (!tok) { results.push({ psid: String(r.psid), ok: false, error: "no_token" }); continue; }
    try {
      await sendMessengerTag(pid, String(r.psid), REMINDER, tok);
      await supabaseAdmin
        .from("messenger_support")
        .update({ reminded_at: new Date().toISOString() })
        .eq("psid", r.psid).eq("page_id", pid);
      results.push({ psid: String(r.psid), ok: true });
    } catch (e) {
      results.push({ psid: String(r.psid), ok: false, error: e instanceof Error ? e.message.slice(0, 140) : "send_failed" });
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

  return { ok: true, open_in_window: open.length, sent: results.filter((r) => r.ok).length, open_total: count || 0, results };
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
