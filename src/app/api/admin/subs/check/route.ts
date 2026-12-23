import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { getAuthUser, isAdmin } from "@/lib/authUser";
import { notifyAdmins, notifyUser } from "@/lib/notify";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Daily watch over customers' subscriptions. For every active sub with an end date,
 * it reminds the admin (and the customer, if registered) at 3 / 1 / 0 days before,
 * and once overdue, then flips the status to expiring / expired. Fires once per day
 * per order (last_notified_on guard). Auth = CRON_SECRET or a logged-in admin.
 */

const todayUTC = () => { const d = new Date(); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); };
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
function daysUntil(end: string): number {
  const [y, m, d] = end.split("-").map(Number);
  if (!y || !m || !d) return NaN;
  return Math.round((Date.UTC(y, m - 1, d) - todayUTC()) / 86_400_000);
}

async function authed(req: NextRequest): Promise<boolean> {
  const secret = (process.env.CRON_SECRET || "").trim();
  if (secret && (req.headers.get("authorization") || "") === `Bearer ${secret}`) return true;
  const user = await getAuthUser().catch(() => null);
  return !!(user && (await isAdmin(user.id)));
}

async function run() {
  const { data } = await supabaseAdmin.from("sub_orders").select("*").in("status", ["active", "delivered", "expiring"]);
  const today = isoDay(todayUTC());
  const fired: { name: string; customer: string; left: number }[] = [];

  for (const o of data || []) {
    if (!o.end_date) continue;
    const left = daysUntil(o.end_date);
    if (Number.isNaN(left)) continue;
    const due = left < 0 || left === 0 || left === 1 || left === 3;
    const newStatus = left < 0 ? "expired" : (left <= 3 ? "expiring" : "active");
    if (newStatus !== o.status) await supabaseAdmin.from("sub_orders").update({ status: newStatus }).eq("id", o.id);
    if (!due) continue;
    if (o.last_notified_on === today) continue;

    const who = o.customer_name || "زبون";
    const adminTitle = left < 0 ? `🔴 اشتراك منتهٍ: ${o.product_name}` : left === 0 ? `🚨 ينتهي اليوم: ${o.product_name}` : `⏰ اشتراك قارب الانتهاء: ${o.product_name}`;
    const adminBody = left < 0
      ? `اشتراك ${who} (${o.contact}) انتهى منذ ${-left} يوم (${o.end_date}). أوقفه أو جدّده.`
      : left === 0
        ? `اشتراك ${who} (${o.contact}) ينتهي اليوم (${o.end_date}). بلّغه بالتجديد.`
        : `اشتراك ${who} (${o.contact}) ينتهي خلال ${left} يوم (${o.end_date}). جهّز التجديد أو بلّغه.`;
    await notifyAdmins({ type: "warning", title: adminTitle, body: adminBody, link: "/admin/subs", important: left <= 1 }).catch(() => {});

    if (o.customer_user_id && left >= 0) {
      notifyUser(o.customer_user_id, {
        type: "info", important: left <= 1, title: left === 0 ? `اشتراك ${o.product_name} ينتهي اليوم` : `اشتراك ${o.product_name} قارب الانتهاء`,
        body: left === 0 ? `اشتراكك ينتهي اليوم. للتجديد تواصل معنا 💙` : `باقي ${left} يوم على انتهاء اشتراكك. جدّده قبل الانقطاع 💙`,
      }).catch(() => {});
    }
    await supabaseAdmin.from("sub_orders").update({ last_notified_on: today }).eq("id", o.id);
    fired.push({ name: o.product_name, customer: who, left });
  }
  return fired;
}

export async function GET(req: NextRequest) {
  if (!(await authed(req))) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const fired = await run();
  return NextResponse.json({ ok: true, fired, count: fired.length });
}
export async function POST(req: NextRequest) {
  if (!(await authed(req))) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const fired = await run();
  return NextResponse.json({ ok: true, fired, count: fired.length });
}
