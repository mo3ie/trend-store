"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X, Send, MessageCircle } from "lucide-react";
import { supabase } from "@/lib/supabaseClient";

/**
 * Chat window about one store order — the customer (/orders) and the staff (/admin/orders)
 * open the same window. Customer calls go with the session cookie, staff calls with
 * the Bearer token. Refreshes every 5 s while open; the other side gets a bell + phone
 * push for each message (server side, lib/orderChat.ts).
 */
type Msg = { id: string; sender: "admin" | "customer"; body: string; created_at: string; read_at: string | null };

export default function OrderChat({
  orderId, side, title, onClose, lang = "ar",
}: {
  orderId: string;
  side: "admin" | "customer";
  title?: string;
  onClose: () => void;
  lang?: "ar" | "en";
}) {
  const ar = lang !== "en";
  const t = (a: string, e: string) => (ar ? a : e);
  const [msgs, setMsgs] = useState<Msg[] | null>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  const base = side === "admin" ? `/api/admin/orders/${orderId}/messages` : `/api/orders/${orderId}/messages`;

  async function headers(): Promise<Record<string, string>> {
    const h: Record<string, string> = { "Content-Type": "application/json" };
    if (side === "admin") {
      const { data: { session } } = await supabase.auth.getSession();
      if (session?.access_token) h.Authorization = `Bearer ${session.access_token}`;
    }
    return h;
  }

  useEffect(() => {
    let dead = false;
    async function load() {
      try {
        const r = await fetch(base, { headers: await headers(), cache: "no-store" });
        const d = await r.json();
        if (dead) return;
        if (!r.ok) { setErr(d.error || t("تعذّر تحميل المحادثة", "Couldn't load the chat")); setMsgs((m) => m || []); return; }
        setMsgs((prev) => (prev && prev.length === d.length && prev[prev.length - 1]?.id === d[d.length - 1]?.id ? prev : d));
      } catch { if (!dead) setMsgs((m) => m || []); }
    }
    load();
    const iv = setInterval(() => { if (document.visibilityState === "visible") load(); }, 5000);
    return () => { dead = true; clearInterval(iv); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base]);

  useEffect(() => { endRef.current?.scrollIntoView({ block: "end" }); }, [msgs]);

  useEffect(() => {
    document.body.classList.add("sheet-open");
    return () => document.body.classList.remove("sheet-open");
  }, []);

  async function send() {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true); setErr("");
    try {
      const r = await fetch(base, { method: "POST", headers: await headers(), body: JSON.stringify({ body }) });
      const d = await r.json();
      if (!r.ok) { setErr(d.error || t("لم تُرسل الرسالة", "Message not sent")); return; }
      setMsgs((m) => [...(m || []), d]);
      setText("");
    } catch { setErr(t("لم تُرسل الرسالة", "Message not sent")); }
    finally { setSending(false); }
  }

  const mine = (m: Msg) => m.sender === side;
  const fmt = (iso: string) => new Date(iso).toLocaleString(ar ? "ar-LY" : "en-GB", { hour: "2-digit", minute: "2-digit", day: "numeric", month: "short" });

  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-[80] bg-black/70 backdrop-blur-sm flex items-end md:items-center justify-center p-0 md:p-4"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }} dir={ar ? "rtl" : "ltr"}>
      <div className="w-full md:w-[440px] h-[85vh] md:h-[640px] flex flex-col bg-[var(--surface,#11162a)] text-[var(--text,#fff)] border border-purple-500/30 rounded-t-3xl md:rounded-3xl overflow-hidden shadow-[0_24px_60px_rgba(0,0,0,0.5)] pb-[env(safe-area-inset-bottom)]">
        <div className="flex items-center gap-3 px-5 py-4 border-b border-purple-500/20 shrink-0">
          <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-purple-500 to-blue-500 flex items-center justify-center text-white"><MessageCircle size={18} /></span>
          <div className="flex-1 min-w-0">
            <p className="font-bold text-sm truncate">{title || (side === "customer" ? t("مراسلة محل ترند", "Chat with Trend") : t("مراسلة الزبون", "Chat with customer"))}</p>
            <p className="text-xs text-[var(--muted-2,#9aa)] font-mono">#{orderId.slice(0, 8).toUpperCase()}</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-white/10" aria-label={t("إغلاق", "Close")}><X size={20} /></button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-2.5">
          {msgs === null && <div className="flex justify-center py-10"><span className="w-6 h-6 border-2 border-purple-500/30 border-t-purple-500 rounded-full animate-spin" /></div>}
          {msgs?.length === 0 && (
            <p className="text-center text-sm text-[var(--muted-2,#9aa)] py-10 leading-relaxed">
              {side === "customer"
                ? t("عندك سؤال عن طلبك؟ اكتب لنا هنا ونرد عليك في أقرب وقت.", "Questions about your order? Write here and we'll reply soon.")
                : t("لا توجد رسائل بعد. اكتب للزبون — يصله إشعار على هاتفه.", "No messages yet. Write to the customer — they get a phone notification.")}
            </p>
          )}
          {msgs?.map((m) => (
            <div key={m.id} className={`flex ${mine(m) ? "justify-start" : "justify-end"}`}>
              <div className={`max-w-[80%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap break-words ${mine(m) ? "bg-gradient-to-br from-purple-600 to-blue-600 text-white rounded-ss-md" : "bg-white/10 border border-white/10 rounded-se-md"}`}>
                {!mine(m) && <p className="text-[11px] font-bold text-purple-300 mb-0.5">{m.sender === "admin" ? t("محل ترند", "Trend store") : t("الزبون", "Customer")}</p>}
                {m.body}
                <p className={`text-[10px] mt-1 ${mine(m) ? "text-white/70" : "text-[var(--muted-2,#9aa)]"}`}>
                  {fmt(m.created_at)}{mine(m) && m.read_at ? ` · ${t("مقروءة", "seen")}` : ""}
                </p>
              </div>
            </div>
          ))}
          <div ref={endRef} />
        </div>

        {err && <p className="px-4 pb-1 text-xs text-red-400">⚠️ {err}</p>}
        <div className="flex items-end gap-2 p-3 border-t border-purple-500/20 shrink-0">
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={1} maxLength={1000}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }}
            placeholder={t("اكتب رسالتك…", "Type a message…")}
            className="flex-1 resize-none max-h-32 px-4 py-2.5 rounded-2xl bg-white/5 border border-white/10 text-sm focus:outline-none focus:border-purple-400" />
          <button onClick={send} disabled={!text.trim() || sending}
            className="w-11 h-11 shrink-0 rounded-2xl bg-gradient-to-br from-purple-600 to-blue-500 text-white flex items-center justify-center disabled:opacity-40" aria-label={t("إرسال", "Send")}>
            {sending ? <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" /> : <Send size={17} className={ar ? "-scale-x-100" : ""} />}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
