/**
 * The Instagram comment bot.
 *
 * Mirrors the Facebook tools in behaviour, but NOT by extending `botEngine.ts`:
 * that module answers 244 live Facebook pages and must not gain a branch that
 * could change what it does. This engine is reached only from the `instagram`
 * branch of the webhook, and if it throws, Facebook never notices.
 *
 * ## What Instagram can do that TikTok cannot
 *
 * Instagram supports a PRIVATE REPLY: a direct message addressed by the comment
 * id, to whoever wrote it. That is the mechanic this project spent a month
 * asking TikTok for and was refused. So on Instagram the price does not need the
 * code-and-QR workaround built for TikTok — it can simply be sent, privately,
 * while the public reply under the post stays free of prices.
 *
 * Meta's limits on that one message (see `sendInstagramPrivateReply`): 7 days
 * from the comment, exactly ONE private reply per comment, follow-ups only
 * inside the 24h window the customer's own answer opens. One shot — so the
 * private text must carry everything, and a failure to send it must never also
 * cost the public reply.
 */
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { getLivePageToken } from "@/services/messengerBot";
import { generateAiReply, classifyPriceIntent } from "@/services/botAi";
import { loadShopFacts, factsBlock } from "@/services/shopFacts";
import { asksPriceSmart, type PriceMode } from "@/services/priceIntent";
import {
  replyToInstagramComment,
  sendInstagramPrivateReply,
} from "@/services/instagram";

export interface IgCommentEvent {
  /** entry[].id — the Instagram Business account id. Also bot_configs.page_id. */
  igUserId: string;
  commentId: string;
  mediaId: string;
  text: string;
  /** The commenter's Instagram-scoped id. Equals igUserId on our own replies. */
  fromId: string;
  fromUsername: string;
  /** Set when the comment is a reply to another comment. */
  parentId: string | null;
}

interface IgConfig {
  id: string;
  user_id: string;
  page_id: string;
  page_name: string | null;
  enabled: boolean;
  reply_public: boolean;
  reply_private: boolean;
  ai_enabled: boolean;
  ai_persona: string | null;
  default_public_reply: string | null;
  default_private_reply: string | null;
  ig_linked_page_id: string | null;
  ig_username: string | null;
  price_keywords: string[] | null;
  price_mode: string | null;
  once_per_user: boolean | null;
}

const CONFIG_FIELDS =
  "id,user_id,page_id,page_name,enabled,reply_public,reply_private,ai_enabled,ai_persona," +
  "default_public_reply,default_private_reply,ig_linked_page_id,ig_username," +
  "price_keywords,price_mode,once_per_user";

/** Said publicly when the answer has gone to the customer's inbox instead. */
const SENT_PRIVATELY = "راسلناك في الخاص ✅";

/**
 * Handle one incoming Instagram comment.
 *
 * Never throws: the webhook has already ACKed Meta, so an exception here would
 * only be swallowed somewhere less visible. Failures are recorded on the log row.
 */
export async function processInstagramComment(ev: IgCommentEvent): Promise<void> {
  try {
    if (!ev.commentId || !ev.igUserId) return;

    // ── Guard 1: never answer ourselves ──────────────────────────────────────
    // Instagram delivers `comments` for every comment on the account's own media,
    // and the bot's own public reply is one of them. On TikTok exactly this
    // produced a 100-reply loop before it was caught, so the id test comes first,
    // before any database work.
    if (ev.fromId && ev.fromId === ev.igUserId) return;

    const { data: cfgRow } = await supabaseAdmin
      .from("bot_configs")
      .select(CONFIG_FIELDS)
      .eq("page_id", ev.igUserId)
      .eq("platform", "instagram")
      .maybeSingle();
    const cfg = cfgRow as IgConfig | null;
    if (!cfg || !cfg.enabled) return;

    // ── Guard 2: a comment we have already answered ──────────────────────────
    // Covers the webhook's own retries, and the case where this comment IS one of
    // our replies arriving back with a different author id than expected.
    const { data: seen } = await supabaseAdmin
      .from("bot_reply_log")
      .select("id")
      .eq("page_id", ev.igUserId)
      .or(`comment_id.eq.${ev.commentId},reply_comment_id.eq.${ev.commentId}`)
      .limit(1);
    if (seen && seen.length) return;

    const pageId = cfg.ig_linked_page_id;
    if (!pageId) return; // no Facebook Page behind it → no token to act with
    const token = await getLivePageToken(pageId);
    if (!token) return;

    // Opened now so a crash mid-flight still leaves a trace, and so a second
    // delivery of the same comment is stopped by Guard 2 above.
    const { data: logRow } = await supabaseAdmin
      .from("bot_reply_log")
      .insert({
        config_id: cfg.id,
        page_id: ev.igUserId,
        comment_id: ev.commentId,
        post_id: ev.mediaId || null,
        commenter_id: ev.fromId || null,
        commenter_name: ev.fromUsername || null,
        comment_message: ev.text || null,
        event_type: "instagram_comment",
        received_at: new Date().toISOString(),
      })
      .select("id")
      .single();
    const logId = logRow?.id as string | undefined;

    const finish = (patch: Record<string, unknown>) =>
      logId
        ? supabaseAdmin.from("bot_reply_log")
            .update({ ...patch, processed_at: new Date().toISOString() })
            .eq("id", logId)
        : Promise.resolve();

    // ── Is this a price question? ────────────────────────────────────────────
    const mode = (cfg.price_mode as PriceMode) || "words";
    // `asksPriceSmart`, not `shouldGateAsync`: the latter answers a different
    // question — whether a reply that ALREADY matched a keyword rule should be
    // gated — and returns true for everything that did not come from the AI path.
    // Here the question is only ever "is this person asking the price?".
    const gated =
      cfg.reply_private &&
      (await asksPriceSmart(
        ev.text, mode, cfg.price_keywords,
        mode === "ai" ? classifyPriceIntent : undefined,
      ));

    const facts = factsBlock(await loadShopFacts(cfg.user_id, cfg.ig_linked_page_id));
    const brand = cfg.page_name || (cfg.ig_username ? `@${cfg.ig_username}` : null);

    let privateStatus: string | null = null;

    // ── The private half: the price, sent where only the asker sees it ───────
    if (gated) {
      const body =
        (cfg.default_private_reply || "").trim() ||
        (cfg.ai_enabled
          ? await generateAiReply(ev.text, cfg.ai_persona, brand, null,
              { platform: "instagram", visibility: "private" }, facts).catch(() => null)
          : null) ||
        "";
      if (body) {
        try {
          const mid = await sendInstagramPrivateReply(ev.igUserId, ev.commentId, body, token);
          privateStatus = mid ? "sent" : "failed";
        } catch (err) {
          // One shot spent or outside the 7-day window. The public reply below
          // still goes out — losing both would leave the customer with silence.
          privateStatus = "failed";
          await finish({ error: String(err instanceof Error ? err.message : err).slice(0, 300) });
        }
      }
    }

    // ── The public half: an answer anyone scrolling can read ─────────────────
    let publicText = "";
    if (cfg.reply_public) {
      if (privateStatus === "sent") {
        publicText = SENT_PRIVATELY;
      } else {
        publicText =
          (cfg.ai_enabled
            ? await generateAiReply(ev.text, cfg.ai_persona, brand, null,
                { platform: "instagram", visibility: "public" }, facts).catch(() => null)
            : null) ||
          (cfg.default_public_reply || "").trim();
      }
    }

    if (!publicText) {
      await finish({ public_status: "skipped", private_status: privateStatus });
      return;
    }

    try {
      const replyId = await replyToInstagramComment(ev.commentId, publicText, token);
      // Storing the reply's own id is what lets Guard 2 recognise it when Instagram
      // delivers it back to us as a new comment.
      await finish({ public_status: "sent", private_status: privateStatus, reply_comment_id: replyId, sent_at: new Date().toISOString() });
    } catch (err) {
      await finish({
        public_status: "failed",
        private_status: privateStatus,
        error: String(err instanceof Error ? err.message : err).slice(0, 300),
      });
    }
  } catch {
    // Deliberately silent: Meta has been ACKed, and an Instagram failure must not
    // surface as a webhook error that makes Meta retry the Facebook events in the
    // same delivery.
  }
}
