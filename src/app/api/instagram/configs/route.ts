import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { getLivePageToken } from "@/services/messengerBot";
import { getInstagramMedia, subscribeInstagramWebhook } from "@/services/instagram";

async function getUser() {
  const store = await cookies();
  const anon = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { cookies: { getAll: () => store.getAll(), setAll: () => {} } },
  );
  const { data: { user } } = await anon.auth.getUser();
  return user;
}

/**
 * The shape the select above returns. Declared by hand because the generated
 * Supabase types predate sql/46 — without it the ig_* columns come back as
 * `GenericStringError` and every read of them is a type error.
 */
interface IgConfigRow {
  id: string;
  page_id: string;
  page_name: string | null;
  page_picture: string | null;
  ig_username: string | null;
  ig_linked_page_id: string | null;
  enabled: boolean;
  reply_public: boolean;
  reply_private: boolean;
  ai_enabled: boolean;
  ai_persona: string | null;
  default_public_reply: string | null;
  default_private_reply: string | null;
  price_mode: string | null;
  price_keywords: string[] | null;
  webhook_subscribed: boolean | null;
  created_at: string | null;
}

const FIELDS =
  "id,page_id,page_name,page_picture,ig_username,ig_linked_page_id,enabled,reply_public," +
  "reply_private,ai_enabled,ai_persona,default_public_reply,default_private_reply," +
  "price_mode,price_keywords,webhook_subscribed,created_at";

/**
 * GET — the caller's Instagram accounts and their settings, plus (optionally) the
 * account's recent posts so the settings screen can show what the bot will answer
 * under, rather than an abstract list of toggles.
 *
 * `?media=1` adds the posts. It costs a Graph call per account, so it is opt-in.
 */
export async function GET(req: NextRequest) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "غير مسجل" }, { status: 401 });

  const { data } = await supabaseAdmin
    .from("bot_configs")
    .select(FIELDS)
    .eq("user_id", user.id)
    .eq("platform", "instagram")
    .order("created_at", { ascending: true });

  const accounts = (data || []) as unknown as IgConfigRow[];
  if (req.nextUrl.searchParams.get("media") !== "1" || !accounts.length) {
    return NextResponse.json({ accounts });
  }

  const withMedia = await Promise.all(accounts.map(async (a) => {
    const pageId = a.ig_linked_page_id;
    if (!pageId) return { ...a, media: [] };
    const token = await getLivePageToken(pageId);
    if (!token) return { ...a, media: [] };
    // A dead token or a revoked permission must leave the settings usable, so the
    // media list degrades to empty rather than failing the whole response.
    const media = await getInstagramMedia(a.page_id, token, 12).catch(() => []);
    return { ...a, media };
  }));

  return NextResponse.json({ accounts: withMedia });
}

/** Settings the customer may change. Anything else is ignored rather than trusted. */
const EDITABLE = new Set([
  "enabled", "reply_public", "reply_private", "ai_enabled", "ai_persona",
  "default_public_reply", "default_private_reply", "price_mode", "price_keywords",
]);
const PRICE_MODES = new Set(["words", "ai", "manual"]);

/** PATCH — update one account's settings. Ownership is enforced by the query. */
export async function PATCH(req: NextRequest) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "غير مسجل" }, { status: 401 });

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "طلب غير صالح" }, { status: 400 }); }

  const pageId = String(body.page_id || "");
  if (!pageId) return NextResponse.json({ error: "الحساب غير محدد" }, { status: 400 });

  const patch: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(body)) {
    if (!EDITABLE.has(k)) continue;
    if (k === "price_mode" && !PRICE_MODES.has(String(v))) continue;
    if (k === "price_keywords") {
      // Kept as a clean text[]: blanks and duplicates here become keywords that
      // match everything or nothing, and the merchant cannot see why.
      const list = Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean) : [];
      patch[k] = [...new Set(list)].slice(0, 60);
      continue;
    }
    patch[k] = v;
  }
  if (!Object.keys(patch).length) return NextResponse.json({ error: "لا جديد" }, { status: 400 });
  patch.updated_at = new Date().toISOString();

  const { data: updated, error } = await supabaseAdmin
    .from("bot_configs")
    .update(patch)
    .eq("user_id", user.id).eq("page_id", pageId).eq("platform", "instagram")
    .select(FIELDS)
    .maybeSingle();

  if (error || !updated) return NextResponse.json({ error: "تعذّر الحفظ" }, { status: 400 });
  const data = updated as unknown as IgConfigRow;

  // Turning the bot on is worthless while the webhook is unsubscribed: no comment
  // is ever delivered and the customer sees a switch that does nothing. Retry the
  // subscription at exactly the moment it starts to matter.
  if (patch.enabled === true && !data.webhook_subscribed && data.ig_linked_page_id) {
    const token = await getLivePageToken(data.ig_linked_page_id);
    if (token) {
      const ok = await subscribeInstagramWebhook(data.ig_linked_page_id, token)
        .then(() => true).catch(() => false);
      if (ok) {
        await supabaseAdmin.from("bot_configs")
          .update({ webhook_subscribed: true })
          .eq("user_id", user.id).eq("page_id", pageId).eq("platform", "instagram");
        return NextResponse.json({ account: { ...data, webhook_subscribed: true } });
      }
    }
  }

  return NextResponse.json({ account: data });
}

/** DELETE — unlink an account. The settings row goes; the Page token is shared and stays. */
export async function DELETE(req: NextRequest) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "غير مسجل" }, { status: 401 });

  const pageId = req.nextUrl.searchParams.get("page_id");
  if (!pageId) return NextResponse.json({ error: "الحساب غير محدد" }, { status: 400 });

  await supabaseAdmin.from("bot_configs")
    .delete()
    .eq("user_id", user.id).eq("page_id", pageId).eq("platform", "instagram");

  return NextResponse.json({ ok: true });
}
