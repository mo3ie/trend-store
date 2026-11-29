"use client";
/* eslint-disable @next/next/no-img-element */

import { useCallback, useEffect, useState } from "react";
import { Loader2, RefreshCw, MessageSquareText } from "lucide-react";

type Post = { id: string; text: string; image: string | null; createdTime: string | null; enabled: boolean };

export default function SheinPostsAdmin() {
  const [pageId, setPageId] = useState("");
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async (pid?: string) => {
    setLoading(true); setErr("");
    try {
      const r = await fetch(`/api/bot/shein-posts${pid ? `?pageId=${pid}` : ""}`, { cache: "no-store" });
      const d = await r.json();
      if (!r.ok) { setErr(d.error || "تعذّر التحميل"); setPosts([]); }
      else { setPosts(d.posts || []); setPageId(d.pageId || ""); }
    } catch { setErr("تعذّر التحميل"); }
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  async function toggle(p: Post) {
    setBusy(p.id);
    try {
      const r = await fetch("/api/bot/shein-posts", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ postId: p.id, pageId, enabled: !p.enabled }),
      });
      if (r.ok) setPosts((xs) => xs.map((x) => (x.id === p.id ? { ...x, enabled: !x.enabled } : x)));
    } finally { setBusy(null); }
  }

  return (
    <div className="max-w-3xl mx-auto p-5 text-[var(--text)]" dir="rtl">
      <div className="flex items-center justify-between mb-2">
        <h1 className="text-2xl font-black">حاسبة سلة شي إن في التعليقات</h1>
        <button onClick={() => load(pageId)} className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-purple-500/10 border border-purple-500/20 text-purple-400 text-sm">
          <RefreshCw size={15} /> تحديث
        </button>
      </div>
      <p className="text-[var(--muted)] text-sm mb-5 leading-relaxed">
        فعّل الخاصية على أي منشور: لما يحط زبون <b>رابط سلة شي إن في تعليق</b> على المنشور، نحسب السعر ونرسله له <b>في الخاص على مسنجر</b> تلقائياً، ونرد على تعليقه «تمّت مراسلتك». الصفحة: <span className="font-mono">{pageId || "—"}</span>
      </p>

      {err && <div className="mb-4 p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 text-sm">⚠️ {err}</div>}
      {loading ? (
        <div className="flex justify-center py-16 text-[var(--muted)]"><Loader2 className="animate-spin" /></div>
      ) : posts.length === 0 ? (
        <div className="text-center text-[var(--muted)] py-16 text-sm">لا توجد منشورات — تأكد من ربط الصفحة.</div>
      ) : (
        <div className="space-y-3">
          {posts.map((p) => (
            <div key={p.id} className="flex items-center gap-3 p-3 rounded-2xl bg-[var(--surface)] border border-purple-500/15">
              {p.image
                ? <img src={p.image} alt="" className="w-14 h-14 rounded-xl object-cover shrink-0" />
                : <span className="w-14 h-14 rounded-xl bg-purple-500/10 flex items-center justify-center shrink-0"><MessageSquareText size={18} className="text-purple-400/60" /></span>}
              <div className="flex-1 min-w-0">
                <p className="text-sm text-[var(--text)] leading-snug line-clamp-2">{p.text}</p>
                {p.createdTime && <p className="text-[var(--muted-2)] text-xs mt-1">{new Date(p.createdTime).toLocaleDateString("ar-LY", { dateStyle: "medium" })}</p>}
              </div>
              <button onClick={() => toggle(p)} disabled={busy === p.id}
                className={`shrink-0 px-3.5 py-2 rounded-xl text-sm font-bold transition-colors ${p.enabled ? "bg-green-500/15 text-green-400 border border-green-500/30" : "bg-white/5 text-[var(--muted)] border border-[var(--border)]"}`}>
                {busy === p.id ? "..." : p.enabled ? "✅ مُفعّلة" : "تفعيل"}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
