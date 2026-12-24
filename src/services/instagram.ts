/**
 * Instagram tools — the Graph API surface.
 *
 * Deliberately a separate module from `meta.ts`, which runs the live Facebook bot
 * for 244 connected pages. Nothing here is imported by the Facebook path, so an
 * Instagram mistake cannot stop a Facebook reply. Only the shared `graph` helper
 * is reused, for its error handling: Meta hides the real explanation in
 * `error_user_msg` and `meta.ts` is the one place that already digs it out.
 *
 * ## How an Instagram account is reached
 *
 * There is no Instagram-only credential in this flow. An Instagram Business or
 * Creator account is connected to a Facebook Page, and it is driven with THAT
 * PAGE'S access token. So every config carries `ig_linked_page_id`, and the token
 * comes from the existing `bot_page_tokens` / `connected_pages` store.
 *
 * ## The permission that gates everything
 *
 * `instagram_basic` is required merely to SEE whether a Page has an Instagram
 * account at all: without it the Graph API omits the `instagram_business_account`
 * field silently — no error, just absence. Verified on 2026-12-24 against four
 * live page tokens: `name` returned fine, `instagram_business_account` came back
 * empty on every one. So until Meta grants it, every function here returns
 * nothing for a customer, and that is not a bug to debug.
 */
import { graph } from "@/services/meta";

function cleanEnv(v: string | undefined): string {
  return (v ?? "").replace(/^\uFEFF/, "").trim();
}

/**
 * The Instagram permissions, in the order they matter:
 *   instagram_basic                     — see the account and its media
 *   instagram_manage_comments           — read and reply to comments, hide/delete
 *   instagram_manage_messages           — DMs, including the private reply
 *   pages_show_list / pages_read_engagement — reach the Page the account hangs off
 *
 * Used only by the scope-based fallback below. In production the permission set
 * lives in the Login-for-Business configuration in Meta's dashboard, so this list
 * is documentation as much as code — keep it in step with that configuration.
 */
export const INSTAGRAM_SCOPES = [
  "instagram_basic",
  "instagram_manage_comments",
  "instagram_manage_messages",
  "pages_show_list",
  "pages_read_engagement",
  "pages_manage_metadata",
] as const;

/**
 * The consent screen for linking an Instagram account.
 *
 * Instagram gets its OWN Login-for-Business configuration (`META_IG_LOGIN_CONFIG_ID`),
 * separate from the Facebook bot's `META_LOGIN_CONFIG_ID`. That is not tidiness:
 * a Business-type app takes its permission set from the config id and ignores a
 * `scope` parameter entirely, so putting Instagram permissions on the existing
 * config would re-prompt all 244 connected Facebook pages — and a customer who
 * declines the new screen loses the Facebook bot they already pay for.
 *
 * Falls back to scope-based OAuth when no Instagram config id is set, which is
 * what a non-Business app uses and what local development sees.
 */
export function buildInstagramOAuthUrl(redirectUri: string, state: string): string {
  const params = new URLSearchParams({
    client_id: cleanEnv(process.env.META_APP_ID) || cleanEnv(process.env.NEXT_PUBLIC_META_APP_ID),
    redirect_uri: redirectUri,
    state,
    response_type: "code",
  });

  const igConfigId = cleanEnv(process.env.META_IG_LOGIN_CONFIG_ID);
  if (igConfigId) params.set("config_id", igConfigId);
  else params.set("scope", INSTAGRAM_SCOPES.join(","));

  return `https://www.facebook.com/dialog/oauth?${params}`;
}

/** True once the Instagram consent screen has been configured in Meta's dashboard. */
export function instagramLoginConfigured(): boolean {
  return !!cleanEnv(process.env.META_IG_LOGIN_CONFIG_ID);
}

// ── Discovery ────────────────────────────────────────────────────────────────

export interface IgAccount {
  /** The Instagram Business account id — this is what `bot_configs.page_id` holds. */
  id: string;
  username: string;
  name: string | null;
  profilePicture: string | null;
  followers: number | null;
  mediaCount: number | null;
  /** The Facebook Page this account is connected to, whose token drives it. */
  pageId: string;
  pageName: string | null;
}

interface RawIgAccount {
  id?: string;
  username?: string;
  name?: string;
  profile_picture_url?: string;
  followers_count?: number;
  media_count?: number;
}

const IG_FIELDS = "id,username,name,profile_picture_url,followers_count,media_count";

/**
 * The Instagram account connected to one Facebook Page, or null when there is
 * none — or when `instagram_basic` has not been granted, which is indistinguishable
 * from the outside. Callers must treat null as "cannot say", never as "no account".
 */
export async function getInstagramAccountForPage(
  pageId: string,
  pageToken: string,
): Promise<IgAccount | null> {
  const data = await graph<{ name?: string; instagram_business_account?: RawIgAccount }>(
    `${pageId}?fields=name,instagram_business_account{${IG_FIELDS}}`,
    "GET", undefined, pageToken,
  );
  const ig = data.instagram_business_account;
  if (!ig?.id) return null;
  return {
    id: ig.id,
    username: ig.username || "",
    name: ig.name ?? null,
    profilePicture: ig.profile_picture_url ?? null,
    followers: ig.followers_count ?? null,
    mediaCount: ig.media_count ?? null,
    pageId,
    pageName: data.name ?? null,
  };
}

// ── Media ────────────────────────────────────────────────────────────────────

export interface IgMedia {
  id: string;
  caption: string | null;
  /** IMAGE | VIDEO | CAROUSEL_ALBUM — a REEL reports as VIDEO. */
  mediaType: string;
  mediaUrl: string | null;
  thumbnailUrl: string | null;
  permalink: string | null;
  timestamp: string | null;
  comments: number | null;
  likes: number | null;
}

interface RawIgMedia {
  id?: string; caption?: string; media_type?: string; media_url?: string;
  thumbnail_url?: string; permalink?: string; timestamp?: string;
  comments_count?: number; like_count?: number;
}

/**
 * The account's own posts, newest first.
 *
 * `media_url` expires — Meta signs it for a short window — so it is for immediate
 * display only and must never be stored as a permanent image reference. A VIDEO
 * carries its still in `thumbnail_url`, not `media_url`.
 */
export async function getInstagramMedia(
  igUserId: string,
  pageToken: string,
  limit = 25,
): Promise<IgMedia[]> {
  const fields = "id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,comments_count,like_count";
  const data = await graph<{ data?: RawIgMedia[] }>(
    `${igUserId}/media?fields=${fields}&limit=${Math.min(Math.max(limit, 1), 50)}`,
    "GET", undefined, pageToken,
  );
  return (data.data || []).filter((m) => m.id).map((m) => ({
    id: m.id as string,
    caption: m.caption ?? null,
    mediaType: m.media_type || "IMAGE",
    mediaUrl: m.media_url ?? null,
    thumbnailUrl: m.thumbnail_url ?? null,
    permalink: m.permalink ?? null,
    timestamp: m.timestamp ?? null,
    comments: m.comments_count ?? null,
    likes: m.like_count ?? null,
  }));
}

// ── Comments ─────────────────────────────────────────────────────────────────

export interface IgComment {
  id: string;
  text: string;
  username: string | null;
  timestamp: string | null;
  /** The media the comment sits on, when the Graph API discloses it. */
  mediaId: string | null;
  /** Set when this comment is itself a reply to another comment. */
  parentId: string | null;
}

/** One comment by id — used to re-read a webhook delivery against the source of truth. */
export async function getInstagramComment(
  commentId: string,
  pageToken: string,
): Promise<IgComment | null> {
  const d = await graph<{
    id?: string; text?: string; timestamp?: string;
    username?: string; from?: { username?: string };
    media?: { id?: string }; parent_id?: string;
  }>(
    `${commentId}?fields=id,text,timestamp,username,from{username},media{id},parent_id`,
    "GET", undefined, pageToken,
  );
  if (!d.id) return null;
  return {
    id: d.id,
    text: d.text || "",
    username: d.username || d.from?.username || null,
    timestamp: d.timestamp ?? null,
    mediaId: d.media?.id ?? null,
    parentId: d.parent_id ?? null,
  };
}

/**
 * Reply publicly, under the comment. Returns the created comment's id so the
 * engine can record it and refuse to answer its own replies — the loop that
 * produced 100 replies on TikTok before it was caught.
 */
export async function replyToInstagramComment(
  commentId: string,
  message: string,
  pageToken: string,
): Promise<string | null> {
  const d = await graph<{ id?: string }>(
    `${commentId}/replies`, "POST", { message }, pageToken,
  );
  return d.id ?? null;
}

/** Hide a comment from everyone but its author. Reversible with `hide: false`. */
export async function setInstagramCommentHidden(
  commentId: string,
  hidden: boolean,
  pageToken: string,
): Promise<void> {
  await graph(`${commentId}`, "POST", { hide: hidden }, pageToken);
}

/** Delete a comment outright. Not reversible — prefer hiding. */
export async function deleteInstagramComment(commentId: string, pageToken: string): Promise<void> {
  await graph(`${commentId}`, "DELETE", undefined, pageToken);
}

// ── Messages ─────────────────────────────────────────────────────────────────

/**
 * The private reply: a DM sent to whoever wrote a comment, addressed by the
 * COMMENT id rather than by any user id.
 *
 * This is the mechanic TikTok refused us all month, and Instagram supports it
 * natively. Meta's limits, which the caller must respect because the API will not
 * explain itself afterwards:
 *
 *   * **7 days** from the comment's creation. On a Live broadcast, only while it runs.
 *   * **Exactly one** private reply per comment. A second is rejected.
 *   * A follow-up is allowed only after the person answers, and within 24h of
 *     THEIR message — the ordinary customer-service window.
 *
 * So the private reply is one shot. It must carry everything the customer needs.
 */
export async function sendInstagramPrivateReply(
  igUserId: string,
  commentId: string,
  text: string,
  pageToken: string,
): Promise<string | null> {
  const d = await graph<{ message_id?: string }>(
    `${igUserId}/messages`, "POST",
    { recipient: { comment_id: commentId }, message: { text } },
    pageToken,
  );
  return d.message_id ?? null;
}

/**
 * An ordinary DM to someone who messaged us, addressed by their Instagram-scoped
 * id (IGSID) from the webhook. Valid inside the 24h window their message opened.
 */
export async function sendInstagramMessage(
  igUserId: string,
  recipientIgsid: string,
  text: string,
  pageToken: string,
): Promise<string | null> {
  const d = await graph<{ message_id?: string }>(
    `${igUserId}/messages`, "POST",
    { recipient: { id: recipientIgsid }, message: { text } },
    pageToken,
  );
  return d.message_id ?? null;
}

/**
 * A DM carrying an image — the price card and its QR, the same asset the TikTok
 * bot renders. `imageUrl` must be publicly reachable: Meta fetches it server-side.
 */
export async function sendInstagramImage(
  igUserId: string,
  recipientIgsid: string,
  imageUrl: string,
  pageToken: string,
): Promise<string | null> {
  const d = await graph<{ message_id?: string }>(
    `${igUserId}/messages`, "POST",
    {
      recipient: { id: recipientIgsid },
      message: { attachment: { type: "image", payload: { url: imageUrl, is_reusable: true } } },
    },
    pageToken,
  );
  return d.message_id ?? null;
}

// ── Webhook subscription ─────────────────────────────────────────────────────

/**
 * The Instagram fields worth receiving. `comments` is what the bot lives on;
 * `messages` carries DMs including the replies to our private reply.
 */
export const IG_WEBHOOK_FIELDS = ["comments", "messages", "mentions", "message_reactions"] as const;

/**
 * Subscribe the Page to Instagram webhook deliveries.
 *
 * Instagram events arrive on the SAME callback as the Facebook ones, as
 * `object: "instagram"`, and they are subscribed through the Page the account is
 * connected to. Without this call nothing is ever delivered and the bot looks
 * broken while every credential is healthy — the exact failure that cost this
 * project days on both Facebook and TikTok.
 */
export async function subscribeInstagramWebhook(pageId: string, pageToken: string): Promise<void> {
  await graph(
    `${pageId}/subscribed_apps`, "POST",
    { subscribed_fields: IG_WEBHOOK_FIELDS.join(",") },
    pageToken,
  );
}
