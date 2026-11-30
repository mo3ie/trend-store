import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { getAuthUser, isAdmin } from "@/lib/authUser";

export const runtime = "nodejs";

// Rough price per 1M tokens (USD). DeepSeek is the only paid one in normal operation;
// the free tiers are 0. Tune via env if the vendor changes rates.
const RATES: Record<string, { in: number; out: number }> = {
  deepseek: { in: Number(process.env.DEEPSEEK_IN_RATE || 0.28), out: Number(process.env.DEEPSEEK_OUT_RATE || 1.10) },
  anthropic: { in: 3, out: 15 },
  groq: { in: 0, out: 0 }, cerebras: { in: 0, out: 0 }, gemini: { in: 0, out: 0 },
};
const ALERT_USD = Number(process.env.AI_BALANCE_ALERT_USD || 0.5);

export async function GET() {
  const u = await getAuthUser().catch(() => null);
  if (!u || !(await isAdmin(u.id))) return NextResponse.json({ error: "للمشرف فقط" }, { status: 403 });

  const since = new Date(Date.now() - 30 * 864e5).toISOString();
  const { data } = await supabaseAdmin.from("ai_usage_log")
    .select("provider,prompt_tokens,completion_tokens,created_at").gte("created_at", since).limit(100000);
  const rows = data || [];
  const dayAgo = Date.now() - 864e5, weekAgo = Date.now() - 7 * 864e5;

  // Aggregate per provider, per window.
  type Agg = { reqs: number; inTok: number; outTok: number; cost: number };
  const blank = (): Agg => ({ reqs: 0, inTok: 0, outTok: 0, cost: 0 });
  const windows = { today: blank(), d7: blank(), d30: blank() } as Record<string, Agg>;
  const byProvider: Record<string, Agg> = {};
  for (const r of rows) {
    const t = new Date(r.created_at).getTime();
    const pt = Number(r.prompt_tokens) || 0, ct = Number(r.completion_tokens) || 0;
    const rate = RATES[r.provider as string] || { in: 0, out: 0 };
    const cost = (pt / 1e6) * rate.in + (ct / 1e6) * rate.out;
    const add = (a: Agg) => { a.reqs++; a.inTok += pt; a.outTok += ct; a.cost += cost; };
    add(windows.d30);
    if (t >= weekAgo) add(windows.d7);
    if (t >= dayAgo) add(windows.today);
    (byProvider[r.provider as string] ||= blank()); add(byProvider[r.provider as string]);
  }

  // Live DeepSeek balance.
  let balance: { usd: number | null; low: boolean } = { usd: null, low: false };
  const dsKey = (process.env.DEEPSEEK_API_KEY || "").trim();
  if (dsKey) {
    try {
      const res = await fetch("https://api.deepseek.com/user/balance", { headers: { authorization: `Bearer ${dsKey}` }, cache: "no-store" });
      if (res.ok) {
        const b = await res.json() as { balance_infos?: Array<{ currency: string; total_balance: string }> };
        const usd = Number(b.balance_infos?.find((x) => x.currency === "USD")?.total_balance ?? b.balance_infos?.[0]?.total_balance ?? NaN);
        if (Number.isFinite(usd)) balance = { usd, low: usd < ALERT_USD };
      }
    } catch { /* balance optional */ }
  }

  return NextResponse.json({ windows, byProvider, balance, alertUsd: ALERT_USD, rates: RATES });
}
