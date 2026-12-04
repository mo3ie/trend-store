"use client";

import { useEffect, useState } from "react";
import { Search, X, Package, Phone, Mail, MapPin, Calendar, CreditCard, Eye, ChevronDown, ShoppingCart, Printer, ExternalLink, MessageCircle } from "lucide-react";
import OrderChat from "@/components/OrderChat";
import { supabase } from "@/lib/supabaseClient";

type Product = {
  id: string;
  name: string;
  price: number;
  quantity: number;
  image_url?: string;
  variants?: Record<string, string>;
};

type StoreOrder = {
  id: string;
  created_at: string;
  status: string;
  total?: number;
  address_text?: string;
  notes?: string;
  payment_method?: string;
  payment_status?: string;
  delivery_method?: string;
  pickup_branch?: string | null;
  phone?: string | null;
  unread?: number;
  products?: Product[];
  user_id?: string;
  profiles?: { full_name?: string; phone?: string; email?: string };
  reject_reason?: string | null;
  admin_log?: { at: string; by?: string; status?: string; payment_status?: string; note?: string }[];
};

type SheinOrder = {
  id: string | number;
  created_at?: string;
  name?: string;
  phone?: string;
  cart_link?: string;
  price?: number;
  price_lyd?: number;
  final_total?: number;
  status?: string;
};

const statusColors: Record<string, string> = {
  pending:    "bg-yellow-500/20 text-yellow-400 border-yellow-500/30",
  processing: "bg-blue-500/20 text-blue-400 border-blue-500/30",
  shipped:    "bg-purple-500/20 text-purple-400 border-purple-500/30",
  delivered:  "bg-green-500/20 text-green-400 border-green-500/30",
  cancelled:  "bg-red-500/20 text-red-400 border-red-500/30",
  rejected:   "bg-rose-600/20 text-rose-300 border-rose-500/40",
  paid:       "bg-green-500/20 text-green-400 border-green-500/30",
};

const statusLabels: Record<string, string> = {
  pending: "معلّق", processing: "تجهيز", shipped: "شحن",
  delivered: "تسليم", cancelled: "ملغي",
};
// Store orders can also be refused (SHEIN orders keep their own app's statuses).
const storeStatusLabels: Record<string, string> = { ...statusLabels, rejected: "مرفوض" };

const paymentLabels: Record<string, string> = {
  cash_on_delivery: "دفع عند الاستلام",
  wallet: "محفظة", stripe: "بطاقة",
  edfali: "ادفع لي", mobicash: "موبي كاش",
  moamalat: "معاملات", yousrpay: "يسر باي", yusor: "يسر باي",
  masarafi: "مصرفي باي",
};

// Payment state of a store order — separate from its fulfilment status.
const payLabels: Record<string, string> = {
  paid: "مدفوع", pending: "غير مدفوع", awaiting_verification: "بانتظار التحقق",
  failed: "فشل الدفع", refunded: "مُسترد",
};
const payColors: Record<string, string> = {
  paid: "bg-green-500/20 text-green-400 border-green-500/30",
  pending: "bg-gray-500/20 text-[var(--muted)] border-gray-500/30",
  awaiting_verification: "bg-amber-500/20 text-amber-300 border-amber-500/40",
  failed: "bg-red-500/20 text-red-400 border-red-500/30",
  refunded: "bg-blue-500/20 text-blue-300 border-blue-500/30",
};

const sheinStatuses = ["الكل", "pending", "processing", "shipped", "delivered", "cancelled", "paid"];

const storeStatuses = ["الكل", "pending", "processing", "shipped", "delivered", "cancelled", "rejected"];

function fmtDate(iso?: string) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (isNaN(d.getTime()) || d.getFullYear() < 2020) return "—";
  return d.toLocaleDateString("ar-LY", { day: "2-digit", month: "2-digit", year: "numeric" }) + " " +
    d.toLocaleTimeString("ar-LY", { hour: "2-digit", minute: "2-digit" });
}

function StoreDetailModal({ order, onClose, onStatusChange, onPaymentChange, onChat }: { order: StoreOrder; onClose: () => void; onStatusChange: (id: string, s: string) => void; onPaymentChange: (id: string, p: string) => void; onChat: () => void }) {
  const [status, setStatus] = useState(order.status);
  const [saving, setSaving] = useState(false);
  const [payBusy, setPayBusy] = useState(false);
  const [note, setNote] = useState("");
  const pay = order.payment_status || "pending";

  // Marking "paid" books the sale in the POS (DB trigger), so it asks first.
  async function setPayment(next: string) {
    if (next === "paid" && !confirm("تأكيد أن المبلغ وصل فعلاً؟ سيُسجَّل الطلب مدفوعاً ويُحجز في نقطة البيع.")) return;
    setPayBusy(true);
    const { data: { session } } = await supabase.auth.getSession();
    const r = await fetch("/api/admin/orders", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${session?.access_token}` },
      body: JSON.stringify({ table: "store", id: order.id, payment_status: next, reason: note.trim() || undefined }),
    });
    setPayBusy(false);
    if (r.ok) { onPaymentChange(order.id, next); setNote(""); } else alert("تعذّر تحديث حالة الدفع");
  }

  async function save(next = status) {
    // Refusing/cancelling needs a written reason (sent to the customer too).
    if (["rejected", "cancelled"].includes(next) && !note.trim()) {
      alert(next === "rejected" ? "اكتب سبب الرفض في مربع الملاحظة أولاً" : "اكتب سبب الإلغاء في مربع الملاحظة أولاً");
      return;
    }
    setSaving(true);
    const { data: { session } } = await supabase.auth.getSession();
    const r = await fetch("/api/admin/orders", {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session?.access_token}`,
      },
      body: JSON.stringify({ table: "store", id: order.id, status: next, reason: note.trim() || undefined }),
    });
    setSaving(false);
    if (!r.ok) { const d = await r.json().catch(() => ({})); alert(d.error || "تعذّر تحديث حالة الطلب"); return; }
    setStatus(next);
    onStatusChange(order.id, next);
    setNote("");
  }

  // Quick actions for a pending order: cancel or refuse (the customer is notified with the reason).
  async function quick(next: "cancelled" | "rejected") {
    if (!note.trim()) { alert(next === "rejected" ? "اكتب سبب الرفض في مربع الملاحظة أولاً" : "اكتب سبب الإلغاء في مربع الملاحظة أولاً"); return; }
    const msg = next === "cancelled" ? "إلغاء هذا الطلب؟ سيصل الزبون إشعار بالإلغاء والسبب." : "رفض هذا الطلب؟ سيصل الزبون إشعار بأن طلبه لم يُقبل مع السبب.";
    if (!confirm(msg)) return;
    await save(next);
  }

  return (
    <div
      className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="bg-[var(--surface)] border border-purple-500/30 rounded-3xl w-full max-w-2xl shadow-[0_20px_60px_rgba(0,0,0,0.8)] flex flex-col max-h-[90vh] overflow-hidden">

        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-purple-500/15 shrink-0">
          <div>
            <h2 className="font-bold text-lg">تفاصيل الطلب</h2>
            <p className="text-[var(--muted-2)] text-xs mt-0.5 font-mono">#{order.id.slice(0, 8).toUpperCase()}</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={onChat}
              className="relative flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-purple-500/15 border border-purple-500/30 text-purple-300 hover:bg-purple-500/25 text-sm font-bold transition-all"
            >
              <MessageCircle size={14} /> مراسلة الزبون
              {!!order.unread && <span className="absolute -top-1.5 -start-1.5 min-w-5 h-5 px-1 rounded-full bg-rose-500 text-white text-[11px] font-black flex items-center justify-center">{order.unread}</span>}
            </button>
            <button
              onClick={() => window.print()}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 border border-[var(--border)] text-[var(--muted)] hover:text-[var(--text)] text-sm transition-all"
            >
              <Printer size={14} /> طباعة
            </button>
            <button onClick={onClose} className="text-[var(--muted-2)] hover:text-[var(--text)] transition-colors p-1">
              <X size={20} />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">

          {/* Customer info */}
          <div className="grid grid-cols-2 gap-3">
            <div className="bg-[var(--input)] rounded-2xl p-4 space-y-1">
              <p className="text-[var(--muted-2)] text-xs mb-2">بيانات الزبون</p>
              <p className="font-bold text-[var(--text)]">{order.profiles?.full_name || "—"}</p>
              {(order.phone || order.profiles?.phone) && (
                <a href={`tel:${order.phone || order.profiles?.phone}`} dir="ltr" className="text-[var(--muted)] text-sm flex items-center gap-1.5 hover:text-purple-400"><Phone size={12} />{order.phone || order.profiles?.phone}</a>
              )}
              {order.profiles?.email && (
                <p className="text-[var(--muted)] text-sm flex items-center gap-1.5"><Mail size={12} />{order.profiles.email}</p>
              )}
            </div>
            <div className="bg-[var(--input)] rounded-2xl p-4 space-y-1">
              <p className="text-[var(--muted-2)] text-xs mb-2">تفاصيل الطلب</p>
              <p className="text-[var(--muted)] text-sm flex items-center gap-1.5">
                <Calendar size={12} />{fmtDate(order.created_at)}
              </p>
              <p className={`text-sm font-bold ${order.delivery_method === "pickup" ? "text-amber-300" : "text-sky-300"}`}>
                {order.delivery_method === "pickup" ? `🏪 استلام من المحل${order.pickup_branch ? ` — فرع ${order.pickup_branch}` : ""}` : "🚚 توصيل"}
              </p>
              {order.address_text && (
                <p className="text-[var(--muted)] text-sm flex items-center gap-1.5">
                  <MapPin size={12} /><span className="line-clamp-2">{order.address_text}</span>
                </p>
              )}
              <p className="text-[var(--muted)] text-sm flex items-center gap-1.5">
                <CreditCard size={12} />{paymentLabels[order.payment_method || ""] || order.payment_method || "—"}
              </p>
              <p className="text-sm flex items-center gap-2 mt-1">
                <span className={`px-2.5 py-0.5 rounded-full text-xs font-medium border ${payColors[pay] || payColors.pending}`}>{payLabels[pay] || pay}</span>
              </p>
            </div>
          </div>

          {/* Products */}
          {order.products?.length ? (
            <div>
              <p className="text-[var(--muted-2)] text-xs mb-3">المنتجات ({order.products.length})</p>
              <div className="space-y-2">
                {order.products.map((p, i) => (
                  <div key={i} className="flex items-center gap-3 bg-black/20 border border-[var(--border)] rounded-2xl p-3">
                    {p.image_url ? (
                      <img src={p.image_url} alt={p.name} className="w-14 h-14 rounded-xl object-cover border border-[var(--border)] shrink-0" />
                    ) : (
                      <div className="w-14 h-14 rounded-xl bg-purple-500/10 border border-purple-500/20 flex items-center justify-center shrink-0">
                        <Package size={20} className="text-purple-400/40" />
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <p className="font-medium text-[var(--text)] text-sm leading-tight">{p.name}</p>
                      {p.variants && Object.entries(p.variants).length > 0 && (
                        <div className="flex flex-wrap gap-1.5 mt-1.5">
                          {Object.entries(p.variants).map(([k, v]) => (
                            <span key={k} className="text-[10px] px-2 py-0.5 rounded-full bg-purple-500/15 border border-purple-500/25 text-purple-300">
                              {k}: {v}
                            </span>
                          ))}
                        </div>
                      )}
                      <p className="text-[var(--muted-2)] text-xs mt-1">الكمية: {p.quantity}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-black text-base bg-gradient-to-r from-purple-400 to-blue-400 bg-clip-text text-transparent">
                        {(p.price * p.quantity).toLocaleString()} د
                      </p>
                      <p className="text-[var(--muted-2)] text-xs">{p.price.toLocaleString()} × {p.quantity}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {/* Total */}
          <div className="flex items-center justify-between bg-purple-900/20 border border-purple-500/25 rounded-2xl px-5 py-4">
            <span className="text-[var(--muted)] font-medium">المجموع الكلي</span>
            <span className="text-2xl font-black bg-gradient-to-r from-purple-300 to-blue-300 bg-clip-text text-transparent">
              {order.total?.toLocaleString() || "—"} <span className="text-base">د.ل</span>
            </span>
          </div>

          {/* Notes */}
          {order.notes && (
            <div className="bg-black/20 border border-[var(--border)] rounded-2xl p-4">
              <p className="text-[var(--muted-2)] text-xs mb-1">ملاحظات</p>
              <p className="text-[var(--muted)] text-sm">{order.notes}</p>
            </div>
          )}

          {/* Action note / rejection reason — required on refuse/cancel, sent to the customer */}
          <div className="bg-amber-500/5 border border-amber-500/25 rounded-2xl p-4">
            <p className="text-amber-300 text-xs mb-2 font-bold">ملاحظة الإجراء / سبب الرفض <span className="font-normal text-[var(--muted-2)]">(إلزامية عند الرفض أو الإلغاء — تُرسَل للزبون وتُسجَّل)</span></p>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              maxLength={600}
              placeholder="مثال: نفد المخزون · الزبون طلب الإلغاء · تم التأكيد هاتفياً…"
              className="w-full px-3 py-2 rounded-xl bg-black/20 border border-[var(--border)] text-[var(--text)] text-sm focus:outline-none focus:border-amber-400/60 resize-none"
            />
          </div>

          {/* Payment status */}
          <div className="bg-[var(--input)] rounded-2xl p-4">
            <p className="text-[var(--muted-2)] text-xs mb-2">حالة الدفع</p>
            {pay === "awaiting_verification" && (
              <p className="text-amber-300 text-xs mb-3 leading-relaxed">الزبون رجع من صفحة معاملات كأنه دفع، لكن لم يصل تأكيد موقّع من معاملات. تحقّق من بوابة التاجر ثم أكّد أو ارفض.</p>
            )}
            <div className="flex gap-2 flex-wrap">
              {pay !== "paid" && (
                <button onClick={() => setPayment("paid")} disabled={payBusy} className="px-4 py-2 rounded-xl bg-green-600/80 text-white text-sm font-bold disabled:opacity-40">تأكيد الدفع</button>
              )}
              {pay !== "failed" && pay !== "paid" && (
                <button onClick={() => setPayment("failed")} disabled={payBusy} className="px-4 py-2 rounded-xl bg-red-600/70 text-white text-sm font-bold disabled:opacity-40">لم يُدفع</button>
              )}
              {pay === "paid" && (
                <button onClick={() => setPayment("refunded")} disabled={payBusy} className="px-4 py-2 rounded-xl border border-[var(--border)] text-[var(--text)] text-sm disabled:opacity-40">تسجيل استرداد</button>
              )}
            </div>
          </div>

          {/* Pending: cancel / refuse in one tap */}
          {order.status === "pending" && (
            <div className="bg-[var(--input)] rounded-2xl p-4">
              <p className="text-[var(--muted-2)] text-xs mb-1">طلب معلّق</p>
              <p className="text-[var(--muted)] text-xs mb-3 leading-relaxed">يُلغى تلقائياً بعد 48 ساعة من إنشائه إذا لم يتم عليه أي إجراء ولم يُدفع.</p>
              <div className="flex gap-2 flex-wrap">
                <button onClick={() => quick("cancelled")} disabled={saving} className="px-4 py-2 rounded-xl bg-red-600/75 text-white text-sm font-bold disabled:opacity-40">إلغاء الطلب</button>
                <button onClick={() => quick("rejected")} disabled={saving} className="px-4 py-2 rounded-xl border border-rose-500/50 text-rose-300 text-sm font-bold disabled:opacity-40">رفض الطلب</button>
              </div>
            </div>
          )}

          {/* Status update */}
          <div className="bg-[var(--input)] rounded-2xl p-4">
            <p className="text-[var(--muted-2)] text-xs mb-3">تغيير حالة الطلب</p>
            <div className="flex gap-2">
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="flex-1 px-4 py-2.5 rounded-xl bg-[var(--input)] border border-purple-500/30 text-[var(--text)] text-sm focus:outline-none focus:border-purple-500/60 transition-all"
                style={{ background: "var(--bg)" }}
              >
                {Object.entries(storeStatusLabels).map(([val, lbl]) => (
                  <option key={val} value={val}>{lbl}</option>
                ))}
              </select>
              <button
                onClick={() => save()}
                disabled={saving || status === order.status}
                className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-purple-600 to-blue-500 text-white font-bold text-sm hover:opacity-90 transition-opacity disabled:opacity-40"
              >
                {saving ? "⏳" : "حفظ"}
              </button>
            </div>
          </div>

          {/* Rejection reason (if any) */}
          {order.reject_reason && (
            <div className="bg-rose-500/10 border border-rose-500/30 rounded-2xl p-4">
              <p className="text-rose-300 text-xs mb-1 font-bold">سبب الرفض / الإلغاء</p>
              <p className="text-[var(--text)] text-sm whitespace-pre-wrap">{order.reject_reason}</p>
            </div>
          )}

          {/* Action log — who did what, when, and the note */}
          {!!order.admin_log?.length && (
            <div className="bg-black/20 border border-[var(--border)] rounded-2xl p-4">
              <p className="text-[var(--muted-2)] text-xs mb-2">سجل الإجراءات</p>
              <ul className="space-y-2 text-xs">
                {[...order.admin_log].reverse().map((e, i) => (
                  <li key={i} className="border-s-2 border-purple-500/30 ps-2.5">
                    <div className="text-[var(--muted)]"><span className="text-[var(--muted-2)]">{fmtDate(e.at)}</span> · <b className="text-[var(--text)]">{e.by || "موظف"}</b>
                      {e.status && <> — الحالة: {storeStatusLabels[e.status] || e.status}</>}
                      {e.payment_status && <> — الدفع: {payLabels[e.payment_status] || e.payment_status}</>}
                    </div>
                    {e.note && <div className="text-[var(--text)] mt-0.5">📝 {e.note}</div>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function AdminOrders() {
  const [tab, setTab] = useState<"store" | "shein">("store");

  // Store orders
  const [storeOrders, setStoreOrders] = useState<StoreOrder[]>([]);
  const [storeFiltered, setStoreFiltered] = useState<StoreOrder[]>([]);
  const [storeLoading, setStoreLoading] = useState(true);
  const [storeSearch, setStoreSearch] = useState("");
  const [storeStatus, setStoreStatus] = useState("الكل");
  const [selectedOrder, setSelectedOrder] = useState<StoreOrder | null>(null);
  const [chatOrder, setChatOrder] = useState<StoreOrder | null>(null);

  // Shein orders
  const [sheinOrders, setSheinOrders] = useState<SheinOrder[]>([]);
  const [sheinFiltered, setSheinFiltered] = useState<SheinOrder[]>([]);
  const [sheinLoading, setSheinLoading] = useState(true);
  const [sheinSearch, setSheinSearch] = useState("");
  const [sheinStatus, setSheinStatus] = useState("الكل");
  const [sheinUpdating, setSheinUpdating] = useState<string | null>(null);

  useEffect(() => { fetchStore(); fetchShein(); }, []);

  useEffect(() => {
    let r = storeOrders;
    if (storeStatus !== "الكل") r = r.filter(o => o.status === storeStatus);
    if (storeSearch) r = r.filter(o =>
      o.profiles?.full_name?.toLowerCase().includes(storeSearch.toLowerCase()) ||
      o.profiles?.phone?.includes(storeSearch) ||
      o.phone?.includes(storeSearch) ||
      o.id.toLowerCase().includes(storeSearch.toLowerCase())
    );
    setStoreFiltered(r);
  }, [storeOrders, storeStatus, storeSearch]);

  useEffect(() => {
    let r = sheinOrders;
    if (sheinStatus !== "الكل") r = r.filter(o => o.status === sheinStatus);
    if (sheinSearch) r = r.filter(o =>
      o.name?.toLowerCase().includes(sheinSearch.toLowerCase()) ||
      o.phone?.includes(sheinSearch) ||
      String(o.id).toLowerCase().includes(sheinSearch.toLowerCase())
    );
    setSheinFiltered(r);
  }, [sheinOrders, sheinStatus, sheinSearch]);

  async function fetchStore() {
    setStoreLoading(true);
    // cancel orders untouched for 48 h before listing (never blocks the list)
    const { data: { session } } = await supabase.auth.getSession();
    const auth = { Authorization: `Bearer ${session?.access_token}` };
    try { await fetch("/api/admin/orders", { method: "POST", headers: auth }); } catch { /* ignore */ }
    // all customers' orders come from the server (service role), not the browser client
    let list: StoreOrder[] = [];
    try {
      const r = await fetch("/api/admin/orders", { headers: auth, cache: "no-store" });
      const d = await r.json();
      if (Array.isArray(d)) list = d;
    } catch { /* ignore */ }
    setStoreOrders(list);
    setStoreLoading(false);
    // opened from a "customer replied" notification: /admin/orders?chat=<id>
    try {
      const cid = new URLSearchParams(window.location.search).get("chat");
      const hit = cid && list.find((o) => o.id === cid);
      if (hit) openChat(hit);
    } catch { /* ignore */ }
  }

  function openChat(o: StoreOrder) {
    setChatOrder(o);
    setStoreOrders((prev) => prev.map((x) => (x.id === o.id ? { ...x, unread: 0 } : x)));
    setSelectedOrder((s) => (s && s.id === o.id ? { ...s, unread: 0 } : s));
  }

  async function fetchShein() {
    setSheinLoading(true);
    const { data } = await supabase
      .from("orders")
      .select("*")
      .order("created_at", { ascending: false, nullsFirst: false });
    setSheinOrders(data || []);
    setSheinLoading(false);
  }

  async function handleSheinStatus(id: string | number, newStatus: string) {
    setSheinUpdating(String(id));
    const { data: { session } } = await supabase.auth.getSession();
    await fetch("/api/admin/orders", {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session?.access_token}`,
      },
      body: JSON.stringify({ table: "shein", id, status: newStatus }),
    });
    setSheinOrders(prev => prev.map(o => o.id === id ? { ...o, status: newStatus } : o));
    setSheinUpdating(null);
  }

  function handleStorePaymentChange(id: string, payment_status: string) {
    setStoreOrders(prev => prev.map(o => o.id === id ? { ...o, payment_status } : o));
    if (selectedOrder?.id === id) setSelectedOrder(prev => prev ? { ...prev, payment_status } : null);
  }

  function handleStoreStatusChange(id: string, newStatus: string) {
    setStoreOrders(prev => prev.map(o => o.id === id ? { ...o, status: newStatus } : o));
    if (selectedOrder?.id === id) setSelectedOrder(prev => prev ? { ...prev, status: newStatus } : null);
  }

  const tabBtn = (key: "store" | "shein", label: string, count: number) => (
    <button
      key={key}
      onClick={() => setTab(key)}
      className={`flex items-center gap-2 px-5 py-2.5 rounded-2xl text-sm font-bold transition-all ${
        tab === key
          ? "bg-gradient-to-r from-purple-600 to-blue-500 text-white shadow-[0_0_18px_rgba(168,85,247,0.4)]"
          : "bg-[var(--surface)] border border-purple-500/20 text-[var(--muted)] hover:text-[var(--text)]"
      }`}
    >
      {label}
      <span className={`text-xs px-2 py-0.5 rounded-full ${tab === key ? "bg-white/20" : "bg-white/10"}`}>{count}</span>
    </button>
  );

  return (
    <div className="p-6 space-y-5">

      {/* Page header */}
      <div>
        <h1 className="text-2xl font-bold">الطلبات</h1>
        <p className="text-[var(--muted-2)] text-sm mt-0.5">إدارة جميع الطلبات</p>
      </div>

      {/* Tab switcher */}
      <div className="flex gap-3">
        {tabBtn("store", "المتجر الإلكتروني", storeOrders.length)}
        {tabBtn("shein", "طلبات شي إن", sheinOrders.length)}
      </div>

      {/* ═══ STORE ORDERS ═══ */}
      {tab === "store" && (
        <div className="space-y-4">
          {/* Filters */}
          <div className="flex items-center gap-3 flex-wrap">
            <div className="relative flex-1 min-w-[200px]">
              <Search size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--muted-2)]" />
              <input
                value={storeSearch}
                onChange={(e) => setStoreSearch(e.target.value)}
                placeholder="بحث باسم الزبون أو الهاتف أو رقم الطلب..."
                className="w-full pr-9 pl-4 py-2.5 rounded-xl bg-[var(--surface)] border border-purple-500/20 text-sm text-[var(--text)] placeholder:text-[var(--muted-2)] focus:outline-none focus:border-purple-500/50 transition-all"
              />
            </div>
            <div className="flex gap-2 flex-wrap">
              {storeStatuses.map((s) => (
                <button key={s} onClick={() => setStoreStatus(s)}
                  className={`px-3 py-2 rounded-xl text-xs font-medium transition-all ${
                    storeStatus === s
                      ? "bg-purple-600 text-[var(--text)]"
                      : "bg-[var(--surface)] border border-purple-500/20 text-[var(--muted)] hover:text-[var(--text)]"
                  }`}
                >
                  {s === "الكل" ? s : storeStatusLabels[s] || s}
                  {s === "pending" && storeOrders.some(o => o.status === "pending") && (
                    <span className="ms-1.5 inline-flex min-w-[18px] h-[18px] px-1 items-center justify-center rounded-full bg-amber-500 text-black text-[10px] font-black">{storeOrders.filter(o => o.status === "pending").length}</span>
                  )}
                </button>
              ))}
            </div>
          </div>

          {/* Table */}
          <div className="bg-[var(--surface)] border border-purple-500/20 rounded-2xl overflow-hidden">
            {storeLoading ? (
              <div className="p-10 text-center text-[var(--muted-2)]">جاري التحميل...</div>
            ) : storeFiltered.length === 0 ? (
              <div className="p-10 text-center text-[var(--muted-2)]">لا توجد طلبات</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-[var(--muted-2)] text-xs border-b border-[var(--border)]">
                      <th className="text-right px-5 py-3 font-medium">رقم الطلب</th>
                      <th className="text-right px-5 py-3 font-medium">الزبون</th>
                      <th className="text-right px-5 py-3 font-medium">الهاتف</th>
                      <th className="text-right px-5 py-3 font-medium">المبلغ</th>
                      <th className="text-right px-5 py-3 font-medium">التاريخ</th>
                      <th className="text-right px-5 py-3 font-medium">الحالة</th>
                      <th className="text-right px-5 py-3 font-medium">الدفع</th>
                      <th className="px-5 py-3" />
                    </tr>
                  </thead>
                  <tbody>
                    {storeFiltered.map((order) => (
                      <tr
                        key={order.id}
                        className="border-b border-[var(--border)] hover:bg-purple-500/5 transition-colors cursor-pointer"
                        onClick={() => setSelectedOrder(order)}
                      >
                        <td className="px-5 py-3.5 text-[var(--muted)] font-mono text-xs">#{order.id.slice(0, 8).toUpperCase()}</td>
                        <td className="px-5 py-3.5 text-[var(--text)] font-medium">{order.profiles?.full_name || "—"}</td>
                        <td className="px-5 py-3.5 text-[var(--muted)] text-xs" dir="ltr">{order.phone || order.profiles?.phone || "—"}</td>
                        <td className="px-5 py-3.5 text-purple-400 font-semibold">{order.total ? `${order.total.toLocaleString()} د.ل` : "—"}</td>
                        <td className="px-5 py-3.5 text-[var(--muted)] text-xs">{fmtDate(order.created_at)}</td>
                        <td className="px-5 py-3.5">
                          <span className={`px-2.5 py-1 rounded-full text-xs font-medium border ${statusColors[order.status] || "bg-gray-500/20 text-[var(--muted)] border-gray-500/30"}`}>
                            {storeStatusLabels[order.status] || order.status}
                          </span>
                          {order.delivery_method === "pickup" && (
                            <span className="ms-1.5 px-2 py-1 rounded-full text-[11px] font-bold border bg-amber-500/15 text-amber-300 border-amber-500/30 whitespace-nowrap">🏪 {order.pickup_branch || "استلام"}</span>
                          )}
                          {!!order.unread && (
                            <span className="ms-1.5 px-2 py-1 rounded-full text-[11px] font-black border bg-rose-500/20 text-rose-300 border-rose-500/40 whitespace-nowrap">💬 {order.unread} جديدة</span>
                          )}
                        </td>
                        <td className="px-5 py-3.5">
                          <span className={`px-2.5 py-1 rounded-full text-xs font-medium border ${payColors[order.payment_status || "pending"] || payColors.pending}`}>
                            {payLabels[order.payment_status || "pending"] || order.payment_status}
                          </span>
                        </td>
                        <td className="px-5 py-3.5">
                          <button
                            onClick={(e) => { e.stopPropagation(); setSelectedOrder(order); }}
                            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-purple-500/10 border border-purple-500/20 text-purple-400 hover:bg-purple-500/20 transition-all text-xs"
                          >
                            <Eye size={12} /> عرض
                          </button>
                          <button
                            onClick={(e) => { e.stopPropagation(); openChat(order); }}
                            title="مراسلة الزبون"
                            className="mt-1.5 flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-300 hover:bg-blue-500/20 transition-all text-xs"
                          >
                            <MessageCircle size={12} /> مراسلة
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ═══ SHEIN ORDERS ═══ */}
      {tab === "shein" && (
        <div className="space-y-4">
          {/* Filters */}
          <div className="flex items-center gap-3 flex-wrap">
            <div className="relative flex-1 min-w-[200px]">
              <Search size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--muted-2)]" />
              <input
                value={sheinSearch}
                onChange={(e) => setSheinSearch(e.target.value)}
                placeholder="بحث باسم الزبون أو الهاتف..."
                className="w-full pr-9 pl-4 py-2.5 rounded-xl bg-[var(--surface)] border border-purple-500/20 text-sm text-[var(--text)] placeholder:text-[var(--muted-2)] focus:outline-none focus:border-purple-500/50 transition-all"
              />
            </div>
            <div className="flex gap-2 flex-wrap">
              {sheinStatuses.map((s) => (
                <button key={s} onClick={() => setSheinStatus(s)}
                  className={`px-3 py-2 rounded-xl text-xs font-medium transition-all ${
                    sheinStatus === s
                      ? "bg-purple-600 text-[var(--text)]"
                      : "bg-[var(--surface)] border border-purple-500/20 text-[var(--muted)] hover:text-[var(--text)]"
                  }`}
                >
                  {s === "الكل" ? s : statusLabels[s] || s}
                </button>
              ))}
            </div>
          </div>

          {/* Table */}
          <div className="bg-[var(--surface)] border border-purple-500/20 rounded-2xl overflow-hidden">
            {sheinLoading ? (
              <div className="p-10 text-center text-[var(--muted-2)]">جاري التحميل...</div>
            ) : sheinFiltered.length === 0 ? (
              <div className="p-10 text-center text-[var(--muted-2)]">لا توجد طلبات شي إن</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-[var(--muted-2)] text-xs border-b border-[var(--border)]">
                      <th className="text-right px-5 py-3 font-medium">رقم الطلب</th>
                      <th className="text-right px-5 py-3 font-medium">الاسم</th>
                      <th className="text-right px-5 py-3 font-medium">الهاتف</th>
                      <th className="text-right px-5 py-3 font-medium">السعر ($)</th>
                      <th className="text-right px-5 py-3 font-medium">السعر (د.ل)</th>
                      <th className="text-right px-5 py-3 font-medium">التاريخ</th>
                      <th className="text-right px-5 py-3 font-medium">الحالة</th>
                      <th className="text-right px-5 py-3 font-medium">الرابط</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sheinFiltered.map((order) => (
                      <tr key={String(order.id)} className="border-b border-[var(--border)] hover:bg-white/2 transition-colors">
                        <td className="px-5 py-3.5 text-[var(--muted)] font-mono text-xs">#{String(order.id).slice(0, 8).toUpperCase()}</td>
                        <td className="px-5 py-3.5 text-[var(--text)] font-medium">{order.name || "—"}</td>
                        <td className="px-5 py-3.5 text-[var(--muted)] text-xs">{order.phone || "—"}</td>
                        <td className="px-5 py-3.5 text-blue-400 font-semibold">{order.price ? `$${order.price}` : "—"}</td>
                        <td className="px-5 py-3.5 text-purple-400 font-semibold">{order.final_total ? `${order.final_total} د.ل` : (order.price_lyd ? `${order.price_lyd} د.ل` : "—")}</td>
                        <td className="px-5 py-3.5 text-[var(--muted)] text-xs">{fmtDate(order.created_at)}</td>
                        <td className="px-5 py-3.5">
                          <select
                            value={order.status || "pending"}
                            disabled={sheinUpdating === String(order.id)}
                            onChange={(e) => handleSheinStatus(order.id, e.target.value)}
                            className={`px-2.5 py-1.5 rounded-xl text-xs font-medium border cursor-pointer outline-none transition-all disabled:opacity-50 ${
                              statusColors[order.status || "pending"] || "bg-gray-500/20 text-[var(--muted)] border-gray-500/30"
                            }`}
                            style={{ background: "var(--bg)" }}
                            onClick={(e) => e.stopPropagation()}
                          >
                            {Object.entries(statusLabels).map(([val, label]) => (
                              <option key={val} value={val} style={{ background: "var(--surface)", color: "var(--text)" }}>{label}</option>
                            ))}
                          </select>
                        </td>
                        <td className="px-5 py-3.5">
                          {order.cart_link && (
                            <a
                              href={order.cart_link}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-400 hover:bg-blue-500/20 transition-all text-xs"
                            >
                              <ExternalLink size={11} /> رابط
                            </a>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Detail Modal */}
      {selectedOrder && (
        <StoreDetailModal
          order={selectedOrder}
          onClose={() => setSelectedOrder(null)}
          onStatusChange={handleStoreStatusChange}
          onPaymentChange={handleStorePaymentChange}
          onChat={() => openChat(selectedOrder)}
        />
      )}

      {/* Chat with the customer about one order */}
      {chatOrder && (
        <OrderChat
          orderId={chatOrder.id}
          side="admin"
          title={`مراسلة ${chatOrder.profiles?.full_name || "الزبون"}`}
          onClose={() => setChatOrder(null)}
        />
      )}
    </div>
  );
}
