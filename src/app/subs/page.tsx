"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { Loader2, Check, X, ShieldCheck, Clock, Monitor, Sparkles, ArrowRight, MessageCircle, Mail, Wallet } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import WalletModal from "@/components/WalletModal";

type Plan = { label: string; days: number; price: number };
type Product = {
  id: string; name: string; tagline: string | null; price: number | null; currency: string | null;
  duration_days: number | null; kind: string | null; max_devices: number | null;
  emoji: string | null; color: string | null; logo_url: string | null; delivery_hours: number | null;
  plans: Plan[] | null;
};

export default function SubsStore() {
  const { user } = useAuth();
  const [items, setItems] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [pick, setPick] = useState<Product | null>(null);
  const [form, setForm] = useState({ name: "", contact: "", contact_type: "whatsapp" });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState("");
  const [balance, setBalance] = useState<number | null>(null);
  const [topup, setTopup] = useState<number | null>(null); // amount to top up, opens WalletModal
  const [planIdx, setPlanIdx] = useState(0);

  useEffect(() => {
    fetch("/api/subs/catalog").then((r) => r.json()).then((d) => setItems(Array.isArray(d.items) ? d.items : [])).finally(() => setLoading(false));
  }, []);

  const loadBalance = () => { if (user) fetch("/api/wallet").then((r) => r.json()).then((d) => setBalance(Number(d.balance) || 0)).catch(() => {}); };
  useEffect(() => { loadBalance(); }, [user]); // eslint-disable-line react-hooks/exhaustive-deps

  const open = (p: Product) => { setPick(p); setPlanIdx(0); setForm({ name: "", contact: "", contact_type: "whatsapp" }); setDone(false); setErr(""); };
  const close = () => { setPick(null); setDone(false); };

  // price/duration for a product's currently selected plan (or its base price)
  const planOf = (p: Product | null) => (p && p.plans && p.plans.length ? p.plans[Math.min(planIdx, p.plans.length - 1)] : null);
  const priceOf = (p: Product | null) => { const pl = planOf(p); return pl ? pl.price : p?.price ?? null; };
  const fromPrice = (p: Product) => (p.plans && p.plans.length ? Math.min(...p.plans.map((x) => x.price)) : p.price);

  const pay = async () => {
    if (!pick) return;
    if (!user) { window.location.href = `/login?next=/subs`; return; }
    if (!form.name.trim() || !form.contact.trim()) { setErr("اكتب اسمك ورقم الواتساب أو البريد"); return; }
    setBusy(true); setErr("");
    const r = await fetch("/api/subs/pay", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ product_id: pick.id, plan_index: planIdx, ...form }),
    });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (r.ok) { setDone(true); if (d.balance != null) setBalance(Number(d.balance)); return; }
    if (r.status === 401) { window.location.href = `/login?next=/subs`; return; }
    if (r.status === 402) { if (d.balance != null) setBalance(Number(d.balance)); setTopup(Math.max(Number(d.short) || (priceOf(pick) || 0), 10)); return; }
    setErr(d.error || "تعذّر الدفع");
  };

  return (
    <div className="ds" dir="rtl">
      <header className="ds-top">
        <a href="/" className="ds-back"><ArrowRight size={18} /> المتجر</a>
        <div className="ds-brand"><img src="/brand/trend-logo.png" alt="TREND" /> <span>محل ترند</span></div>
        <span />
      </header>

      <section className="ds-hero">
        <span className="ds-kick"><Sparkles size={15} /> جديد في ترند</span>
        <h1>الاشتراكات الرقمية</h1>
        <p>نتفليكس، شاهد، كانفا، ChatGPT والمزيد — بأسعار ليبية، وتسليم سريع على واتساب أو بريدك.</p>
        <div className="ds-trust">
          <span><ShieldCheck size={15} /> حسابات موثوقة</span>
          <span><Clock size={15} /> تسليم خلال 24 ساعة</span>
          <span><MessageCircle size={15} /> دعم متواصل</span>
        </div>
      </section>

      {loading ? (
        <div className="ds-load"><Loader2 className="spin" /></div>
      ) : items.length === 0 ? (
        <p className="ds-empty">لا توجد اشتراكات متاحة حالياً — تابعنا قريباً.</p>
      ) : (
        <div className="ds-grid">
          {items.map((p) => (
            <div key={p.id} className="ds-card" style={{ "--c": p.color || "#7c3aed" } as CSSProperties}>
              <div className="ds-logo">{p.logo_url ? <img src={p.logo_url} alt={p.name} /> : <span>{p.emoji || "✨"}</span>}</div>
              <h3>{p.name}</h3>
              {p.tagline && <p className="ds-tag">{p.tagline}</p>}
              <div className="ds-meta">
                {p.kind === "shared" && <span className="ds-chip">حساب مشترك</span>}
                {p.kind === "private" && <span className="ds-chip">حساب خاص</span>}
                {p.max_devices ? <span className="ds-chip"><Monitor size={12} /> {p.max_devices} أجهزة</span> : null}
                {p.plans && p.plans.length ? <span className="ds-chip">{p.plans.length} باقات</span> : p.duration_days ? <span className="ds-chip">{p.duration_days} يوم</span> : null}
              </div>
              <div className="ds-foot">
                <div className="ds-price">{fromPrice(p) != null ? <>{p.plans && p.plans.length ? <small className="ds-from">من </small> : null}<b>{fromPrice(p)}</b> <small>{p.currency || "د.ل"}</small></> : <small>اسأل عن السعر</small>}</div>
                <button onClick={() => open(p)}>اشترِ الآن</button>
              </div>
            </div>
          ))}
        </div>
      )}

      <section className="ds-how">
        <h2>كيف تشتغل؟</h2>
        <div className="ds-steps">
          <div><i>1</i><b>اختر الاشتراك</b><span>حدّد الخدمة اللي تبيها</span></div>
          <div><i>2</i><b>أرسل بياناتك</b><span>اسمك + واتساب أو بريد</span></div>
          <div><i>3</i><b>يوصلك الحساب</b><span>خلال 24 ساعة على تواصلك</span></div>
        </div>
      </section>

      <footer className="ds-end">© 2026 محل ترند — الاشتراكات الرقمية</footer>

      {pick && (
        <div className="ds-modal" onClick={(e) => { if (e.currentTarget === e.target) close(); }}>
          <div className="ds-sheet" style={{ "--c": pick.color || "#7c3aed" } as CSSProperties}>
            <button className="ds-x" onClick={close}><X size={18} /></button>
            {done ? (
              <div className="ds-ok">
                <span className="ds-okic"><Check size={30} /></span>
                <h3>تم الدفع ✅</h3>
                <p>استلمنا دفعتك وبنجهّز حساب <b>{pick.name}</b> ونبعثه لك خلال {pick.delivery_hours || 24} ساعة على {form.contact_type === "email" ? "بريدك" : "واتسابك"}.</p>
                <button className="ds-go" onClick={close}>تمام</button>
              </div>
            ) : (
              <>
                <div className="ds-sheet-h">
                  <span className="ds-logo sm">{pick.logo_url ? <img src={pick.logo_url} alt="" /> : (pick.emoji || "✨")}</span>
                  <div><h3>{pick.name}</h3>{priceOf(pick) != null && <span className="ds-sheet-price">{priceOf(pick)} {pick.currency || "د.ل"}{(planOf(pick)?.days ?? pick.duration_days) ? ` / ${planOf(pick)?.days ?? pick.duration_days} يوم` : ""}</span>}</div>
                </div>
                {pick.plans && pick.plans.length > 0 && (
                  <div className="ds-plans">
                    {pick.plans.map((pl, i) => (
                      <button key={i} className={i === planIdx ? "on" : ""} onClick={() => setPlanIdx(i)}>
                        <b>{pl.label}</b><span>{pl.price} {pick.currency || "د.ل"}</span>
                      </button>
                    ))}
                  </div>
                )}
                <label className="ds-f"><span>الاسم</span><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="اسمك الكامل" /></label>
                <div className="ds-seg">
                  <button className={form.contact_type === "whatsapp" ? "on" : ""} onClick={() => setForm({ ...form, contact_type: "whatsapp" })}><MessageCircle size={14} /> واتساب</button>
                  <button className={form.contact_type === "email" ? "on" : ""} onClick={() => setForm({ ...form, contact_type: "email" })}><Mail size={14} /> بريد</button>
                </div>
                <label className="ds-f"><span>{form.contact_type === "email" ? "البريد الإلكتروني" : "رقم الواتساب"}</span>
                  <input value={form.contact} onChange={(e) => setForm({ ...form, contact: e.target.value })} placeholder={form.contact_type === "email" ? "name@mail.com" : "09xxxxxxxx"} dir={form.contact_type === "email" ? "ltr" : "rtl"} /></label>
                {user ? (
                  <div className="ds-bal">
                    <span><Wallet size={15} /> رصيد محفظتك</span>
                    <b>{balance == null ? "…" : `${balance} د.ل`}</b>
                  </div>
                ) : (
                  <p className="ds-note" style={{ textAlign: "start", margin: "0 0 10px" }}>الدفع من محفظة ترند — تُشحن بكل الطرق (يُسر · مصرفي · موبي كاش · ادفع لي). سجّل دخولك لإتمام الدفع.</p>
                )}
                {err && <p className="ds-err">{err}</p>}
                <button className="ds-go" disabled={busy} onClick={pay}>
                  {busy ? <Loader2 size={16} className="spin" /> : !user ? <><Wallet size={16} /> سجّل الدخول وادفع</> : <><Wallet size={16} /> ادفع الآن {priceOf(pick) != null ? `• ${priceOf(pick)} د.ل` : ""}</>}
                </button>
                <p className="ds-note">دفع فوري بالكامل من محفظتك — نرسل لك الحساب خلال {pick.delivery_hours || 24} ساعة.</p>
              </>
            )}
          </div>
        </div>
      )}

      {topup != null && (
        <WalletModal
          payAmount={topup}
          payLabel="شحن المحفظة لإتمام الاشتراك"
          onPaid={() => { setTopup(null); loadBalance(); setTimeout(() => { pay(); }, 400); }}
          onClose={() => { setTopup(null); loadBalance(); }}
        />
      )}

      <style>{`
.ds-from{color:rgba(255,255,255,.55);font-size:11px;font-weight:700}
.ds-plans{display:grid;grid-template-columns:repeat(auto-fit,minmax(90px,1fr));gap:8px;margin-bottom:14px}
.ds-plans button{display:flex;flex-direction:column;align-items:center;gap:2px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.12);border-radius:12px;padding:9px 6px;cursor:pointer;color:#fff}
.ds-plans button b{font-size:13px;font-weight:800}.ds-plans button span{font-size:12px;color:rgba(255,255,255,.6)}
.ds-plans button.on{background:color-mix(in srgb,var(--c) 28%,transparent);border-color:var(--c)}
.ds-plans button.on span{color:#fff}
.ds-bal{display:flex;align-items:center;justify-content:space-between;gap:8px;background:rgba(124,58,237,.12);border:1px solid rgba(168,140,255,.25);border-radius:12px;padding:10px 12px;margin-bottom:12px;font-size:13.5px}
.ds-bal span{display:inline-flex;align-items:center;gap:6px;color:rgba(255,255,255,.75);font-weight:700}
.ds-bal b{font-size:15px;color:#d9ccff}
.ds{min-height:100vh;background:radial-gradient(120% 90% at 50% -10%,#1a1140 0%,#0b0f1a 55%,#070a12 100%);color:#fff;font-family:inherit;padding-bottom:40px}
.ds-top{display:flex;align-items:center;justify-content:space-between;padding:14px 18px;position:sticky;top:0;z-index:5;backdrop-filter:blur(10px);background:rgba(10,12,22,.5);border-bottom:1px solid rgba(255,255,255,.07)}
.ds-back{display:inline-flex;align-items:center;gap:6px;color:#cbb8ff;text-decoration:none;font-weight:700;font-size:14px}
.ds-brand{display:flex;align-items:center;gap:8px;font-weight:900}.ds-brand img{height:28px}
.ds-hero{text-align:center;padding:38px 18px 22px;max-width:720px;margin:0 auto}
.ds-kick{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:800;color:#d9ccff;background:rgba(124,58,237,.18);border:1px solid rgba(168,140,255,.3);padding:5px 12px;border-radius:999px}
.ds-hero h1{font-size:clamp(30px,6vw,46px);font-weight:900;margin:14px 0 6px;background:linear-gradient(180deg,#fff,#cbb8ff);-webkit-background-clip:text;background-clip:text;color:transparent}
.ds-hero p{color:rgba(255,255,255,.72);font-size:15.5px;line-height:1.8;margin:0}
.ds-trust{display:flex;gap:16px;justify-content:center;flex-wrap:wrap;margin-top:16px;color:rgba(255,255,255,.75);font-size:13px;font-weight:700}
.ds-trust span{display:inline-flex;align-items:center;gap:6px}
.ds-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:16px;max-width:1080px;margin:10px auto 0;padding:0 18px}
.ds-card{position:relative;background:linear-gradient(180deg,rgba(255,255,255,.06),rgba(255,255,255,.02));border:1px solid rgba(255,255,255,.1);border-radius:22px;padding:20px;display:flex;flex-direction:column;overflow:hidden;transition:transform .15s,border-color .15s}
.ds-card::before{content:"";position:absolute;inset:0 0 auto 0;height:4px;background:var(--c)}
.ds-card:hover{transform:translateY(-3px);border-color:color-mix(in srgb,var(--c) 55%,transparent)}
.ds-logo{width:54px;height:54px;border-radius:15px;display:grid;place-items:center;font-size:28px;background:color-mix(in srgb,var(--c) 22%,#0b0f1a);border:1px solid color-mix(in srgb,var(--c) 45%,transparent);margin-bottom:12px}
.ds-logo img{width:100%;height:100%;object-fit:contain;border-radius:15px}
.ds-logo.sm{width:44px;height:44px;font-size:22px;margin:0}
.ds-card h3{font-size:18px;font-weight:900;margin:0 0 4px}
.ds-tag{color:rgba(255,255,255,.62);font-size:12.5px;line-height:1.6;margin:0 0 12px;min-height:34px}
.ds-meta{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:14px}
.ds-chip{display:inline-flex;align-items:center;gap:4px;font-size:11px;font-weight:700;color:#e7dcff;background:rgba(124,58,237,.16);border:1px solid rgba(168,140,255,.25);padding:3px 9px;border-radius:999px}
.ds-foot{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:auto}
.ds-price b{font-size:22px;font-weight:900}.ds-price small{color:rgba(255,255,255,.6);font-size:12px}
.ds-foot button{background:var(--c);color:#fff;border:none;border-radius:12px;padding:10px 16px;font-weight:800;font-size:13.5px;cursor:pointer;white-space:nowrap}
.ds-foot button:hover{filter:brightness(1.1)}
.ds-how{max-width:900px;margin:40px auto 0;padding:0 18px;text-align:center}
.ds-how h2{font-size:22px;font-weight:900;margin-bottom:18px}
.ds-steps{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:14px}
.ds-steps>div{background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08);border-radius:18px;padding:18px;display:flex;flex-direction:column;align-items:center;gap:5px}
.ds-steps i{width:36px;height:36px;border-radius:50%;background:#7c3aed;display:grid;place-items:center;font-style:normal;font-weight:900;margin-bottom:4px}
.ds-steps b{font-size:15px}.ds-steps span{color:rgba(255,255,255,.6);font-size:12.5px}
.ds-end{text-align:center;color:rgba(255,255,255,.45);font-size:12.5px;margin-top:40px}
.ds-load,.ds-empty{display:flex;justify-content:center;padding:60px;color:rgba(255,255,255,.6)}
.spin{animation:dsspin 1s linear infinite}@keyframes dsspin{to{transform:rotate(360deg)}}
.ds-modal{position:fixed;inset:0;z-index:50;background:rgba(5,7,12,.7);backdrop-filter:blur(6px);display:grid;place-items:center;padding:16px}
.ds-sheet{position:relative;width:100%;max-width:400px;background:#121728;border:1px solid rgba(255,255,255,.12);border-radius:24px;padding:22px}
.ds-x{position:absolute;inset-inline-start:14px;top:14px;background:rgba(255,255,255,.08);border:none;color:#fff;width:30px;height:30px;border-radius:50%;cursor:pointer;display:grid;place-items:center}
.ds-sheet-h{display:flex;align-items:center;gap:12px;margin-bottom:16px}
.ds-sheet-h h3{margin:0;font-size:18px;font-weight:900}
.ds-sheet-price{color:var(--c);font-weight:800;font-size:13.5px}
.ds-f{display:flex;flex-direction:column;gap:5px;margin-bottom:12px}
.ds-f span{font-size:12.5px;color:rgba(255,255,255,.65);font-weight:700}
.ds-f input,.ds-f select{background:rgba(0,0,0,.25);border:1px solid rgba(255,255,255,.14);border-radius:12px;padding:11px 12px;color:#fff;font-size:14px;font-family:inherit;outline:none}
.ds-f input:focus,.ds-f select:focus{border-color:var(--c)}
.ds-seg{display:flex;gap:8px;margin-bottom:12px}
.ds-seg button{flex:1;display:inline-flex;align-items:center;justify-content:center;gap:6px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.12);color:#fff;border-radius:12px;padding:9px;font-weight:700;font-size:13px;cursor:pointer}
.ds-seg button.on{background:color-mix(in srgb,var(--c) 28%,transparent);border-color:var(--c)}
.ds-go{width:100%;background:var(--c);color:#fff;border:none;border-radius:13px;padding:13px;font-weight:900;font-size:15px;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:8px;margin-top:4px}
.ds-go:disabled{opacity:.6}
.ds-note{text-align:center;color:rgba(255,255,255,.5);font-size:12px;margin:10px 0 0}
.ds-err{color:#ff9d9d;font-size:13px;font-weight:700;margin:0 0 10px}
.ds-ok{text-align:center;padding:10px 0}
.ds-okic{width:64px;height:64px;border-radius:50%;background:rgba(46,229,157,.15);border:1px solid rgba(46,229,157,.4);color:#2ee59d;display:grid;place-items:center;margin:6px auto 14px}
.ds-ok h3{margin:0 0 8px;font-size:20px;font-weight:900}
.ds-ok p{color:rgba(255,255,255,.72);line-height:1.8;font-size:14px;margin:0 0 16px}
@media(max-width:560px){.ds-grid{grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px}.ds-card{padding:16px;border-radius:18px}.ds-logo{width:46px;height:46px;font-size:24px}.ds-card h3{font-size:16px}.ds-tag{min-height:0}}
`}</style>
    </div>
  );
}
