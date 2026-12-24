"use client";

import { useEffect, useState } from "react";
import { Loader2, Save, Trash2, Plus, BellRing, PackageCheck, Users, Globe, ImagePlus, Square, RefreshCw, Search, Download, Printer, Copy, Receipt } from "lucide-react";

type Order = {
  id: string; product_name: string | null; price: number | null; customer_name: string; contact: string;
  contact_type: string | null; pay_pref: string | null; status: string; paid_amount: number | null;
  payment_method: string | null; start_date: string | null; end_date: string | null; duration_days: number | null;
  credentials: string | null; admin_notes: string | null; created_at: string; customer_user_id: string | null;
  source: string | null; account_email: string | null; account_password: string | null;
  profile_name: string | null; profile_pin: string | null; wants_renew: boolean | null; renewed_at: string | null;
};
type Plan = { label: string; days: number; price: number };
type Product = {
  id: string; name: string; slug: string | null; tagline: string | null; price: number | null; currency: string | null;
  duration_days: number | null; kind: string | null; max_devices: number | null; emoji: string | null;
  color: string | null; active: boolean | null; sort: number | null; notes: string | null; delivery_hours: number | null;
  logo_url: string | null; plans: Plan[] | null;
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
  const [tab, setTab] = useState<"orders" | "catalog" | "external">("orders");
  const [orders, setOrders] = useState<Order[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const [filter, setFilter] = useState("");
  const [q, setQ] = useState("");
  const [uploadingId, setUploadingId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const EXT0 = { customer_name: "", product_name: "", contact: "", contact_type: "whatsapp", start_date: "", duration_days: 30, paid_amount: "", payment_method: "", account_email: "", account_password: "", profile_name: "", profile_pin: "", admin_notes: "" };
  const [ext, setExt] = useState(EXT0);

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
  const renewO = async (o: Order) => { if (!confirm("تجديد الاشتراك من اليوم؟")) return; setSavingId(o.id); const r = await fetch("/api/admin/subs/orders", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: o.id, action: "renew", duration_days: o.duration_days }) }); setSavingId(null); if (r.ok) { flash("تم التجديد 🔄"); load(); } else flash("فشل التجديد"); };
  const stopO = async (o: Order) => { if (!confirm("إيقاف هذا الاشتراك؟")) return; setSavingId(o.id); const r = await fetch("/api/admin/subs/orders", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: o.id, status: "stopped" }) }); setSavingId(null); if (r.ok) { flash("تم الإيقاف ⏹"); load(); } else flash("فشل الإيقاف"); };
  const deliverO = async (o: Order) => { setSavingId(o.id); const r = await fetch("/api/admin/subs/orders", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...o, status: "delivered" }) }); setSavingId(null); if (r.ok) { flash("تم التسليم والتفعيل ✅"); load(); } else flash("فشل التسليم"); };

  const editP = (id: string, patch: Partial<Product>) => setProducts((xs) => xs.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  const saveP = async (p: Product) => {
    setSavingId(p.id);
    const r = await fetch("/api/admin/subs/products", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(p) });
    setSavingId(null);
    if (r.ok) { flash("تم الحفظ ✅"); load(); } else flash("فشل الحفظ");
  };
  const addP = async () => { await fetch("/api/admin/subs/products", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "اشتراك جديد", active: false }) }); load(); };
  const delP = async (id: string) => { if (!confirm("حذف هذا المنتج من الكتالوج؟")) return; await fetch(`/api/admin/subs/products?id=${id}`, { method: "DELETE" }); load(); };
  const setPlans = (p: Product, plans: Plan[]) => editP(p.id, { plans });
  const addPlan = (p: Product) => setPlans(p, [...(p.plans || []), { label: "", days: 30, price: 0 }]);
  const editPlan = (p: Product, i: number, patch: Partial<Plan>) => setPlans(p, (p.plans || []).map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const delPlan = (p: Product, i: number) => setPlans(p, (p.plans || []).filter((_, j) => j !== i));

  const runCheck = async () => { const r = await fetch("/api/admin/subs/check", { method: "POST" }); const d = await r.json().catch(() => ({})); flash(r.ok ? (d.count ? `أُرسلت ${d.count} تذكير 🔔` : "لا تذكيرات مستحقّة اليوم ✅") : "فشل الفحص"); };

  const addExternal = async () => {
    if (adding) return; // guard against double-click creating duplicates
    if (!ext.customer_name.trim() || !ext.product_name.trim()) { flash("اكتب اسم الزبون واسم الاشتراك"); return; }
    setAdding(true);
    try {
      const r = await fetch("/api/admin/subs/orders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(ext) });
      if (r.ok) { flash("أُضيف الاشتراك الخارجي ✅"); setExt(EXT0); load(); } else flash("فشل الإضافة");
    } finally { setAdding(false); }
  };
  const uploadLogo = async (p: Product, file: File) => {
    setUploadingId(p.id);
    const fd = new FormData(); fd.append("file", file);
    const r = await fetch("/api/upload", { method: "POST", body: fd });
    const d = await r.json().catch(() => ({}));
    setUploadingId(null);
    if (r.ok && d.url) { editP(p.id, { logo_url: d.url }); flash("رُفعت الصورة — اضغط حفظ لتثبيتها"); } else flash("فشل رفع الصورة");
  };

  // ── Tools: search, CSV export, print list, print receipt, copy ─────────────
  const matchQ = (o: Order) => {
    const s = q.trim().toLowerCase(); if (!s) return true;
    return [o.customer_name, o.contact, o.product_name, o.account_email].some((v) => (v || "").toLowerCase().includes(s));
  };
  const esc = (v: unknown) => String(v ?? "").replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[c] as string));
  const exportCsv = (list: Order[], name: string) => {
    const head = ["الزبون", "التواصل", "الاشتراك", "الحالة", "البداية", "النهاية", "المدة", "المدفوع", "طريقة الدفع", "بريد الحساب", "كلمة السر", "البروفايل", "PIN", "ملاحظات"];
    const rows = list.map((o) => [o.customer_name, o.contact, o.product_name, STATUS[o.status]?.t || o.status, o.start_date, o.end_date, o.duration_days, o.paid_amount, o.payment_method, o.account_email, o.account_password, o.profile_name, o.profile_pin, o.admin_notes]);
    const csv = [head, ...rows].map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" }));
    a.download = `${name}-${new Date().toISOString().slice(0, 10)}.csv`; a.click(); URL.revokeObjectURL(a.href);
  };
  const printList = (list: Order[], title: string) => {
    const rows = list.map((o) => `<tr><td>${esc(o.customer_name)}</td><td>${esc(o.contact)}</td><td>${esc(o.product_name)}</td><td>${esc(STATUS[o.status]?.t || o.status)}</td><td>${esc(o.start_date || "")}</td><td>${esc(o.end_date || "")}</td><td>${esc(o.paid_amount ?? "")}</td></tr>`).join("");
    const html = `<!doctype html><html dir=rtl lang=ar><head><meta charset=utf8><title>${esc(title)}</title><style>body{font-family:Tahoma,Arial;padding:22px;color:#111}h1{font-size:18px;margin:0}small{color:#666}table{width:100%;border-collapse:collapse;font-size:13px;margin-top:12px}th,td{border:1px solid #ccc;padding:6px 8px;text-align:right}th{background:#f3f3f3}</style></head><body><h1>${esc(title)} — محل ترند</h1><small>${esc(new Date().toLocaleString("ar-LY"))} · العدد: ${list.length}</small><table><thead><tr><th>الزبون</th><th>التواصل</th><th>الاشتراك</th><th>الحالة</th><th>البداية</th><th>النهاية</th><th>المدفوع</th></tr></thead><tbody>${rows}</tbody></table></body></html>`;
    const w = window.open("", "_blank"); if (!w) { flash("فعّل النوافذ المنبثقة للطباعة"); return; }
    w.document.write(html); w.document.close(); w.focus(); setTimeout(() => w.print(), 350);
  };
  const printReceipt = (o: Order) => {
    const line = (k: string, v: unknown) => (v ? `<div class=r><span>${esc(k)}</span><b>${esc(v)}</b></div>` : "");
    const html = `<!doctype html><html dir=rtl lang=ar><head><meta charset=utf8><title>وصل اشتراك</title><style>body{font-family:Tahoma,Arial;color:#111;display:flex;justify-content:center;padding:20px}.c{width:340px;border:1px dashed #999;border-radius:14px;padding:20px}.h{text-align:center;border-bottom:2px solid #111;padding-bottom:10px;margin-bottom:12px}.h b{font-size:20px}.h div{font-size:12px;color:#666}.r{display:flex;justify-content:space-between;gap:10px;font-size:13.5px;padding:5px 0;border-bottom:1px dotted #ddd}.r span{color:#666}.r b{text-align:left}.acc{margin-top:10px;background:#faf7ff;border:1px solid #e7ddff;border-radius:10px;padding:10px}.f{text-align:center;margin-top:14px;font-size:11px;color:#888}</style></head><body><div class=c><div class=h><b>محل ترند</b><div>وصل اشتراك رقمي</div></div>${line("الزبون", o.customer_name)}${line("التواصل", o.contact)}${line("الاشتراك", o.product_name)}${line("الحالة", STATUS[o.status]?.t || o.status)}${line("يبدأ", o.start_date)}${line("ينتهي", o.end_date)}${line("المدة (يوم)", o.duration_days)}${line("المدفوع", o.paid_amount != null ? o.paid_amount + " د.ل" : "")}${(o.account_email || o.account_password || o.profile_name || o.profile_pin) ? `<div class=acc>${line("بريد الحساب", o.account_email)}${line("كلمة السر", o.account_password)}${line("البروفايل", o.profile_name)}${line("الرمز PIN", o.profile_pin)}</div>` : ""}<div class=f>${esc(new Date().toLocaleString("ar-LY"))} · شكراً لتسوّقك معنا 💙</div></div></body></html>`;
    const w = window.open("", "_blank"); if (!w) { flash("فعّل النوافذ المنبثقة للطباعة"); return; }
    w.document.write(html); w.document.close(); w.focus(); setTimeout(() => w.print(), 350);
  };
  const copyDetails = async (o: Order) => {
    const L = (k: string, v: unknown) => (v ? `${k}: ${v}\n` : "");
    const msg = `اشتراك ${o.product_name} — محل ترند\n${L("الاسم", o.customer_name)}${L("بريد الحساب", o.account_email)}${L("كلمة السر", o.account_password)}${L("البروفايل", o.profile_name)}${L("الرمز", o.profile_pin)}${L("يبدأ", o.start_date)}${L("ينتهي", o.end_date)}`.trim();
    try { await navigator.clipboard.writeText(msg); flash("نُسخت البيانات 📋"); } catch { flash("تعذّر النسخ"); }
  };

  const inp = "bg-black/20 border border-purple-500/20 rounded-lg px-2 py-1.5 outline-none focus:border-purple-500/50 text-sm w-full min-w-0";
  const lbl = "flex flex-col gap-1 text-xs text-[var(--muted-2)]";

  // Detailed account data (email/password/profile/PIN) + "wants renewal" — shared by both tabs.
  const AccountDetails = (o: Order) => (
    <div className="mt-2.5 rounded-xl border border-purple-500/15 bg-black/10 p-2.5">
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs font-bold text-[var(--muted)]">بيانات الحساب (سرّي)</span>
        <label className="flex items-center gap-1.5 text-[11px] text-amber-300"><input type="checkbox" checked={!!o.wants_renew} onChange={(e) => editO(o.id, { wants_renew: e.target.checked })} /> يريد التجديد</label>
      </div>
      <div className="grid grid-cols-2 gap-2.5">
        <label className={lbl}>بريد الحساب<input value={o.account_email || ""} onChange={(e) => editO(o.id, { account_email: e.target.value })} className={inp} dir="ltr" placeholder="account@mail.com" /></label>
        <label className={lbl}>كلمة سر البريد<input value={o.account_password || ""} onChange={(e) => editO(o.id, { account_password: e.target.value })} className={inp} dir="ltr" /></label>
        <label className={lbl}>البروفايل / الشاشة<input value={o.profile_name || ""} onChange={(e) => editO(o.id, { profile_name: e.target.value })} className={inp} placeholder="اسم البروفايل" /></label>
        <label className={lbl}>رمز البروفايل (PIN)<input value={o.profile_pin || ""} onChange={(e) => editO(o.id, { profile_pin: e.target.value })} className={inp} dir="ltr" /></label>
      </div>
      <label className={`${lbl} mt-2.5`}>ملاحظة تسليم إضافية<input value={o.credentials || ""} onChange={(e) => editO(o.id, { credentials: e.target.value })} className={inp} /></label>
    </div>
  );
  // Renew / Stop / Save buttons — shared by both tabs.
  const ActionRow = (o: Order) => (
    <div className="flex flex-wrap justify-end gap-2 mt-3">
      {o.renewed_at && <span className="text-[11px] text-emerald-300 self-center me-auto">🔄 جُدِّد {new Date(o.renewed_at).toLocaleDateString("ar-LY")}</span>}
      <button onClick={() => copyDetails(o)} className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-bold bg-white/5 text-[var(--muted)] border border-white/10 hover:bg-white/10"><Copy size={14} /> نسخ</button>
      <button onClick={() => printReceipt(o)} className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-bold bg-white/5 text-[var(--muted)] border border-white/10 hover:bg-white/10"><Receipt size={14} /> وصل</button>
      {o.status === "pending" && <button onClick={() => deliverO(o)} className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-bold bg-blue-600/20 text-blue-300 border border-blue-500/30 hover:bg-blue-600/30"><PackageCheck size={14} /> تسليم</button>}
      {o.status !== "stopped" && o.status !== "cancelled" && <button onClick={() => stopO(o)} className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-bold bg-red-500/15 text-red-300 border border-red-500/30 hover:bg-red-500/25"><Square size={14} /> إيقاف</button>}
      <button onClick={() => renewO(o)} className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-bold bg-emerald-600/20 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-600/30"><RefreshCw size={14} /> تجديد</button>
      <button onClick={() => saveO(o)} disabled={savingId === o.id} className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold bg-purple-600 text-white hover:bg-purple-500 disabled:opacity-60">{savingId === o.id ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />} حفظ</button>
    </div>
  );

  const allStore = orders.filter((o) => o.source !== "external");
  const allExternal = orders.filter((o) => o.source === "external");
  const stat = {
    active: orders.filter((o) => o.status === "active").length,
    expiring: orders.filter((o) => o.status === "expiring").length,
    expired: orders.filter((o) => o.status === "expired").length,
    revenue: orders.reduce((s, o) => s + (Number(o.paid_amount) || 0), 0),
  };
  const storeOrders = allStore.filter(matchQ);
  const externalOrders = allExternal.filter(matchQ);
  const shown = filter ? storeOrders.filter((o) => o.status === filter) : storeOrders;

  const SearchBar = (list: Order[], title: string) => (
    <div className="flex flex-wrap items-center gap-2 mb-3">
      <div className="relative flex-1 min-w-[180px]">
        <Search size={15} className="absolute top-1/2 -translate-y-1/2 start-2.5 text-[var(--muted-2)]" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="بحث بالاسم / الرقم / الاشتراك…" className={`${inp} ps-8`} />
      </div>
      <button onClick={() => exportCsv(list, title)} className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-bold bg-emerald-600/15 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-600/25"><Download size={15} /> Excel</button>
      <button onClick={() => printList(list, title)} className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-bold bg-white/5 text-[var(--muted)] border border-white/10 hover:bg-white/10"><Printer size={15} /> طباعة</button>
    </div>
  );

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

      {!loading && tab !== "catalog" && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mb-4">
          {[
            { t: "فعّال", v: stat.active, c: "text-emerald-300" },
            { t: "قارب الانتهاء", v: stat.expiring, c: "text-orange-300" },
            { t: "منتهٍ", v: stat.expired, c: "text-red-300" },
            { t: "إجمالي المدفوع", v: `${stat.revenue} د.ل`, c: "text-purple-300" },
          ].map((k) => (
            <div key={k.t} className="rounded-xl border border-purple-500/20 bg-white/[0.03] px-3 py-2.5">
              <div className="text-[11px] text-[var(--muted-2)]">{k.t}</div>
              <div className={`text-lg font-black ${k.c}`}>{k.v}</div>
            </div>
          ))}
        </div>
      )}

      <div className="flex gap-2 mb-4">
        <button onClick={() => setTab("orders")} className={`px-4 py-2 rounded-xl text-sm font-bold ${tab === "orders" ? "bg-purple-600 text-white" : "bg-white/5 text-[var(--muted)]"}`}>الطلبات ({allStore.length})</button>
        <button onClick={() => setTab("external")} className={`px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-1.5 ${tab === "external" ? "bg-purple-600 text-white" : "bg-white/5 text-[var(--muted)]"}`}><Globe size={14} /> خارجية ({allExternal.length})</button>
        <button onClick={() => setTab("catalog")} className={`px-4 py-2 rounded-xl text-sm font-bold ${tab === "catalog" ? "bg-purple-600 text-white" : "bg-white/5 text-[var(--muted)]"}`}>الكتالوج ({products.length})</button>
      </div>

      {loading ? <div className="flex justify-center py-16"><Loader2 className="animate-spin text-purple-400" /></div> : tab === "orders" ? (
        <>
          {SearchBar(shown, "طلبات الاشتراكات")}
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
                  </div>
                  {AccountDetails(o)}
                  <label className={`${lbl} mt-2.5`}>ملاحظات إدارية<textarea value={o.admin_notes || ""} onChange={(e) => editO(o.id, { admin_notes: e.target.value })} rows={2} className={`${inp} resize-y`} /></label>
                  {ActionRow(o)}
                </div>
              );
            })}
            {shown.length === 0 && <p className="text-center text-[var(--muted)] py-10">لا توجد طلبات.</p>}
          </div>
        </>
      ) : tab === "catalog" ? (
        <>
          <div className="flex justify-end mb-3"><button onClick={addP} className="flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-bold bg-purple-600/20 text-purple-200 border border-purple-500/30 hover:bg-purple-600/30"><Plus size={16} /> إضافة اشتراك</button></div>
          <div className="space-y-3">
            {products.map((p) => (
              <div key={p.id} className={`rounded-2xl border p-4 ${p.active ? "border-purple-500/20 bg-white/[0.03]" : "border-white/10 bg-white/[0.01] opacity-80"}`}>
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div className="flex items-center gap-2">
                    <label className="relative w-11 h-11 rounded-xl grid place-items-center cursor-pointer overflow-hidden border border-purple-500/30 bg-black/20 shrink-0" title="اختر صورة الشعار">
                      {uploadingId === p.id ? <Loader2 size={16} className="animate-spin" /> : p.logo_url ? <img src={p.logo_url} alt="" className="w-full h-full object-contain" /> : <span className="text-2xl">{p.emoji || "✨"}</span>}
                      <span className="absolute inset-x-0 bottom-0 bg-purple-600/80 text-[9px] text-center text-white py-0.5 flex items-center justify-center gap-0.5"><ImagePlus size={9} /> صورة</span>
                      <input type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadLogo(p, f); e.target.value = ""; }} />
                    </label>
                    <input value={p.name} onChange={(e) => editP(p.id, { name: e.target.value })} className="bg-transparent text-base font-black border-b border-transparent focus:border-purple-500/50 outline-none" />
                    {!p.active && <span className="text-[10px] px-2 py-0.5 rounded-full bg-gray-500/20 text-gray-300">مخفي</span>}
                  </div>
                  <div className="flex items-center gap-1">
                    {p.logo_url && <button onClick={() => editP(p.id, { logo_url: null })} className="text-[var(--muted-2)] hover:text-amber-400 text-[11px] px-1" title="إزالة الصورة (استخدم الإيموجي)">إزالة الصورة</button>}
                    <button onClick={() => delP(p.id)} className="text-[var(--muted-2)] hover:text-red-400 p-1"><Trash2 size={16} /></button>
                  </div>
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
                <div className="mt-3 rounded-xl border border-purple-500/15 bg-black/10 p-2.5">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold text-[var(--muted)]">باقات المدة (شهر / 3 شهور / سنة…)</span>
                    <button onClick={() => addPlan(p)} className="text-[11px] flex items-center gap-1 px-2 py-1 rounded-lg bg-purple-600/20 text-purple-200 border border-purple-500/30"><Plus size={12} /> باقة</button>
                  </div>
                  {(p.plans || []).length === 0 && <p className="text-[11px] text-[var(--muted-2)]">بدون باقات — يُستعمل السعر والمدة أعلاه. أضف باقات لأسعار متعددة.</p>}
                  <div className="space-y-1.5">
                    {(p.plans || []).map((pl, i) => (
                      <div key={i} className="flex items-center gap-1.5">
                        <input value={pl.label} onChange={(e) => editPlan(p, i, { label: e.target.value })} placeholder="الاسم (شهر)" className={inp + " flex-1"} />
                        <input type="number" value={pl.days} onChange={(e) => editPlan(p, i, { days: Number(e.target.value) })} placeholder="أيام" className={inp + " w-16"} />
                        <input type="number" value={pl.price} onChange={(e) => editPlan(p, i, { price: Number(e.target.value) })} placeholder="السعر" className={inp + " w-20"} />
                        <button onClick={() => delPlan(p, i)} className="text-[var(--muted-2)] hover:text-red-400 p-1"><Trash2 size={14} /></button>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="flex items-center justify-between mt-3">
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!p.active} onChange={(e) => editP(p.id, { active: e.target.checked })} /> ظاهر للزبائن</label>
                  <button onClick={() => saveP(p)} disabled={savingId === p.id} className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold bg-purple-600 text-white hover:bg-purple-500 disabled:opacity-60">{savingId === p.id ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />} حفظ</button>
                </div>
              </div>
            ))}
          </div>
        </>
      ) : (
        <>
          <div className="rounded-2xl border border-purple-500/20 bg-white/[0.03] p-4 mb-4">
            <h3 className="font-black text-sm mb-1 flex items-center gap-2"><Plus size={16} className="text-purple-400" /> إضافة اشتراك خارجي</h3>
            <p className="text-xs text-[var(--muted)] mb-3">زبائن اشتركوا عن طريق الواتساب أو خارج الموقع — نتابعهم ونذكّرك قبل انتهاء اشتراكهم.</p>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
              <label className={lbl}>اسم الزبون<input value={ext.customer_name} onChange={(e) => setExt({ ...ext, customer_name: e.target.value })} className={inp} placeholder="مثال: أحمد" /></label>
              <label className={lbl}>الاشتراك<input value={ext.product_name} onChange={(e) => setExt({ ...ext, product_name: e.target.value })} className={inp} placeholder="مثال: Netflix" /></label>
              <label className={lbl}>التواصل<input value={ext.contact} onChange={(e) => setExt({ ...ext, contact: e.target.value })} className={inp} placeholder="رقم واتساب / بريد" /></label>
              <label className={lbl}>النوع<select value={ext.contact_type} onChange={(e) => setExt({ ...ext, contact_type: e.target.value })} className={inp}><option value="whatsapp">واتساب</option><option value="email">بريد</option></select></label>
              <label className={lbl}>تاريخ البداية<input type="date" value={ext.start_date} onChange={(e) => setExt({ ...ext, start_date: e.target.value })} className={inp} /></label>
              <label className={lbl}>المدة (يوم)<input type="number" value={ext.duration_days} onChange={(e) => setExt({ ...ext, duration_days: Number(e.target.value) })} className={inp} /></label>
              <label className={lbl}>المبلغ المدفوع<input type="number" value={ext.paid_amount} onChange={(e) => setExt({ ...ext, paid_amount: e.target.value })} className={inp} /></label>
              <label className={lbl}>طريقة الدفع<input value={ext.payment_method} onChange={(e) => setExt({ ...ext, payment_method: e.target.value })} className={inp} /></label>
              <label className={lbl}>بريد الحساب<input value={ext.account_email} onChange={(e) => setExt({ ...ext, account_email: e.target.value })} className={inp} dir="ltr" placeholder="account@mail.com" /></label>
              <label className={lbl}>كلمة سر البريد<input value={ext.account_password} onChange={(e) => setExt({ ...ext, account_password: e.target.value })} className={inp} dir="ltr" /></label>
              <label className={lbl}>البروفايل / الشاشة<input value={ext.profile_name} onChange={(e) => setExt({ ...ext, profile_name: e.target.value })} className={inp} /></label>
              <label className={lbl}>رمز البروفايل (PIN)<input value={ext.profile_pin} onChange={(e) => setExt({ ...ext, profile_pin: e.target.value })} className={inp} dir="ltr" /></label>
            </div>
            <label className={`${lbl} mt-2.5`}>ملاحظات<input value={ext.admin_notes} onChange={(e) => setExt({ ...ext, admin_notes: e.target.value })} className={inp} /></label>
            <div className="flex justify-end mt-3"><button onClick={addExternal} disabled={adding} className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold bg-purple-600 text-white hover:bg-purple-500 disabled:opacity-60">{adding ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />} إضافة ومتابعة</button></div>
          </div>
          {SearchBar(externalOrders, "الاشتراكات الخارجية")}
          <div className="space-y-3">
            {externalOrders.map((o) => {
              const left = daysLeft(o.end_date);
              return (
                <div key={o.id} className="rounded-2xl border border-purple-500/20 bg-white/[0.03] p-4">
                  <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-200 flex items-center gap-1"><Globe size={11} /> خارجي</span>
                      <span className="font-black text-base">{o.product_name}</span>
                      <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${STATUS[o.status]?.c || "bg-white/10"}`}>{STATUS[o.status]?.t || o.status}</span>
                      {left !== null && o.status !== "stopped" && o.status !== "cancelled" && <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${left < 0 ? "bg-red-500/20 text-red-300" : left <= 3 ? "bg-orange-500/20 text-orange-300" : "bg-emerald-500/15 text-emerald-300"}`}>{left < 0 ? `منتهٍ منذ ${-left}ي` : `باقي ${left}ي`}</span>}
                    </div>
                    <button onClick={() => delO(o.id)} className="text-[var(--muted-2)] hover:text-red-400 p-1"><Trash2 size={16} /></button>
                  </div>
                  <div className="text-sm mb-3"><b>{o.customer_name}</b> — <span className="text-[var(--muted)]">{o.contact_type === "email" ? "📧" : "📱"} {o.contact}</span></div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
                    <label className={lbl}>الحالة<select value={o.status} onChange={(e) => editO(o.id, { status: e.target.value })} className={inp}>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v.t}</option>)}</select></label>
                    <label className={lbl}>البداية<input type="date" value={o.start_date || ""} onChange={(e) => editO(o.id, { start_date: e.target.value })} className={inp} /></label>
                    <label className={lbl}>النهاية<input type="date" value={o.end_date || ""} onChange={(e) => editO(o.id, { end_date: e.target.value })} className={inp} /></label>
                    <label className={lbl}>المبلغ<input type="number" value={o.paid_amount ?? ""} onChange={(e) => editO(o.id, { paid_amount: e.target.value === "" ? null : Number(e.target.value) })} className={inp} /></label>
                  </div>
                  {AccountDetails(o)}
                  <label className={`${lbl} mt-2.5`}>ملاحظات<input value={o.admin_notes || ""} onChange={(e) => editO(o.id, { admin_notes: e.target.value })} className={inp} /></label>
                  {ActionRow(o)}
                </div>
              );
            })}
            {externalOrders.length === 0 && <p className="text-center text-[var(--muted)] py-10">لا توجد اشتراكات خارجية بعد — أضف أول واحد من الأعلى.</p>}
          </div>
        </>
      )}
    </div>
  );
}
