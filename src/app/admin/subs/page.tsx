"use client";

import { useEffect, useState } from "react";
import { Loader2, Save, Trash2, Plus, BellRing, PackageCheck, Users } from "lucide-react";

type Order = {
  id: string; product_name: string | null; price: number | null; customer_name: string; contact: string;
  contact_type: string | null; pay_pref: string | null; status: string; paid_amount: number | null;
  payment_method: string | null; start_date: string | null; end_date: string | null; duration_days: number | null;
  credentials: string | null; admin_notes: string | null; created_at: string; customer_user_id: string | null;
};
type Product = {
  id: string; name: string; slug: string | null; tagline: string | null; price: number | null; currency: string | null;
  duration_days: number | null; kind: string | null; max_devices: number | null; emoji: string | null;
  color: string | null; active: boolean | null; sort: number | null; notes: string | null; delivery_hours: number | null;
};

const STATUS: Record<string, { t: string; c: string }> = {
  pending: { t: "قيد الانتظار", c: "bg-amber-500/20 text-amber-300" },
  paid: { t: "مدفوع", c: "bg-blue-500/20 text-blue-300" },
  active: { t: "فعّال", c: "bg-emerald-500/20 text-emerald-300" },
  expiring: { t: "قارب الانتهاء", c: "bg-orange-500/20 text-orange-300" },
  expired: { t: "منتهٍ", c: "bg-red-500/20 text-red-300" },
  stopped: { t: "موقوف", c: "bg-gray-500/20 text-gray-300" },
  cancelled: { t: "ملغى", c: "bg-gray-500/20 text-gray-300" },
};
const daysLeft = (end: string | null): number | null => {
  if (!end) return null;
  const [y, m, d] = end.split("-").map(Number); if (!y) return null;
  const n = new Date(); const today = Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate());
  return Math.round((Date.UTC(y, m - 1, d) - today) / 86_400_000);
};

export default function AdminSubs() {
  const [tab, setTab] = useState<"orders" | "catalog">("orders");
  const [orders, setOrders] = useState<Order[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const [filter, setFilter] = useState("");

  const load = async () => {
    setLoading(true);
    const [o, p] = await Promise.all([fetch("/api/admin/subs/orders").then((r) => r.json()), fetch("/api/admin/subs/products").then((r) => r.json())]);
    setOrders(Array.isArray(o.items) ? o.items : []);
    setProducts(Array.isArray(p.items) ? p.items : []);
    setLoading(false);
  };
  useEffect(() => { load(); }, []);
  const flash = (m: string) => { setMsg(m); setTimeout(() => setMsg(""), 2500); };

  const editO = (id: string, patch: Partial<Order>) => setOrders((xs) => xs.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  const saveO = async (o: Order) => {
    setSavingId(o.id);
    const r = await fetch("/api/admin/subs/orders", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(o) });
    setSavingId(null);
    if (r.ok) { flash("تم الحفظ ✅"); load(); } else flash("فشل الحفظ");
  };
  const delO = async (id: string) => { if (!confirm("حذف هذا الطلب؟")) return; await fetch(`/api/admin/subs/orders?id=${id}`, { method: "DELETE" }); load(); };

  const editP = (id: string, patch: Partial<Product>) => setProducts((xs) => xs.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  const saveP = async (p: Product) => {
    setSavingId(p.id);
    const r = await fetch("/api/admin/subs/products", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(p) });
    setSavingId(null);
    if (r.ok) { flash("تم الحفظ ✅"); load(); } else flash("فشل الحفظ");
  };
  const addP = async () => { await fetch("/api/admin/subs/products", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "اشتراك جديد", active: false }) }); load(); };
  const delP = async (id: string) => { if (!confirm("حذف هذا المنتج من الكتالوج؟")) return; await fetch(`/api/admin/subs/products?id=${id}`, { method: "DELETE" }); load(); };

  const runCheck = async () => { const r = await fetch("/api/admin/subs/check", { method: "POST" }); const d = await r.json().catch(() => ({})); flash(r.ok ? (d.count ? `أُرسلت ${d.count} تذكير 🔔` : "لا تذكيرات مستحقّة اليوم ✅") : "فشل الفحص"); };

  const inp = "bg-black/20 border border-purple-500/20 rounded-lg px-2 py-1.5 outline-none focus:border-purple-500/50 text-sm w-full min-w-0";
  const lbl = "flex flex-col gap-1 text-xs text-[var(--muted-2)]";
  const shown = filter ? orders.filter((o) => o.status === filter) : orders;

  return (
    <div className="p-4 md:p-8 max-w-5xl mx-auto">
      <div className="flex items-start justify-between gap-3 flex-wrap mb-3">
        <div>
          <h1 className="text-2xl font-black flex items-center gap-2"><Users size={24} className="text-purple-400" /> متجر الاشتراكات الرقمية</h1>
          <p className="text-sm text-[var(--muted)] mt-1">إدارة طلبات الزبائن والحسابات (نتفليكس، شاهد…) والكتالوج والأسعار.</p>
        </div>
        <button onClick={runCheck} className="flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30 hover:bg-amber-500/25"><BellRing size={16} /> افحص المنتهية</button>
      </div>

      {msg && <div className="mb-3 text-sm font-bold text-emerald-300 bg-emerald-500/10 border border-emerald-500/20 rounded-xl px-3 py-2">{msg}</div>}

      <div className="flex gap-2 mb-4">
        <button onClick={() => setTab("orders")} className={`px-4 py-2 rounded-xl text-sm font-bold ${tab === "orders" ? "bg-purple-600 text-white" : "bg-white/5 text-[var(--muted)]"}`}>الطلبات ({orders.length})</button>
        <button onClick={() => setTab("catalog")} className={`px-4 py-2 rounded-xl text-sm font-bold ${tab === "catalog" ? "bg-purple-600 text-white" : "bg-white/5 text-[var(--muted)]"}`}>الكتالوج ({products.length})</button>
      </div>

      {loading ? <div className="flex justify-center py-16"><Loader2 className="animate-spin text-purple-400" /></div> : tab === "orders" ? (
        <>
          <div className="flex gap-1.5 flex-wrap mb-3 text-xs">
            <button onClick={() => setFilter("")} className={`px-2.5 py-1 rounded-full ${!filter ? "bg-purple-600 text-white" : "bg-white/5 text-[var(--muted)]"}`}>الكل</button>
            {Object.entries(STATUS).map(([k, v]) => <button key={k} onClick={() => setFilter(k)} className={`px-2.5 py-1 rounded-full ${filter === k ? "bg-purple-600 text-white" : "bg-white/5 text-[var(--muted)]"}`}>{v.t}</button>)}
          </div>
          <div className="space-y-3">
            {shown.map((o) => {
              const left = daysLeft(o.end_date);
              return (
                <div key={o.id} className="rounded-2xl border border-purple-500/20 bg-white/[0.03] p-4">
                  <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-black text-base">{o.product_name}</span>
                      <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${STATUS[o.status]?.c || "bg-white/10"}`}>{STATUS[o.status]?.t || o.status}</span>
                      {left !== null && o.status !== "stopped" && o.status !== "cancelled" && <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${left < 0 ? "bg-red-500/20 text-red-300" : left <= 3 ? "bg-orange-500/20 text-orange-300" : "bg-emerald-500/15 text-emerald-300"}`}>{left < 0 ? `منتهٍ منذ ${-left}ي` : `باقي ${left}ي`}</span>}
                    </div>
                    <button onClick={() => delO(o.id)} className="text-[var(--muted-2)] hover:text-red-400 p-1"><Trash2 size={16} /></button>
                  </div>
                  <div className="text-sm mb-3"><b>{o.customer_name}</b> — <span className="text-[var(--muted)]">{o.contact_type === "email" ? "📧" : "📱"} {o.contact}</span>{o.pay_pref && <span className="text-[var(--muted-2)]"> • دفع: {o.pay_pref}</span>}<span className="text-[var(--muted-2)] text-xs"> • {new Date(o.created_at).toLocaleDateString("ar-LY")}</span></div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
                    <label className={lbl}>الحالة<select value={o.status} onChange={(e) => editO(o.id, { status: e.target.value })} className={inp}>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v.t}</option>)}</select></label>
                    <label className={lbl}>البداية<input type="date" value={o.start_date || ""} onChange={(e) => editO(o.id, { start_date: e.target.value })} className={inp} /></label>
                    <label className={lbl}>النهاية<input type="date" value={o.end_date || ""} onChange={(e) => editO(o.id, { end_date: e.target.value })} className={inp} /></label>
                    <label className={lbl}>المدة (يوم)<input type="number" value={o.duration_days ?? ""} onChange={(e) => editO(o.id, { duration_days: e.target.value === "" ? null : Number(e.target.value) })} className={inp} /></label>
                    <label className={lbl}>المدفوع<input type="number" value={o.paid_amount ?? ""} onChange={(e) => editO(o.id, { paid_amount: e.target.value === "" ? null : Number(e.target.value) })} className={inp} /></label>
                    <label className={lbl}>طريقة الدفع<input value={o.payment_method || ""} onChange={(e) => editO(o.id, { payment_method: e.target.value })} className={inp} /></label>
                    <label className={`${lbl} col-span-2`}>بيانات الحساب المُسلّم (سرّي)<input value={o.credentials || ""} onChange={(e) => editO(o.id, { credentials: e.target.value })} placeholder="إيميل/باسوورد الحساب أو ملاحظة التسليم" className={inp} /></label>
                  </div>
                  <label className={`${lbl} mt-2.5`}>ملاحظات إدارية<textarea value={o.admin_notes || ""} onChange={(e) => editO(o.id, { admin_notes: e.target.value })} rows={2} className={`${inp} resize-y`} /></label>
                  <div className="flex justify-end gap-2 mt-3">
                    {o.status === "pending" && <button onClick={() => { editO(o.id, { status: "delivered" }); setTimeout(() => saveO({ ...o, status: "delivered" }), 0); }} className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-bold bg-emerald-600/20 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-600/30"><PackageCheck size={15} /> تسليم وتفعيل</button>}
                    <button onClick={() => saveO(o)} disabled={savingId === o.id} className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold bg-purple-600 text-white hover:bg-purple-500 disabled:opacity-60">{savingId === o.id ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />} حفظ</button>
                  </div>
                </div>
              );
            })}
            {shown.length === 0 && <p className="text-center text-[var(--muted)] py-10">لا توجد طلبات.</p>}
          </div>
        </>
      ) : (
        <>
          <div className="flex justify-end mb-3"><button onClick={addP} className="flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-bold bg-purple-600/20 text-purple-200 border border-purple-500/30 hover:bg-purple-600/30"><Plus size={16} /> إضافة اشتراك</button></div>
          <div className="space-y-3">
            {products.map((p) => (
              <div key={p.id} className={`rounded-2xl border p-4 ${p.active ? "border-purple-500/20 bg-white/[0.03]" : "border-white/10 bg-white/[0.01] opacity-80"}`}>
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div className="flex items-center gap-2">
                    <span className="text-2xl">{p.emoji || "✨"}</span>
                    <input value={p.name} onChange={(e) => editP(p.id, { name: e.target.value })} className="bg-transparent text-base font-black border-b border-transparent focus:border-purple-500/50 outline-none" />
                    {!p.active && <span className="text-[10px] px-2 py-0.5 rounded-full bg-gray-500/20 text-gray-300">مخفي</span>}
                  </div>
                  <button onClick={() => delP(p.id)} className="text-[var(--muted-2)] hover:text-red-400 p-1"><Trash2 size={16} /></button>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
                  <label className={lbl}>السعر<input type="number" value={p.price ?? ""} onChange={(e) => editP(p.id, { price: e.target.value === "" ? null : Number(e.target.value) })} className={inp} /></label>
                  <label className={lbl}>المدة (يوم)<input type="number" value={p.duration_days ?? ""} onChange={(e) => editP(p.id, { duration_days: e.target.value === "" ? null : Number(e.target.value) })} className={inp} /></label>
                  <label className={lbl}>النوع<select value={p.kind || "shared"} onChange={(e) => editP(p.id, { kind: e.target.value })} className={inp}><option value="shared">مشترك</option><option value="private">خاص</option></select></label>
                  <label className={lbl}>عدد الأجهزة<input type="number" value={p.max_devices ?? ""} onChange={(e) => editP(p.id, { max_devices: e.target.value === "" ? null : Number(e.target.value) })} className={inp} /></label>
                  <label className={lbl}>الأيقونة (إيموجي)<input value={p.emoji || ""} onChange={(e) => editP(p.id, { emoji: e.target.value })} className={inp} /></label>
                  <label className={lbl}>اللون<input value={p.color || ""} onChange={(e) => editP(p.id, { color: e.target.value })} placeholder="#E50914" className={inp} /></label>
                  <label className={lbl}>التسليم (ساعة)<input type="number" value={p.delivery_hours ?? ""} onChange={(e) => editP(p.id, { delivery_hours: e.target.value === "" ? null : Number(e.target.value) })} className={inp} /></label>
                  <label className={lbl}>الترتيب<input type="number" value={p.sort ?? ""} onChange={(e) => editP(p.id, { sort: e.target.value === "" ? null : Number(e.target.value) })} className={inp} /></label>
                </div>
                <label className={`${lbl} mt-2.5`}>الوصف المختصر<input value={p.tagline || ""} onChange={(e) => editP(p.id, { tagline: e.target.value })} className={inp} /></label>
                <div className="flex items-center justify-between mt-3">
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!p.active} onChange={(e) => editP(p.id, { active: e.target.checked })} /> ظاهر للزبائن</label>
                  <button onClick={() => saveP(p)} disabled={savingId === p.id} className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold bg-purple-600 text-white hover:bg-purple-500 disabled:opacity-60">{savingId === p.id ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />} حفظ</button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
