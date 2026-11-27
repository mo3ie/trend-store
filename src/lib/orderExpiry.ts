import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { notifyUser, NOTICES } from "@/lib/notify";

/**
 * Store orders left untouched for 48 hours are cancelled automatically.
 *
 * "Untouched" = still status "pending" AND not paid. Excluded on purpose:
 *  - paid orders (money arrived — a person must handle them);
 *  - "awaiting_verification" (the customer may have paid; staff must check the gateway first);
 *  - anything an admin already moved (processing/shipped/…/cancelled/rejected).
 *
 * Runs from the daily cron (/api/cron/expire-orders), when the admin opens the orders
 * screen, and after each new order — so in practice it fires within minutes of the 48 h.
 * The customer gets a notice only for recently expired orders, never for an old backlog.
 */
export const ORDER_EXPIRY_HOURS = 48;
export const EXPIRED_NOTE = "أُلغي تلقائياً: لم يتم أي إجراء خلال 48 ساعة";

export async function expireStaleOrders(): Promise<number> {
  const now = Date.now();
  const cutoff = new Date(now - ORDER_EXPIRY_HOURS * 3600_000).toISOString();
  const { data, error } = await supabaseAdmin
    .from("store_orders")
    .select("id, user_id, created_at, notes, payment_status")
    .eq("status", "pending")
    .is("deleted_at", null)
    .lt("created_at", cutoff)
    .limit(300);
  if (error || !data?.length) return 0;

  let n = 0;
  for (const o of data) {
    const pay = o.payment_status || "pending";
    if (pay !== "pending" && pay !== "failed") continue;
    const notes = o.notes ? `${o.notes}\n— ${EXPIRED_NOTE}` : EXPIRED_NOTE;
    // conditional update: if an admin acted meanwhile, nothing changes
    const { data: upd } = await supabaseAdmin
      .from("store_orders")
      .update({ status: "cancelled", notes })
      .eq("id", o.id)
      .eq("status", "pending")
      .or("payment_status.is.null,payment_status.in.(pending,failed)")
      .select("id");
    if (!upd?.length) continue;
    n++;
    // tell the customer only if it expired within the last ~3 days (not the old backlog)
    if (o.user_id && Date.parse(o.created_at) > now - 5 * 86400_000) {
      await notifyUser(o.user_id, NOTICES.orderExpired(String(o.id))).catch(() => {});
    }
  }
  return n;
}
