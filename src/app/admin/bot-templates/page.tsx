"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, RefreshCw, Save, RotateCcw, MessageSquareText } from "lucide-react";

type Item = { key: string; label: string; hint: string | null; value: string; def: string; customized: boolean };

export default function BotTemplatesAdmin() {
  const [items, setItems] = useState<Item[]>([]);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setErr("");
    try {
      const r = await fetch("/api/bot/templates", { cache: "no-store" });
      const d = await r.json();
      if (!r.ok) setErr(d.error || "تعذّر التحميل");
      else { setItems(d.items || []); setDraft(Object.fromEntries((d.items || []).map((i: Item) => [i.key, i.value]))); }
    } catch { setErr("تعذّر التحميل"); }
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  async function save(key: string, value: string) {
    setBusy(key); setSaved(null);
    try {
      const r = await fetch("/api/bot/templates", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key, value }),
      });
      if (r.ok) { setSaved(key); await load(); setTimeout(() => setSaved(null), 2500); }
      else { const d = await r.json(); setErr(d.error || "فشل الحفظ"); }
    } finally { setBusy(null); }
  }

  return (
    <div className="max-w-3xl mx-auto p-5 text-[var(--text)]" dir="rtl">
      <div className="flex items-center justify-between mb-2">
        <h1 className="text-2xl font-black flex items-center gap-2"><MessageSquareText className="text-purple-400" /> صيغ رسائل بوت مسنجر</h1>
        <button onClick={load} className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-purple-500/10 border border-purple-500/20 text-purple-400 text-sm"><RefreshCw size={15} /> تحديث</button>
      </div>
      <p className="text-[var(--muted)] text-sm mb-5 leading-relaxed">
        هذا اللي يشوفه الزبون في مسنجر. عدّل أي نص واحفظه — يسري خلال دقيقة. «استرجاع» يرجّع النص الأصلي.
      </p>
      {err && <div className="mb-4 p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 text-sm">⚠️ {err}</div>}

      {loading ? (
        <div className="flex justify-center py-16 text-[var(--muted)]"><Loader2 className="animate-spin" /></div>
      ) : (
        <div className="space-y-5">
          {items.map((it) => {
            const changed = (draft[it.key] ?? "") !== it.value;
            return (
              <div key={it.key} className="p-4 rounded-2xl bg-[var(--surface)] border border-purple-500/15">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label className="font-bold text-[var(--text)] text-sm">{it.label}{it.customized && <span className="text-purple-400 text-xs font-medium"> · معدّلة</span>}</label>
                  {saved === it.key && <span className="text-green-400 text-xs">✅ تم الحفظ</span>}
                </div>
                {it.hint && <p className="text-[var(--muted-2)] text-xs mb-2">{it.hint}</p>}
                <textarea
                  value={draft[it.key] ?? ""} onChange={(e) => setDraft((d) => ({ ...d, [it.key]: e.target.value }))}
                  rows={Math.min(10, Math.max(3, (draft[it.key] || "").split("\n").length + 1))}
                  className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-[var(--border)] text-sm leading-relaxed focus:outline-none focus:border-purple-400 resize-y whitespace-pre-wrap" />
                <div className="flex gap-2 mt-2">
                  <button onClick={() => save(it.key, draft[it.key] ?? "")} disabled={busy === it.key || !changed}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-purple-600 to-blue-500 text-white text-sm font-bold disabled:opacity-40">
                    {busy === it.key ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />} حفظ
                  </button>
                  {it.customized && (
                    <button onClick={() => save(it.key, "")} disabled={busy === it.key}
                      className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/5 border border-[var(--border)] text-[var(--muted)] text-sm">
                      <RotateCcw size={14} /> استرجاع الأصلي
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
