"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, Camera, Loader2, X, Stethoscope, ShieldCheck } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { COND } from "@/lib/marketShared";

const CATS = ["هواتف", "آيباد وتابلت", "لابتوبات", "ساعات", "سماعات", "بلايستيشن", "أخرى"];

type Cfg = { commission_pct: number; protection_days: number; min_price: number; bid_deposit: number; auction_complete_hours: number };

export default function SellPage() {
  const { user, loading } = useAuth();
  const [f, setF] = useState({ title: "", category: "هواتف", brand: "", model: "", storage: "", color: "", condition: "good", battery_health: "", price: "", city: "", description: "", diag_report_id: "" });
  const [images, setImages] = useState<string[]>([]);
  const [up, setUp] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState(false);
  const [saleType, setSaleType] = useState<"fixed" | "auction">("fixed");
  const [auc, setAuc] = useState({ bid_increment: "10", buy_now_price: "", reserve_price: "", auction_ends_at: "" });
  const [agree, setAgree] = useState(false);
  const [cfg, setCfg] = useState<Cfg | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const set = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }));
  const setA = (k: keyof typeof auc, v: string) => setAuc((p) => ({ ...p, [k]: v }));

  useEffect(() => { if (!loading && !user) window.location.href = "/login?next=/market/sell"; }, [loading, user]);
  useEffect(() => { fetch("/api/market/settings").then((r) => r.json()).then(setCfg).catch(() => {}); }, []);

  const upload = async (files: FileList | null) => {
    for (const file of Array.from(files || []).slice(0, 8 - images.length)) {
      setUp((n) => n + 1);
      const fd = new FormData(); fd.append("file", file);
      const r = await fetch("/api/market/upload", { method: "POST", body: fd });
      const d = await r.json();
      if (d.url) setImages((p) => [...p, d.url]); else setErr(d.error || "فشل رفع صورة");
      setUp((n) => n - 1);
    }
  };

  const submit = async () => {
    if (!agree) { setErr("لازم توافق على شروط النشر أولاً"); return; }
    setErr(""); setBusy(true);
    const report = f.diag_report_id.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)?.[0] || "";
    const payload = saleType === "auction"
      ? { ...f, diag_report_id: report, images, sale_type: "auction", start_price: f.price, bid_increment: auc.bid_increment, buy_now_price: auc.buy_now_price || null, reserve_price: auc.reserve_price || null, auction_ends_at: auc.auction_ends_at ? new Date(auc.auction_ends_at).toISOString() : null, agree_terms: true }
      : { ...f, diag_report_id: report, images, sale_type: "fixed", agree_terms: true };
    const r = await fetch("/api/market/listings", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
    const d = await r.json();
    setBusy(false);
    if (!r.ok) setErr(d.error || "تعذّر النشر"); else setDone(true);
  };

  if (done) return (
    <div dir="rtl" className="gp-wrap gp-narrow"><div className="gp-panel p-8 text-center space-y-3">
      <ShieldCheck size={44} className="mx-auto text-green-400" />
      <h2 className="text-xl font-bold">وصل إعلانك!</h2>
      <p className="text-[var(--muted)]">الإدارة تراجعه وينشر خلال ساعات. يوصلك إشعار.</p>
      <a href="/market/me" className="gp-btn gp-btn-main">إعلاناتي</a>
    </div></div>
  );

  const inp = "w-full px-4 py-3 rounded-xl bg-black/15 border border-white/15 text-[var(--text)] text-sm outline-none focus:border-cyan-300/60";
  return (
    <div dir="rtl" className="min-h-screen flex flex-col">
      <header className="gp-top flex items-center gap-4 px-6 py-4">
        <a href="/market" className="text-[var(--muted)] hover:text-[var(--text)]"><ArrowRight size={20} /></a>
        <h1 className="text-lg font-bold">بيع جهازك</h1>
      </header>
      <div className="gp-wrap gp-narrow w-full space-y-4">
        <section className="gp-panel p-5 space-y-3">
          <h2 className="font-bold">الصور <small className="text-[var(--muted)] font-normal">(2 على الأقل — من كل الجهات والشاشة شغالة)</small></h2>
          <div className="mk-upl">
            {images.map((u, i) => <div key={u} className="mk-upl-i"><img src={u} alt="" /><button onClick={() => setImages(images.filter((_, j) => j !== i))}><X size={14} /></button></div>)}
            {images.length < 8 && <button className="mk-upl-add" onClick={() => fileRef.current?.click()}>{up ? <Loader2 className="animate-spin" /> : <Camera />}<span>أضف صور</span></button>}
          </div>
          <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => upload(e.target.files)} />
        </section>

        <section className="gp-panel p-5 space-y-3">
          <h2 className="font-bold">طريقة البيع</h2>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setSaleType("fixed")} className={`py-3 rounded-xl border text-sm font-semibold ${saleType === "fixed" ? "border-cyan-300/70 bg-cyan-400/10 text-cyan-200" : "border-white/15 text-[var(--muted)]"}`}>💲 سعر ثابت</button>
            <button type="button" onClick={() => setSaleType("auction")} className={`py-3 rounded-xl border text-sm font-semibold ${saleType === "auction" ? "border-amber-300/70 bg-amber-400/10 text-amber-200" : "border-white/15 text-[var(--muted)]"}`}>🔨 مزاد</button>
          </div>
          {saleType === "auction" && (
            <p className="text-xs text-amber-200/80 leading-6 bg-amber-400/5 border border-amber-400/20 rounded-xl p-3">
              في المزاد: كل مزايد يدفع عربون <b>{cfg?.bid_deposit ?? 100} د.ل</b> للمشاركة. يرجع كامل لو ما فازش. الفائز عربونه <b>يُخصم من السعر</b> (يدفع الباقي من الموقع)، ولو ما كمّلش الدفع خلال <b>{cfg?.auction_complete_hours ?? 48} ساعة</b> <b>يُصادَر العربون</b>.
            </p>
          )}
        </section>

        <section className="gp-panel p-5 grid sm:grid-cols-2 gap-3">
          <label className="sm:col-span-2 text-sm">اسم الجهاز *<input className={inp} value={f.title} onChange={(e) => set("title", e.target.value)} placeholder="مثلاً: iPhone 13 Pro 256GB أزرق" /></label>
          <label className="text-sm">النوع<select className={inp} value={f.category} onChange={(e) => set("category", e.target.value)}>{CATS.map((c) => <option key={c}>{c}</option>)}</select></label>
          <label className="text-sm">الحالة *<select className={inp} value={f.condition} onChange={(e) => set("condition", e.target.value)}>{Object.entries(COND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label className="text-sm">الماركة<input className={inp} value={f.brand} onChange={(e) => set("brand", e.target.value)} placeholder="Apple" /></label>
          <label className="text-sm">الموديل<input className={inp} value={f.model} onChange={(e) => set("model", e.target.value)} placeholder="13 Pro" /></label>
          <label className="text-sm">السعة<input className={inp} value={f.storage} onChange={(e) => set("storage", e.target.value)} placeholder="256GB" /></label>
          <label className="text-sm">اللون<input className={inp} value={f.color} onChange={(e) => set("color", e.target.value)} /></label>
          <label className="text-sm">صحة البطارية %<input className={inp} inputMode="numeric" value={f.battery_health} onChange={(e) => set("battery_health", e.target.value.replace(/\D/g, "").slice(0, 3))} /></label>
          <label className="text-sm">المدينة<input className={inp} value={f.city} onChange={(e) => set("city", e.target.value)} placeholder="طرابلس" /></label>
          <label className="sm:col-span-2 text-sm">{saleType === "auction" ? "سعر البداية (د.ل) *" : "السعر (د.ل) *"}<input className={inp} inputMode="numeric" value={f.price} onChange={(e) => set("price", e.target.value.replace(/\D/g, ""))} /></label>
          {saleType === "auction" && <>
            <label className="text-sm">مقدار كل مزايدة (د.ل)<input className={inp} inputMode="numeric" value={auc.bid_increment} onChange={(e) => setA("bid_increment", e.target.value.replace(/\D/g, ""))} placeholder="10" /></label>
            <label className="text-sm">نهاية المزاد (اختياري)<input className={inp} type="datetime-local" value={auc.auction_ends_at} onChange={(e) => setA("auction_ends_at", e.target.value)} /></label>
            <label className="text-sm">سعر «اشترِ الآن» (اختياري)<input className={inp} inputMode="numeric" value={auc.buy_now_price} onChange={(e) => setA("buy_now_price", e.target.value.replace(/\D/g, ""))} placeholder="يُنهي المزاد فوراً" /></label>
            <label className="text-sm">السعر الأدنى للبيع (اختياري)<input className={inp} inputMode="numeric" value={auc.reserve_price} onChange={(e) => setA("reserve_price", e.target.value.replace(/\D/g, ""))} placeholder="ما يُباع بأقل منه" /></label>
            <p className="sm:col-span-2 text-xs text-[var(--muted)]">اتركها فارغة لو تبي مزاد مفتوح تقفله بنفسك، أو حدّد وقت نهاية (أقصى 14 يوم). سعر البداية لازم يكون {cfg?.bid_deposit ?? 100} د.ل على الأقل (قيمة العربون).</p>
          </>}
          <label className="sm:col-span-2 text-sm">الوصف<textarea className={inp} rows={4} value={f.description} onChange={(e) => set("description", e.target.value)} placeholder="فيه خدوش؟ تبدّل فيه شي؟ معاه علبة وشاحن؟" /></label>
          <label className="sm:col-span-2 text-sm flex flex-col gap-1">
            <span className="flex items-center gap-1"><Stethoscope size={14} /> رابط تقرير الفحص (اختياري — يزيد الثقة والسرعة في البيع)</span>
            <input className={inp} dir="ltr" value={f.diag_report_id} onChange={(e) => set("diag_report_id", e.target.value)} placeholder="https://www.trendstore-ly.com/diagnose/r/..." />
            <a href="/diagnose" target="_blank" className="text-cyan-400 text-xs underline">افحص جهازك الآن وانسخ رابط التقرير</a>
          </label>
        </section>

        <section className="gp-panel p-5 space-y-3">
          <h2 className="font-bold flex items-center gap-2"><ShieldCheck size={18} className="text-cyan-300" /> شروط النشر والبيع</h2>
          <ul className="text-sm text-[var(--muted)] leading-7 list-disc pr-5 space-y-1">
            <li>كل إعلان <b>يراجعه المحل</b> قبل النشر، ويُرفض لو مخالف أو بياناته ناقصة.</li>
            <li><b>عمولة السوق {cfg?.commission_pct ?? 5}%</b> تُخصم من مبلغ البائع عند إتمام البيع.</li>
            <li>المبلغ <b>محجوز عند ترند</b> (ضمان) من وقت الدفع، وما يتحوّلش للبائع إلا بعد تأكيد الاستلام.</li>
            <li>مدة فحص المشتري <b>{cfg?.protection_days ?? 3} أيام</b> بعد التسليم. يبدأ الضمان لمّا <b>المشتري يأكّد استلامه</b> أو البائع يؤكّد التسليم مع تعبئة طريقة البيع والمكان.</li>
            <li>لو أكّد طرف ولم يؤكّد الآخر خلال المدة → <b>الإدارة تتدخّل وتؤكّد</b> (بالتواصل بالأرقام).</li>
            <li>في المزاد: عربون <b>{cfg?.bid_deposit ?? 100} د.ل</b> لكل مزايد، يرجع لغير الفائز، ويُخصم من السعر للفائز، ويُصادَر لو الفائز ما كمّلش الدفع.</li>
            <li>النصب أو بيع جهاز غير مطابق للوصف أو مسروق → إيقاف الحساب واتخاذ الإجراء القانوني.</li>
            <li>عند أي نزاع، <b>قرار إدارة ترند نهائي</b> بعد مراجعة الطرفين.</li>
          </ul>
          <label className="flex items-start gap-2 text-sm cursor-pointer select-none">
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-1 w-4 h-4 accent-cyan-400" />
            <span>قرأت ووافقت على <b>جميع شروط النشر والبيع</b> أعلاه.</span>
          </label>
        </section>

        {err && <p className="text-red-400 text-sm text-center">{err}</p>}
        <button onClick={submit} disabled={busy || up > 0 || !agree} className="gp-btn gp-btn-main w-full">{busy ? <Loader2 className="animate-spin" size={18} /> : null} {saleType === "auction" ? "أرسل المزاد للمراجعة" : "أرسل الإعلان للمراجعة"}</button>
        <p className="text-xs text-[var(--muted)] text-center leading-6">لما يتباع جهازك، ترند تمسك المبلغ لين المشتري يستلم ويتأكد، وبعدها يتحوّل لمحفظتك مخصوم منه عمولة السوق.</p>
      </div>
    </div>
  );
}
