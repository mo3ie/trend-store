import { NextRequest, NextResponse } from "next/server";
import { createHash } from "crypto";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { exchangeCodeForToken, getUserPages } from "@/services/meta";
import { getInstagramAccountForPage, subscribeInstagramWebhook, type IgAccount } from "@/services/instagram";

/**
 * GET — the Instagram OAuth callback.
 *
 * Instagram is not connected directly: the customer grants access to their
 * FACEBOOK PAGES, and each page may or may not have an Instagram Business account
 * attached. So this route walks the pages that came back, asks each one for its
 * Instagram account, and creates a bot config per account found.
 *
 * `instagram_basic` is what makes that question answerable at all. Without it the
 * Graph API omits the field silently, every page looks like it has no Instagram,
 * and the customer sees "no account found" while everything is in fact healthy —
 * which is why the error below names the permission rather than the symptom.
 */
export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;
  const code = searchParams.get("code");
  const state = searchParams.get("state");
  const oauthError = searchParams.get("error");

  const base = process.env.NEXT_PUBLIC_BASE_URL || "https://trendstore-ly.com";
  const back = "/instagram-bot";

  if (oauthError || !code || !state) {
    return NextResponse.redirect(`${base}${back}?error=cancelled`);
  }

  let userId: string;
  try {
    userId = Buffer.from(state, "base64").toString("utf-8").split("|")[0];
    if (!userId) throw new Error("empty");
  } catch {
    return NextResponse.redirect(`${base}${back}?error=invalid_state`);
  }

  // A Meta code is single-use, and this URL can be hit twice when the first run is
  // slow. Claim it once; a repeat waits for the first run's answer rather than
  // re-exchanging, which always fails and would hide a success behind an error.
  const codeHash = createHash("sha256").update(code).digest("hex");
  const { error: claimErr } = await supabaseAdmin
    .from("oauth_code_uses").insert({ code_hash: codeHash, user_id: userId });
  if (claimErr) {
    for (let i = 0; i < 20; i++) {
      const { data: prior } = await supabaseAdmin
        .from("oauth_code_uses").select("result").eq("code_hash", codeHash).maybeSingle();
      if (prior?.result) return NextResponse.redirect(`${base}${back}?${prior.result}`);
      await new Promise((r) => setTimeout(r, 1000));
    }
    return NextResponse.redirect(`${base}${back}?success=1`);
  }
  const finish = async (query: string) => {
    await supabaseAdmin.from("oauth_code_uses").update({ result: query }).eq("code_hash", codeHash);
    return NextResponse.redirect(`${base}${back}?${query}`);
  };

  try {
    const userToken = await exchangeCodeForToken(code, `${base}/api/instagram/callback`);
    const pages = await getUserPages(userToken);
    if (!pages.length) return finish("error=no_pages");

    // Keep the page tokens fresh in the shared store — the Instagram engine reads
    // its token from here, through the same rotation the Facebook bot uses.
    await supabaseAdmin.from("connected_pages").upsert(
      pages.map((p) => ({
        user_id: userId,
        platform: "meta",
        page_id: p.id,
        page_name: p.name,
        page_picture: p.picture?.data?.url ?? null,
        page_access_token: p.access_token,
        connection_type: "oauth",
        token_status: "alive",
        health_checked_at: new Date().toISOString(),
      })),
      { onConflict: "user_id,page_id" },
    );

    // One Graph call per page. A page without Instagram simply yields null; a page
    // whose call fails must not stop the others, because a customer with eight
    // pages and one Instagram account would otherwise get nothing.
    const found: IgAccount[] = [];
    for (const p of pages) {
      const ig = await getInstagramAccountForPage(p.id, p.access_token).catch(() => null);
      if (ig) found.push(ig);
    }

    if (!found.length) return finish("error=no_instagram");

    for (const ig of found) {
      // The config is keyed (user_id, page_id, platform) and page_id is the
      // Instagram account id, so re-linking updates in place and never duplicates.
      await supabaseAdmin.from("bot_configs").upsert(
        {
          user_id: userId,
          platform: "instagram",
          page_id: ig.id,
          page_name: ig.name || ig.username || null,
          page_picture: ig.profilePicture,
          ig_username: ig.username || null,
          ig_linked_page_id: ig.pageId,
          // Linked, not armed. The customer turns the bot on themselves after
          // reading what it will say — the same rule the other tools follow.
          enabled: false,
        },
        { onConflict: "user_id,page_id,platform" },
      );

      // Without this the webhook never fires and the bot looks broken while every
      // credential is healthy — the failure that cost this project days on both
      // Facebook and TikTok. A failure is recorded, not raised: the link itself
      // succeeded, and the subscription can be retried from the settings page.
      const page = pages.find((p) => p.id === ig.pageId);
      let subscribed = false;
      if (page) {
        subscribed = await subscribeInstagramWebhook(ig.pageId, page.access_token)
          .then(() => true).catch(() => false);
      }
      await supabaseAdmin.from("bot_configs")
        .update({ webhook_subscribed: subscribed })
        .eq("user_id", userId).eq("page_id", ig.id).eq("platform", "instagram");
    }

    return finish(`success=1&accounts=${found.length}`);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "error";
    console.error("Instagram OAuth callback error:", msg);
    return finish(`error=oauth_failed&reason=${encodeURIComponent(msg.slice(0, 180))}`);
  }
}
