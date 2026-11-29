import { NextRequest, NextResponse } from "next/server";
import { after } from "next/server";
import { handleMessengerEvent } from "@/services/messengerBot";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Messenger webhook for the store assistant bot.
 *
 * Meta config (once, in the app dashboard → Webhooks → Page):
 *   Callback URL: https://www.trendstore-ly.com/api/messenger/webhook
 *   Verify token: META_WEBHOOK_VERIFY_TOKEN
 *   Subscribe the Page to the fields: messages, messaging_postbacks
 * (The existing /api/bot/webhook stays as the comments bot — this is separate.)
 */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const mode = sp.get("hub.mode");
  const token = sp.get("hub.verify_token");
  const challenge = sp.get("hub.challenge");
  if (mode === "subscribe" && token && token === process.env.META_WEBHOOK_VERIFY_TOKEN) {
    return new NextResponse(challenge ?? "", { status: 200 });
  }
  return new NextResponse("forbidden", { status: 403 });
}

type Messaging = {
  sender?: { id?: string };
  recipient?: { id?: string };
  message?: { text?: string; quick_reply?: { payload?: string }; is_echo?: boolean };
  postback?: { payload?: string; title?: string };
};

export async function POST(req: NextRequest) {
  let body: { object?: string; entry?: { id?: string; messaging?: Messaging[] }[] } | null = null;
  try { body = await req.json(); } catch { /* ignore */ }

  // Only page messaging events.
  if (!body || body.object !== "page") return NextResponse.json({ ok: true });

  const jobs: { pageId: string; psid: string; text: string }[] = [];
  for (const entry of body.entry || []) {
    const pageId = String(entry.id || "");
    for (const ev of entry.messaging || []) {
      const psid = ev.sender?.id;
      if (!psid || !pageId) continue;
      if (ev.message?.is_echo) continue;              // our own outgoing messages
      const text = ev.message?.quick_reply?.payload
        ?? ev.postback?.payload
        ?? ev.message?.text
        ?? "";
      jobs.push({ pageId, psid: String(psid), text: String(text) });
    }
  }

  // ACK immediately; process after responding so Meta never retries.
  after(async () => {
    for (const j of jobs) {
      await handleMessengerEvent(j.pageId, j.psid, j.text).catch(() => {});
    }
  });
  return NextResponse.json({ ok: true });
}
