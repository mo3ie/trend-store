import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { getAuthUser, isAdmin } from "@/lib/authUser";
import { sendMessengerMessage, sendMessengerTag, getMessengerUser, sendWhatsappText } from "@/services/meta";
import { getLivePageToken } from "@/services/messengerBot";

export const runtime = "nodejs";

async function gate() {
  const user = await getAuthUser().catch(() => null);
  return !!(user && (await isAdmin(user.id)));
}

// GET ?status=open|all → customers who asked for a human.
export async function GET(req: NextRequest) {
  if (!(await gate())) return NextResponse.json({ error: "للمشرف فقط" }, { status: 403 });
  const status = req.nextUrl.searchParams.get("status") || "open";
  let q = supabaseAdmin.from("messenger_support").select("*").order("updated_at", { ascending: false }).limit(200);
  if (status !== "all") q = q.eq("status", "open");
  const { data, error } = await q;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Fill in missing names from Graph (once), so the staff sees who it is.
  const needName = (data || []).filter((r) => !r.name).slice(0, 8);
  if (needName.length) {
    const tokens: Record<string, string | null> = {};
    await Promise.all(needName.map(async (r) => {
      const pid = r.page_id as string;
      if (!(pid in tokens)) tokens[pid] = await getLivePageToken(pid).catch(() => null);
      const tk = tokens[pid]; if (!tk) return;
      const prof = await getMessengerUser(r.psid as string, tk).catch(() => null);
      if (prof?.name) { r.name = prof.name; await supabaseAdmin.from("messenger_support").update({ name: prof.name }).eq("psid", r.psid); }
    }));
  }

  // Attach each customer's recent messages so the staff can read what they said.
  const psids = (data || []).map((r) => r.psid as string);
  const threads: Record<string, { dir: string; text: string; created_at: string }[]> = {};
  if (psids.length) {
    const { data: msgs } = await supabaseAdmin.from("messenger_messages")
      .select("psid, dir, text, created_at").in("psid", psids).order("created_at", { ascending: false }).limit(1000);
    for (const m of msgs || []) { (threads[m.psid as string] ||= []).push({ dir: m.dir as string, text: m.text as string, created_at: m.created_at as string }); }
    for (const k of Object.keys(threads)) threads[k] = threads[k].slice(0, 12).reverse();
  }
  return NextResponse.json({ requests: (data || []).map((r) => ({ ...r, messages: threads[r.psid as string] || [] })) });
}

// POST { action:"reply"|"resolve"|"reopen", psid, pageId?, text? }
export async function POST(req: NextRequest) {
  if (!(await gate())) return NextResponse.json({ error: "للمشرف فقط" }, { status: 403 });
  const { action, psid, pageId, text } = await req.json().catch(() => ({}));
  if (!psid) return NextResponse.json({ error: "psid مطلوب" }, { status: 400 });

  if (action === "resolve" || action === "reopen") {
    await supabaseAdmin.from("messenger_support")
      .update({ status: action === "resolve" ? "closed" : "open", updated_at: new Date().toISOString() }).eq("psid", psid);
    return NextResponse.json({ ok: true });
  }
  if (action === "reply") {
    const body = String(text || "").trim();
    if (!body) return NextResponse.json({ error: "اكتب رسالة" }, { status: 400 });
    try {
      // WhatsApp rows are keyed page_id="wa:<phoneNumberId>" — reply via the Cloud API.
      // (WhatsApp only allows free-form replies within 24h of the customer's last message.)
      if (typeof pageId === "string" && pageId.startsWith("wa:")) {
        await sendWhatsappText(pageId.slice(3), psid, body);
      } else {
        const token = await getLivePageToken(pageId);
        if (!token) return NextResponse.json({ error: "تعذّر الوصول لرمز الصفحة" }, { status: 400 });
        try {
          await sendMessengerMessage(pageId, psid, { text: body }, token);
        } catch (err) {
          // Outside the 24h standard window Messenger rejects a normal reply (#10).
          // Retry as a human-agent follow-up — allowed for 7 days after the
          // customer's last message — so staff can still answer the backlog.
          const msg = err instanceof Error ? err.message : String(err);
          if (/\b10\b|24|outside|window|allowed|HUMAN_AGENT|messaging_type/i.test(msg)) {
            await sendMessengerTag(pageId, psid, body, token);
          } else {
            throw err;
          }
        }
      }
      await supabaseAdmin.from("messenger_messages").insert({ psid, page_id: pageId, dir: "out", text: body.slice(0, 500) });
      await supabaseAdmin.from("messenger_support")
        .update({ last_text: `أنت: ${body.slice(0, 120)}`, updated_at: new Date().toISOString() }).eq("psid", psid);
      return NextResponse.json({ ok: true });
    } catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 502 }); }
  }
  return NextResponse.json({ error: "إجراء غير معروف" }, { status: 400 });
}
