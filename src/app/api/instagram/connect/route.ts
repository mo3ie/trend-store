import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { buildInstagramOAuthUrl, instagramLoginConfigured } from "@/services/instagram";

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
 * GET — the Instagram consent URL.
 *
 * A separate route from the Facebook one (`/api/promo/pages/connect`) with its own
 * redirect URI and its own Login-for-Business configuration, so that granting
 * Instagram never re-prompts, and never risks, the Facebook connection a customer
 * already has.
 */
export async function GET() {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "غير مسجل" }, { status: 401 });

  // Fail loudly here rather than sending the customer to a Meta error page: without
  // the Instagram configuration, Facebook shows "this app isn't available" and the
  // customer reports a broken button instead of a missing setting.
  if (!instagramLoginConfigured() && !process.env.META_APP_ID && !process.env.NEXT_PUBLIC_META_APP_ID) {
    return NextResponse.json({ error: "لم تُضبط إعدادات إنستغرام بعد" }, { status: 503 });
  }

  const base = process.env.NEXT_PUBLIC_BASE_URL || "https://trendstore-ly.com";
  const redirectUri = `${base}/api/instagram/callback`;
  const state = Buffer.from(user.id).toString("base64");

  return NextResponse.json({
    url: buildInstagramOAuthUrl(redirectUri, state),
    configured: instagramLoginConfigured(),
  });
}
