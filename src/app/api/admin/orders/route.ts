import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { NextRequest, NextResponse } from "next/server";
import { notifyUser, NOTICES } from "@/lib/notify";
import { expireStaleOrders } from "@/lib/orderExpiry";
import { unreadCounts } from "@/lib/orderChat";

async function requireAdmin(req: NextRequest, roles: string[] = ["admin"]) {
  const auth = req.headers.get("authorization");
  if (!auth?.startsWith("Bearer ")) return null;
  const { data: { user } } = await supabaseAdmin.auth.getUser(auth.slice(7));
  if (!user) return null;
  const { data: profile } = await supabaseAdmin
    .from("profiles").select("role").eq("id", user.id).single();
  return roles.includes(String(profile?.role)) ? user : null;
}

// Payment states an admin may set on a store order. "awaiting_verification"
// is what a Moamalat return records until someone checks the merchant portal
// (or the signed webhook confirms it); the admin resolves it to paid/failed.
// Setting "paid" fires the POS trigger that books the sale — exactly as an
// electronic payment would.
const PAYMENT_STATES = ["pending", "awaiting_verification", "paid", "failed", "refunded"];
const STORE_STATES = ["pending", "processing", "shipped", "delivered", "cancelled", "rejected"];

// GET — every store order (service role). The browser client can't list them: the
// store_orders admin RLS policy checks a JWT claim Supabase never sets, so an admin's
// browser only ever saw the admin's own orders.
export async function GET(req: NextRequest) {
  const admin = await requireAdmin(req, ["admin", "employee"]);
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { data, error } = await supabaseAdmin
    .from("store_orders")
    .select("*, profiles(full_name, phone, email)")
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(1000);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  // unread customer messages per order (chat badge)
  const unread = await unreadCounts((data || []).map((o) => String(o.id)), "admin").catch(() => ({} as Record<string, number>));
  return NextResponse.json((data || []).map((o) => ({ ...o, unread: unread[String(o.id)] || 0 })));
}

// POST — run the 48 h auto-cancel now (the admin orders screen calls it on open).
export async function POST(req: NextRequest) {
  const admin = await requireAdmin(req, ["admin", "employee"]);
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const cancelled = await expireStaleOrders().catch(() => 0);
  return NextResponse.json({ ok: true, cancelled });
}

// PATCH — update order status and/or payment status (admin only)
// body: { table: "store" | "shein", id: string, status?: string, payment_status?: string }
export async function PATCH(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { table, id, status, payment_status, reason } = await req.json();
  if (!id || (!status && !payment_status)) {
    return NextResponse.json({ error: "id و status أو payment_status مطلوبة" }, { status: 400 });
  }

  const note = typeof reason === "string" ? reason.trim().slice(0, 600) : "";
  const isStore = table !== "shein";
  // The employee MUST write why when refusing/cancelling a store order.
  if (isStore && status && ["rejected", "cancelled"].includes(status) && !note) {
    return NextResponse.json({ error: "اكتب سبب الرفض/الإلغاء في مربع الملاحظة", code: "reason_required" }, { status: 400 });
  }

  const updates: Record<string, unknown> = {};
  if (status && table !== "shein" && !STORE_STATES.includes(status)) {
    return NextResponse.json({ error: "حالة طلب غير صالحة" }, { status: 400 });
  }
  if (status) updates.status = status;
  if (payment_status) {
    if (table === "shein" || !PAYMENT_STATES.includes(payment_status)) {
      return NextResponse.json({ error: "حالة دفع غير صالحة" }, { status: 400 });
    }
    updates.payment_status = payment_status;
  }

  const tableName = table === "shein" ? "orders" : "store_orders";
  const sel = isStore ? "user_id,status,payment_status,admin_log" : "user_id,status,payment_status";
  const { data: before } = await supabaseAdmin.from(tableName).select(sel).eq("id", id).maybeSingle();

  // Record the action + note on store orders (who did what, when, and why).
  if (isStore) {
    const { data: ap } = await supabaseAdmin.from("profiles").select("full_name").eq("id", admin.id).maybeSingle();
    const by = ap?.full_name || admin.email || "موظف";
    const entry: Record<string, unknown> = { at: new Date().toISOString(), by };
    if (status) entry.status = status;
    if (payment_status) entry.payment_status = payment_status;
    if (note) entry.note = note;
    const log = Array.isArray((before as { admin_log?: unknown })?.admin_log) ? (before as { admin_log: unknown[] }).admin_log : [];
    updates.admin_log = [...log, entry].slice(-80);
    if (status === "rejected" || status === "cancelled") updates.reject_reason = note;
  }

  const { error } = await supabaseAdmin.from(tableName).update(updates).eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  // Tell the customer (bell + phone) — only on a real change.
  if (before?.user_id) {
    const kind = table === "shein" ? "shein" : "store";
    if (status && status !== before.status) {
      // On refuse/cancel, tell the customer the reason the employee gave.
      if (isStore && note && (status === "rejected" || status === "cancelled")) {
        await notifyUser(before.user_id, {
          type: "store",
          title: status === "rejected" ? "طلبك لم يُقبل" : "تم إلغاء طلبك",
          body: `السبب: ${note}`,
          link: `/orders`,
        });
      } else { const n = NOTICES.orderStatus(String(id), status, kind); if (n) await notifyUser(before.user_id, n); }
    }
    if (payment_status && payment_status !== before.payment_status) { const n = NOTICES.orderPayment(String(id), payment_status); if (n) await notifyUser(before.user_id, n); }
  }
  return NextResponse.json({ success: true });
}
