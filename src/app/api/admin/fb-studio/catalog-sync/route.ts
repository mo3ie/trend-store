import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { getAuthUser, isAdmin } from "@/lib/authUser";

export const runtime = "nodejs";

/**
 * Admin-only: load the STORE's own products (the real catalog on the site) into the
 * AI Employee (Studio) catalog for a page, so the admin can generate Facebook posts
 * straight from live products. A clean re-sync: replaces this page's Studio catalog
 * with the current store products.
 * POST { pageId }
 */
export async function POST(req: NextRequest) {
  const user = await getAuthUser().catch(() => null);
  if (!user || !(await isAdmin(user.id))) return NextResponse.json({ error: "للمشرف فقط" }, { status: 403 });

  const { pageId } = await req.json().catch(() => ({}));
  if (!pageId) return NextResponse.json({ error: "اختر الصفحة أولاً" }, { status: 400 });

  // The store's real catalog.
  const { data: products, error } = await supabaseAdmin
    .from("products")
    .select("id,name,price,description,category,image_url,images,quantity,stock,created_at")
    .order("created_at", { ascending: false })
    .limit(500);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const rows = (products || []).map((p) => {
    const imgs = [p.image_url, ...(Array.isArray(p.images) ? p.images : [])]
      .filter((u) => typeof u === "string" && /^https?:\/\//.test(u));
    const price = Number(p.price);
    const qty = Number(p.quantity ?? p.stock ?? 0);
    return {
      user_id: user.id,
      page_id: String(pageId),
      category: p.category || null,
      name: String(p.name || "").slice(0, 200),
      price_text: Number.isFinite(price) && price > 0 ? `${price.toLocaleString("ar-LY")} د.ل` : null,
      description: p.description ? String(p.description).slice(0, 2000) : null,
      images: [...new Set(imgs)].slice(0, 6),
      active: true,
      available: qty > 0,
    };
  }).filter((r) => r.name.length >= 2);

  // Clean re-sync for this page: the store catalog IS the source of truth here.
  await supabaseAdmin.from("studio_products").delete().eq("user_id", user.id).eq("page_id", String(pageId));
  let inserted = 0;
  if (rows.length) {
    const { data, error: insErr } = await supabaseAdmin.from("studio_products").insert(rows).select("id");
    if (insErr) return NextResponse.json({ error: insErr.message }, { status: 500 });
    inserted = data?.length || 0;
  }
  return NextResponse.json({ success: true, imported: inserted, available: rows.filter((r) => r.available).length });
}
