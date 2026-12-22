import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { getAuthUser, isAdmin } from "@/lib/authUser";
import { getPagePosts } from "@/services/meta";
import { getLivePageToken } from "@/services/messengerBot";

export const runtime = "nodejs";

const DEFAULT_PAGE = process.env.MESSENGER_PAGE_ID || "112519117761960";

async function gate() {
  const user = await getAuthUser().catch(() => null);
  if (!user || !(await isAdmin(user.id))) return false;
  return true;
}

// GET ?pageId= → recent posts of the page, each flagged whether the SHEIN-quote feature is on.
export async function GET(req: NextRequest) {
  if (!(await gate())) return NextResponse.json({ error: "للمشرف فقط" }, { status: 403 });
  const pageId = req.nextUrl.searchParams.get("pageId") || DEFAULT_PAGE;
  const token = await getLivePageToken(pageId);
  if (!token) return NextResponse.json({ error: "تعذّر الوصول لرمز الصفحة — أعد ربط الصفحة." }, { status: 400 });

  let posts: { id: string; message?: string; created_time?: string; full_picture?: string }[] = [];
  try { posts = (await getPagePosts(pageId, token, 20)) as typeof posts; } catch { /* none */ }
  const { data: rows } = await supabaseAdmin.from("shein_quote_posts").select("post_id, enabled").eq("page_id", pageId);
  const enabled = new Map((rows || []).map((r) => [r.post_id as string, r.enabled as boolean]));

  return NextResponse.json({
    pageId,
    posts: posts.map((p) => ({
      id: p.id,
      text: (p.message || "(منشور بدون نص)").slice(0, 120),
      image: p.full_picture || null,
      createdTime: p.created_time || null,
      enabled: enabled.get(p.id) === true,
    })),
    enabledCount: [...enabled.values()].filter(Boolean).length,
  });
}

// POST { postId, pageId, enabled } → turn the feature on/off for one post.
export async function POST(req: NextRequest) {
  if (!(await gate())) return NextResponse.json({ error: "للمشرف فقط" }, { status: 403 });
  const { postId, pageId, enabled } = await req.json().catch(() => ({}));
  if (!postId || !pageId) return NextResponse.json({ error: "postId و pageId مطلوبان" }, { status: 400 });
  const { error } = await supabaseAdmin.from("shein_quote_posts")
    .upsert({ post_id: String(postId), page_id: String(pageId), enabled: enabled !== false }, { onConflict: "post_id" });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, postId, enabled: enabled !== false });
}
