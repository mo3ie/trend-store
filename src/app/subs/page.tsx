"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { Loader2, Check, X, ShieldCheck, Clock, Sparkles, ArrowRight, MessageCircle, Mail, Wallet } from "lucide-react";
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
  const [topup, setTopup] = useState<number | null>(null);
  const [planIdx, setPlanIdx] = useState(0);

  useEffect(() => {
    fetch("/api/subs/catalog").then((r) => r.json()).then((d) => setItems(Array.isArray(d.items) ? d.items : [])).finally(() => setLoading(false));
  }, []);

  const loadBalance = () => { if (user) fetch("/api/wallet").then((r) => r.json()).then((d) => setBalance(Number(d.balance) || 0)).catch(() => {}); };
  useEffect(() => { loadBalance(); }, [user]); // eslint-disable-line react-hooks/exhaustive-deps

  const open = (p: Product) => { setPick(p); setPlanIdx(0); setForm({ name: "", contact: "", contact_type: "whatsapp" }); setDone(false); setErr(""); };
  const close = () => { setPick(null); setDone(false); };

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

  const cover = (p: Product, h: number, big: boolean) => {
    const c = p.color || "#7c3aed";
    return (
      <div className="ds-cover" style={{ height: h, ["--cc" as string]: c } as CSSProperties}>
        {p.logo_url
          ? <img src={p.logo_url} alt={p.name} />
          : <span className="ds-emoji" style={{ fontSize: big ? 52 : 38 }}>{p.emoji || "✨"}</span>}
        {big && <div className="ds-sheen" />}
      </div>
    );
  };

  const featured = items[0];
  const rest = items.slice(1);

  return (
    <div className="ds" dir="rtl">
      <div className="ds-aura a1" />
      <div className="ds-aura a2" />

      <div className="ds-wrap">
        <header className="ds-top">
          <a href="/" className="ds-back"><ArrowRight size={18} /> المتجر</a>
          <span className="ds-ttl">الاشتراكات الرقمية</span>
          <span className="ds-brand">ترند</span>
        </header>

        <section className="ds-hero">
          <span className="ds-kick"><Sparkles size={14} /> جديد في ترند</span>
          <h1>اشتراكاتك المفضّلة <span className="ds-grad">بسعر ليبي</span></h1>
          <p>نتفليكس، شاهد، ChatGPT والمزيد — تسليم خلال 24 ساعة على واتساب أو بريدك.</p>
          <div className="ds-trust">
            <span><ShieldCheck size={14} /> حسابات موثوقة</span>
            <span><Clock size={14} /> تسليم سريع</span>
            <span><Wallet size={14} /> دفع من المحفظة</span>
          </div>
        </section>

        {loading ? (
          <div className="ds-load"><Loader2 className="spin" /></div>
        ) : items.length === 0 ? (
          <p className="ds-empty">لا توجد اشتراكات متاحة حالياً — تابعنا قريباً.</p>
        ) : (
          <div className="ds-list">
            {featured && (
              <div className="ds-feat" onClick={() => open(featured)}>
                {cover(featured, 180, true)}
                <span className="ds-badge">الأكثر طلباً</span>
                <div className="ds-feat-scrim" />
                <div className="ds-feat-info">
                  <div>
                    <div className="ds-feat-name">{featured.name}</div>
                    {featured.tagline && <div className="ds-feat-tag">{featured.tagline}</div>}
                  </div>
                  <div className="ds-feat-price">{fromPrice(featured) != null && <>{featured.plans?.length ? <small>من </small> : null}<b>{fromPrice(featured)}</b> <small>{featured.currency || "د.ل"}</small></>}</div>
                </div>
                <button className="ds-feat-btn" onClick={(e) => { e.stopPropagation(); open(featured); }}>اشترِ الآن</button>
              </div>
            )}

            {rest.length > 0 && (
              <div className="ds-grid">
                {rest.map((p) => (
                  <div key={p.id} className="ds-card" onClick={() => open(p)}>
                    {cover(p, 118, false)}
                    <div className="ds-card-b">
                      <div className="ds-card-name">{p.name}</div>
                      {p.tagline && <div className="ds-card-tag">{p.tagline}</div>}
                      <div className="ds-card-foot">
                        <span className="ds-card-price">{fromPrice(p) != null ? <>{p.plans?.length ? <small>من </small> : null}<b>{fromPrice(p)}</b> <small>{p.currency || "د.ل"}</small></> : <small>اسأل</small>}</span>
                        <button onClick={(e) => { e.stopPropagation(); open(p); }}>اشترِ</button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <section className="ds-how">
          <h2>كيف تشتغل؟</h2>
          <div className="ds-steps">
            <div><i>1</i><b>اختر الاشتراك</b><span>حدّد الخدمة والباقة</span></div>
            <div><i>2</i><b>ادفع من محفظتك</b><span>دفع فوري آمن</span></div>
            <div><i>3</i><b>يوصلك الحساب</b><span>خلال 24 ساعة</span></div>
          </div>
        </section>

        <footer className="ds-end">© 2026 محل ترند — الاشتراكات الرقمية</footer>
      </div>

      {pick && (
        <div className="ds-modal" onClick={(e) => { if (e.currentTarget === e.target) close(); }}>
          <div className="ds-sheet" style={{ ["--c" as string]: pick.color || "var(--brand)" } as CSSProperties}>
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
                  <span className="ds-sheet-logo" style={{ ["--cc" as string]: pick.color || "#7c3aed" } as CSSProperties}>{pick.logo_url ? <img src={pick.logo_url} alt="" /> : (pick.emoji || "✨")}</span>
                  <div><h3>{pick.name}</h3>{priceOf(pick) != null && <span className="ds-sheet-price">{priceOf(pick)} {pick.currency || "د.ل"}{(planOf(pick)?.days ?? pick.duration_days) ? ` / ${planOf(pick)?.days ?? pick.duration_days} يوم` : ""}</span>}</div>
                </div>
                {pick.plans && pick.plans.length > 0 && (
                  <div className="ds-plans">
                    {pick.plans.map((pl, i) => (
                      <button key={i} className={i === planIdx ? "on" : ""} onClick={() => setPlanIdx(i)}><b>{pl.label}</b><span>{pl.price} {pick.currency || "د.ل"}</span></button>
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
                  <div className="ds-bal"><span><Wallet size={15} /> رصيد محفظتك</span><b>{balance == null ? "…" : `${balance} د.ل`}</b></div>
                ) : (
                  <p className="ds-note" style={{ textAlign: "start", margin: "0 0 10px" }}>الدفع من محفظة ترند (تُشحن بكل الطرق). سجّل دخولك لإتمام الدفع.</p>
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
        <WalletModal payAmount={topup} payLabel="شحن المحفظة لإتمام الاشتراك" onPaid={() => { setTopup(null); loadBalance(); setTimeout(() => { pay(); }, 400); }} onClose={() => { setTopup(null); loadBalance(); }} />
      )}

      <style>{`
.ds{position:relative;min-height:100vh;color:var(--text);font-family:inherit;overflow:hidden;padding-bottom:40px}
.ds-aura{position:absolute;border-radius:50%;filter:blur(55px);pointer-events:none;z-index:0}
.ds-aura.a1{top:-80px;inset-inline-end:-60px;width:260px;height:260px;background:radial-gradient(closest-side,var(--brand),transparent);opacity:.28;animation:dsaura 10s ease-in-out infinite}
.ds-aura.a2{top:120px;inset-inline-start:-70px;width:240px;height:240px;background:radial-gradient(closest-side,var(--brand-2),transparent);opacity:.22;animation:dsaura 13s ease-in-out infinite reverse}
@keyframes dsaura{0%{transform:translate(0,0) scale(1)}50%{transform:translate(16px,12px) scale(1.15)}100%{transform:translate(0,0) scale(1)}}
@media(prefers-reduced-motion:reduce){.ds-aura,.ds-sheen{animation:none!important}}
.ds-wrap{position:relative;z-index:1;max-width:760px;margin:0 auto}
.ds-top{display:flex;align-items:center;justify-content:space-between;padding:16px 18px;position:sticky;top:0;z-index:5;backdrop-filter:blur(10px);background:var(--glass);border-bottom:1px solid var(--line)}
.ds-back{display:inline-flex;align-items:center;gap:6px;color:var(--brand-ink);text-decoration:none;font-weight:700;font-size:14px}
.ds-ttl{font-weight:800;font-size:14px}
.ds-brand{font-weight:900;font-size:16px;color:var(--brand)}
.ds-hero{text-align:center;padding:30px 20px 18px;max-width:560px;margin:0 auto}
.ds-kick{display:inline-flex;align-items:center;gap:6px;font-size:11.5px;font-weight:800;color:var(--brand-ink);background:color-mix(in srgb,var(--brand) 14%,transparent);border:1px solid var(--line);padding:5px 12px;border-radius:999px}
.ds-hero h1{font-size:clamp(24px,5.5vw,34px);font-weight:900;margin:13px 0 6px;line-height:1.3}
.ds-grad{background:linear-gradient(90deg,var(--brand),var(--brand-2));-webkit-background-clip:text;background-clip:text;color:transparent}
.ds-hero p{color:var(--muted);font-size:13.5px;line-height:1.8;margin:0}
.ds-trust{display:flex;gap:14px;justify-content:center;flex-wrap:wrap;margin-top:14px;color:var(--muted);font-size:12.5px;font-weight:700}
.ds-trust span{display:inline-flex;align-items:center;gap:5px}
.ds-list{padding:6px 16px 0;max-width:720px;margin:0 auto}
.ds-cover{position:relative;display:flex;align-items:center;justify-content:center;overflow:hidden;background:linear-gradient(140deg,color-mix(in srgb,var(--cc) 62%,#000),var(--cc))}
.ds-cover img{width:100%;height:100%;object-fit:cover}
.ds-emoji{filter:drop-shadow(0 4px 10px rgba(0,0,0,.3))}
.ds-sheen{position:absolute;inset:0;background:linear-gradient(110deg,transparent 35%,rgba(255,255,255,.22) 50%,transparent 65%);background-size:220% 100%;animation:dssheen 4s linear infinite}
@keyframes dssheen{0%{background-position:220% 0}100%{background-position:-220% 0}}
.ds-feat{position:relative;border-radius:22px;overflow:hidden;border:1px solid var(--line);cursor:pointer;box-shadow:var(--glow);margin-bottom:14px}
.ds-badge{position:absolute;top:11px;inset-inline-end:12px;z-index:2;background:rgba(0,0,0,.42);color:#fff;font-size:10.5px;font-weight:700;padding:4px 10px;border-radius:999px;backdrop-filter:blur(4px)}
.ds-feat-scrim{position:absolute;inset-inline:0;top:110px;height:70px;background:linear-gradient(to top,rgba(0,0,0,.82),transparent);z-index:1}
.ds-feat-info{position:absolute;inset-inline:14px;top:112px;z-index:2;display:flex;align-items:flex-end;justify-content:space-between;color:#fff}
.ds-feat-name{font-weight:800;font-size:18px}
.ds-feat-tag{color:rgba(255,255,255,.75);font-size:11.5px;margin-top:2px}
.ds-feat-price{text-align:left;white-space:nowrap}.ds-feat-price b{font-size:20px;font-weight:900}.ds-feat-price small{font-size:11px;opacity:.8}
.ds-feat-btn{display:block;width:100%;border:none;background:linear-gradient(135deg,var(--brand),var(--brand-2));color:#fff;padding:13px;font-weight:800;font-size:13.5px;font-family:inherit;cursor:pointer}
.ds-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px}
.ds-card{background:var(--surface);border:1px solid var(--line);border-radius:18px;overflow:hidden;cursor:pointer;display:flex;flex-direction:column;transition:transform .15s,border-color .15s}
.ds-card:hover{transform:translateY(-3px);border-color:color-mix(in srgb,var(--brand) 45%,transparent)}
.ds-card-b{padding:11px 12px;display:flex;flex-direction:column;flex:1}
.ds-card-name{font-weight:800;font-size:14px}
.ds-card-tag{color:var(--muted);font-size:10.5px;margin-top:2px;line-height:1.5;min-height:15px}
.ds-card-foot{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-top:10px}
.ds-card-price small{color:var(--muted);font-size:10px}.ds-card-price b{font-size:15px;font-weight:900}
.ds-card-foot button{background:linear-gradient(135deg,var(--brand),var(--brand-2));color:#fff;border:none;border-radius:10px;padding:7px 13px;font-weight:800;font-size:11.5px;font-family:inherit;cursor:pointer;white-space:nowrap}
.ds-how{max-width:620px;margin:34px auto 0;padding:0 18px;text-align:center}
.ds-how h2{font-size:20px;font-weight:900;margin-bottom:16px}
.ds-steps{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px}
.ds-steps>div{background:var(--surface);border:1px solid var(--line);border-radius:16px;padding:16px;display:flex;flex-direction:column;align-items:center;gap:4px}
.ds-steps i{width:34px;height:34px;border-radius:50%;background:linear-gradient(135deg,var(--brand),var(--brand-2));color:#fff;display:grid;place-items:center;font-style:normal;font-weight:900;margin-bottom:3px}
.ds-steps b{font-size:14px}.ds-steps span{color:var(--muted);font-size:12px}
.ds-end{text-align:center;color:var(--muted-2);font-size:12px;margin-top:34px}
.ds-load,.ds-empty{display:flex;justify-content:center;padding:60px;color:var(--muted)}
.spin{animation:dsspin 1s linear infinite}@keyframes dsspin{to{transform:rotate(360deg)}}
.ds-modal{position:fixed;inset:0;z-index:50;background:rgba(5,7,12,.6);backdrop-filter:blur(6px);display:grid;place-items:center;padding:16px}
.ds-sheet{position:relative;width:100%;max-width:400px;background:var(--surface);border:1px solid var(--line);border-radius:24px;padding:22px;color:var(--text)}
.ds-x{position:absolute;inset-inline-start:14px;top:14px;background:color-mix(in srgb,var(--text) 8%,transparent);border:none;color:var(--text);width:30px;height:30px;border-radius:50%;cursor:pointer;display:grid;place-items:center}
.ds-sheet-h{display:flex;align-items:center;gap:12px;margin-bottom:16px}
.ds-sheet-h h3{margin:0;font-size:18px;font-weight:900}
.ds-sheet-logo{width:46px;height:46px;border-radius:13px;display:grid;place-items:center;font-size:22px;overflow:hidden;background:linear-gradient(140deg,color-mix(in srgb,var(--cc) 62%,#000),var(--cc))}
.ds-sheet-logo img{width:100%;height:100%;object-fit:cover}
.ds-sheet-price{color:var(--brand);font-weight:800;font-size:13.5px}
.ds-plans{display:grid;grid-template-columns:repeat(auto-fit,minmax(90px,1fr));gap:8px;margin-bottom:14px}
.ds-plans button{display:flex;flex-direction:column;align-items:center;gap:2px;background:color-mix(in srgb,var(--text) 5%,transparent);border:1px solid var(--line);border-radius:12px;padding:9px 6px;cursor:pointer;color:var(--text)}
.ds-plans button b{font-size:13px;font-weight:800}.ds-plans button span{font-size:12px;color:var(--muted)}
.ds-plans button.on{background:color-mix(in srgb,var(--c) 22%,transparent);border-color:var(--c)}
.ds-plans button.on span{color:var(--text)}
.ds-f{display:flex;flex-direction:column;gap:5px;margin-bottom:12px}
.ds-f span{font-size:12.5px;color:var(--muted);font-weight:700}
.ds-f input{background:var(--input);border:1px solid var(--line);border-radius:12px;padding:11px 12px;color:var(--text);font-size:14px;font-family:inherit;outline:none}
.ds-f input:focus{border-color:var(--brand)}
.ds-seg{display:flex;gap:8px;margin-bottom:12px}
.ds-seg button{flex:1;display:inline-flex;align-items:center;justify-content:center;gap:6px;background:color-mix(in srgb,var(--text) 5%,transparent);border:1px solid var(--line);color:var(--text);border-radius:12px;padding:9px;font-weight:700;font-size:13px;cursor:pointer}
.ds-seg button.on{background:color-mix(in srgb,var(--brand) 20%,transparent);border-color:var(--brand)}
.ds-bal{display:flex;align-items:center;justify-content:space-between;gap:8px;background:color-mix(in srgb,var(--brand) 10%,transparent);border:1px solid var(--line);border-radius:12px;padding:10px 12px;margin-bottom:12px;font-size:13.5px}
.ds-bal span{display:inline-flex;align-items:center;gap:6px;color:var(--muted);font-weight:700}
.ds-bal b{font-size:15px;color:var(--brand-ink)}
.ds-go{width:100%;background:linear-gradient(135deg,var(--brand),var(--brand-2));color:#fff;border:none;border-radius:13px;padding:13px;font-weight:900;font-size:15px;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:8px;margin-top:4px}
.ds-go:disabled{opacity:.6}
.ds-note{text-align:center;color:var(--muted-2);font-size:12px;margin:10px 0 0}
.ds-err{color:#ef4444;font-size:13px;font-weight:700;margin:0 0 10px}
.ds-ok{text-align:center;padding:10px 0}
.ds-okic{width:64px;height:64px;border-radius:50%;background:rgba(16,185,129,.15);border:1px solid rgba(16,185,129,.4);color:#10b981;display:grid;place-items:center;margin:6px auto 14px}
.ds-ok h3{margin:0 0 8px;font-size:20px;font-weight:900}
.ds-ok p{color:var(--muted);line-height:1.8;font-size:14px;margin:0 0 16px}
`}</style>
    </div>
  );
}
