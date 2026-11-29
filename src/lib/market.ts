import { createClient } from "@supabase/supabase-js";
import { creditWallet, debitWallet } from "@/lib/wallet";
import { notifyUser, notifyAdmins } from "@/lib/notify";

/**
 * «سوق المستعمل بضمان» — used-device marketplace with the store as escrow.
 *
 * Money flow (all through the atomic wallet):
 *   buy      → buyer's wallet is debited; the money is HELD by the store (order.status = held)
 *   handover → seller marks the device delivered; buyer has `protection_days` to check it
 *   confirm  → buyer confirms (or the window lapses) → seller is credited price − commission
 *   dispute  → frozen until an admin releases to the seller or refunds the buyer
 *   cancel   → seller backs out before handover → full refund to the buyer
 */
export const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);

export const CONDITIONS: Record<string, string> = { like_new: "كالجديد", good: "جيد", fair: "مقبول", parts: "قطع غيار / عطلان" };
export const DELIVERY: Record<string, string> = { store: "التسليم والفحص في المحل", meet: "لقاء مباشر", courier: "توصيل" };
export const ORDER_STATUS: Record<string, string> = {
  held: "مدفوع — المبلغ محجوز عند ترند", handed_over: "تم التسليم — فترة الفحص", completed: "مكتمل — تم تحويل المبلغ للبائع",
  disputed: "في نزاع — الإدارة تراجع", refunded: "مسترجع للمشتري", cancelled: "ملغي",
};

export async function settings() {
  const { data } = await db.from("market_settings").select("*").eq("id", 1).maybeSingle();
  return {
    commission_pct: Number(data?.commission_pct ?? 5), protection_days: Number(data?.protection_days ?? 3), min_price: Number(data?.min_price ?? 20),
    bid_deposit: Number(data?.bid_deposit ?? 100), auction_complete_hours: Number(data?.auction_complete_hours ?? 48),
  };
}

async function userPhone(userId: string): Promise<string | null> {
  const { data } = await db.from("profiles").select("phone").eq("id", userId).maybeSingle();
  return (data?.phone as string) || null;
}

type Order = { id: string; listing_id: string; buyer_id: string; seller_id: string; price: number; seller_payout: number; status: string; timeline: unknown[] };

const step = (o: Order, what: string, by: string) => [...(Array.isArray(o.timeline) ? o.timeline : []), { at: new Date().toISOString(), what, by }];

async function notify(userId: string, title: string, body: string, link: string) {
  await notifyUser(userId, { type: "market", title, body, link });
}

async function txLog(userId: string, amount: number, type: "credit" | "debit", note: string) {
  await db.from("wallet_transactions").insert({ user_id: userId, amount, type, method: "market", status: "completed", note });
}

export async function buy(listingId: string, buyerId: string, delivery: string) {
  if (!DELIVERY[delivery]) throw new Error("طريقة تسليم غير صالحة");
  // 1) reserve the listing atomically (only one buyer can win it)
  const { data: l } = await db.from("market_listings").update({ status: "reserved", updated_at: new Date().toISOString() })
    .eq("id", listingId).eq("status", "active").neq("seller_id", buyerId).select("id,seller_id,price,title").maybeSingle();
  if (!l) throw new Error("الإعلان غير متاح (تم بيعه أو حجزه، أو هو إعلانك)");
  const s = await settings();
  const price = Number(l.price);
  const commission = Math.round(price * s.commission_pct) / 100;
  // 2) take the money into escrow
  const bal = await debitWallet(buyerId, price);
  if (bal === null) {
    await db.from("market_listings").update({ status: "active" }).eq("id", listingId).eq("status", "reserved");
    throw new Error("INSUFFICIENT");
  }
  const [bPhone, sPhone] = await Promise.all([userPhone(buyerId), userPhone(l.seller_id)]);
  const { data: o, error } = await db.from("market_orders").insert({
    listing_id: l.id, buyer_id: buyerId, seller_id: l.seller_id, price, commission, seller_payout: price - commission, delivery,
    buyer_phone: bPhone, seller_phone: sPhone,
    status: "held", timeline: [{ at: new Date().toISOString(), what: "تم الدفع وحجز المبلغ عند ترند", by: "buyer" }],
  }).select("id").single();
  if (error || !o) {
    await creditWallet(buyerId, price); // never keep money without an order
    await db.from("market_listings").update({ status: "active" }).eq("id", listingId);
    throw new Error("تعذّر إنشاء الطلب — رجّعنا المبلغ لمحفظتك");
  }
  await txLog(buyerId, price, "debit", `شراء من سوق المستعمل (محجوز): ${l.title}`);
  await notify(l.seller_id, "🛒 جهازك انباع!", `«${l.title}» — المبلغ محجوز عند ترند. سلّم الجهاز واضغط «تم التسليم».`, `/market/order/${o.id}`);
  return { orderId: o.id, balance: bal };
}

async function release(o: Order, by: string, note: string) {
  const { data: upd } = await db.from("market_orders").update({ status: "completed", timeline: step(o, note, by), updated_at: new Date().toISOString() })
    .eq("id", o.id).in("status", ["held", "handed_over", "disputed"]).select("id");
  if (!upd?.length) throw new Error("حالة الطلب تغيّرت");
  await creditWallet(o.seller_id, Number(o.seller_payout));
  await txLog(o.seller_id, Number(o.seller_payout), "credit", "مبيعات سوق المستعمل (بعد العمولة)");
  await db.from("market_listings").update({ status: "sold" }).eq("id", o.listing_id);
  await notify(o.seller_id, "💰 وصلك مبلغ البيع", `${o.seller_payout} د.ل انضافت لمحفظتك.`, `/market/order/${o.id}`);
}

async function refund(o: Order, by: string, note: string, relist: boolean) {
  const { data: upd } = await db.from("market_orders").update({ status: o.status === "held" && by === "seller" ? "cancelled" : "refunded", timeline: step(o, note, by), updated_at: new Date().toISOString() })
    .eq("id", o.id).in("status", ["held", "handed_over", "disputed"]).select("id");
  if (!upd?.length) throw new Error("حالة الطلب تغيّرت");
  await creditWallet(o.buyer_id, Number(o.price));
  await txLog(o.buyer_id, Number(o.price), "credit", "استرجاع مبلغ من سوق المستعمل");
  await db.from("market_listings").update({ status: relist ? "active" : "removed" }).eq("id", o.listing_id);
  await notify(o.buyer_id, "↩️ رجعلك المبلغ", `${o.price} د.ل رجعت لمحفظتك.`, `/market/order/${o.id}`);
}

export async function getOrder(id: string) {
  const { data } = await db.from("market_orders").select("*").eq("id", id).maybeSingle();
  return data as (Order & Record<string, unknown>) | null;
}

// ── Auctions ───────────────────────────────────────────────────────────────────
const nowISO = () => new Date().toISOString();

/** Take the one-time bid deposit (idempotent per auction+bidder). */
async function takeDeposit(listingId: string, userId: string, amount: number): Promise<boolean> {
  const { data: dep } = await db.from("market_deposits").select("id,status").eq("listing_id", listingId).eq("user_id", userId).maybeSingle();
  if (dep && (dep.status === "held" || dep.status === "applied")) return true; // already has an active deposit
  const bal = await debitWallet(userId, amount);
  if (bal === null) return false;
  if (dep) {
    await db.from("market_deposits").update({ status: "held", amount, updated_at: nowISO() }).eq("id", dep.id);
  } else {
    const { error } = await db.from("market_deposits").insert({ listing_id: listingId, user_id: userId, amount, status: "held" });
    if (error) { await creditWallet(userId, amount); return false; }
  }
  await txLog(userId, amount, "debit", "عربون مزاد — سوق المستعمل");
  return true;
}

/** Refund every HELD deposit on an auction (optionally keep the winner's). */
async function refundDeposits(listingId: string, exceptUserId?: string, title = "") {
  const { data: deps } = await db.from("market_deposits").select("id,user_id,amount").eq("listing_id", listingId).eq("status", "held");
  for (const d of deps || []) {
    if (exceptUserId && d.user_id === exceptUserId) continue;
    const { data: upd } = await db.from("market_deposits").update({ status: "refunded", updated_at: nowISO() }).eq("id", d.id).eq("status", "held").select("id");
    if (upd?.length) {
      await creditWallet(d.user_id as string, Number(d.amount));
      await txLog(d.user_id as string, Number(d.amount), "credit", "استرجاع عربون مزاد (لم تفز)");
      await notify(d.user_id as string, "↩️ رجع عربونك", `${d.amount} د.ل رجعت لمحفظتك${title ? ` (مزاد «${title}»)` : ""}.`, `/market/${listingId}`);
    }
  }
}

export async function placeBid(listingId: string, bidderId: string, amountIn: number) {
  const s = await settings();
  const { data: l } = await db.from("market_listings").select("*").eq("id", listingId).maybeSingle();
  if (!l || l.sale_type !== "auction" || l.status !== "active") throw new Error("المزاد غير متاح");
  if (l.seller_id === bidderId) throw new Error("ما تقدرش تزايد على إعلانك");
  if (l.auction_ends_at && new Date(l.auction_ends_at) < new Date()) { await closeAuction(listingId); throw new Error("انتهى وقت المزاد"); }
  const hasBid = l.current_bid != null;
  const minBid = hasBid ? Number(l.current_bid) + Number(l.bid_increment || 10) : Number(l.start_price || 0);
  const amount = Math.round(Number(amountIn));
  if (!(amount >= minBid)) throw new Error(`أقل مزايدة ${minBid.toLocaleString("ar-LY")} د.ل`);
  // take the deposit once, then try to become the top bid (guarded against races)
  if (!(await takeDeposit(listingId, bidderId, Number(s.bid_deposit)))) throw new Error("INSUFFICIENT_DEPOSIT");
  const upd = await db.from("market_listings")
    .update({ current_bid: amount, current_bidder_id: bidderId, bids_count: Number(l.bids_count || 0) + 1, updated_at: nowISO() })
    .eq("id", listingId).eq("status", "active").or(`current_bid.is.null,current_bid.lt.${amount}`).select("id").maybeSingle();
  if (!upd.data) throw new Error("فيه مزايدة أعلى — جرّب مبلغ أكبر");
  await db.from("market_bids").insert({ listing_id: listingId, bidder_id: bidderId, amount });
  if (l.current_bidder_id && l.current_bidder_id !== bidderId)
    await notify(l.current_bidder_id, "📉 انتغلبت في المزاد", `مزايدة أعلى على «${l.title}». زايد من جديد لو تبيه.`, `/market/${listingId}`);
  await notify(l.seller_id, "📈 مزايدة جديدة", `«${l.title}» وصل ${amount.toLocaleString("ar-LY")} د.ل.`, `/market/${listingId}`);
  if (l.buy_now_price && amount >= Number(l.buy_now_price)) await closeAuction(listingId);
  return { current_bid: amount, deposit: Number(s.bid_deposit) };
}

/** End an auction: pick the winner, refund losers, open the payment window. */
export async function closeAuction(listingId: string) {
  const { data: l } = await db.from("market_listings").update({ status: "ended", auction_closed_at: nowISO() })
    .eq("id", listingId).eq("status", "active").eq("sale_type", "auction").select("*").maybeSingle();
  if (!l) return; // already closed / not an open auction
  const s = await settings();
  if (!l.current_bidder_id) {
    await db.from("market_listings").update({ status: "removed" }).eq("id", listingId);
    await notify(l.seller_id, "⌛ انتهى المزاد بدون مزايدات", `«${l.title}» ما جاتش عليه مزايدات. تقدر تنشره من جديد.`, `/market/me`);
    return;
  }
  if (l.reserve_price && Number(l.current_bid) < Number(l.reserve_price)) {
    await refundDeposits(listingId, undefined, l.title);
    await db.from("market_listings").update({ status: "removed", winner_id: null }).eq("id", listingId);
    await notify(l.seller_id, "⌛ المزاد ما وصلش السعر الأدنى", `«${l.title}»: أعلى مزايدة ${l.current_bid} د.ل < حدّك ${l.reserve_price}. ممكن تنشره من جديد.`, `/market/me`);
    return;
  }
  const deadline = new Date(Date.now() + s.auction_complete_hours * 3600e3).toISOString();
  await db.from("market_listings").update({ winner_id: l.current_bidder_id, complete_deadline: deadline }).eq("id", listingId);
  await refundDeposits(listingId, l.current_bidder_id, l.title);
  await notify(l.current_bidder_id, "🏆 فزت بالمزاد!", `«${l.title}» بـ ${Number(l.current_bid).toLocaleString("ar-LY")} د.ل. أكمل الدفع خلال ${s.auction_complete_hours} ساعة — عربونك ${s.bid_deposit} د.ل يُخصم من السعر (لو ما كمّلتش يُصادَر).`, `/market/${listingId}`);
  await notify(l.seller_id, "🏁 انتهى مزاد جهازك", `أعلى مزايدة ${Number(l.current_bid).toLocaleString("ar-LY")} د.ل — ننتظر المشتري يكمّل الدفع.`, `/market/${listingId}`);
  await notifyAdmins({ type: "market", title: "🏁 مزاد انتهى — بانتظار دفع الفائز", body: `«${l.title}» بـ ${l.current_bid} د.ل`, link: "/admin/market" });
}

/** The auction winner pays the remainder (deposit applies to the price) → opens escrow. */
export async function completeAuction(listingId: string, userId: string, delivery: string) {
  if (!DELIVERY[delivery]) throw new Error("طريقة تسليم غير صالحة");
  const { data: l } = await db.from("market_listings").select("*").eq("id", listingId).maybeSingle();
  if (!l || l.status !== "ended") throw new Error("غير متاح للدفع");
  if (l.winner_id !== userId) throw new Error("هذا المزاد لمستخدم آخر");
  if (l.complete_deadline && new Date(l.complete_deadline) < new Date()) throw new Error("انتهى وقت إكمال الدفع");
  const s = await settings();
  const price = Number(l.current_bid);
  const deposit = Number(s.bid_deposit);
  const remaining = Math.max(0, price - deposit);
  // reserve first so two tabs can't both complete
  const { data: rl } = await db.from("market_listings").update({ status: "reserved", updated_at: nowISO() }).eq("id", listingId).eq("status", "ended").select("id").maybeSingle();
  if (!rl) throw new Error("حالة الإعلان تغيّرت");
  const bal = await debitWallet(userId, remaining);
  if (bal === null) { await db.from("market_listings").update({ status: "ended" }).eq("id", listingId); throw new Error("INSUFFICIENT"); }
  await db.from("market_deposits").update({ status: "applied", updated_at: nowISO() }).eq("listing_id", listingId).eq("user_id", userId).eq("status", "held");
  const commission = Math.round(price * s.commission_pct) / 100;
  const [bPhone, sPhone] = await Promise.all([userPhone(userId), userPhone(l.seller_id)]);
  const { data: o, error } = await db.from("market_orders").insert({
    listing_id: listingId, buyer_id: userId, seller_id: l.seller_id, price, commission, seller_payout: price - commission, delivery,
    deposit_applied: deposit, buyer_phone: bPhone, seller_phone: sPhone,
    status: "held", timeline: [{ at: nowISO(), what: `فاز بالمزاد وأكمل الدفع — العربون ${deposit} د.ل خُصم من السعر`, by: "buyer" }],
  }).select("id").single();
  if (error || !o) {
    await creditWallet(userId, remaining);
    await db.from("market_listings").update({ status: "ended" }).eq("id", listingId);
    await db.from("market_deposits").update({ status: "held" }).eq("listing_id", listingId).eq("user_id", userId).eq("status", "applied");
    throw new Error("تعذّر إنشاء الطلب — رجّعنا المبلغ");
  }
  await txLog(userId, remaining, "debit", `إكمال شراء مزاد (العربون ${deposit} خُصم): ${l.title}`);
  await notify(l.seller_id, "🛒 الفائز دفع!", `«${l.title}» — المبلغ محجوز عند ترند. سلّم الجهاز وأكّد.`, `/market/order/${o.id}`);
  return { orderId: o.id, remaining };
}

/** Winner missed the payment window → forfeit the deposit (store keeps it), free the listing. */
export async function forfeitWinner(listingId: string) {
  const { data: l } = await db.from("market_listings").select("*").eq("id", listingId).eq("status", "ended").maybeSingle();
  if (!l || !l.winner_id || !l.complete_deadline || new Date(l.complete_deadline) > new Date()) return false;
  const { data: upd } = await db.from("market_deposits").update({ status: "forfeited", updated_at: nowISO() }).eq("listing_id", listingId).eq("user_id", l.winner_id).eq("status", "held").select("id");
  await db.from("market_listings").update({ status: "removed", winner_id: null }).eq("id", listingId).eq("status", "ended");
  if (upd?.length) await notify(l.winner_id, "⌛ صُودر العربون", `ما كمّلتش دفع «${l.title}» في الوقت — العربون ما يرجعش.`, `/market/me`);
  await notify(l.seller_id, "⌛ الفائز ما دفعش", `«${l.title}»: الفائز ما كمّلش الدفع، تقدر تنشره من جديد.`, `/market/me`);
  await notifyAdmins({ type: "market", title: "⌛ فائز مزاد ما دفعش — صُودر العربون", body: `«${l.title}»`, link: "/admin/market" });
  return true;
}

/** Protection window elapsed with the buyer not confirming → DON'T auto-release; flag the
 *  order for an admin to verify (with both phones) and notify staff. Run lazily + by cron. */
export async function autoComplete(o: Order & { confirm_deadline?: string | null; needs_admin?: boolean; buyer_phone?: string | null; seller_phone?: string | null }) {
  if (o.status === "handed_over" && !o.needs_admin && o.confirm_deadline && new Date(o.confirm_deadline) < new Date()) {
    const { data: upd } = await db.from("market_orders")
      .update({ needs_admin: true, timeline: step(o, "انتهت فترة الفحص والمشتري ما أكّد الاستلام — بانتظار تأكيد الإدارة", "system") })
      .eq("id", o.id).eq("status", "handed_over").select("id");
    if (upd?.length) {
      await notifyAdmins({ type: "market", important: true, link: "/admin/market",
        title: "⚠️ طلب سوق ينتظر تأكيد الإدارة",
        body: `البائع سلّم والمشتري ما أكّدش بعد المدة. المشتري: ${o.buyer_phone || "—"} · البائع: ${o.seller_phone || "—"}` });
    }
    return true;
  }
  return false;
}

export async function act(orderId: string, userId: string, isAdmin: boolean, action: string, text?: string, extra?: { method?: string; location?: string }) {
  const o = await getOrder(orderId) as (Order & Record<string, unknown>) | null;
  if (!o) throw new Error("الطلب غير موجود");
  const isBuyer = o.buyer_id === userId, isSeller = o.seller_id === userId;
  if (!isBuyer && !isSeller && !isAdmin) throw new Error("غير مصرّح");
  const s = await settings();
  const method = extra?.method && DELIVERY[extra.method] ? extra.method : null;
  const location = (extra?.location || "").toString().trim().slice(0, 160) || null;

  switch (action) {
    case "handover": {
      if (!isSeller && !isAdmin) throw new Error("البائع فقط");
      if (o.status !== "held") throw new Error("لا يمكن الآن");
      if (!method) throw new Error("اختر طريقة البيع (محل/لقاء/توصيل)");
      const deadline = new Date(Date.now() + s.protection_days * 864e5).toISOString();
      await db.from("market_orders").update({
        status: "handed_over", confirm_deadline: deadline, seller_confirmed_at: nowISO(),
        handover_method: method, handover_location: location,
        timeline: step(o, `البائع سلّم الجهاز (${DELIVERY[method]}${location ? ` — ${location}` : ""}) — بدأت فترة الفحص`, isAdmin ? "admin" : "seller"),
      }).eq("id", o.id).eq("status", "held");
      await notify(o.buyer_id, "📦 استلمت الجهاز؟", `افحصه وأكّد الاستلام خلال ${s.protection_days} أيام، أو افتح نزاع لو فيه مشكلة.`, `/market/order/${o.id}`);
      return;
    }
    case "confirm": {
      if (!isBuyer && !isAdmin) throw new Error("المشتري فقط");
      if (!["held", "handed_over"].includes(o.status)) throw new Error("لا يمكن الآن");
      // record the buyer's side of the handover (method + where), then release.
      await db.from("market_orders").update({
        buyer_confirmed_at: nowISO(),
        handover_method: o.handover_method || method, handover_location: o.handover_location || location,
      }).eq("id", o.id);
      return release({ ...o, handover_method: o.handover_method || method } as Order, isAdmin ? "admin" : "buyer", "المشتري أكّد الاستلام — تم تحويل المبلغ للبائع");
    }
    case "dispute":
      if (!isBuyer) throw new Error("المشتري فقط");
      if (!["held", "handed_over"].includes(o.status)) throw new Error("لا يمكن الآن");
      if (!text?.trim()) throw new Error("اكتب سبب النزاع");
      await db.from("market_orders").update({ status: "disputed", needs_admin: true, dispute_reason: text.slice(0, 1000), timeline: step(o, `نزاع: ${text.slice(0, 200)}`, "buyer") }).eq("id", o.id);
      await notify(o.seller_id, "⚠️ المشتري فتح نزاع", "المبلغ مجمّد لين الإدارة تراجع.", `/market/order/${o.id}`);
      await notifyAdmins({ type: "market", important: true, link: "/admin/market",
        title: "⚠️ نزاع جديد في سوق المستعمل",
        body: `${text.slice(0, 120)} · المشتري ${(o.buyer_phone as string) || "—"} / البائع ${(o.seller_phone as string) || "—"}` });
      return;
    case "cancel":
      if (!isSeller) throw new Error("البائع فقط");
      if (o.status !== "held") throw new Error("ما تقدرش تلغي بعد التسليم");
      return refund(o, "seller", "البائع ألغى البيع — رجع المبلغ للمشتري", true);
    case "resolve_release":
      if (!isAdmin) throw new Error("الإدارة فقط");
      return release(o, "admin", `قرار الإدارة: تحويل للبائع${text ? " — " + text : ""}`);
    case "resolve_refund":
      if (!isAdmin) throw new Error("الإدارة فقط");
      return refund(o, "admin", `قرار الإدارة: استرجاع للمشتري${text ? " — " + text : ""}`, false);
    case "message": {
      const body = (text || "").trim().slice(0, 1000);
      if (!body) throw new Error("رسالة فارغة");
      await db.from("market_messages").insert({ order_id: o.id, sender_id: userId, is_admin: isAdmin && !isBuyer && !isSeller, body });
      const to = isBuyer ? o.seller_id : o.buyer_id;
      if (isBuyer || isSeller) await notify(to, "💬 رسالة جديدة في طلب السوق", body.slice(0, 80), `/market/order/${o.id}`);
      return;
    }
    default:
      throw new Error("إجراء غير معروف");
  }
}

export function maskName(full: string | null | undefined) {
  const p = String(full || "").trim().split(/\s+/).filter(Boolean);
  return p.length ? (p.length > 1 ? `${p[0]} ${p[1][0]}.` : p[0]) : "بائع ترند";
}
