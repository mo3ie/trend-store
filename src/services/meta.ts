// Meta Graph Marketing API service
// Handles: OAuth, Pages, Campaigns, AdSets, Ads, and the comment auto-reply bot.

import crypto from "crypto";

// Strip BOM/whitespace — env values added via PowerShell pipes or pasted into
// the Vercel dashboard can carry an invisible U+FEFF prefix that makes Meta
// reject every request (same incident previously broke the WhatsApp vars).
function cleanEnv(v: string | undefined): string {
  return (v ?? "").replace(/^\uFEFF/, "").trim();
}

const META_VERSION = cleanEnv(process.env.META_API_VERSION) || "v19.0";
const BASE = `https://graph.facebook.com/${META_VERSION}`;
const AD_ACCOUNT = cleanEnv(process.env.META_AD_ACCOUNT_ID); // e.g. "act_123456789"
const SYS_TOKEN = cleanEnv(process.env.META_ACCESS_TOKEN);   // system user long-lived token
const LYD_TO_USD = parseFloat(cleanEnv(process.env.META_LYD_TO_USD_RATE) || "5");

// ── Graph API helper ─────────────────────────────────────────────────────────

export async function graph<T = Record<string, unknown>>(
  path: string,
  method: "GET" | "POST" | "DELETE" = "GET",
  body?: Record<string, unknown>,
  token?: string
): Promise<T> {
  const t = token || SYS_TOKEN;
  // path may already carry a query string (e.g. "me/accounts?fields=...") —
  // a second "?" would swallow the access_token and Facebook rejects the call
  const sep = path.includes("?") ? "&" : "?";
  const url = `${BASE}/${path}${method === "GET" ? `${sep}access_token=${t}` : ""}`;
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: method !== "GET" ? JSON.stringify({ ...body, access_token: t }) : undefined,
    cache: "no-store",
  });
  const data = await res.json();
  if ((data as Record<string, unknown>).error) {
    /*
     * Meta puts the USEFUL explanation in `error_user_msg` and `error_user_title`,
     * and leaves `message` as a generic label. Throwing only `message` is why a
     * real failure was stored as the bare string "Invalid parameter" — true, and
     * worth nothing to the customer or to whoever had to diagnose it afterwards.
     * Keep the specific text, and the subcode, which is what Meta's own docs are
     * indexed by.
     */
    const err = (data as {
      error: {
        message: string; error_user_msg?: string; error_user_title?: string;
        code?: number; error_subcode?: number;
      };
    }).error;
    const detail = [err.error_user_title, err.error_user_msg].filter(Boolean).join(" — ");
    const codes = [err.code, err.error_subcode].filter((x) => x != null).join("/");
    const full = [detail || err.message, codes && `[${codes}]`].filter(Boolean).join(" ");
    throw new Error(full);
  }
  return data as T;
}

// ── OAuth ────────────────────────────────────────────────────────────────────

export function buildOAuthUrl(redirectUri: string, state: string): string {
  const params = new URLSearchParams({
    client_id:    cleanEnv(process.env.META_APP_ID) || cleanEnv(process.env.NEXT_PUBLIC_META_APP_ID),
    redirect_uri:  redirectUri,
    state,
    response_type: "code",
  });

  // Business-type apps must use Facebook Login for Business: a config_id
  // (created in the app dashboard) replaces the scope list. Plain scope-based
  // OAuth shows "this app isn't available" for Business apps.
  const configId = cleanEnv(process.env.META_LOGIN_CONFIG_ID);
  if (configId) {
    params.set("config_id", configId);
  } else {
    // The bot's four, all approved 2026-09-21: pages_manage_engagement +
    // pages_messaging do the replying (public reply + private DM),
    // pages_manage_metadata subscribes the Page to the webhook (subscribed_apps)
    // without which no comment is ever delivered, and pages_read_user_content reads
    // the visitor comments themselves. In production the config_id (Login for
    // Business) carries the permission set — keep the dashboard config in sync.
    params.set("scope", "pages_manage_ads,pages_read_engagement,pages_show_list,ads_management,pages_manage_engagement,pages_messaging,pages_manage_metadata,pages_read_user_content,pages_manage_posts");
  }

  return `https://www.facebook.com/dialog/oauth?${params}`;
}

/**
 * The permissions a stored Page token actually carries.
 *
 * A token is minted with whatever was approved on the day it was issued, and it does
 * NOT gain permissions later: approving a scope grants it to the app, while existing
 * tokens keep the set they were born with. So a Page connected before an approval
 * keeps failing afterwards, and the failure arrives one post at a time with a generic
 * "(#200) Permissions error" — which is how 42 scheduled posts failed here before
 * anyone could see why.
 *
 * Asking the token what it can do turns that into a single, answerable question.
 * Returns null when the check itself cannot run, so a caller can tell "no publishing
 * permission" apart from "could not find out".
 */
export async function pageTokenScopes(pageToken: string): Promise<string[] | null> {
  const appId = cleanEnv(process.env.META_APP_ID) || cleanEnv(process.env.NEXT_PUBLIC_META_APP_ID);
  const appSecret = cleanEnv(process.env.META_APP_SECRET);
  if (!appId || !appSecret || !pageToken) return null;

  try {
    const res = await fetch(
      `${BASE}/debug_token?input_token=${encodeURIComponent(pageToken)}` +
      `&access_token=${encodeURIComponent(`${appId}|${appSecret}`)}`,
      { cache: "no-store" },
    );
    const json = await res.json();
    const scopes = json?.data?.scopes;
    return Array.isArray(scopes) ? scopes.map(String) : null;
  } catch {
    return null;
  }
}

/** Whether this token may publish to the Page. Null means "could not determine". */
export async function canPublishToPage(pageToken: string): Promise<boolean | null> {
  const scopes = await pageTokenScopes(pageToken);
  if (scopes === null) return null;
  return scopes.includes("pages_manage_posts");
}

export async function exchangeCodeForToken(
  code: string,
  redirectUri: string
): Promise<string> {
  const params = new URLSearchParams({
    client_id:     cleanEnv(process.env.META_APP_ID) || cleanEnv(process.env.NEXT_PUBLIC_META_APP_ID),
    client_secret: cleanEnv(process.env.META_APP_SECRET),
    redirect_uri:  redirectUri,
    code,
  });
  const res = await fetch(`${BASE}/oauth/access_token?${params}`, { cache: "no-store" });
  const data = await res.json();
  if (data.error) throw new Error(data.error.message);
  return data.access_token as string;
}

// ── Pages ─────────────────────────────────────────────────────────────────────

export interface MetaPage {
  id:           string;
  name:         string;
  picture?:     { data: { url: string } };
  access_token: string;
}

export async function getUserPages(userToken: string): Promise<MetaPage[]> {
  // me/accounts returns 25 pages per page by default — without pagination,
  // anyone managing more than 25 pages loses the rest (incl. their own).
  const pages: MetaPage[] = [];
  const FIELDS = "fields=id,name,picture,access_token&limit=100";
  let path: string | null = `me/accounts?${FIELDS}`;
  let guard = 0;
  while (path && guard < 20) {
    const data: { data: MetaPage[]; paging?: { next?: string; cursors?: { after?: string } } } =
      await graph(path, "GET", undefined, userToken);
    pages.push(...(data.data || []));
    const after = data.paging?.cursors?.after;
    path = data.paging?.next && after ? `me/accounts?${FIELDS}&after=${after}` : null;
    guard++;
  }
  return pages;
}

// ── Page posts (pages_read_engagement) ────────────────────────────────────────

export interface PagePost {
  id:           string; // "{pageId}_{postId}"
  postId:       string; // numeric post id only
  message:      string;
  createdTime:  string;
  picture?:     string;
  permalinkUrl?: string;
  /** true = Facebook allows an ad on it, false = refuses, null = unknown. */
  promotable?:  boolean | null;
}

// Lists a Page's recent published posts using the stored PAGE access token.
// This read demonstrates the `pages_read_engagement` permission end-to-end.
// Reads a Page's recent posts. Queries by explicit PAGE ID (not `me/…`) so the
// same call works with either the Page's own access token OR the store's
// system-user token (SYS_TOKEN, used when `pageToken` is omitted) for Pages the
// system user manages — surviving expired customer OAuth tokens.
export async function getPagePosts(pageId: string, pageToken?: string, limit = 15): Promise<PagePost[]> {
  type RawPost = {
    id: string; message?: string; story?: string; created_time: string;
    full_picture?: string; permalink_url?: string;
    is_eligible_for_promotion?: boolean;
  };
  async function fetchFrom(edge: string): Promise<PagePost[]> {
    // `is_eligible_for_promotion` is asked for here so the picker can say which
    // posts Facebook will refuse BEFORE one is chosen and paid for. It costs
    // nothing extra — it rides along on the same call.
    const data = await graph<{ data: RawPost[] }>(
      `${edge}?fields=id,message,story,created_time,full_picture,permalink_url,is_eligible_for_promotion&limit=${limit}`,
      "GET", undefined, pageToken
    );
    return (data.data || []).map((p) => ({
      id:           p.id,
      postId:       p.id.includes("_") ? p.id.split("_")[1] : p.id,
      message:      p.message || p.story || "",
      createdTime:  p.created_time,
      picture:      p.full_picture,
      permalinkUrl: p.permalink_url,
      // null when Facebook did not return the field — "unknown", never "refused".
      promotable:   typeof p.is_eligible_for_promotion === "boolean" ? p.is_eligible_for_promotion : null,
    }));
  }
  // published_posts is the canonical list, but it omits some post types (shared
  // content, certain photo/video stories) — so some Pages come back empty. When
  // that happens, fall back to the Page feed. A permission error still THROWS
  // here so the route can retry with the system-user token.
  const primary = await fetchFrom(`${pageId}/published_posts`);
  if (primary.length > 0) return primary;
  try {
    const feed = await fetchFrom(`${pageId}/feed`);
    return feed.length > 0 ? feed : primary;
  } catch {
    return primary;
  }
}

// Fetches a fresh Page access token via the system-user token. Works for pages
// assigned to the system user / in the store's Business — used as a fallback
// when a customer's stored OAuth token has expired or been invalidated
// (code 190 / subcode 460). Returns null if the system user can't reach the page.
export async function getSystemPageToken(pageId: string): Promise<string | null> {
  try {
    const data = await graph<{ access_token?: string }>(`${pageId}?fields=access_token`);
    return data.access_token ?? null;
  } catch {
    return null;
  }
}

// Quick validity check for a stored Page token (does a trivial page read).
// Returns false when the token is invalidated/expired (e.g. 190/460) — i.e. the
// Page needs re-authorization.
/**
 * Three-way token check. `isPageTokenAlive` folds every failure into "dead", so when
 * Graph throttled the app ("(#4) Application request limit reached") every Page looked
 * dead and the owner was offered to delete healthy Pages. Here only a real token error
 * (OAuthException 190 / invalid session, or the Page no longer reachable with it) is
 * "dead"; throttling and network trouble are "throttled"/"unknown" — never a verdict.
 */
export type PageTokenStatus = "alive" | "dead" | "throttled" | "unknown";
export async function pageTokenStatus(pageId: string, token: string | null): Promise<PageTokenStatus> {
  if (!token) return "dead";
  try {
    const res = await fetch(`${BASE}/${pageId}?fields=id&access_token=${encodeURIComponent(token)}`, { cache: "no-store" });
    const j = await res.json().catch(() => ({}));
    if (!j?.error) return j?.id ? "alive" : "unknown";
    const code = Number(j.error.code);
    if ([4, 17, 32, 613, 80001, 80004].includes(code) || /request limit|rate limit|too many/i.test(String(j.error.message || ""))) return "throttled";
    if (code === 190 || code === 102 || code === 10 || code === 200 || code === 100) return "dead";
    return "unknown";
  } catch {
    return "unknown";
  }
}

export async function isPageTokenAlive(pageId: string, token: string | null): Promise<boolean> {
  if (!token) return false;
  try {
    await graph(`${pageId}?fields=id`, "GET", undefined, token);
    return true;
  } catch {
    return false;
  }
}

// Publishes (or schedules) a photo post with a caption on a Page. Requires
// pages_manage_posts on the page token. Pass scheduledUnix (seconds, 10min–75days
// ahead) to schedule; omit to publish immediately. Returns the feed post id.
export async function publishPagePhoto(
  pageId: string,
  pageToken: string,
  opts: { message: string; imageUrl: string; scheduledUnix?: number }
): Promise<{ postId: string | null; photoId: string }> {
  const body: Record<string, unknown> = { url: opts.imageUrl, caption: opts.message };
  if (opts.scheduledUnix && opts.scheduledUnix > Math.floor(Date.now() / 1000) + 300) {
    body.published = false;
    body.scheduled_publish_time = opts.scheduledUnix;
  } else {
    body.published = true;
  }
  const data = await graph<{ id: string; post_id?: string }>(`${pageId}/photos`, "POST", body, pageToken);
  return { postId: data.post_id ?? null, photoId: data.id };
}

// Publishes (or schedules) a VIDEO post on a Page from a public file URL. Same
// permission as a photo post (pages_manage_posts). Facebook fetches the file
// itself, which is why an uploaded clip must be publicly reachable.
// The video id doubles as the post id for scheduling and boosting purposes.
export async function publishPageVideo(
  pageId: string,
  pageToken: string,
  opts: { message: string; videoUrl: string; scheduledUnix?: number }
): Promise<{ postId: string | null; videoId: string }> {
  const body: Record<string, unknown> = { file_url: opts.videoUrl, description: opts.message };
  if (opts.scheduledUnix && opts.scheduledUnix > Math.floor(Date.now() / 1000) + 300) {
    body.published = false;
    body.scheduled_publish_time = opts.scheduledUnix;
  } else {
    body.published = true;
  }
  const data = await graph<{ id: string; post_id?: string }>(`${pageId}/videos`, "POST", body, pageToken);
  return { postId: data.post_id ?? null, videoId: data.id };
}

// Large profile picture URL for a Page — used as the image on a Page-likes ad.
/**
 * Changing a post after it was created — the controls an owner expects to have over
 * their own content, and did not.
 *
 * What Facebook allows differs between a scheduled post and a live one, and the
 * difference is not obvious, so each function says which it applies to. All of these
 * need `pages_manage_posts`, approved 2026-10-08.
 */

/** Edits a post's text. Works whether it is scheduled or already live. */
export async function editPostMessage(
  postId: string, pageToken: string, message: string,
): Promise<void> {
  const res = await fetch(`${BASE}/${postId}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message, access_token: pageToken }),
  });
  const d = await res.json();
  if (d?.error) throw new Error(d.error.message || "edit failed");
}

/**
 * Moves a scheduled post to a different time.
 *
 * Only for a post that has NOT gone out — a published post has no schedule left to
 * change, and Facebook rejects the attempt rather than un-publishing it.
 */
export async function reschedulePost(
  postId: string, pageToken: string, whenUnix: number,
): Promise<void> {
  const res = await fetch(`${BASE}/${postId}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ scheduled_publish_time: whenUnix, access_token: pageToken }),
  });
  const d = await res.json();
  if (d?.error) throw new Error(d.error.message || "reschedule failed");
}

/** Publishes a scheduled post immediately, instead of waiting for its time. */
export async function publishScheduledNow(postId: string, pageToken: string): Promise<void> {
  const res = await fetch(`${BASE}/${postId}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ is_published: true, access_token: pageToken }),
  });
  const d = await res.json();
  if (d?.error) throw new Error(d.error.message || "publish failed");
}

/**
 * Removes a post from Facebook.
 *
 * For a scheduled post this cancels it before anyone sees it. For a live one it is a
 * real deletion — the post, its likes and its comments go, and nothing brings them
 * back. Callers must confirm before reaching this.
 */
export async function deletePagePost(postId: string, pageToken: string): Promise<void> {
  const res = await fetch(
    `${BASE}/${postId}?access_token=${encodeURIComponent(pageToken)}`,
    { method: "DELETE" },
  );
  const d = await res.json();
  if (d?.error) throw new Error(d.error.message || "delete failed");
}

export interface PostStats {
  postId: string;
  likes: number;
  comments: number;
  shares: number;
  /** Unique people who saw it. Needs page_read_engagement; 0 when unavailable. */
  reach: number;
  permalink: string | null;
  /** Facebook's own view of whether this is live. The authority, not our row. */
  isPublished: boolean;
  /** Still in the future only while it really is scheduled. */
  scheduledUnix: number | null;
}

/**
 * How a published post actually did.
 *
 * Counts come from the summary blocks rather than separate calls, and `insights`
 * carries reach — which is the number an owner actually cares about and the one most
 * likely to be refused, since it depends on the Page's own permissions. A refusal
 * must not cost the whole row, so reach degrades to 0 while the rest still returns.
 *
 * Returns null only when the post itself cannot be read (deleted, or the token lost
 * access), which is a different thing from "it has no engagement yet" and the report
 * shows it differently.
 */
export async function getPostStats(postId: string, pageToken: string): Promise<PostStats | null> {
  try {
    const fields = [
      "permalink_url",
      "likes.summary(true).limit(0)",
      "comments.summary(true).limit(0)",
      "shares",
      // Facebook's own state. Our row records what we INTENDED; these say what is
      // true — and they drift apart the moment a scheduled post's time passes, which
      // is why a post can sit at "scheduled" here long after it went live.
      "is_published",
      "scheduled_publish_time",
      "insights.metric(post_impressions_unique)",
    ].join(",");
    const res = await fetch(
      `${BASE}/${postId}?fields=${encodeURIComponent(fields)}&access_token=${encodeURIComponent(pageToken)}`,
      { cache: "no-store" },
    );
    const d = await res.json();
    if (d?.error) return null;

    const reach = Number(d?.insights?.data?.[0]?.values?.[0]?.value ?? 0);
    const schedUnix = d?.scheduled_publish_time ? Number(d.scheduled_publish_time) : null;
    return {
      postId,
      likes: Number(d?.likes?.summary?.total_count ?? 0),
      comments: Number(d?.comments?.summary?.total_count ?? 0),
      shares: Number(d?.shares?.count ?? 0),
      reach: Number.isFinite(reach) ? reach : 0,
      permalink: d?.permalink_url ?? null,
      // A post with no `is_published` field is a plain published post.
      isPublished: d?.is_published !== false,
      scheduledUnix: Number.isFinite(schedUnix as number) ? (schedUnix as number) : null,
    };
  } catch {
    return null;
  }
}

export async function getPagePicture(pageId: string, pageToken?: string): Promise<string | null> {
  try {
    const data = await graph<{ data?: { url?: string } }>(
      `${pageId}/picture?type=large&redirect=false`, "GET", undefined, pageToken
    );
    return data.data?.url ?? null;
  } catch {
    return null;
  }
}

// ── Comment auto-reply bot (pages_manage_engagement + pages_messaging) ─────────

// Posts a PUBLIC reply on a comment (e.g. "we messaged you privately ✅").
// Requires pages_manage_engagement. Returns the new comment id.
export async function replyToComment(
  commentId: string,
  message: string,
  pageToken: string
): Promise<string> {
  const data = await graph<{ id: string }>(
    `${commentId}/comments`,
    "POST",
    { message },
    pageToken
  );
  return data.id;
}

// Likes a comment as the Page (a light touch that shows the commenter they were
// seen). Requires pages_manage_engagement. Best-effort — callers ignore failures.
export async function likeComment(commentId: string, pageToken: string): Promise<void> {
  await graph(`${commentId}/likes`, "POST", {}, pageToken);
}

// The picture attached to a comment, when there is one. Used to recognise which
// product a commenter means when they re-post the shop's own photo to ask its
// price. Returns null rather than throwing — a missing attachment is normal.
export async function getCommentAttachment(commentId: string, pageToken: string): Promise<string | null> {
  try {
    const data = await graph<{ attachment?: { media?: { image?: { src?: string } }; type?: string } }>(
      `${commentId}?fields=attachment`, "GET", undefined, pageToken
    );
    return data.attachment?.media?.image?.src ?? null;
  } catch {
    return null;
  }
}

// ── Comment moderation (pages_manage_engagement) ──────────────────────────────

// Hides a comment: it stays visible to its author and their friends, but nobody
// else sees it. Preferred over deleting — the author is not provoked into
// re-posting, and nothing is destroyed.
export async function hideComment(commentId: string, pageToken: string): Promise<void> {
  await graph(commentId, "POST", { is_hidden: true }, pageToken);
}

// Deletes a comment outright. Irreversible, so the bot only does this when the
// Page owner explicitly chose "delete" for banned words.
export async function deleteComment(commentId: string, pageToken: string): Promise<void> {
  await graph(commentId, "DELETE", undefined, pageToken);
}

// Sends a PRIVATE reply (DM) to whoever wrote a comment, via the Send API using
// `recipient: { comment_id }`. This form supports attachments (images/files) and
// works outside the 24h window because commenting opens the messaging window.
// A comment can only be private-replied ONCE — idempotency is enforced upstream
// by the UNIQUE(comment_id) row in bot_reply_log. Requires pages_messaging.
export interface BotAttachment {
  type: "image" | "file" | "video" | "audio";
  url:  string;
}

export async function sendPrivateReply(
  pageId: string,
  commentId: string,
  message: string,
  pageToken: string,
  attachments: BotAttachment[] = []
): Promise<void> {
  // Text first (if any), then each attachment as its own message.
  if (message && message.trim()) {
    await graph(
      `${pageId}/messages`,
      "POST",
      {
        recipient:      { comment_id: commentId },
        messaging_type: "RESPONSE",
        message:        { text: message },
      },
      pageToken
    );
  }
  for (const att of attachments) {
    await graph(
      `${pageId}/messages`,
      "POST",
      {
        recipient:      { comment_id: commentId },
        messaging_type: "RESPONSE",
        message: {
          attachment: {
            type:    att.type,
            payload: { url: att.url, is_reusable: true },
          },
        },
      },
      pageToken
    );
  }
}

/**
 * Messenger Send API — reply to a person in the page inbox (the assistant bot).
 * `message` is a raw Send-API message object: { text } or { attachment:{...} }, and
 * may carry quick_replies. messaging_type RESPONSE is valid inside the 24h window.
 */
export async function sendMessengerMessage(
  pageId: string,
  psid: string,
  message: Record<string, unknown>,
  pageToken: string,
): Promise<void> {
  await graph(
    `${pageId}/messages`,
    "POST",
    { recipient: { id: psid }, messaging_type: "RESPONSE", message },
    pageToken,
  );
}

/**
 * Send a message OUTSIDE the 24-hour standard window under a Messenger message tag.
 *
 * HUMAN_AGENT lets a human agent follow up on a customer's inquiry for up to 7
 * days after their last message — the only policy-compliant way to answer a
 * handoff the shop didn't reach in time. It requires the Human Agent feature on
 * the app, and a send past 7 days (or without the feature) is rejected by Graph;
 * callers try/catch per recipient so one rejection doesn't stop the batch.
 */
export async function sendMessengerTag(
  pageId: string,
  psid: string,
  text: string,
  pageToken: string,
  tag: "HUMAN_AGENT" = "HUMAN_AGENT",
): Promise<void> {
  await graph(
    `${pageId}/messages`,
    "POST",
    { recipient: { id: psid }, messaging_type: "MESSAGE_TAG", tag, message: { text: text.slice(0, 1900) } },
    pageToken,
  );
}

/**
 * One-time Messenger profile setup: the "Get Started" button, the greeting text,
 * and the persistent menu. Called with the page's own token (so `me` = the page).
 */
export async function setupMessengerProfile(pageToken: string): Promise<void> {
  await graph(
    "me/messenger_profile",
    "POST",
    {
      get_started: { payload: "GET_STARTED" },
      greeting: [{ locale: "default", text: "أهلاً بك في محل ترند 👋 اكتب سؤالك، أو ألصق رابط سلة شي إن لأحسب سعرها فوراً." }],
      persistent_menu: [{
        locale: "default",
        composer_input_disabled: false,
        call_to_actions: [
          { type: "postback", title: "🛒 طلب شي إن", payload: "SHEIN" },
          { type: "web_url", title: "📦 تصفّح المتجر", url: "https://www.trendstore-ly.com/products" },
          { type: "web_url", title: "🧾 حسابي وطلباتي", url: "https://www.trendstore-ly.com/orders" },
        ],
      }],
    },
    pageToken,
  );
}

/** Send a PRIVATE reply to a comment. Returns the recipient (PSID) so follow-up
 * messages can continue the thread by id (a comment_id reply is allowed only once). */
export async function sendCommentReply(
  pageId: string,
  commentId: string,
  message: Record<string, unknown>,
  pageToken: string,
): Promise<{ recipient_id?: string } | null> {
  try {
    const r = await graph<{ recipient_id?: string; message_id?: string }>(
      `${pageId}/messages`, "POST",
      { recipient: { comment_id: commentId }, messaging_type: "RESPONSE", message }, pageToken);
    return r || null;
  } catch { return null; }
}

/** Public profile (name) of a Messenger user, for the support inbox. */
export async function getMessengerUser(psid: string, pageToken: string): Promise<{ name?: string } | null> {
  try { return await graph<{ name?: string }>(`${psid}?fields=name`, "GET", undefined, pageToken); }
  catch { return null; }
}

/** Subscribe the page to the webhook fields the store needs: comments (feed) AND the inbox. */
export async function subscribePageMessaging(pageId: string, pageToken: string): Promise<void> {
  await graph(
    `${pageId}/subscribed_apps`,
    "POST",
    { subscribed_fields: ["feed", "messages", "messaging_postbacks"] },
    pageToken,
  );
}

/** A typing indicator / mark-seen, so the person sees the bot "reacting" at once. */
export async function sendMessengerAction(
  pageId: string,
  psid: string,
  action: "mark_seen" | "typing_on" | "typing_off",
  pageToken: string,
): Promise<void> {
  try {
    await graph(`${pageId}/messages`, "POST", { recipient: { id: psid }, sender_action: action }, pageToken);
  } catch { /* cosmetic */ }
}

// ── WhatsApp Cloud API ───────────────────────────────────────────────────────
// A WhatsApp Business number registered on the Cloud API. Token = a system-user token
// with whatsapp_business_messaging; phoneNumberId = the number's Cloud-API id.
const WA_TOKEN = cleanEnv(process.env.WHATSAPP_TOKEN) || SYS_TOKEN;

type WaButton = { id: string; title: string };

export async function sendWhatsappText(phoneNumberId: string, to: string, text: string, token = WA_TOKEN): Promise<void> {
  await graph(`${phoneNumberId}/messages`, "POST", {
    messaging_product: "whatsapp", to, type: "text",
    text: { body: text.slice(0, 4096), preview_url: true },
  }, token);
}

export async function sendWhatsappButtons(phoneNumberId: string, to: string, body: string, buttons: WaButton[], token = WA_TOKEN): Promise<void> {
  await graph(`${phoneNumberId}/messages`, "POST", {
    messaging_product: "whatsapp", to, type: "interactive",
    interactive: {
      type: "button",
      body: { text: body.slice(0, 1024) },
      action: { buttons: buttons.slice(0, 3).map((b) => ({ type: "reply", reply: { id: b.id, title: b.title.slice(0, 20) } })) },
    },
  }, token);
}

export async function sendWhatsappImage(phoneNumberId: string, to: string, imageUrl: string, caption?: string, token = WA_TOKEN): Promise<void> {
  await graph(`${phoneNumberId}/messages`, "POST", {
    messaging_product: "whatsapp", to, type: "image",
    image: { link: imageUrl, ...(caption ? { caption: caption.slice(0, 1024) } : {}) },
  }, token);
}

export async function markWhatsappRead(phoneNumberId: string, messageId: string, token = WA_TOKEN): Promise<void> {
  try {
    await graph(`${phoneNumberId}/messages`, "POST", { messaging_product: "whatsapp", status: "read", message_id: messageId }, token);
  } catch { /* cosmetic */ }
}

// Subscribes a Page to this app's webhooks (feed field → comments). Must be called
// once per page with a PAGE access token before comment events are delivered.
export async function subscribePageToWebhook(pageId: string, pageToken: string): Promise<void> {
  await graph(
    `${pageId}/subscribed_apps`,
    "POST",
    { subscribed_fields: ["feed"] },
    pageToken
  );
}

export async function unsubscribePageFromWebhook(pageId: string, pageToken: string): Promise<void> {
  await graph(`${pageId}/subscribed_apps`, "DELETE", undefined, pageToken);
}

// Verifies the X-Hub-Signature-256 header Meta sends on every webhook POST, so we
// only trust payloads actually signed with our app secret. Compares in constant time.
export function verifyWebhookSignature(rawBody: string, signatureHeader: string | null): boolean {
  const secret = cleanEnv(process.env.META_APP_SECRET);
  if (!secret || !signatureHeader) return false;
  const expected =
    "sha256=" + crypto.createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(signatureHeader);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ── Geo targeting (city search) ───────────────────────────────────────────────

export interface GeoCity {
  key:    string; // Meta targeting key (required — names are not accepted)
  name:   string;
  region?: string;
}

// Searches Libyan cities via Meta's targeting search. Uses SYS_TOKEN.
export async function searchCities(q: string): Promise<GeoCity[]> {
  const data = await graph<{ data: Array<{ key: string; name: string; region?: string; country_code?: string }> }>(
    `search?type=adgeolocation&location_types=${encodeURIComponent('["city"]')}&country_code=LY&q=${encodeURIComponent(q)}&limit=20`,
    "GET"
  );
  return (data.data || [])
    .filter((c) => !c.country_code || c.country_code === "LY")
    .map((c) => ({ key: c.key, name: c.name, region: c.region }));
}

// Searches Libyan regions (محافظات/مناطق) via Meta's targeting search.
export async function searchRegions(q: string): Promise<GeoCity[]> {
  const data = await graph<{ data: Array<{ key: string; name: string; country_code?: string }> }>(
    `search?type=adgeolocation&location_types=${encodeURIComponent('["region"]')}&country_code=LY&q=${encodeURIComponent(q)}&limit=20`,
    "GET"
  );
  return (data.data || [])
    .filter((c) => !c.country_code || c.country_code === "LY")
    .map((c) => ({ key: c.key, name: c.name }));
}

// ── Detailed targeting (interests) ────────────────────────────────────────────

export interface AdInterest {
  id:            string;
  name:          string;
  audienceLower?: number;
  audienceUpper?: number;
  path?:         string[];
}

// Searches Meta's detailed-targeting interests (adinterest). Uses SYS_TOKEN.
export async function searchInterests(q: string): Promise<AdInterest[]> {
  const data = await graph<{ data: Array<{
    id: string; name: string; audience_size_lower_bound?: number; audience_size_upper_bound?: number; path?: string[];
  }> }>(
    `search?type=adinterest&q=${encodeURIComponent(q)}&limit=25`,
    "GET"
  );
  return (data.data || []).map((i) => ({
    id: i.id, name: i.name,
    audienceLower: i.audience_size_lower_bound, audienceUpper: i.audience_size_upper_bound,
    path: i.path,
  }));
}

// ── Live status + insights (for "My campaigns" reports) ───────────────────────

export interface AdInsights {
  reach:       number;
  impressions: number;
  clicks:      number;
  spendUsd:    number;
  cpm:         number;
  ctr:         number;
}

// Maps Meta's ad effective_status to our internal campaign status. An ad is only
// "active" once Meta has actually approved AND started delivering it.
export function mapEffectiveStatus(s: string): string {
  switch (s) {
    case "ACTIVE":               return "active";
    case "PENDING_REVIEW":
    case "PREAPPROVED":
    case "IN_PROCESS":
    case "PENDING_BILLING_INFO": return "in_review";
    case "DISAPPROVED":          return "rejected";
    case "WITH_ISSUES":          return "issues";
    case "PAUSED":
    case "ADSET_PAUSED":
    case "CAMPAIGN_PAUSED":      return "paused";
    case "ARCHIVED":
    case "DELETED":
    case "COMPLETED":            return "completed";
    default:                     return "in_review";
  }
}

// Pauses or resumes a whole campaign (cascades to its ad sets + ads). Uses SYS_TOKEN.
export async function setCampaignStatus(externalCampaignId: string, status: "PAUSED" | "ACTIVE"): Promise<void> {
  await graph(`${externalCampaignId}`, "POST", { status });
}

// Reads an ad's live effective_status. Uses SYS_TOKEN.
export async function getAdEffectiveStatus(adId: string): Promise<string | null> {
  try {
    const d = await graph<{ effective_status?: string }>(`${adId}?fields=effective_status`);
    return d.effective_status ?? null;
  } catch { return null; }
}

// Reads a campaign's aggregate insights (lifetime). Returns zeros if nothing has
// been delivered yet. Uses SYS_TOKEN.
export async function getCampaignInsights(externalCampaignId: string): Promise<AdInsights> {
  const empty: AdInsights = { reach: 0, impressions: 0, clicks: 0, spendUsd: 0, cpm: 0, ctr: 0 };
  try {
    const d = await graph<{ data?: Array<Record<string, string>> }>(
      `${externalCampaignId}/insights?fields=reach,impressions,clicks,spend,cpm,ctr&date_preset=maximum`
    );
    const r = d.data?.[0];
    if (!r) return empty;
    const n = (v?: string) => Math.round(Number(v || 0) * 100) / 100;
    return {
      reach: Number(r.reach || 0), impressions: Number(r.impressions || 0), clicks: Number(r.clicks || 0),
      spendUsd: n(r.spend), cpm: n(r.cpm), ctr: n(r.ctr),
    };
  } catch { return empty; }
}

// ── Post ID extraction ────────────────────────────────────────────────────────

export function extractPostId(postUrl: string): string | null {
  const decoded = decodeURIComponent(postUrl);

  // /posts/123456
  const postsMatch = decoded.match(/\/posts\/(\d+)/);
  if (postsMatch) return postsMatch[1];

  // /videos/123456
  const videoMatch = decoded.match(/\/videos\/(\d+)/);
  if (videoMatch) return videoMatch[1];

  // story_fbid=123456
  const storyMatch = decoded.match(/story_fbid=(\d+)/);
  if (storyMatch) return storyMatch[1];

  // fbid=123456 (photo/video)
  const fbidMatch = decoded.match(/fbid=(\d+)/);
  if (fbidMatch) return fbidMatch[1];

  // /photos/.../123456 or /photos/123456
  const photoMatch = decoded.match(/\/photos\/(?:.*\/)?(\d+)/);
  if (photoMatch) return photoMatch[1];

  return null;
}

// ── Campaign Creation ────────────────────────────────────────────────────────

// Facebook ad objectives (ODAX). Each maps to a campaign objective + ad-set
// optimization goal + delivery destination. `engagement` is the safe default and
// preserves the original post-boost behaviour; the others unlock the same goals
// the Facebook "Boost post" flow offers.
export type AdObjective =
  | "engagement" | "messages" | "traffic" | "calls" | "video_views" | "awareness" | "page_likes";

export const OBJECTIVE_CONFIG: Record<AdObjective, {
  campaignObjective: string;
  optimizationGoal:  string;
  destinationType?:  string;
  needsPromotedPage?: boolean;
  pageLikes?:        boolean; // promotes the Page itself, not a post
}> = {
  engagement:  { campaignObjective: "OUTCOME_ENGAGEMENT", optimizationGoal: "POST_ENGAGEMENT", destinationType: "ON_POST" },
  messages:    { campaignObjective: "OUTCOME_ENGAGEMENT", optimizationGoal: "CONVERSATIONS",  destinationType: "MESSENGER",  needsPromotedPage: true },
  calls:       { campaignObjective: "OUTCOME_ENGAGEMENT", optimizationGoal: "QUALITY_CALL",   destinationType: "PHONE_CALL", needsPromotedPage: true },
  traffic:     { campaignObjective: "OUTCOME_TRAFFIC",    optimizationGoal: "LINK_CLICKS" },
  video_views: { campaignObjective: "OUTCOME_ENGAGEMENT", optimizationGoal: "THRUPLAY",       destinationType: "ON_POST" },
  awareness:   { campaignObjective: "OUTCOME_AWARENESS",  optimizationGoal: "REACH" },
  page_likes:  { campaignObjective: "OUTCOME_ENGAGEMENT", optimizationGoal: "PAGE_LIKES",     needsPromotedPage: true, pageLikes: true },
};

// Manual placements → Meta publisher_platforms values.
export type Placement = "facebook" | "instagram" | "messenger" | "audience_network";

interface BoostParams {
  pageId:       string;
  postId:       string;
  pageToken:    string;
  budgetUsd?:   number; // preferred — the campaign stores the USD ad budget
  budgetLyd?:   number; // legacy fallback (older campaigns) — converted via LYD_TO_USD
  durationDays: number;
  campaignName: string;
  targeting?:   Record<string, unknown>;
  objective?:        AdObjective;   // default "engagement"
  placements?:       Placement[];   // omit/empty ⇒ Advantage+ automatic placements
  advantageAudience?: boolean;      // Advantage+ audience (targeting expansion) on/off
  specialAdCategory?: string;       // "HOUSING" | "EMPLOYMENT" | "CREDIT" | "ISSUES_ELECTIONS_POLITICS"
  targetingB?:       Record<string, unknown>; // A/B split test — second audience
  adText?:           string;        // page_likes: the promo caption on the Page ad
  pagePicture?:      string;        // page_likes: image URL for the Page ad creative
  continuous?:       boolean;       // open-ended: daily budget, no end time (wallet debited daily)
}

interface BoostResult {
  campaignId: string;
  adsetId:    string;
  adId:       string;
  variantB?:  { adsetId: string; adId: string };
}

export async function boostPost(params: BoostParams): Promise<BoostResult> {
  const budgetUsd = params.budgetUsd ?? (params.budgetLyd ?? 0) / LYD_TO_USD;
  // Meta expects budgets in cents. Continuous campaigns carry a DAILY budget and
  // no end time (they run until paused, wallet debited daily); fixed campaigns
  // carry a lifetime budget spread over the chosen days.
  const budgetCents = Math.round(budgetUsd * 100);
  const startTime = Math.floor(Date.now() / 1000) + 60; // 1 min from now
  const endTime   = params.continuous ? undefined : startTime + params.durationDays * 86400;

  const obj = OBJECTIVE_CONFIG[params.objective ?? "engagement"] ?? OBJECTIVE_CONFIG.engagement;

  // 1) Campaign
  const campaign = await graph<{ id: string }>(
    `${AD_ACCOUNT}/campaigns`,
    "POST",
    {
      name:                  params.campaignName,
      // ODAX objective — driven by the chosen goal (Meta deprecated the legacy
      // POST_ENGAGEMENT campaign objective; goals now live under OUTCOME_* with
      // the ad set carrying the matching optimization_goal).
      objective:             obj.campaignObjective,
      status:                "ACTIVE",
      special_ad_categories: params.specialAdCategory ? [params.specialAdCategory] : [],
      // Budget lives on the ad set (not the campaign). Meta now *requires* this
      // flag to be explicit when campaign budget optimization is off — omitting
      // it fails campaign creation with "Must specify True or False in
      // is_adset_budget_sharing_enabled field".
      is_adset_budget_sharing_enabled: false,
    }
  );

  // 2) AdSet(s)
  const t = (params.targeting ?? {}) as Record<string, unknown>;

  // Turn a raw targeting object into a Meta-ready one: age defaults, geo
  // normalization (Meta rejects a country AND a city/pin inside it — target the
  // specifics alone, otherwise the whole of Libya), manual placements, and the
  // Advantage+ audience flag. Applied to each A/B variant identically.
  function finalizeTargeting(raw: Record<string, unknown>): Record<string, unknown> {
    const g = (raw.geo_locations ?? {}) as Record<string, unknown>;
    const gCities  = Array.isArray(g.cities)  && g.cities.length  > 0;
    const gRegions = Array.isArray(g.regions) && g.regions.length > 0;
    const gCustom  = Array.isArray(g.custom_locations) && g.custom_locations.length > 0;
    const gLoc = gCities || gRegions || gCustom
      ? (() => { const { countries: _drop, ...rest } = g; void _drop; return rest; })()
      : { countries: ["LY"], ...g };
    const out: Record<string, unknown> = { age_min: 18, age_max: 65, ...raw, geo_locations: gLoc };
    if (Array.isArray(params.placements) && params.placements.length > 0) out.publisher_platforms = params.placements;
    out.targeting_automation = { advantage_audience: params.advantageAudience ? 1 : 0 };
    return out;
  }

  // 3) Creative — a Page-like ad promotes the Page itself (CTA "Like Page");
  // every other objective references the existing page post.
  const creativeBody = obj.pageLikes
    ? {
        name: "PageLikeCreative",
        object_story_spec: {
          page_id: params.pageId,
          link_data: {
            message: params.adText || "",
            link: `https://www.facebook.com/${params.pageId}`,
            ...(params.pagePicture ? { picture: params.pagePicture } : {}),
            call_to_action: { type: "LIKE_PAGE", value: { page: params.pageId } },
          },
        },
      }
    : { name: "Creative", object_story_id: `${params.pageId}_${params.postId}` };
  const creative = await graph<{ id: string }>(`${AD_ACCOUNT}/adcreatives`, "POST", creativeBody);

  async function makeAdSet(rawTargeting: Record<string, unknown>, budget: number, label: string): Promise<string> {
    const body: Record<string, unknown> = {
      name:              `AdSet-${params.pageId}-${label}`,
      campaign_id:       campaign.id,
      start_time:        startTime,
      billing_event:     "IMPRESSIONS",
      optimization_goal: obj.optimizationGoal,
      bid_strategy:      "LOWEST_COST_WITHOUT_CAP",
      targeting:         finalizeTargeting(rawTargeting),
      status:            "ACTIVE",
      pacing_type:       ["standard"],
    };
    if (params.continuous) {
      body.daily_budget = budget;           // runs until paused
    } else {
      body.lifetime_budget = budget;
      body.end_time        = endTime;
    }
    if (obj.destinationType)   body.destination_type = obj.destinationType;
    if (obj.needsPromotedPage) body.promoted_object   = { page_id: params.pageId };
    const as = await graph<{ id: string }>(`${AD_ACCOUNT}/adsets`, "POST", body);
    return as.id;
  }

  async function makeAd(adsetId: string, label: string): Promise<string> {
    const a = await graph<{ id: string }>(`${AD_ACCOUNT}/ads`, "POST", {
      name: `Ad-${label}`, adset_id: adsetId, creative: { creative_id: creative.id }, status: "ACTIVE",
    });
    return a.id;
  }

  // A/B split test — two ad sets (audience A vs B) under one campaign, budget
  // split evenly. Meta delivers to whichever audience performs better.
  const hasB = params.targetingB && Object.keys(params.targetingB).length > 0;
  if (hasB) {
    const half = Math.round(budgetCents / 2);
    const adsetA = await makeAdSet(t, half, "A");
    const adsetB = await makeAdSet(params.targetingB as Record<string, unknown>, budgetCents - half, "B");
    const adA = await makeAd(adsetA, "A");
    const adB = await makeAd(adsetB, "B");
    return { campaignId: campaign.id, adsetId: adsetA, adId: adA, variantB: { adsetId: adsetB, adId: adB } };
  }

  const adsetId = await makeAdSet(t, budgetCents, "A");
  const adId    = await makeAd(adsetId, "A");
  return { campaignId: campaign.id, adsetId, adId };
}
