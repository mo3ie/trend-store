"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, RefreshCw, Bot, PackageSearch, ExternalLink, CheckCircle2, Sparkles } from "lucide-react";

type Page = { platform: string; page_id: string; page_name: string; page_picture: string | null };

export default function AdminFbStudio() {
  const [pages, setPages] = useState<Page[]>([]);
  const [pageId, setPageId] = useState("");
  const [catCount, setCatCount] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const loadPages = useCallback(async () => {
    setLoading(true); setErr("");
    try {
      const r = await fetch("/api/studio/pages", { cache: "no-store" });
      const d = await r.json();
      if (!r.ok) { setErr(d.error || "تعذّر تحميل الصفحات"); setLoading(false); return; }
      const fb = (d.pages || []).filter((p: Page) => p.platform === "meta");
      setPages(fb);
      if (fb.length && !pageId) setPageId(fb[0].page_id);
    } catch { setErr("تعذّر تحميل الصفحات"); }
    setLoading(false);
  }, [pageId]);
  useEffect(() => { loadPages(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const loadCount = useCallback(async (pid: string) => {
    if (!pid) return;
    try {
      const r = await fetch(`/api/studio/products?pageId=${encodeURIComponent(pid)}`, { cache: "no-store" });
      const d = await r.json();
      setCatCount(Array.isArray(d.products) ? d.products.length : 0);
    } catch { setCatCount(null); }
  }, []);
  useEffect(() => { if (pageId) loadCount(pageId); }, [pageId, loadCount]);

  const sync = async () => {
    if (!pageId) return;
    setSyncing(true); setMsg(""); setErr("");
    try {
      const r = await fetch("/api/admin/fb-studio/catalog-sync", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pageId }) });
      const d = await r.json();
      if (!r.ok) setErr(d.error || "تعذّر الاستيراد");
      else { setMsg(`تم استيراد ${d.imported} منتج (${d.available} متوفر) من كتالوج المتجر ✅`); loadCount(pageId); }
    } catch { setErr("تعذّر الاستيراد"); }
    setSyncing(false);
  };

  const sel = pages.find((p) => p.page_id === pageId);

  return (
    <div className="max-w-3xl mx-auto p-5 text-[var(--text)]" dir="rtl">
      <div className="flex items-center gap-2 mb-1">
        <Bot className="text-purple-400" size={26} />
        <h1 className="text-2xl font-black">الموظف الذكي للمناشير — خاص بترند</h1>
      </div>
      <p className="text-[var(--muted)] text-sm mb-5">يأخذ كل مزايا «الموظف الذكي» لإنشاء مناشير فيسبوك، لكن من <b>كتالوج منتجات متجرك مباشرة</b> — تستورد منتجاتك بضغطة ثم تولّد خطة ومناشير وصور وتنشرها.</p>

      {loading ? (
        <div className="flex justify-center py-16 text-[var(--muted)]"><Loader2 className="animate-spin" /></div>
      ) : err && !pages.length ? (
        <div className="p-4 rounded-2xl bg-red-500/10 border border-red-500/20 text-red-400 text-sm">⚠️ {err}</div>
      ) : !pages.length ? (
        <div className="p-5 rounded-2xl bg-[var(--surface)] border border-purple-500/20 text-sm space-y-3">
          <p>ما فيش صفحة فيسبوك مربوطة بحسابك بعد.</p>
          <a href="/facebook/pages" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-purple-600 text-white font-bold text-sm">اربط صفحة فيسبوك <ExternalLink size={15} /></a>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Step 1: page */}
          <section className="p-5 rounded-2xl bg-[var(--surface)] border border-purple-500/20 space-y-3">
            <h2 className="font-bold flex items-center gap-2"><span className="w-6 h-6 rounded-full bg-purple-500/20 text-purple-300 flex items-center justify-center text-sm font-black">1</span> اختر صفحة المتجر</h2>
            <div className="flex flex-wrap gap-2">
              {pages.map((p) => (
                <button key={p.page_id} onClick={() => setPageId(p.page_id)}
                  className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-sm ${pageId === p.page_id ? "border-purple-400 bg-purple-500/15 text-purple-200" : "border-[var(--border)] text-[var(--muted)]"}`}>
                  {p.page_picture && <img src={p.page_picture} alt="" className="w-6 h-6 rounded-full object-cover" />}
                  {p.page_name || p.page_id}
                </button>
              ))}
            </div>
          </section>

          {/* Step 2: sync catalog */}
          <section className="p-5 rounded-2xl bg-[var(--surface)] border border-purple-500/20 space-y-3">
            <h2 className="font-bold flex items-center gap-2"><span className="w-6 h-6 rounded-full bg-purple-500/20 text-purple-300 flex items-center justify-center text-sm font-black">2</span> استورد كتالوج المتجر</h2>
            <p className="text-[var(--muted)] text-sm flex items-center gap-2"><PackageSearch size={16} />
              {catCount == null ? "…" : catCount > 0 ? `كتالوج الموظف الذكي لهذه الصفحة فيه ${catCount} منتج حالياً.` : "الكتالوج فارغ — استورد منتجات متجرك."}
            </p>
            <button onClick={sync} disabled={syncing} className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-br from-purple-600 to-blue-500 text-white font-bold text-sm disabled:opacity-50">
              {syncing ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />} استيراد / تحديث منتجات المتجر
            </button>
            <p className="text-[11px] text-[var(--muted-2)]">يستبدل كتالوج هذه الصفحة بمنتجات متجرك الحالية (الاسم، السعر، الوصف، الصور، والتوفّر).</p>
            {msg && <p className="text-green-400 text-sm flex items-center gap-1.5"><CheckCircle2 size={15} /> {msg}</p>}
            {err && pages.length > 0 && <p className="text-red-400 text-sm">⚠️ {err}</p>}
          </section>

          {/* Step 3: open studio */}
          <section className="p-5 rounded-2xl bg-[var(--surface)] border border-purple-500/20 space-y-3">
            <h2 className="font-bold flex items-center gap-2"><span className="w-6 h-6 rounded-full bg-purple-500/20 text-purple-300 flex items-center justify-center text-sm font-black">3</span> أنشئ المناشير بالذكاء</h2>
            <p className="text-[var(--muted)] text-sm">افتح «الموظف الذكي» — يولّد لك خطة محتوى، مناشير وصور جاهزة من منتجاتك، وتقدر تنشرها على فيسبوك مباشرة. (مزايا كاملة بدون اشتراك — لك كمشرف.)</p>
            <a href="/studio" target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-black text-sm">
              <Sparkles size={17} /> افتح الموظف الذكي{sel ? ` — ${sel.page_name}` : ""} <ExternalLink size={15} />
            </a>
          </section>
        </div>
      )}
    </div>
  );
}
