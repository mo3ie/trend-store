"use client";

import { useEffect, useState } from "react";
import { cdnImg } from "@/lib/img";
import { useRouter } from "next/navigation";
import {
  ArrowRight, ShoppingCart, User, Package, Clock, CheckCircle, Truck, XCircle,
  ChevronDown, ChevronUp, ShoppingBag, Printer, Phone, MapPin, CreditCard, Plus, MessageCircle,
} from "lucide-react";
import OrderChat from "@/components/OrderChat";
import { useAuth } from "@/hooks/useAuth";
import { useCart } from "@/hooks/useCart";
import { useLang } from "@/hooks/useLang";
import LangToggle from "@/components/LangToggle";

type OrderItem = { id: string; name: string; price: number; quantity: number; image_url?: string; variants?: Record<string, string> };
type Order = {
  id: string; created_at: string; status: string; total?: number; price?: number;
  products?: OrderItem[]; items?: OrderItem[]; address?: string; address_text?: string;
  phone?: string; note?: string; notes?: string; payment_method?: string; unread?: number;
};

const statusConfig: Record<string, { ar: string; en: string; color: string; icon: React.ElementType; step: number }> = {
  pending:    { ar: "قيد الانتظار",  en: "Pending",    color: "text-yellow-400 border-yellow-500/30 bg-yellow-500/10", icon: Clock,       step: 1 },
  processing: { ar: "جاري التجهيز", en: "Processing", color: "text-blue-400 border-blue-500/30 bg-blue-500/10",       icon: Package,     step: 2 },
  shipped:    { ar: "تم الشحن",      en: "Shipped",    color: "text-purple-400 border-purple-500/30 bg-purple-500/10", icon: Truck,       step: 3 },
  delivered:  { ar: "تم التسليم",    en: "Delivered",  color: "text-green-400 border-green-500/30 bg-green-500/10",   icon: CheckCircle, step: 4 },
  cancelled:  { ar: "ملغي",          en: "Cancelled",  color: "text-red-400 border-red-500/30 bg-red-500/10",          icon: XCircle,     step: 0 },
  rejected:   { ar: "مرفوض",         en: "Not accepted", color: "text-rose-300 border-rose-500/40 bg-rose-500/10",      icon: XCircle,     step: 0 },
};

const steps = [
  { key: "pending",    ar: "تأكيد الطلب",  en: "Confirmed",  icon: Clock },
  { key: "processing", ar: "جاري التجهيز", en: "Processing", icon: Package },
  { key: "shipped",    ar: "تم الشحن",     en: "Shipped",    icon: Truck },
  { key: "delivered",  ar: "تم التسليم",   en: "Delivered",  icon: CheckCircle },
];

const paymentLabels: Record<string, { ar: string; en: string }> = {
  cash_on_delivery: { ar: "الدفع عند الاستلام", en: "Cash on delivery" },
  cash: { ar: "الدفع عند الاستلام", en: "Cash on delivery" },
  wallet: { ar: "محفظة ترند", en: "Trend Wallet" }, stripe: { ar: "بطاقة", en: "Card" },
  edfali: { ar: "ادفع لي", en: "Edfali" }, mobicash: { ar: "موبي كاش", en: "MobiCash" },
  moamalat: { ar: "معاملات", en: "Moamalat" }, yousrpay: { ar: "يسر باي", en: "Yusor Pay" },
  yusor: { ar: "يسر باي", en: "Yusor Pay" }, masarafi: { ar: "مصرفي باي", en: "Masarafi Pay" },
};

// Printed receipt stays Arabic (local document).
function PrintReceipt({ order, onClose }: { order: Order; onClose: () => void }) {
  const items = order.products || order.items || [];
  const total = order.total ?? order.price;
  const cfg = statusConfig[order.status] || statusConfig.pending;

  useEffect(() => { const tm = setTimeout(() => window.print(), 200); return () => clearTimeout(tm); }, []);

  return (
    <div className="fixed inset-0 z-[60] bg-white text-black flex items-center justify-center" id="print-receipt">
      <button onClick={onClose} className="print:hidden fixed top-4 left-4 px-4 py-2 rounded-xl bg-gray-200 text-gray-700 text-sm font-medium hover:bg-gray-300 transition-colors">إغلاق</button>
      <div className="w-[320px] p-6 font-sans" dir="rtl">
        <div className="text-center mb-6 border-b pb-4">
          <h1 className="text-2xl font-black tracking-widest">TREND</h1>
          <p className="text-gray-500 text-xs">ترند للإلكترونيات</p>
          <p className="text-gray-400 text-[10px] mt-1">trendstore-ly.com</p>
        </div>
        <div className="space-y-1 text-xs mb-4">
          <div className="flex justify-between"><span className="text-gray-500">رقم الطلب</span><span className="font-mono font-bold">#{order.id.slice(0, 8).toUpperCase()}</span></div>
          <div className="flex justify-between"><span className="text-gray-500">التاريخ</span><span>{new Date(order.created_at).toLocaleDateString("ar-LY", { year: "numeric", month: "long", day: "numeric" })}</span></div>
          <div className="flex justify-between"><span className="text-gray-500">الحالة</span><span className="font-medium">{cfg.ar}</span></div>
          {(order.address || order.address_text) && <div className="flex justify-between"><span className="text-gray-500">التسليم</span><span className="text-right max-w-[180px]">{order.address || order.address_text}</span></div>}
          {order.payment_method && <div className="flex justify-between"><span className="text-gray-500">الدفع</span><span>{paymentLabels[order.payment_method]?.ar || order.payment_method}</span></div>}
        </div>
        <div className="border-t border-b py-3 my-3 space-y-2">
          {items.map((item, i) => (
            <div key={i} className="flex justify-between items-start text-xs gap-2">
              <div className="flex-1">
                <p className="font-medium">{item.name}</p>
                {item.variants && Object.entries(item.variants).length > 0 && <p className="text-gray-500 text-[10px]">{Object.entries(item.variants).map(([k, v]) => `${k}: ${v}`).join(" · ")}</p>}
                <p className="text-gray-500">× {item.quantity}</p>
              </div>
              <p className="font-bold shrink-0">{(item.price * item.quantity).toLocaleString()} د</p>
            </div>
          ))}
        </div>
        <div className="flex justify-between font-black text-base"><span>المجموع</span><span>{total?.toLocaleString() || "—"} د.ل</span></div>
        {(order.note || order.notes) && <div className="mt-3 text-xs text-gray-500"><p className="font-medium text-gray-700 mb-0.5">ملاحظات:</p><p>{order.note || order.notes}</p></div>}
        <div className="text-center mt-5 text-[10px] text-gray-400"><p>شكراً لثقتكم بترند للإلكترونيات</p><p>للاستفسار: trendstore-ly.com</p></div>
      </div>
      <style>{`@media print { body > *:not(#print-receipt) { display: none !important; } #print-receipt { position: fixed; inset: 0; display: flex; align-items: center; justify-content: center; background: white; } }`}</style>
    </div>
  );
}

function OrderCard({ order, onChat }: { order: Order; onChat: () => void }) {
  const { t, rtl } = useLang();
  const [expanded, setExpanded] = useState(false);
  const [printing, setPrinting] = useState(false);
  const cfg = statusConfig[order.status] || statusConfig.pending;
  const StatusIcon = cfg.icon;
  const currentStep = cfg.step;
  const isCancelled = order.status === "cancelled" || order.status === "rejected";
  const total = order.total ?? order.price;
  const items = order.products || order.items || [];

  return (
    <>
      {printing && <PrintReceipt order={order} onClose={() => setPrinting(false)} />}
      <div className={`gp-panel gp-order overflow-hidden ${expanded ? "open" : ""}`}>
        <div className="flex items-center justify-between p-5 cursor-pointer hover:bg-white/[0.02] transition-colors" onClick={() => setExpanded(!expanded)}>
          <div className="flex items-center gap-4">
            <div className="gp-order-ic"><ShoppingBag size={18} /></div>
            <div>
              <p className="text-sm font-bold text-[var(--text)]">{t("طلب", "Order")} #{order.id.slice(0, 8).toUpperCase()}</p>
              <p className="text-[var(--muted-2)] text-xs mt-0.5">{new Date(order.created_at).toLocaleDateString(rtl ? "ar-LY" : "en-GB", { year: "numeric", month: "long", day: "numeric" })}</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            {!!order.unread && (
              <button onClick={(e) => { e.stopPropagation(); onChat(); }}
                className="flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-full font-black bg-rose-500 text-white animate-pulse">
                <MessageCircle size={12} />{order.unread}
              </button>
            )}
            {total != null && <span className="font-black text-base bg-gradient-to-r from-purple-400 to-blue-400 bg-clip-text text-transparent">{total.toLocaleString()} {t("د", "LYD")}</span>}
            <span className={`flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-full border font-medium ${cfg.color}`}><StatusIcon size={12} />{t(cfg.ar, cfg.en)}</span>
            {expanded ? <ChevronUp size={16} className="text-[var(--muted-2)]" /> : <ChevronDown size={16} className="text-[var(--muted-2)]" />}
          </div>
        </div>

        {expanded && (
          <div className="border-t border-[var(--border)] p-5 space-y-5">
            {!isCancelled && (
              <div className="gp-track flex items-center justify-between">
                {steps.map((step, i) => {
                  const Icon = step.icon;
                  const done = currentStep > i + 1;
                  const active = currentStep === i + 1;
                  return (
                    <div key={step.key} className={`gp-track-step flex-1 flex flex-col items-center gap-1.5 relative ${active ? "active" : done ? "done" : ""}`}>
                      {i < steps.length - 1 && <div className={`gp-track-line absolute top-4 end-1/2 w-full ${done ? "on" : ""}`} />}
                      <div className="gp-track-dot relative z-10 w-8 h-8 rounded-full flex items-center justify-center">
                        <Icon size={14} className={active || done ? "text-white" : "text-[var(--muted-2)]"} />
                      </div>
                      <span className={`text-xs text-center ${active ? "text-purple-400 font-medium" : done ? "text-[var(--muted)]" : "text-[var(--muted-2)]"}`}>{t(step.ar, step.en)}</span>
                    </div>
                  );
                })}
              </div>
            )}
            {isCancelled && <div className="flex items-center gap-2 text-red-400 text-sm bg-red-500/10 border border-red-500/20 rounded-xl px-4 py-3"><XCircle size={16} />{order.status === "rejected" ? t("نعتذر، لم نتمكن من قبول هذا الطلب", "Sorry, we could not accept this order") : t("تم إلغاء هذا الطلب", "This order was cancelled")}</div>}

            {items.length > 0 && (
              <div className="space-y-2">
                <p className="text-[var(--muted-2)] text-xs mb-2">{t("المنتجات", "Items")} ({items.length})</p>
                {items.map((item, idx) => (
                  <div key={idx} className="flex items-center gap-3 gp-sub rounded-xl p-3">
                    {item.image_url ? <img src={cdnImg(item.image_url, 120)} loading="lazy" className="w-12 h-12 rounded-lg object-cover border border-[var(--border)] shrink-0" alt={item.name} /> : <div className="w-12 h-12 rounded-lg bg-purple-500/10 border border-purple-500/20 flex items-center justify-center shrink-0"><Package size={16} className="text-purple-400/50" /></div>}
                    <div className="flex-1 min-w-0">
                      <p className="text-sm text-[var(--text)] font-medium leading-tight">{item.name}</p>
                      {item.variants && Object.entries(item.variants).length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-1">{Object.entries(item.variants).map(([k, v]) => <span key={k} className="text-[10px] px-2 py-0.5 rounded-full bg-purple-500/15 border border-purple-500/20 text-purple-300">{k}: {v}</span>)}</div>
                      )}
                      <p className="text-xs text-[var(--muted-2)] mt-0.5">{t("الكمية", "Qty")}: {item.quantity}</p>
                    </div>
                    <span className="text-sm font-bold text-purple-400 shrink-0">{(item.price * item.quantity).toLocaleString()} {t("د", "LYD")}</span>
                  </div>
                ))}
                <div className="flex justify-between items-center pt-2 border-t border-[var(--border)] text-sm">
                  <span className="text-[var(--muted-2)]">{t("المجموع", "Total")}</span>
                  <span className="font-black text-base bg-gradient-to-r from-purple-400 to-blue-400 bg-clip-text text-transparent">{total?.toLocaleString() || "—"} {t("د.ل", "LYD")}</span>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 text-xs">
              {(order.address || order.address_text) && <div className="gp-sub rounded-xl p-3"><p className="text-[var(--muted-2)] mb-1 flex items-center gap-1"><MapPin size={10} /> {t("عنوان التسليم", "Delivery address")}</p><p className="text-[var(--muted)]">{order.address || order.address_text}</p></div>}
              {order.phone && <div className="gp-sub rounded-xl p-3"><p className="text-[var(--muted-2)] mb-1 flex items-center gap-1"><Phone size={10} /> {t("رقم التواصل", "Phone")}</p><p className="text-[var(--muted)]">{order.phone}</p></div>}
              {order.payment_method && <div className="gp-sub rounded-xl p-3"><p className="text-[var(--muted-2)] mb-1 flex items-center gap-1"><CreditCard size={10} /> {t("طريقة الدفع", "Payment")}</p><p className="text-[var(--muted)]">{t(paymentLabels[order.payment_method]?.ar || order.payment_method, paymentLabels[order.payment_method]?.en || order.payment_method)}</p></div>}
              {(order.note || order.notes) && <div className="gp-sub rounded-xl p-3 col-span-2"><p className="text-[var(--muted-2)] mb-1">{t("ملاحظة", "Note")}</p><p className="text-[var(--muted)]">{order.note || order.notes}</p></div>}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button onClick={(e) => { e.stopPropagation(); onChat(); }} className="gp-btn gp-btn-main w-full text-sm relative">
                <MessageCircle size={14} />{t("مراسلة المحل", "Message the store")}
                {!!order.unread && <span className="absolute -top-1.5 -end-1.5 min-w-5 h-5 px-1 rounded-full bg-rose-500 text-white text-[11px] font-black flex items-center justify-center">{order.unread}</span>}
              </button>
              <button onClick={(e) => { e.stopPropagation(); setPrinting(true); }} className="gp-btn gp-btn-ghost w-full text-sm">
                <Printer size={14} />{t("طباعة الوصل", "Print receipt")}
              </button>
            </div>
          </div>
        )}
      </div>
    </>
  );
}

export default function OrdersPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const { count } = useCart();
  const { t, rtl, lang } = useLang();
  const [chatId, setChatId] = useState<string | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeFilter, setActiveFilter] = useState("all");

  useEffect(() => { if (!authLoading && !user) router.push("/login"); }, [user, authLoading, router]);
  useEffect(() => {
    if (!user) return;
    fetch("/api/orders").then((r) => r.json()).then((data) => {
      const list: Order[] = Array.isArray(data) ? data : [];
      setOrders(list); setLoading(false);
      // opened from a "message from the store" notification: /orders?chat=<id>
      try {
        const cid = new URLSearchParams(window.location.search).get("chat");
        if (cid && list.some((o) => o.id === cid)) openChat(cid);
      } catch { /* ignore */ }
    }).catch(() => setLoading(false));
  }, [user]);

  function openChat(id: string) {
    setChatId(id);
    setOrders((prev) => prev.map((o) => (o.id === id ? { ...o, unread: 0 } : o)));
  }

  const filterOpts = [{ key: "all", ar: "الكل", en: "All" }, ...Object.entries(statusConfig).map(([key, c]) => ({ key, ar: c.ar, en: c.en }))];
  const filtered = activeFilter === "all" ? orders : orders.filter((o) => o.status === activeFilter);

  if (authLoading) return <div className="min-h-screen bg-[var(--bg)] flex items-center justify-center"><span className="w-8 h-8 border-2 border-purple-500/30 border-t-purple-500 rounded-full animate-spin" /></div>;

  return (
    <div className="flex flex-col bg-[var(--bg)] text-[var(--text)] min-h-screen" dir={rtl ? "rtl" : "ltr"}>
      <header className="gp-top flex items-center gap-4 px-6 py-3.5 border-b border-purple-500/20 sticky top-0 bg-[var(--glass)] backdrop-blur-md z-40">
        <button onClick={() => router.back()} className="text-[var(--muted)] hover:text-purple-400 transition-colors shrink-0"><ArrowRight size={22} className={rtl ? "" : "rotate-180"} /></button>
        <a href="/" className="text-xl font-black tracking-widest bg-gradient-to-r from-purple-400 to-blue-400 bg-clip-text text-transparent shrink-0">TREND</a>
        <div className="flex-1" />
        <div className="flex items-center gap-3 text-[var(--muted)] shrink-0">
          <LangToggle />
          <a href="/cart" className="relative hover:text-purple-400 transition-colors">
            <ShoppingCart size={20} />
            {count > 0 && <span className="absolute -top-1.5 -end-1.5 w-4 h-4 bg-purple-500 rounded-full text-[10px] font-black text-white flex items-center justify-center">{count > 9 ? "9+" : count}</span>}
          </a>
          {user ? (
            <a href="/account" className="w-8 h-8 rounded-xl bg-gradient-to-br from-purple-500 to-blue-500 flex items-center justify-center text-sm font-black text-white">{(user.user_metadata?.full_name?.[0] || user.email?.[0] || "?").toUpperCase()}</a>
          ) : (
            <a href="/login" className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-purple-500/15 border border-purple-500/30 text-[var(--muted)] text-sm"><User size={16} /> {t("دخول", "Sign in")}</a>
          )}
        </div>
      </header>

      <div className="gp-wrap gp-narrow w-full space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-black">{t("طلباتي", "My Orders")}</h1>
            <p className="text-[var(--muted-2)] text-sm mt-0.5">{loading ? t("جاري التحميل...", "Loading...") : `${orders.length} ${t("طلب", "orders")}`}</p>
          </div>
          <a href="/products" className="gp-btn gp-btn-main text-sm px-4 py-2"><Plus size={15} /> {t("طلب جديد", "New order")}</a>
        </div>

        <div className="flex gap-2 flex-wrap">
          {filterOpts.map((f) => (
            <button key={f.key} onClick={() => setActiveFilter(f.key)}
              className={`gp-pill ${activeFilter === f.key ? "on" : ""}`}>
              {t(f.ar, f.en)}
            </button>
          ))}
        </div>

        {loading ? (
          <div className="space-y-3">{[1, 2, 3].map((i) => <div key={i} className="gp-panel p-5 animate-pulse"><div className="flex items-center gap-4"><div className="w-10 h-10 rounded-xl bg-white/5" /><div className="space-y-2 flex-1"><div className="h-3 bg-white/5 rounded w-1/3" /><div className="h-3 bg-white/5 rounded w-1/4" /></div></div></div>)}</div>
        ) : filtered.length === 0 ? (
          <div className="gp-panel gp-empty flex flex-col items-center justify-center py-20 gap-4 text-[var(--muted-2)]">
            <span className="gp-empty-ic"><ShoppingBag size={40} /></span>
            <p className="text-lg font-medium">{t("لا توجد طلبات", "No orders")}</p>
            <a href="/products" className="gp-btn gp-btn-main px-7"><ShoppingCart size={16} /> {t("تصفح المنتجات", "Browse products")}</a>
          </div>
        ) : (
          <div className="space-y-3">{filtered.map((order) => <OrderCard key={order.id} order={order} onChat={() => openChat(order.id)} />)}</div>
        )}
      </div>
      {chatId && <OrderChat orderId={chatId} side="customer" lang={lang} onClose={() => setChatId(null)} />}
    </div>
  );
}
