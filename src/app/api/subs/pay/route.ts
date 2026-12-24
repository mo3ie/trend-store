import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { getAuthUser } from "@/lib/authUser";
import { getBalance, debitWallet, creditWallet } from "@/lib/wallet";
import { notifyAdmins } from "@/lib/notify";

export const runtime = "nodejs";

/**
 * Buy a digital subscription with FULL upfront payment from the Trend wallet.
 * The wallet itself is funded by every live gateway (Yusor/Masarafi/MobiCash/Edfali),
 * so this one instant, OTP-free debit covers all of them. The order is created
 * already PAID; the admin then delivers the account within the delivery window.
 */
export async function POST(req: NextRequest) {
  const user = await getAuthUser().catch(() => null);
  if (!user) return NextResponse.json({ error: "سجّل الدخول للدفع", code: "AUTH" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const productId = String(body.product_id || "");
  const name = String(body.name || "").trim();
  const contact = String(body.contact || "").trim();
  const contactType = body.contact_type === "email" ? "email" : "whatsapp";

  if (!productId) return NextResponse.json({ error: "اختر الاشتراك" }, { status: 400 });
  if (!name) return NextResponse.json({ error: "الاسم مطلوب" }, { status: 400 });
  if (!contact) return NextResponse.json({ error: "رقم الواتساب أو البريد مطلوب" }, { status: 400 });
  if (contactType === "email" && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(contact))
    return NextResponse.json({ error: "البريد غير صحيح" }, { status: 400 });

  const { data: prod } = await supabaseAdmin
    .from("sub_products").select("id, name, price, duration_days, active, delivery_hours, plans").eq("id", productId).single();
  if (!prod || !prod.active) return NextResponse.json({ error: "هذا الاشتراك غير متاح حالياً" }, { status: 404 });

  // Price/duration come from the chosen plan when the product has plans; never trust the client's price.
  let price = Number(prod.price);
  let duration = prod.duration_days;
  let planLabel = "";
  const plans = Array.isArray(prod.plans) ? prod.plans : [];
  if (plans.length) {
    const i = Number(body.plan_index);
    const plan = plans[Number.isInteger(i) && i >= 0 && i < plans.length ? i : 0];
    price = Number(plan?.price);
    duration = Number(plan?.days) || prod.duration_days;
    planLabel = String(plan?.label || "");
  }
  if (!(price > 0)) return NextResponse.json({ error: "سعر هذا الاشتراك غير محدّد — تواصل معنا" }, { status: 400 });

  // Pre-check for a friendly shortfall message (the debit itself is the real guard).
  const bal = await getBalance(user.id);
  if (bal < price)
    return NextResponse.json({ error: "رصيد المحفظة لا يكفي", code: "INSUFFICIENT", balance: bal, needed: price, short: Math.max(0, price - bal) }, { status: 402 });

  const newBal = await debitWallet(user.id, price);
  if (newBal === null)
    return NextResponse.json({ error: "رصيد المحفظة لا يكفي", code: "INSUFFICIENT", balance: bal, needed: price, short: Math.max(0, price - bal) }, { status: 402 });

  const { data: order, error } = await supabaseAdmin.from("sub_orders").insert({
    product_id: prod.id, product_name: planLabel ? `${prod.name} • ${planLabel}` : prod.name, price, duration_days: duration,
    customer_user_id: user.id, customer_name: name.slice(0, 120), contact: contact.slice(0, 160),
    contact_type: contactType, status: "paid", paid_amount: price, payment_method: "wallet",
  }).select("id").single();

  if (error) {
    await creditWallet(user.id, price); // refund — nothing was ordered
    return NextResponse.json({ error: "تعذّر إنشاء الطلب — رجّعنا المبلغ لمحفظتك", code: "REFUNDED" }, { status: 500 });
  }

  // The ledger line is advisory — the order is already placed and paid, so a failure here
  // must not fail the request. A Supabase query builder is thenable but not a Promise, so
  // it has no .catch(); await it and discard the returned error instead.
  try {
    await supabaseAdmin.from("wallet_transactions").insert({
      user_id: user.id, amount: price, type: "debit", method: "subscription", status: "completed",
      note: `اشتراك ${prod.name}`,
    });
  } catch { /* ignored on purpose */ }

  notifyAdmins({
    type: "warning", important: true, link: "/admin/subs",
    title: `💳 اشتراك مدفوع: ${prod.name}`,
    body: `${name} — ${contactType === "email" ? "بريد" : "واتساب"}: ${contact} • دُفع ${price} د.ل من المحفظة. جهّز الحساب وسلّمه خلال ${prod.delivery_hours || 24} ساعة.`,
  }).catch(() => {});

  return NextResponse.json({ ok: true, id: order.id, balance: newBal, delivery_hours: prod.delivery_hours || 24 });
}
