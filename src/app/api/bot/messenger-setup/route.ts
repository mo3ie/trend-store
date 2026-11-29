import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { getAuthUser, isAdmin } from "@/lib/authUser";
import { getSystemPageToken, setupMessengerProfile, subscribePageMessaging } from "@/services/meta";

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

  // Default to the Trend store page (not the first connected page, which is another business).
  const pageId = req.nextUrl.searchParams.get("pageId") || process.env.MESSENGER_PAGE_ID || "697101800152172";

  // The page can have more than one stored token row — try them all (one is alive:
  // the pages screen shows this page as "تعمل"). .maybeSingle() returned nothing on
  // duplicates, so only the dead system token was tried before.
  let stored: string[] = [];
  try {
    const { data } = await supabaseAdmin.from("connected_pages").select("page_access_token").eq("page_id", pageId);
    stored = (data || []).map((r) => r.page_access_token as string).filter(Boolean);
  } catch { /* fall through */ }
  const sys = await getSystemPageToken(pageId).catch(() => null);

  const errors: string[] = [];
  const tried = new Set<string>();
  for (const token of [...stored, sys].filter(Boolean) as string[]) {
    if (tried.has(token)) continue; tried.add(token);
    try {
      await setupMessengerProfile(token);
      let subscribed = true;
      try { await subscribePageMessaging(pageId, token); } catch { subscribed = false; }
      return NextResponse.json({
        ok: true, pageId,
        message: "تم إعداد زر «ابدأ» والقائمة والترحيب في مسنجر ✅" +
          (subscribed ? " واشتُرِكت الصفحة باستقبال الرسائل." : " لكن تأكد من تفعيل حقول messages في إعدادات تطبيق فيسبوك."),
      });
    } catch (e) { errors.push((e as Error).message); }
  }
  return NextResponse.json({
    error: "رمز صفحة فيسبوك غير صالح — غالباً تغيّر كلمة مرور فيسبوك فأبطل الرموز. أعد ربط صفحة المتجر من إعدادات البوت/الإعلانات ثم جرّب مجدداً.",
    pageId, detail: errors[0] || null,
  }, { status: 502 });
}
