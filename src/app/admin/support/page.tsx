"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, RefreshCw, Send, CheckCircle2, MessageCircle, ExternalLink } from "lucide-react";

type Msg = { dir: string; text: string; created_at: string };
type Req = { psid: string; page_id: string; name: string | null; last_text: string | null; status: string; updated_at: string; messages?: Msg[] };

export default function SupportInbox() {
  const [reqs, setReqs] = useState<Req[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAll, setShowAll] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [remindMsg, setRemindMsg] = useState("");
  const [reminding, setReminding] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setErr("");
    try {
      const r = await fetch(`/api/bot/support?status=${showAll ? "all" : "open"}`, { cache: "no-store" });
      const d = await r.json();
      if (!r.ok) setErr(d.error || "تعذّر التحميل"); else setReqs(d.requests || []);
    } catch { setErr("تعذّر التحميل"); }
    setLoading(false);
  }, [showAll]);
  useEffect(() => { load(); }, [load]);

  async function act(psid: string, action: string, pageId?: string, text?: string) {
    setBusy(psid + action);
    try {
      const r = await fetch("/api/bot/support", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, psid, pageId, text }),
      });
      if (r.ok) { if (action === "reply") setDraft((d) => ({ ...d, [psid]: "" })); await load(); }
      else { const d = await r.json(); setErr(d.error || "فشل"); }
    } finally { setBusy(null); }
  }

  async function remindAll() {
    setReminding(true); setRemindMsg(""); setErr("");
    try {
      const r = await fetch("/api/admin/bot/handoff-reminder", { method: "POST", headers: { "content-type": "application/json" } });
      const d = await r.json();
      if (!r.ok) setErr(d.error || "تعذّر الإرسال");
      else setRemindMsg(`تم إرسال تذكير لـ ${d.sent} زبون (ضمن مهلة 7 أيام) من أصل ${d.open_total} محادثة مفتوحة.`);
    } catch { setErr("تعذّر الإرسال"); }
    setReminding(false);
  }

  const ago = (iso: string) => { const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000); if (m < 1) return "الآن"; if (m < 60) return `قبل ${m} د`; const h = Math.round(m / 60); return h < 24 ? `قبل ${h} س` : `قبل ${Math.round(h / 24)} يوم`; };

  return (
    <div className="max-w-3xl mx-auto p-5 text-[var(--text)]" dir="rtl">
      <div className="flex items-center justify-between mb-2">
        <h1 className="text-2xl font-black flex items-center gap-2"><MessageCircle className="text-purple-400" /> طلبات الدعم (مسنجر)</h1>
        <div className="flex gap-2">
          <button onClick={() => setShowAll((s) => !s)} className="px-3 py-2 rounded-xl bg-white/5 border border-[var(--border)] text-[var(--muted)] text-sm">{showAll ? "المفتوحة فقط" : "عرض الكل"}</button>
          <button onClick={remindAll} disabled={reminding} className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-400 text-sm disabled:opacity-50">{reminding ? <Loader2 size={15} className="animate-spin" /> : <Send size={14} />} تذكير تلقائي للكل</button>
          <button onClick={load} className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-purple-500/10 border border-purple-500/20 text-purple-400 text-sm"><RefreshCw size={15} /> تحديث</button>
        </div>
      </div>
      <p className="text-[var(--muted)] text-sm mb-3">الزبائن اللي طلبوا موظفاً عبر مسنجر. ردّ عليهم مباشرة من هنا 👇</p>
      {remindMsg && <div className="mb-4 p-3 rounded-xl bg-green-500/10 border border-green-500/20 text-green-400 text-sm">✅ {remindMsg}</div>}

      {err && <div className="mb-4 p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 text-sm">⚠️ {err}</div>}
      {loading ? (
        <div className="flex justify-center py-16 text-[var(--muted)]"><Loader2 className="animate-spin" /></div>
      ) : reqs.length === 0 ? (
        <div className="text-center text-[var(--muted)] py-16 text-sm">ما فيش طلبات {showAll ? "" : "مفتوحة"} حالياً ✅</div>
      ) : (
        <div className="space-y-3">
          {reqs.map((q) => (
            <div key={q.psid} className="p-4 rounded-2xl bg-[var(--surface)] border border-purple-500/15">
              <div className="flex items-center justify-between gap-3 mb-2 flex-wrap">
                <div className="min-w-0">
                  <p className="font-bold text-[var(--text)] flex items-center gap-1.5">
                    {q.name || (q.page_id?.startsWith("wa:") ? "زبون واتساب" : "زبون مسنجر")}
                    <span className={`text-[10px] px-1.5 py-0.5 rounded-md ${q.page_id?.startsWith("wa:") ? "bg-green-500/15 text-green-400" : "bg-blue-500/15 text-blue-400"}`}>{q.page_id?.startsWith("wa:") ? "واتساب" : "مسنجر"}</span>
                  </p>
                  <p className="text-[var(--muted-2)] text-xs mt-0.5">{q.last_text || "—"} · {ago(q.updated_at)}</p>
                  <p className="text-[var(--muted-2)] text-[11px] mt-0.5 font-mono" dir="ltr">{q.page_id?.startsWith("wa:") ? `📞 +${q.psid}` : `PSID: ${q.psid}`}</p>
                </div>
                <div className="flex items-center gap-2">
                  <a href={q.page_id?.startsWith("wa:") ? `https://wa.me/${q.psid}` : `https://business.facebook.com/latest/inbox/all?asset_id=${q.page_id}&selected_item_id=${q.psid}`} target="_blank" rel="noreferrer"
                    className="text-xs px-3 py-1.5 rounded-xl bg-blue-500/15 text-blue-400 border border-blue-500/30 flex items-center gap-1.5">
                    <ExternalLink size={13} /> فتح المحادثة
                  </a>
                  <span className={`shrink-0 text-xs px-2.5 py-1 rounded-full border ${q.status === "open" ? "bg-amber-500/15 text-amber-400 border-amber-500/30" : "bg-green-500/15 text-green-400 border-green-500/30"}`}>
                    {q.status === "open" ? "مفتوح" : "منجز"}
                  </span>
                </div>
              </div>
              {(q.messages && q.messages.length > 0) ? (
                <div className="mb-3 p-2.5 rounded-xl bg-black/20 border border-[var(--border)] max-h-52 overflow-y-auto flex flex-col gap-1.5">
                  {q.messages.map((m, i) => (
                    <div key={i} className={`max-w-[80%] px-3 py-1.5 rounded-xl text-sm leading-relaxed whitespace-pre-wrap break-words ${m.dir === "in" ? "self-start bg-white/8 text-[var(--text)]" : "self-end bg-purple-600/80 text-white"}`}>
                      {m.text}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="mb-3 text-[var(--muted-2)] text-xs">— لا توجد رسائل محفوظة بعد (الزبون طلب موظفاً عبر زر). اكتب له وابدأ المحادثة 👇</div>
              )}
              <div className="flex gap-2 items-end">
                <textarea
                  value={draft[q.psid] || ""} onChange={(e) => setDraft((d) => ({ ...d, [q.psid]: e.target.value }))}
                  rows={1} placeholder="اكتب ردّك للزبون…"
                  className="flex-1 resize-none px-3 py-2.5 rounded-xl bg-white/5 border border-[var(--border)] text-sm focus:outline-none focus:border-purple-400" />
                <button onClick={() => act(q.psid, "reply", q.page_id, draft[q.psid])} disabled={busy === q.psid + "reply" || !(draft[q.psid] || "").trim()}
                  className="shrink-0 w-11 h-11 rounded-xl bg-gradient-to-br from-purple-600 to-blue-500 text-white flex items-center justify-center disabled:opacity-40">
                  {busy === q.psid + "reply" ? <Loader2 size={17} className="animate-spin" /> : <Send size={17} className="-scale-x-100" />}
                </button>
                {q.status === "open" && (
                  <button onClick={() => act(q.psid, "resolve")} title="تمّت المساعدة" disabled={busy === q.psid + "resolve"}
                    className="shrink-0 w-11 h-11 rounded-xl bg-green-500/10 border border-green-500/30 text-green-400 flex items-center justify-center">
                    <CheckCircle2 size={18} />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
