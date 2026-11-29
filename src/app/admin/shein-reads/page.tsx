"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, RefreshCw, ShoppingBag, CheckCircle2, XCircle } from "lucide-react";

type Row = { source: string; psid: string | null; name: string | null; link: string | null; item_count: number | null; price_lyd: number | null; price_usd: number | null; status: string; message: string | null; created_at: string };
type Sum = { total: number; ok: number; failed: number; people: number; last24: number };
const SRC: Record<string, string> = { messenger: "مسنجر", comment: "تعليق", whatsapp: "واتساب", site: "الموقع" };

export default function SheinReads() {
  const [rows, setRows] = useState<Row[]>([]);
  const [sum, setSum] = useState<Sum | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setErr("");
    try {
      const r = await fetch("/api/bot/shein-log", { cache: "no-store" });
      const d = await r.json();
      if (!r.ok) setErr(d.error || "تعذّر التحميل"); else { setRows(d.rows || []); setSum(d.summary || null); }
    } catch { setErr("تعذّر التحميل"); }
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const ago = (iso: string) => { const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000); if (m < 1) return "الآن"; if (m < 60) return `قبل ${m} د`; const h = Math.round(m / 60); return h < 24 ? `قبل ${h} س` : `قبل ${Math.round(h / 24)} يوم`; };

  return (
    <div className="max-w-4xl mx-auto p-5 text-[var(--text)]" dir="rtl">
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-2xl font-black flex items-center gap-2"><ShoppingBag className="text-purple-400" /> قراءات سلات شي إن</h1>
        <button onClick={load} className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-purple-500/10 border border-purple-500/20 text-purple-400 text-sm"><RefreshCw size={15} /> تحديث</button>
      </div>
      <p className="text-[var(--muted)] text-sm mb-5">مين جرّب يحسب سلة شي إن عبر البوت (مسنجر/تعليق/واتساب) — والنتيجة.</p>

      {sum && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mb-5 text-sm">
          <div className="rounded-2xl border border-purple-500/20 bg-[var(--surface)] p-3"><b className="text-xl block">{sum.total}</b>إجمالي المحاولات</div>
          <div className="rounded-2xl border border-green-500/25 bg-[var(--surface)] p-3"><b className="text-xl block text-green-400">{sum.ok}</b>ناجحة</div>
          <div className="rounded-2xl border border-red-500/25 bg-[var(--surface)] p-3"><b className="text-xl block text-red-400">{sum.failed}</b>فاشلة</div>
          <div className="rounded-2xl border border-blue-500/25 bg-[var(--surface)] p-3"><b className="text-xl block text-blue-400">{sum.people}</b>أشخاص مختلفون</div>
          <div className="rounded-2xl border border-amber-500/25 bg-[var(--surface)] p-3"><b className="text-xl block text-amber-400">{sum.last24}</b>آخر 24 ساعة</div>
        </div>
      )}

      {err && <div className="mb-4 p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 text-sm">⚠️ {err}</div>}
      {loading ? (
        <div className="flex justify-center py-16 text-[var(--muted)]"><Loader2 className="animate-spin" /></div>
      ) : rows.length === 0 ? (
        <div className="text-center text-[var(--muted)] py-16 text-sm">ما فيش محاولات مسجّلة بعد.</div>
      ) : (
        <div className="space-y-2">
          {rows.map((r, i) => (
            <div key={i} className="rounded-xl bg-[var(--surface)] border border-purple-500/15 p-3 text-sm flex flex-wrap items-center gap-x-3 gap-y-1">
              {r.status === "ok" ? <CheckCircle2 size={16} className="text-green-400 shrink-0" /> : <XCircle size={16} className="text-red-400 shrink-0" />}
              <b className="min-w-[120px]">{r.name || (r.psid ? `زبون ${String(r.psid).slice(-6)}` : "زبون")}</b>
              <span className="text-xs px-2 py-0.5 rounded-full bg-white/5 text-[var(--muted)]">{SRC[r.source] || r.source}</span>
              {r.status === "ok"
                ? <span className="text-[var(--muted-2)]">📦 {r.item_count ?? "؟"} صنف · {r.price_lyd != null ? `${Number(r.price_lyd).toLocaleString("ar-LY")} د.ل` : r.price_usd != null ? `$${r.price_usd}` : "—"}</span>
                : <span className="text-red-300 truncate max-w-[220px]">{r.message || "فشلت القراءة"}</span>}
              <span className="text-[var(--muted-2)] text-xs ms-auto">{ago(r.created_at)}</span>
              {r.link && <a href={r.link} target="_blank" rel="noreferrer" className="text-blue-400 text-xs w-full truncate" dir="ltr">{r.link}</a>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
