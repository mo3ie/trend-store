"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, RefreshCw, Cpu, Wallet, AlertTriangle } from "lucide-react";

type Agg = { reqs: number; inTok: number; outTok: number; cost: number };
type Data = {
  windows: Record<string, Agg>;
  byProvider: Record<string, Agg>;
  balance: { usd: number | null; low: boolean };
  alertUsd: number;
};
const PROV: Record<string, string> = { groq: "Groq (مجاني)", deepseek: "DeepSeek", cerebras: "Cerebras (مجاني)", gemini: "Gemini (مجاني)", anthropic: "Claude" };
const tok = (n: number) => n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : String(n);
const usd = (n: number) => `$${n.toFixed(n < 1 ? 4 : 2)}`;

export default function AiUsage() {
  const [d, setD] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setErr("");
    try {
      const r = await fetch("/api/admin/ai-usage", { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) setErr(j.error || "تعذّر التحميل"); else setD(j);
    } catch { setErr("تعذّر التحميل"); }
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const WIN = [["today", "اليوم"], ["d7", "٧ أيام"], ["d30", "٣٠ يوم"]] as const;

  return (
    <div className="max-w-3xl mx-auto p-5 text-[var(--text)]" dir="rtl">
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-2xl font-black flex items-center gap-2"><Cpu className="text-purple-400" /> استهلاك الذكاء</h1>
        <button onClick={load} className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-purple-500/10 border border-purple-500/20 text-purple-400 text-sm"><RefreshCw size={15} /> تحديث</button>
      </div>

      {loading ? <div className="flex justify-center py-16 text-[var(--muted)]"><Loader2 className="animate-spin" /></div>
        : err ? <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 text-sm">⚠️ {err}</div>
        : d && (<>
          {/* Balance */}
          <div className={`rounded-2xl border p-4 mb-4 flex items-center gap-3 ${d.balance.low ? "bg-red-500/10 border-red-500/30" : "bg-[var(--surface)] border-purple-500/20"}`}>
            <Wallet size={22} className={d.balance.low ? "text-red-400" : "text-green-400"} />
            <div className="flex-1">
              <p className="text-sm text-[var(--muted)]">رصيد DeepSeek</p>
              <p className="text-2xl font-black">{d.balance.usd != null ? usd(d.balance.usd) : "—"}</p>
            </div>
            {d.balance.low && <span className="text-xs text-red-300 flex items-center gap-1 text-end"><AlertTriangle size={14} /> الرصيد منخفض — اشحن قبل ما يخلص</span>}
          </div>

          {/* Windows */}
          <div className="grid sm:grid-cols-3 gap-3 mb-4">
            {WIN.map(([k, lbl]) => { const a = d.windows[k] || { reqs: 0, inTok: 0, outTok: 0, cost: 0 }; return (
              <div key={k} className="rounded-2xl border border-purple-500/20 bg-[var(--surface)] p-4">
                <p className="text-sm text-[var(--muted)] mb-1">{lbl}</p>
                <p className="text-2xl font-black">{a.reqs}<span className="text-sm font-normal text-[var(--muted)]"> طلب</span></p>
                <p className="text-xs text-[var(--muted-2)] mt-1">{tok(a.inTok + a.outTok)} توكن · <b className="text-green-400">{usd(a.cost)}</b></p>
              </div>
            ); })}
          </div>

          {/* Per provider */}
          <div className="rounded-2xl border border-purple-500/20 bg-[var(--surface)] p-4">
            <h2 className="font-bold mb-3">حسب المزوّد (آخر ٣٠ يوم)</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-[var(--muted-2)] text-xs text-right">
                  <th className="py-2 font-bold">المزوّد</th><th className="py-2 font-bold">طلبات</th><th className="py-2 font-bold">إدخال</th><th className="py-2 font-bold">إخراج</th><th className="py-2 font-bold">تكلفة تقديرية</th>
                </tr></thead>
                <tbody>
                  {Object.entries(d.byProvider).sort((a, b) => b[1].cost - a[1].cost).map(([prov, a]) => (
                    <tr key={prov} className="border-t border-[var(--border)]">
                      <td className="py-2 font-bold">{PROV[prov] || prov}</td>
                      <td className="py-2">{a.reqs}</td>
                      <td className="py-2 text-[var(--muted)]">{tok(a.inTok)}</td>
                      <td className="py-2 text-[var(--muted)]">{tok(a.outTok)}</td>
                      <td className="py-2 text-green-400">{usd(a.cost)}</td>
                    </tr>
                  ))}
                  {!Object.keys(d.byProvider).length && <tr><td colSpan={5} className="py-6 text-center text-[var(--muted)]">ما فيش استهلاك مسجّل بعد.</td></tr>}
                </tbody>
              </table>
            </div>
            <p className="text-[11px] text-[var(--muted-2)] mt-3">التكلفة تقديرية (المجاني = $0)؛ الرصيد الفعلي فوق هو المرجع. تنبيه الرصيد عند أقل من {usd(d.alertUsd)}.</p>
          </div>
        </>)}
    </div>
  );
}
