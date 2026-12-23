import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { getAuthUser } from "@/lib/authUser";
import { notifyAdmins } from "@/lib/notify";

export const runtime = "nodejs";

/**
 * A customer requests a digital subscription (Netflix, Shahid…). We collect their
 * name + contact (WhatsApp or email); the account is delivered manually within the
 * product's delivery window. Admins are notified so they fulfil it.
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const productId = String(body.product_id || "");
  const name = String(body.name || "").trim();
  const contact = String(body.contact || "").trim();
  const contactType = body.contact_type === "email" ? "email" : "whatsapp";
  const payPref = body.pay_pref ? String(body.pay_pref).slice(0, 40) : null;

  if (!productId) return NextResponse.json({ error: "اختر الاشتراك" }, { status: 400 });
  if (!name) return NextResponse.json({ error: "الاسم مطلوب" }, { status: 400 });
  if (!contact) return NextResponse.json({ error: "رقم الواتساب أو البريد مطلوب" }, { status: 400 });
  if (contactType === "email" && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(contact))
    return NextResponse.json({ error: "البريد غير صحيح" }, { status: 400 });

  const { data: prod } = await supabaseAdmin
    .from("sub_products").select("id, name, price, duration_days, active").eq("id", productId).single();
  if (!prod || !prod.active) return NextResponse.json({ error: "هذا الاشتراك غير متاح حالياً" }, { status: 404 });

  const user = await getAuthUser().catch(() => null);

  const { data: order, error } = await supabaseAdmin.from("sub_orders").insert({
    product_id: prod.id,
    product_name: prod.name,
    price: prod.price,
    duration_days: prod.duration_days,
    customer_user_id: user?.id || null,
    customer_name: name.slice(0, 120),
    contact: contact.slice(0, 160),
    contact_type: contactType,
    pay_pref: payPref,
    status: "pending",
  }).select("id").single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  notifyAdmins({
    type: "warning", important: true, link: "/admin/subs",
    title: `🧾 طلب اشتراك جديد: ${prod.name}`,
    body: `${name} — ${contactType === "email" ? "بريد" : "واتساب"}: ${contact}${prod.price != null ? ` • ${prod.price} د.ل` : ""}. جهّز الحساب وسلّمه.`,
  }).catch(() => {});

  return NextResponse.json({ ok: true, id: order.id });
}
