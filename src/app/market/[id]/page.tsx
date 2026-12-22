"use client";

import { use, useEffect, useRef, useState } from "react";
import { cdnImg } from "@/lib/img";
import { ArrowRight, ShieldCheck, Stethoscope, BatteryMedium, MapPin, Loader2, Lock, Store, Handshake, Truck, BadgeCheck } from "lucide-react";
import WalletModal from "@/components/WalletModal";
import { COND } from "@/lib/marketShared";

type Data = {
  listing: { id: string; title: string; category: string; brand: string | null; model: string | null; storage: string | null; color: string | null; condition: string; battery_health: number | null; price: number; description: string | null; images: string[]; city: string | null; status: string; created_at: string; views: number; reject_reason?: string | null;
    sale_type?: string; start_price?: number | null; bid_increment?: number | null; buy_now_price?: number | null; reserve_price?: number | null; current_bid?: number | null; bids_count?: number | null; auction_ends_at?: string | null; complete_deadline?: string | null; winner_id?: string | null };
  owner: boolean; seller: { name: string; since: string | null; completed_sales: number };
  report: { id: string; score: number; created_at: string } | null; protection_days: number;
  isWinner?: boolean; bid_deposit?: number; auction_complete_hours?: number;
};

function timeLeft(iso: string | null | undefined): string {
  if (!iso) return "";
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return "انتهى";
  const d = Math.floor(ms / 864e5), h = Math.floor((ms % 864e5) / 36e5), m = Math.floor((ms % 36e5) / 6e4);
  return d > 0 ? `${d} يوم ${h} ساعة` : h > 0 ? `${h} ساعة ${m} دقيقة` : `${m} دقيقة`;
}
const DELIV = [
  { id: "store", Icon: Store, t: "التسليم والفحص في المحل", d: "البائع يجيب الجهاز للمحل، نفحصوه قدامك — الأضمن" },
  { id: "meet", Icon: Handshake, t: "لقاء مباشر", d: "تتفقوا على مكان، وتأكد الاستلام من التطبيق" },
  { id: "courier", Icon: Truck, t: "توصيل", d: "البائع يرسله مع شركة توصيل" },
];

export default function ListingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [d, setD] = useState<Data | null>(null);
  const [missing, setMissing] = useState(false);
  const [img, setImg] = useState(0);
  const [deliv, setDeliv] = useState("store");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [topup, setTopup] = useState(false);
  const [topupAmt, setTopupAmt] = useState(0);
  const [bid, setBid] = useState("");
  const retryRef = useRef<() => void>(() => {});

  const reload = () => fetch(`/api/market/listings/${id}`).then(async (r) => { if (!r.ok) setMissing(true); else setD(await r.json()); });
  useEffect(() => { reload(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const buy = async () => {
    setBusy(true); setErr("");
    const r = await fetch("/api/market/buy", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ listing_id: id, delivery: deliv }) });
    const j = await r.json();
    setBusy(false);
    if (r.status === 401) { window.location.href = `/login?next=/market/${id}`; return; }
    if (j.code === "INSUFFICIENT") { setTopupAmt(d?.listing.price || 0); retryRef.current = buy; setTopup(true); return; }
    if (!r.ok) { setErr(j.error || "تعذّر الشراء"); return; }
    window.location.href = `/market/order/${j.orderId}`;
  };

  const auction = async (action: string, body: Record<string, unknown> = {}) => {
    setBusy(true); setErr("");
    const r = await fetch("/api/market/auction", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, listing_id: id, ...body }) });
    const j = await r.json();
    setBusy(false);
    if (r.status === 401) { window.location.href = `/login?next=/market/${id}`; return; }
    if (j.code === "INSUFFICIENT") {
      const dep = d?.bid_deposit ?? 100;
      setTopupAmt(action === "bid" ? dep : Math.max(0, Number(d?.listing.current_bid || 0) - dep));
      retryRef.current = () => auction(action, body); setTopup(true); return;
    }
    if (!r.ok) { setErr(j.error || "تعذّر الإجراء"); return; }
    if (action === "complete" && j.orderId) { window.location.href = `/market/order/${j.orderId}`; return; }
    setBid(""); reload();
  };

  if (missing) return <div dir="rtl" className="gp-wrap"><div className="gp-panel p-10 text-center">الإعلان غير موجود.</div></div>;
  if (!d) return <div className="flex justify-center py-24"><Loader2 className="animate-spin" /></div>;
  const l = d.listing;
  const isAuction = l.sale_type === "auction";
  const deposit = d.bid_deposit ?? 100;
  const minNext = l.current_bid != null ? Number(l.current_bid) + Number(l.bid_increment || 10) : Number(l.start_price ?? l.price);
  const openEnded = isAuction && !l.auction_ends_at;

  return (
    <div dir="rtl" className="min-h-screen flex flex-col">
      <header className="gp-top flex items-center gap-4 px-6 py-4">
        <a href="/market" className="text-[var(--muted)] hover:text-[var(--text)]"><ArrowRight size={20} /></a>
        <h1 className="text-lg font-bold truncate">{l.title}</h1>
      </header>
      <div className="gp-wrap w-full">
        <div className="mk-detail">
          <section className="gp-panel p-3">
            <div className="mk-main-img">{l.images[img] && <img src={cdnImg(l.images[img], 800)} alt={l.title} />}</div>
            {l.images.length > 1 && <div className="gp-thumbs">{l.images.map((s, i) => <button key={i} className={img === i ? "on" : ""} onClick={() => setImg(i)}><img src={cdnImg(s, 150)} alt="" loading="lazy" /></button>)}</div>}
          </section>

          <section className="space-y-4">
            <div className="gp-panel p-5 space-y-3">
              <span className="gp-chip">{l.category}</span>{isAuction && <span className="gp-chip" style={{ marginInlineStart: 6 }}>🔨 مزاد</span>}
              <h2 className="text-xl font-black">{l.title}</h2>
              {isAuction ? (
                <div className="space-y-1">
                  <div className="text-xs text-[var(--muted)]">{l.current_bid != null ? "أعلى مزايدة حالياً" : "سعر البداية"}</div>
                  <div className="text-3xl font-black text-amber-300">{Number(l.current_bid ?? l.start_price ?? l.price).toLocaleString("ar-LY")} <span className="text-base font-normal">د.ل</span></div>
                  <div className="text-xs text-[var(--muted)]">{l.bids_count || 0} مزايدة{l.auction_ends_at ? ` · يتبقّى: ${timeLeft(l.auction_ends_at)}` : " · مزاد مفتوح"}{l.buy_now_price ? ` · اشترِ الآن بـ ${Number(l.buy_now_price).toLocaleString("ar-LY")} د.ل` : ""}</div>
                </div>
              ) : (
                <div className="text-3xl font-black">{l.price} <span className="text-base font-normal">د.ل</span></div>
              )}
              <dl className="mk-specs">
                <div><dt>الحالة</dt><dd>{COND[l.condition]}</dd></div>
                {l.brand && <div><dt>الماركة</dt><dd>{l.brand}</dd></div>}
                {l.model && <div><dt>الموديل</dt><dd>{l.model}</dd></div>}
                {l.storage && <div><dt>السعة</dt><dd>{l.storage}</dd></div>}
                {l.color && <div><dt>اللون</dt><dd>{l.color}</dd></div>}
                {l.battery_health && <div><dt>البطارية</dt><dd><BatteryMedium size={13} className="inline" /> {l.battery_health}%</dd></div>}
                {l.city && <div><dt>المدينة</dt><dd><MapPin size={13} className="inline" /> {l.city}</dd></div>}
              </dl>
              {d.report && (
                <a href={`/diagnose/r/${d.report.id}`} target="_blank" className="mk-report"><Stethoscope size={16} /> تقرير فحص الجهاز: <b>{d.report.score}/100</b> — اعرض التقرير</a>
              )}
              {l.description && <p className="text-sm leading-7 whitespace-pre-line text-[var(--muted)]">{l.description}</p>}
              <p className="text-xs text-[var(--muted)]">البائع: <b>{d.seller.name}</b> · {d.seller.completed_sales} بيعة مكتملة · {l.views} مشاهدة</p>
            </div>

            {d.owner ? (
              <div className="gp-panel p-5 text-sm space-y-2">
                <p>هذا إعلانك — الحالة: <b>{({ pending: "قيد المراجعة", active: isAuction ? "مزاد شغّال" : "منشور", reserved: "محجوز (عليه طلب)", sold: "مباع", rejected: "مرفوض", removed: "محذوف", ended: "انتهى المزاد — بانتظار دفع الفائز" } as Record<string, string>)[l.status]}</b></p>
                {isAuction && l.status === "active" && <p className="text-[var(--muted)]">{l.bids_count || 0} مزايدة · أعلى مزايدة {Number(l.current_bid ?? l.start_price).toLocaleString("ar-LY")} د.ل</p>}
                {l.reject_reason && <p className="text-red-400">سبب الرفض: {l.reject_reason}</p>}
                {isAuction && l.status === "active" && openEnded && (
                  <button onClick={() => auction("close")} disabled={busy} className="gp-btn gp-btn-main text-sm w-full">{busy ? <Loader2 className="animate-spin" size={16} /> : null} إنهاء المزاد الآن واختيار الفائز</button>
                )}
                {err && <p className="text-red-400 text-sm">{err}</p>}
                <a href="/market/me" className="gp-btn gp-btn-ghost text-sm">إدارة إعلاناتي</a>
              </div>
            ) : isAuction ? (
              l.status === "active" ? (
                <div className="gp-panel p-5 space-y-3">
                  <h3 className="font-bold">المزاد {l.auction_ends_at ? `· يتبقّى ${timeLeft(l.auction_ends_at)}` : "· مفتوح"}</h3>
                  <div className="text-sm text-[var(--muted)]">أقل مزايدة تالية: <b className="text-amber-300">{minNext.toLocaleString("ar-LY")} د.ل</b></div>
                  <input className="w-full px-4 py-3 rounded-xl bg-black/15 border border-white/15 text-sm outline-none focus:border-amber-300/60" inputMode="numeric" value={bid} onChange={(e) => setBid(e.target.value.replace(/\D/g, ""))} placeholder={`${minNext} أو أكثر`} />
                  <button onClick={() => auction("bid", { amount: Number(bid) })} disabled={busy || !bid} className="gp-btn gp-btn-main w-full">{busy ? <Loader2 className="animate-spin" size={18} /> : null} زايد — عربون {deposit} د.ل</button>
                  {l.buy_now_price ? <button onClick={() => auction("bid", { amount: Number(l.buy_now_price) })} disabled={busy} className="gp-btn gp-btn-ghost w-full">⚡ اشترِ الآن بـ {Number(l.buy_now_price).toLocaleString("ar-LY")} د.ل</button> : null}
                  {err && <p className="text-red-400 text-sm">{err}</p>}
                  <ul className="mk-guarantee">
                    <li><ShieldCheck size={15} /> عربون <b>{deposit} د.ل</b> يتحجز من محفظتك عند المزايدة، ويرجع كامل لو ما فزتش.</li>
                    <li><BadgeCheck size={15} /> لو فزت، العربون <b>يُخصم من السعر</b> وتكمّل الدفع خلال {d.auction_complete_hours ?? 48} ساعة — لو ما كمّلتش <b>يُصادَر</b>.</li>
                  </ul>
                </div>
              ) : l.status === "ended" && d.isWinner ? (
                <div className="gp-panel p-5 space-y-3">
                  <h3 className="font-bold text-amber-300">🏆 فزت بالمزاد!</h3>
                  <p className="text-sm">السعر النهائي <b>{Number(l.current_bid).toLocaleString("ar-LY")} د.ل</b> — عربونك {deposit} د.ل يُخصم، تدفع الباقي: <b>{Math.max(0, Number(l.current_bid) - deposit).toLocaleString("ar-LY")} د.ل</b></p>
                  {l.complete_deadline && <p className="text-xs text-amber-200/80">أكمل الدفع خلال: {timeLeft(l.complete_deadline)}</p>}
                  <h4 className="text-sm font-bold">طريقة الاستلام</h4>
                  {DELIV.map(({ id: k, Icon, t, d: desc }) => (
                    <button key={k} onClick={() => setDeliv(k)} className={`mk-opt ${deliv === k ? "on" : ""}`}><Icon size={18} /><span><b>{t}</b><small>{desc}</small></span></button>
                  ))}
                  <button onClick={() => auction("complete", { delivery: deliv })} disabled={busy} className="gp-btn gp-btn-main w-full">{busy ? <Loader2 className="animate-spin" size={18} /> : <Lock size={18} />} أكمل الدفع بضمان ترند</button>
                  {err && <p className="text-red-400 text-sm">{err}</p>}
                </div>
              ) : (
                <div className="gp-panel p-5 text-center font-bold">{l.status === "ended" ? "انتهى المزاد وفاز مزايد آخر — عربونك رجع لمحفظتك." : l.status === "reserved" ? "الجهاز محجوز" : "انتهى المزاد"}</div>
              )
            ) : l.status === "active" ? (
              <div className="gp-panel p-5 space-y-3">
                <h3 className="font-bold">طريقة الاستلام</h3>
                {DELIV.map(({ id: k, Icon, t, d: desc }) => (
                  <button key={k} onClick={() => setDeliv(k)} className={`mk-opt ${deliv === k ? "on" : ""}`}>
                    <Icon size={18} /><span><b>{t}</b><small>{desc}</small></span>
                  </button>
                ))}
                <button onClick={buy} disabled={busy} className="gp-btn gp-btn-main w-full">{busy ? <Loader2 className="animate-spin" size={18} /> : <Lock size={18} />} اشتري بضمان ترند — {l.price} د.ل</button>
                {err && <p className="text-red-400 text-sm">{err}</p>}
                <ul className="mk-guarantee">
                  <li><ShieldCheck size={15} /> المبلغ يتحجز من محفظتك عند ترند — ما يوصلش للبائع لين تأكد الاستلام.</li>
                  <li><BadgeCheck size={15} /> بعد التسليم عندك <b>{d.protection_days} أيام</b> تفحص الجهاز. فيه مشكلة؟ افتح نزاع والمبلغ يتجمّد.</li>
                </ul>
              </div>
            ) : (
              <div className="gp-panel p-5 text-center font-bold">{l.status === "reserved" ? "الجهاز محجوز لمشتري آخر" : "الجهاز اتباع"}</div>
            )}
          </section>
        </div>
      </div>
      {topup && <WalletModal onClose={() => setTopup(false)} payAmount={topupAmt || l.price} payLabel={isAuction ? `مزاد: ${l.title}` : `شراء: ${l.title}`} onPaid={() => { setTopup(false); retryRef.current(); }} />}
    </div>
  );
}
