import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

export const runtime = "nodejs";

/** Public catalog of digital subscriptions for sale (active only). */
export async function GET() {
  const { data, error } = await supabaseAdmin
    .from("sub_products")
    .select("id, name, slug, tagline, price, currency, duration_days, kind, max_devices, emoji, color, logo_url, delivery_hours, plans")
    .eq("active", true)
    .order("sort", { ascending: true })
    .order("created_at", { ascending: true });
  if (error) return NextResponse.json({ items: [] }, { status: 200 });
  return NextResponse.json({ items: data || [] });
}
