import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { getAuthUser, isAdmin } from "@/lib/authUser";
import { notifyUser } from "@/lib/notify";

export const runtime = "nodejs";

const FIELDS = ["status", "paid_amount", "payment_method", "start_date", "end_date", "duration_days",
  "credentials", "admin_notes", "customer_name", "contact", "contact_type", "product_name", "price",
  "account_email", "account_password", "profile_name", "profile_pin", "wants_renew"] as const;

async function requireAdmin(): Promise<boolean> {
  const user = await getAuthUser().catch(() => null);
  return !!(user && (await isAdmin(user.id)));
}
function clean(body: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of FIELDS) if (k in body) out[k] = body[k] === "" ? null : body[k];
  return out;
}
const addDays = (iso: string, n: number) => {
  const d = new Date(iso + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const todayIso = () => new Date().toISOString().slice(0, 10);

export async function GET(req: NextRequest) {
  if (!(await requireAdmin())) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const status = new URL(req.url).searchParams.get("status");
  let q = supabaseAdmin.from("sub_orders").select("*").order("created_at", { ascending: false });
  if (status) q = q.eq("status", status);
  const { data, error } = await q;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ items: data || [] });
}

// Create an EXTERNAL subscription — a customer who subscribed off-site (e.g. via WhatsApp)
// that we only track for renewal reminders. No wallet, no catalog product required.
export async function POST(req: NextRequest) {
  if (!(await requireAdmin())) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const name = String(body.customer_name || "").trim();
  const service = String(body.product_name || "").trim();
  if (!name) return NextResponse.json({ error: "اسم الزبون مطلوب" }, { status: 400 });
  if (!service) return NextResponse.json({ error: "اسم الاشتراك مطلوب" }, { status: 400 });

  const start = String(body.start_date || "").trim() || todayIso();
  const dur = Number(body.duration_days) || 30;
  const end = String(body.end_date || "").trim() || addDays(start, dur);

  // Dedupe: ignore an identical external add fired again within ~20s (double-click / retry).
  const since = new Date(Date.now() - 20_000).toISOString();
  const { data: dup } = await supabaseAdmin.from("sub_orders").select("id")
    .eq("source", "external").eq("customer_name", name.slice(0, 120)).eq("product_name", service.slice(0, 120))
    .gte("created_at", since).limit(1).maybeSingle();
  if (dup) return NextResponse.json({ item: dup, deduped: true });

  const { data, error } = await supabaseAdmin.from("sub_orders").insert({
    source: "external", status: "active",
    customer_name: name.slice(0, 120), product_name: service.slice(0, 120),
    contact: String(body.contact || "").slice(0, 160) || "—",
    contact_type: body.contact_type === "email" ? "email" : "whatsapp",
    start_date: start, end_date: end, duration_days: dur,
    paid_amount: body.paid_amount === "" || body.paid_amount == null ? null : Number(body.paid_amount),
    payment_method: String(body.payment_method || "").trim() || null,
    credentials: String(body.credentials || "").trim() || null,
    admin_notes: String(body.admin_notes || "").trim() || null,
    account_email: String(body.account_email || "").trim() || null,
    account_password: String(body.account_password || "").trim() || null,
    profile_name: String(body.profile_name || "").trim() || null,
    profile_pin: String(body.profile_pin || "").trim() || null,
  }).select().single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ item: data });
}

export async function PATCH(req: NextRequest) {
  if (!(await requireAdmin())) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const id = String(body.id || "");
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });

  const { data: cur } = await supabaseAdmin.from("sub_orders").select("*").eq("id", id).single();
  if (!cur) return NextResponse.json({ error: "not found" }, { status: 404 });

  // Renew action: restart the period from today for the (new) duration, mark renewed.
  if (body.action === "renew") {
    const start = todayIso();
    const dur = Number(body.duration_days ?? cur.duration_days ?? 30) || 30;
    const { data, error } = await supabaseAdmin.from("sub_orders").update({
      start_date: start, end_date: addDays(start, dur), duration_days: dur,
      status: "active", renewed_at: new Date().toISOString(), wants_renew: false,
      last_notified_on: null, updated_at: new Date().toISOString(),
    }).eq("id", id).select().single();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    if (cur.customer_user_id) notifyUser(cur.customer_user_id, { type: "info", important: true, title: `🔄 تم تجديد اشتراك ${data.product_name}`, body: `اشتراكك مُجدَّد حتى ${data.end_date}. شكراً لك 💙` }).catch(() => {});
    return NextResponse.json({ item: data });
  }

  const row = clean(body);
  row.updated_at = new Date().toISOString();

  const newStatus = (row.status as string) || cur.status;
  const activating = (newStatus === "delivered" || newStatus === "active");
  // When delivering/activating, auto-fill the period if the admin didn't set it.
  if (activating) {
    if (!row.delivered_at && !cur.delivered_at) row.delivered_at = new Date().toISOString();
    const start = (row.start_date as string) || cur.start_date || todayIso();
    if (!row.start_date && !cur.start_date) row.start_date = start;
    const dur = Number((row.duration_days as number) ?? cur.duration_days ?? 30);
    if (!row.end_date && !cur.end_date) row.end_date = addDays(start, dur || 30);
    if (newStatus === "delivered") row.status = "active"; // delivered → active period begins
    row.last_notified_on = null; // fresh period, let reminders fire again
  }

  const { data, error } = await supabaseAdmin.from("sub_orders").update(row).eq("id", id).select().single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Tell the customer (if a registered user) when their subscription goes live.
  if (activating && cur.customer_user_id) {
    notifyUser(cur.customer_user_id, {
      type: "info", important: true, title: `✅ تم تفعيل اشتراك ${data.product_name}`,
      body: `اشتراكك فعّال${data.end_date ? ` حتى ${data.end_date}` : ""}. استمتع! لأي مساعدة تواصل معنا.`,
    }).catch(() => {});
  }
  return NextResponse.json({ item: data });
}

export async function DELETE(req: NextRequest) {
  if (!(await requireAdmin())) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const id = new URL(req.url).searchParams.get("id") || "";
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });
  const { error } = await supabaseAdmin.from("sub_orders").delete().eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
