"use client";

import { useEffect, useState } from "react";
import { CalendarClock, Plus, Trash2, Save, BellRing, AlertTriangle, Loader2 } from "lucide-react";

type Sub = {
  id: string; name: string; category: string | null; provider: string | null;
  cost: number | null; currency: string | null; cycle: string | null; renews_on: string | null;
  auto_renew: boolean | null; notify_days: number[] | null; critical: boolean | null;
  notes: string | null; active: boolean | null;
};

const CYCLES = [
  { v: "monthly", t: "شهري" }, { v: "yearly", t: "سنوي" },
  { v: "usage", t: "استهلاكي" }, { v: "manual", t: "يدوي" },
];

function daysLeft(renews: string | null): number | null {
  if (!renews) return null;
  const [y, m, d] = renews.split("-").map(Number);
  if (!y || !m || !d) return null;
  const now = new Date();
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.round((Date.UTC(y, m - 1, d) - today) / 86_400_000);
}

function Badge({ left }: { left: number | null }) {
  if (left === null) return <span className="text-xs text-[var(--muted-2)]">بلا تاريخ</span>;
  const base = "text-xs font-bold px-2 py-0.5 rounded-full whitespace-nowrap";
  if (left < 0) return <span className={`${base} bg-red-500/20 text-red-300`}>منتهٍ منذ {-left} يوم</span>;
  if (left === 0) return <span className={`${base} bg-red-500/20 text-red-300`}>ينتهي اليوم</span>;
  if (left <= 7) return <span className={`${base} bg-amber-500/20 text-amber-300`}>باقي {left} يوم</span>;
  if (left <= 30) return <span className={`${base} bg-yellow-500/15 text-yellow-200`}>باقي {left} يوم</span>;
  return <span className={`${base} bg-emerald-500/15 text-emerald-300`}>باقي {left} يوم</span>;
}

export default function ServicesPage() {
  const [items, setItems] = useState<Sub[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [msg, setMsg] = useState("");

  const load = async () => {
    setLoading(true);
    const r = await fetch("/api/admin/services");
    const d = await r.json();
    setItems(Array.isArray(d.items) ? d.items : []);
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const edit = (id: string, patch: Partial<Sub>) =>
    setItems((xs) => xs.map((x) => (x.id === id ? { ...x, ...patch } : x)));

  const save = async (s: Sub) => {
    setSavingId(s.id);
    const body = {
      id: s.id, name: s.name, category: s.category, provider: s.provider,
      cost: s.cost === null || s.cost === undefined || (s.cost as unknown) === "" ? null : Number(s.cost),
      currency: s.currency, cycle: s.cycle, renews_on: s.renews_on || null,
      auto_renew: s.auto_renew, critical: s.critical, active: s.active,
      notify_days: s.notify_days, notes: s.notes,
    };
    const r = await fetch("/api/admin/services", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    setSavingId(null);
    if (r.ok) { setMsg("تم الحفظ ✅"); setTimeout(() => setMsg(""), 2000); load(); }
    else { const d = await r.json().catch(() => ({})); setMsg(d.error || "فشل الحفظ"); }
  };

  const addNew = async () => {
    const r = await fetch("/api/admin/services", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "خدمة جديدة", cycle: "monthly", currency: "USD", active: true }),
    });
    if (r.ok) load();
  };

  const del = async (id: string) => {
    if (!confirm("حذف هذه الخدمة من المتابعة؟")) return;
    await fetch(`/api/admin/services?id=${id}`, { method: "DELETE" });
    load();
  };

  const runCheck = async () => {
    setChecking(true);
    const r = await fetch("/api/admin/services/check", { method: "POST" });
    const d = await r.json().catch(() => ({}));
    setChecking(false);
    setMsg(r.ok ? (d.count ? `أُرسلت ${d.count} تذكير الآن 🔔` : "تم الفحص — لا توجد تذكيرات مستحقّة اليوم ✅") : (d.error || "فشل الفحص"));
    setTimeout(() => setMsg(""), 4000);
  };

  return (
    <div className="p-4 md:p-8 max-w-5xl mx-auto">
      <div className="flex items-start justify-between gap-3 flex-wrap mb-2">
        <div>
          <h1 className="text-2xl font-black flex items-center gap-2"><CalendarClock size={24} className="text-purple-400" /> الاشتراكات والخدمات</h1>
          <p className="text-sm text-[var(--muted)] mt-1">مواعيد تجديد الاستضافة وقاعدة البيانات والسيرفر والنطاقات… مع تذكير قبل الانتهاء ويوم الانتهاء.</p>
        </div>
        <div className="flex gap-2">
          <button onClick={runCheck} disabled={checking} className="flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30 hover:bg-amber-500/25 disabled:opacity-60">
            {checking ? <Loader2 size={16} className="animate-spin" /> : <BellRing size={16} />} افحص الآن
          </button>
          <button onClick={addNew} className="flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-bold bg-purple-600/20 text-purple-200 border border-purple-500/30 hover:bg-purple-600/30">
            <Plus size={16} /> إضافة خدمة
          </button>
        </div>
      </div>

      {msg && <div className="mb-3 text-sm font-bold text-emerald-300 bg-emerald-500/10 border border-emerald-500/20 rounded-xl px-3 py-2">{msg}</div>}

      <div className="mb-4 text-xs text-[var(--muted-2)] bg-white/5 border border-purple-500/10 rounded-xl px-3 py-2 flex items-start gap-2">
        <AlertTriangle size={15} className="shrink-0 mt-0.5 text-amber-400" />
        التذكير يشتغل تلقائياً كل يوم: يصلك في جرس لوحة الإدارة وعلى جوالك (الإشعارات)، وعلى المسنجر/البريد إذا فعّلتهم. أدخل «تاريخ التجديد» لكل خدمة لتبدأ تذكيراتها.
      </div>

      {loading ? (
        <div className="flex justify-center py-16"><Loader2 className="animate-spin text-purple-400" /></div>
      ) : (
        <div className="space-y-3">
          {items.map((s) => {
            const left = daysLeft(s.renews_on);
            return (
              <div key={s.id} className={`rounded-2xl border p-4 ${s.active ? "border-purple-500/20 bg-white/[0.03]" : "border-white/10 bg-white/[0.01] opacity-70"}`}>
                <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
                  <div className="flex items-center gap-2 flex-wrap">
                    <input value={s.name} onChange={(e) => edit(s.id, { name: e.target.value })}
                      className="bg-transparent text-base font-black border-b border-transparent focus:border-purple-500/50 outline-none min-w-[160px]" />
                    {s.critical && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-500/15 text-red-300">حرِج</span>}
                    <Badge left={left} />
                  </div>
                  <button onClick={() => del(s.id)} className="text-[var(--muted-2)] hover:text-red-400 p-1"><Trash2 size={16} /></button>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
                  <label className="flex flex-col gap-1">
                    <span className="text-xs text-[var(--muted-2)]">تاريخ التجديد</span>
                    <input type="date" value={s.renews_on || ""} onChange={(e) => edit(s.id, { renews_on: e.target.value })}
                      className="bg-black/20 border border-purple-500/20 rounded-lg px-2 py-1.5 outline-none focus:border-purple-500/50" />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-xs text-[var(--muted-2)]">الدورة</span>
                    <select value={s.cycle || "monthly"} onChange={(e) => edit(s.id, { cycle: e.target.value })}
                      className="bg-black/20 border border-purple-500/20 rounded-lg px-2 py-1.5 outline-none focus:border-purple-500/50">
                      {CYCLES.map((c) => <option key={c.v} value={c.v}>{c.t}</option>)}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-xs text-[var(--muted-2)]">التكلفة</span>
                    <div className="flex gap-1">
                      <input type="number" value={s.cost ?? ""} onChange={(e) => edit(s.id, { cost: e.target.value === "" ? null : Number(e.target.value) })}
                        className="bg-black/20 border border-purple-500/20 rounded-lg px-2 py-1.5 outline-none focus:border-purple-500/50 w-full min-w-0" />
                      <input value={s.currency || ""} onChange={(e) => edit(s.id, { currency: e.target.value })} placeholder="USD"
                        className="bg-black/20 border border-purple-500/20 rounded-lg px-2 py-1.5 outline-none focus:border-purple-500/50 w-16" />
                    </div>
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-xs text-[var(--muted-2)]">المزوّد</span>
                    <input value={s.provider || ""} onChange={(e) => edit(s.id, { provider: e.target.value })}
                      className="bg-black/20 border border-purple-500/20 rounded-lg px-2 py-1.5 outline-none focus:border-purple-500/50" />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-xs text-[var(--muted-2)]">تذكير قبل (أيام، بينها فاصلة)</span>
                    <input value={(s.notify_days || []).join(",")} onChange={(e) => edit(s.id, { notify_days: e.target.value.split(",").map((x) => parseInt(x.trim(), 10)).filter((n) => !Number.isNaN(n)) })}
                      placeholder="14,7,3,0" className="bg-black/20 border border-purple-500/20 rounded-lg px-2 py-1.5 outline-none focus:border-purple-500/50" />
                  </label>
                  <label className="flex items-center gap-2 mt-5">
                    <input type="checkbox" checked={!!s.critical} onChange={(e) => edit(s.id, { critical: e.target.checked })} />
                    <span className="text-xs">حرِج</span>
                  </label>
                  <label className="flex items-center gap-2 mt-5">
                    <input type="checkbox" checked={!!s.active} onChange={(e) => edit(s.id, { active: e.target.checked })} />
                    <span className="text-xs">نشط (يُذكّر)</span>
                  </label>
                  <label className="flex items-center gap-2 mt-5">
                    <input type="checkbox" checked={!!s.auto_renew} onChange={(e) => edit(s.id, { auto_renew: e.target.checked })} />
                    <span className="text-xs">تجديد تلقائي</span>
                  </label>
                </div>

                <label className="flex flex-col gap-1 mt-3">
                  <span className="text-xs text-[var(--muted-2)]">ملاحظات</span>
                  <textarea value={s.notes || ""} onChange={(e) => edit(s.id, { notes: e.target.value })} rows={2}
                    className="bg-black/20 border border-purple-500/20 rounded-lg px-2 py-1.5 outline-none focus:border-purple-500/50 text-sm resize-y" />
                </label>

                <div className="flex justify-end mt-3">
                  <button onClick={() => save(s)} disabled={savingId === s.id}
                    className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold bg-purple-600 text-white hover:bg-purple-500 disabled:opacity-60">
                    {savingId === s.id ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />} حفظ
                  </button>
                </div>
              </div>
            );
          })}
          {items.length === 0 && <p className="text-center text-[var(--muted)] py-10">لا توجد خدمات بعد — اضغط «إضافة خدمة».</p>}
        </div>
      )}
    </div>
  );
}
