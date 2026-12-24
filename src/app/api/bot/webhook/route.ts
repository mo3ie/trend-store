import { NextRequest, NextResponse, after } from "next/server";
import { verifyWebhookSignature, replyToComment } from "@/services/meta";
import { processComment, type CommentEvent } from "@/services/botEngine";
import { handleMessengerEvent, hasSheinLink, firstSheinLink, sheinCommentReply, getLivePageToken } from "@/services/messengerBot";
import { handleWhatsappEvent } from "@/services/whatsappBot";
import { handleOnRoad, isOnRoadNumber, type OnRoadValue } from "@/services/onRoadBot";
import { processInstagramComment, type IgCommentEvent } from "@/services/instagramEngine";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

export const maxDuration = 60;

// GET — Meta webhook verification handshake.
// Meta calls this once with hub.mode=subscribe & hub.challenge; echo the challenge
// back when the verify token matches.
export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;
  const mode      = searchParams.get("hub.mode");
  const token     = searchParams.get("hub.verify_token");
  const challenge = searchParams.get("hub.challenge");

  const expected = process.env.META_WEBHOOK_VERIFY_TOKEN;
  if (mode === "subscribe" && token && expected && token === expected) {
    return new NextResponse(challenge ?? "", { status: 200 });
  }
  return new NextResponse("Forbidden", { status: 403 });
}

// POST — real-time page feed events (new comments). We verify the signature, ACK
// immediately, and process each comment (idempotent, token-rotating).
export async function POST(req: NextRequest) {
  const raw = await req.text();

  // Reject forged payloads — only trust bodies signed with our app secret.
  const sig = req.headers.get("x-hub-signature-256");
  if (!verifyWebhookSignature(raw, sig)) {
    return new NextResponse("Invalid signature", { status: 401 });
  }

  let body: { object?: string; entry?: Array<{ id: string; changes?: Array<{ field: string; value: Record<string, unknown> }>; messaging?: Array<Record<string, unknown>> }> };
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ ok: true }); // ACK malformed bodies so Meta stops retrying
  }

  // ── WhatsApp Cloud API events (the WhatsApp bot) ────────────────────────────
  // Same signed callback; WhatsApp arrives as object "whatsapp_business_account" with
  // entry[].changes[].value.messages[]. Status/delivery receipts have no `messages`.
  if (body.object === "whatsapp_business_account") {
    type WaValue = {
      metadata?: { phone_number_id?: string };
      contacts?: { profile?: { name?: string } }[];
      messages?: Array<{
        from?: string; id?: string; type?: string;
        text?: { body?: string };
        interactive?: { button_reply?: { id?: string; title?: string }; list_reply?: { id?: string; title?: string } };
        button?: { text?: string; payload?: string };
      }>;
    };
    // The services number (0930574544) has its own menu bot and never reaches the
    // store bot below.
    const onRoad = (body.entry || [])
      .flatMap((e) => e.changes || [])
      .filter((c) => c.field === "messages")
      .map((c) => c.value as unknown as OnRoadValue)
      .filter((v) => Array.isArray(v?.messages) && isOnRoadNumber(v));
    if (onRoad.length) after(async () => { for (const v of onRoad) await handleOnRoad(v); });

    // This app ALSO hosts another WhatsApp number (Trendy bookings). The webhook is
    // app-wide, so the store bot answers ONLY the number(s) explicitly listed in
    // WHATSAPP_BOT_PHONE_IDS (comma-separated phone_number_id). Fail-safe: when the env
    // is unset/empty the bot answers NOTHING — so Trendy's number is never touched.
    const WA_ALLOW = (process.env.WHATSAPP_BOT_PHONE_IDS || "").split(",").map((s) => s.trim()).filter(Boolean);
    if (!WA_ALLOW.length) return NextResponse.json({ ok: true }); // store WhatsApp bot not configured yet
    const waJobs: { phoneNumberId: string; from: string; text: string; name: string | null; id?: string; buttonId?: string }[] = [];
    for (const entry of body.entry || []) {
      for (const change of entry.changes || []) {
        if (change.field !== "messages") continue;
        const v = change.value as unknown as WaValue;
        const phoneNumberId = v?.metadata?.phone_number_id;
        if (!phoneNumberId || !Array.isArray(v?.messages)) continue;
        if (isOnRoadNumber(v as OnRoadValue)) continue; // answered above
        if (WA_ALLOW.length && !WA_ALLOW.includes(String(phoneNumberId))) continue; // not the store bot's number → ignore
        const name = v.contacts?.[0]?.profile?.name || null;
        for (const msg of v.messages) {
          if (!msg.from) continue;
          let text = "", buttonId: string | undefined;
          if (msg.type === "interactive") {
            const br = msg.interactive?.button_reply || msg.interactive?.list_reply;
            buttonId = br?.id; text = br?.title || "";
          } else if (msg.type === "button") {
            text = msg.button?.text || ""; buttonId = msg.button?.payload;
          } else {
            text = msg.text?.body || "";
          }
          waJobs.push({ phoneNumberId: String(phoneNumberId), from: String(msg.from), text: String(text), name, id: msg.id, buttonId });
        }
      }
    }
    if (waJobs.length) {
      after(async () => { for (const j of waJobs) await handleWhatsappEvent(j.phoneNumberId, j.from, j.text, j.name, j.id, j.buttonId).catch(() => {}); });
    }
    return NextResponse.json({ ok: true });
  }

  // ── Instagram events (the Instagram bot) ────────────────────────────────────
  // Same signed callback again. Instagram arrives as object "instagram" with
  // entry[].id = the Instagram Business account id — NOT a Facebook Page id — and
  // the comment itself on entry[].changes[] under field "comments".
  //
  // Placed before the `page` guard and returning its own ACK, so the Facebook path
  // below is never entered with an Instagram body and never changes behaviour.
  if (body.object === "instagram") {
    const igJobs: IgCommentEvent[] = [];
    for (const entry of body.entry || []) {
      for (const change of entry.changes || []) {
        if (change.field !== "comments") continue;
        const v = change.value || {};
        const from = (v.from ?? {}) as { id?: string; username?: string };
        const media = (v.media ?? {}) as { id?: string };
        const commentId = String(v.id ?? "");
        if (!commentId) continue;
        igJobs.push({
          igUserId: String(entry.id),
          commentId,
          mediaId: String(media.id ?? ""),
          text: String(v.text ?? ""),
          fromId: String(from.id ?? ""),
          fromUsername: String(from.username ?? ""),
          parentId: v.parent_id ? String(v.parent_id) : null,
        });
      }
    }
    // Sequential, like the WhatsApp path: two replies to the same media racing
    // each other is how a bot gets rate-limited into looking broken.
    if (igJobs.length) {
      after(async () => { for (const j of igJobs) await processInstagramComment(j); });
    }
    return NextResponse.json({ ok: true });
  }

  if (body.object !== "page") return NextResponse.json({ ok: true });

  // ── Messenger inbox events (the assistant bot) ──────────────────────────────
  // Same single callback URL as the comments bot; these arrive as entry[].messaging.
  const msgJobs: { pageId: string; psid: string; text: string }[] = [];
  for (const entry of body.entry || []) {
    for (const ev of entry.messaging || []) {
      const m = ev as { sender?: { id?: string }; message?: { text?: string; is_echo?: boolean; quick_reply?: { payload?: string } }; postback?: { payload?: string } };
      const psid = m.sender?.id;
      if (!psid || m.message?.is_echo) continue;
      const text = m.message?.quick_reply?.payload ?? m.postback?.payload ?? m.message?.text ?? "";
      msgJobs.push({ pageId: String(entry.id), psid: String(psid), text: String(text) });
    }
  }
  if (msgJobs.length) {
    after(async () => { for (const j of msgJobs) await handleMessengerEvent(j.pageId, j.psid, j.text).catch(() => {}); });
  }

  const events: CommentEvent[] = [];
  for (const entry of body.entry || []) {
    const pageId = entry.id;
    for (const change of entry.changes || []) {
      if (change.field !== "feed") continue;
      const v = change.value || {};
      // Only brand-new comments (not edits/removes, not likes/posts).
      if (v.item !== "comment" || v.verb !== "add") continue;
      const from = (v.from ?? {}) as { id?: string; name?: string };
      // A comment can carry a photo — someone re-posting the shop's own product
      // picture to ask its price. Meta puts it on the change under `photo`, and
      // occasionally only as an attachment; take whichever arrived. When neither
      // did, the engine fetches it from Graph, but only if it needs to.
      const att = (v.attachment ?? {}) as { media?: { image?: { src?: string } }; type?: string };
      const attachmentUrl =
        (typeof v.photo === "string" && v.photo) ||
        att.media?.image?.src ||
        null;
      events.push({
        pageId,
        commentId: String(v.comment_id ?? ""),
        postId:    String(v.post_id ?? ""),
        message:   String(v.message ?? ""),
        fromId:    String(from.id ?? ""),
        fromName:  String(from.name ?? ""),
        attachmentUrl,
      });
    }
  }

  // ── TREND-only: SHEIN cart link in a comment on an ENABLED post → price it and
  // send the result privately in Messenger + a public "تمت مراسلتك" reply. ─────────
  const withLink = events.filter((e) => e.commentId && e.postId && hasSheinLink(e.message));
  const handledShein = new Set<string>();
  if (withLink.length) {
    const postIds = [...new Set(withLink.map((e) => e.postId))];
    const { data: enabledRows } = await supabaseAdmin
      .from("shein_quote_posts").select("post_id").eq("enabled", true).in("post_id", postIds);
    const enabled = new Set((enabledRows || []).map((r) => r.post_id as string));
    const sheinEvents = withLink.filter((e) => enabled.has(e.postId));
    if (sheinEvents.length) {
      await Promise.allSettled(sheinEvents.map(async (e) => {
        handledShein.add(e.commentId);
        const token = await getLivePageToken(e.pageId);
        if (!token) return;
        const link = firstSheinLink(e.message)!;
        const ok = await sheinCommentReply(e.pageId, e.commentId, link, token);
        if (ok) await replyToComment(e.commentId, "✅ تمّت مراسلتك بسعر سلتك في الخاص.", token).catch(() => {});
      }));
    }
  }

  // Process the rest with the normal comment bot (skip the ones handled by SHEIN).
  await Promise.allSettled(
    events.filter((e) => e.commentId && !handledShein.has(e.commentId)).map((e) => processComment(e))
  );

  return NextResponse.json({ ok: true });
}
