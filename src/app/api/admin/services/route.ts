import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { getAuthUser, isAdmin } from "@/lib/authUser";

export const runtime = "nodejs";

/*
 * Our own subscriptions & services tracker (hosting, DB, server, domains, WhatsApp…).
 * The owner keeps renewal dates here; /api/admin/services/check reminds before they
 * lapse. Admin-only. The table is service_subscriptions (RLS on; service role only).
 */

const FIELDS = ["name", "category", "provider", "cost", "currency", "cycle", "renews_on", "auto_renew", "notify_days", "critical", "notes", "active"] as const;

async function requireAdmin(): Promise<boolean> {
  const user = await getAuthUser().catch(() => null);
  return !!(user && (await isAdmin(user.id)));
}

function clean(body: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of FIELDS) if (k in body) out[k] = body[k] === "" ? null : body[k];
  return out;
}

export async function GET() {
  if (!(await requireAdmin())) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const { data, error } = await supabaseAdmin
    .from("service_subscriptions")
    .select("*")
    .order("active", { ascending: false })
    .order("critical", { ascending: false })
    .order("renews_on", { ascending: true, nullsFirst: false });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ items: data || [] });
}

export async function POST(req: NextRequest) {
  if (!(await requireAdmin())) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const row = clean(body);
  if (!row.name) return NextResponse.json({ error: "الاسم مطلوب" }, { status: 400 });
  const { data, error } = await supabaseAdmin.from("service_subscriptions").insert(row).select().single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ item: data });
}

export async function PATCH(req: NextRequest) {
  if (!(await requireAdmin())) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const id = String(body.id || "");
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });
  const row = clean(body);
  row.updated_at = new Date().toISOString();
  // Changing the date or re-activating clears the de-dup guard so reminders fire fresh.
  if ("renews_on" in row || "active" in row) { row.last_notified_on = null; row.last_notified_threshold = null; }
  const { data, error } = await supabaseAdmin.from("service_subscriptions").update(row).eq("id", id).select().single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ item: data });
}

export async function DELETE(req: NextRequest) {
  if (!(await requireAdmin())) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const id = new URL(req.url).searchParams.get("id") || "";
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });
  const { error } = await supabaseAdmin.from("service_subscriptions").delete().eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
