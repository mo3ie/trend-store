/* eslint-disable @next/next/no-img-element */
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import PrintButton from "./PrintButton";

export const dynamic = "force-dynamic";
type Params = Promise<{ token: string }>;

const SHEIN_SITE = process.env.SHEIN_SITE_URL || "https://order.trendstore-ly.com";

type Item = { name?: string; variant?: string | null; unitSaleUsd?: number; unitRetailUsd?: number | null; image?: string | null; quantity?: number };

export default async function Voucher({ params }: { params: Params }) {
  const { token } = await params;
  const { data } = await supabaseAdmin.from("shein_vouchers").select("data, created_at").eq("token", token).maybeSingle();

  if (!data) {
    return (
      <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", background: "#f5f6fa", fontFamily: "system-ui,Segoe UI,Arial", color: "#333" }} dir="rtl">
        <p>القسيمة غير موجودة أو انتهت صلاحيتها.</p>
      </main>
    );
  }
  const v = data.data as { items?: Item[]; itemCount?: number; priceLyd?: number | null; priceText?: string };
  const items = v.items || [];
  const dateAr = new Intl.DateTimeFormat("ar-LY", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Tripoli" }).format(new Date(data.created_at));

  return (
    <main className="v-wrap" dir="rtl">
      <style>{`
        :root{--p:#7c3aed}
        *{box-sizing:border-box}
        .v-wrap{min-height:100vh;background:#eef0f6;margin:0;padding:18px;font-family:system-ui,'Segoe UI',Tahoma,Arial;color:#1b1b2b}
        .v-card{max-width:620px;margin:0 auto;background:#fff;border-radius:18px;overflow:hidden;box-shadow:0 10px 40px rgba(20,16,40,.12)}
        .v-head{background:linear-gradient(135deg,#7c3aed,#3b82f6);color:#fff;padding:20px 22px}
        .v-brand{font-weight:900;font-size:22px;letter-spacing:.5px}
        .v-sub{opacity:.95;font-size:13.5px;margin-top:4px}
        .v-body{padding:18px 20px}
        .v-row{display:flex;gap:11px;align-items:center;padding:11px 0;border-bottom:1px solid #eef0f4}
        .v-row img{width:54px;height:54px;border-radius:10px;object-fit:cover;background:#f2f3f7;flex:none}
        .v-name{font-size:13px;font-weight:700;line-height:1.5}
        .v-var{font-size:12px;color:#8a8aa3;margin-top:2px}
        .v-price{font-weight:800;white-space:nowrap;text-align:left}
        .v-price s{color:#a0a0b5;font-weight:400;font-size:12px;display:block}
        .v-qty{font-size:12px;font-weight:800;color:var(--p);background:#f2eefe;border-radius:8px;padding:3px 8px;white-space:nowrap}
        .v-total{display:flex;justify-content:space-between;align-items:center;margin-top:16px;padding:14px 16px;background:#f7f5ff;border:1px solid #e9e3ff;border-radius:14px}
        .v-total b{font-size:22px;color:var(--p)}
        .v-note{font-size:12.5px;color:#7a7a92;line-height:1.9;margin-top:14px;background:#fafafd;border-radius:12px;padding:11px 13px}
        .v-btns{display:flex;gap:10px;flex-wrap:wrap;margin-top:16px}
        .v-btn{flex:1;min-width:150px;text-align:center;text-decoration:none;padding:13px 16px;border-radius:13px;font-weight:800;font-size:14.5px;border:0;cursor:pointer;font-family:inherit}
        .v-btn-main{background:linear-gradient(135deg,#7c3aed,#3b82f6);color:#fff}
        .v-btn-ghost{background:#f1f1f6;color:#444}
        .v-foot{text-align:center;color:#9a9ab0;font-size:12px;padding:14px}
        @media print{.v-wrap{background:#fff;padding:0}.v-card{box-shadow:none;max-width:100%}[data-noprint]{display:none!important}}
      `}</style>

      <div className="v-card">
        <div className="v-head">
          <div className="v-brand">🛍️ محل ترند</div>
          <div className="v-sub">قسيمة سلة شي إن — تقديرية · {dateAr}</div>
        </div>
        <div className="v-body">
          {items.map((it, i) => {
            const sale = Number(it.unitSaleUsd) || 0;
            const retail = it.unitRetailUsd != null && Number(it.unitRetailUsd) > sale ? Number(it.unitRetailUsd) : null;
            return (
              <div className="v-row" key={i}>
                {it.image ? <img src={String(it.image)} alt="" /> : <span style={{ width: 54, height: 54, borderRadius: 10, background: "#f2f3f7", flex: "none", display: "inline-block" }} />}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="v-name" dir="ltr" style={{ textAlign: "right" }}>{String(it.name || "منتج").slice(0, 90)}</div>
                  {it.variant && <div className="v-var" dir="ltr" style={{ textAlign: "right" }}>{it.variant}</div>}
                </div>
                <span className="v-qty">×{it.quantity || 1}</span>
                <div className="v-price">${sale.toFixed(2)}{retail && <s>${retail.toFixed(2)}</s>}</div>
              </div>
            );
          })}

          <div className="v-total">
            <span style={{ fontWeight: 700 }}>الإجمالي التقديري ({v.itemCount ?? items.length} صنف)</span>
            <b>{v.priceText || "—"}</b>
          </div>

          <div className="v-note">
            🔖 هذي <b>قسيمة مبدئية</b> تبيّن ما اخترت فقط — <b>مش فاتورة نهائية</b>.<br />
            الأسعار أسعار العروض · الشحن يُحسب حسب الوزن · <b>السعر النهائي والدفع يكمل في الموقع</b>.
          </div>

          <div className="v-btns">
            <a className="v-btn v-btn-main" href={SHEIN_SITE}>🛒 أكمل الطلب في الموقع</a>
            <PrintButton />
          </div>
        </div>
        <div className="v-foot">محل ترند للإلكترونيات — trendstore-ly.com</div>
      </div>
    </main>
  );
}
