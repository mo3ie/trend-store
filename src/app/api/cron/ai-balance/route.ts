import { NextRequest, NextResponse } from "next/server";
import { notifyAdmins } from "@/lib/notify";

export const runtime = "nodejs";

// Daily: check the DeepSeek balance and alert the admins when it runs low, so the AI
// never silently stops because the balance hit zero.
export async function GET(req: NextRequest) {
  const secret = (process.env.CRON_SECRET || "").trim();
  if (!secret || (req.headers.get("authorization") || "") !== `Bearer ${secret}`) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const key = (process.env.DEEPSEEK_API_KEY || "").trim();
  if (!key) return NextResponse.json({ ok: true, skipped: "no key" });
  const alertUsd = Number(process.env.AI_BALANCE_ALERT_USD || 0.5);

  let usd: number | null = null;
  try {
    const res = await fetch("https://api.deepseek.com/user/balance", { headers: { authorization: `Bearer ${key}` }, cache: "no-store" });
    if (res.ok) {
      const b = await res.json() as { balance_infos?: Array<{ currency: string; total_balance: string }> };
      const v = Number(b.balance_infos?.find((x) => x.currency === "USD")?.total_balance ?? b.balance_infos?.[0]?.total_balance ?? NaN);
      if (Number.isFinite(v)) usd = v;
    }
  } catch { /* ignore */ }

  if (usd != null && usd < alertUsd) {
    await notifyAdmins({ type: "ai", important: true, link: "/admin/ai-usage",
      title: "💳 رصيد ذكاء DeepSeek منخفض",
      body: `الرصيد الحالي $${usd.toFixed(2)} — اشحنه قبل ما يخلص عشان يبقى ترندي شغّال.` });
  }
  return NextResponse.json({ ok: true, balance: usd, alerted: usd != null && usd < alertUsd });
}
