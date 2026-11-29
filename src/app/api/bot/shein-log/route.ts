import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { getAuthUser, isAdmin } from "@/lib/authUser";

export const runtime = "nodejs";

// Admin-only: who tried reading a SHEIN cart (bot channels) + a small summary.
export async function GET() {
  const u = await getAuthUser().catch(() => null);
  if (!u || !(await isAdmin(u.id))) return NextResponse.json({ error: "للمشرف فقط" }, { status: 403 });

  const { data, error } = await supabaseAdmin.from("shein_quote_log")
    .select("source,psid,name,link,item_count,price_lyd,price_usd,status,message,created_at")
    .order("created_at", { ascending: false }).limit(200);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const rows = data || [];
  const since24 = Date.now() - 864e5;
  const people = new Set(rows.map((r) => r.psid || r.name).filter(Boolean));
  const summary = {
    total: rows.length,
    ok: rows.filter((r) => r.status === "ok").length,
    failed: rows.filter((r) => r.status === "failed").length,
    people: people.size,
    last24: rows.filter((r) => new Date(r.created_at).getTime() >= since24).length,
  };
  return NextResponse.json({ rows, summary });
}
