import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { getAuthUser, isAdmin } from "@/lib/authUser";
import { getSystemPageToken, setupMessengerProfile } from "@/services/meta";

export const runtime = "nodejs";

/**
 * One-time setup of the Messenger "Get Started" button + greeting + persistent menu.
 * Admin-only. Open it once while signed in as the store admin:
 *   GET /api/bot/messenger-setup?pageId=<id>   (pageId optional → first connected page)
 */
export async function GET(req: NextRequest) {
  const user = await getAuthUser().catch(() => null);
  if (!user || !(await isAdmin(user.id))) {
    return NextResponse.json({ error: "للمشرف فقط — سجّل الدخول كمشرف ثم افتح الرابط." }, { status: 403 });
  }

  let pageId = req.nextUrl.searchParams.get("pageId") || "";
  let token: string | null = null;
  try {
    const q = supabaseAdmin.from("connected_pages").select("page_id, page_access_token");
    const { data } = pageId ? await q.eq("page_id", pageId).maybeSingle() : await q.limit(1).maybeSingle();
    if (data) { pageId = String(data.page_id); token = (data.page_access_token as string) || null; }
  } catch { /* fall through */ }
  if (!pageId) return NextResponse.json({ error: "لا توجد صفحة فيسبوك مربوطة." }, { status: 400 });
  if (!token) token = await getSystemPageToken(pageId);
  if (!token) return NextResponse.json({ error: "تعذّر الحصول على رمز الصفحة — أعد ربط الصفحة." }, { status: 400 });

  try {
    await setupMessengerProfile(token);
    return NextResponse.json({ ok: true, pageId, message: "تم إعداد زر «ابدأ» والقائمة والترحيب في مسنجر ✅" });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
