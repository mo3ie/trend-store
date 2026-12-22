import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { getAuthUser, isAdmin } from "@/lib/authUser";
import { BOT_DEFAULTS } from "@/services/messengerBot";

export const runtime = "nodejs";

const LABELS: Record<string, { label: string; hint?: string }> = {
  greeting: { label: "رسالة الترحيب (أول رسالة / زر ابدأ)" },
  calcIntro: { label: "رسالة «جاري حساب السلة»" },
  quoteSummary: { label: "ملخّص القسيمة", hint: "المتغيرات: {count} عدد الأصناف · {price} السعر" },
  buySteps: { label: "خطوات الشراء (تحت القسيمة)" },
  buyNote: { label: "تنبيه: الشراء يتم في الموقع" },
  sheinHowto: { label: "شرح كيف تطلب من شي إن" },
  register: { label: "خطوات التسجيل في الموقع" },
  humanReply: { label: "الرد عند طلب موظف" },
};

async function gate() { const u = await getAuthUser().catch(() => null); return !!(u && (await isAdmin(u.id))); }

export async function GET() {
  if (!(await gate())) return NextResponse.json({ error: "للمشرف فقط" }, { status: 403 });
  const { data } = await supabaseAdmin.from("bot_messenger_templates").select("key, value");
  const over = new Map((data || []).map((r) => [r.key as string, r.value as string]));
  const items = Object.entries(BOT_DEFAULTS).map(([key, def]) => ({
    key, label: LABELS[key]?.label || key, hint: LABELS[key]?.hint || null,
    value: over.get(key) ?? def, def, customized: over.has(key),
  }));
  return NextResponse.json({ items });
}

// POST { key, value }  (empty value → revert to default)
export async function POST(req: NextRequest) {
  if (!(await gate())) return NextResponse.json({ error: "للمشرف فقط" }, { status: 403 });
  const { key, value } = await req.json().catch(() => ({}));
  if (!key || !(key in BOT_DEFAULTS)) return NextResponse.json({ error: "مفتاح غير صالح" }, { status: 400 });
  const v = String(value ?? "").trim();
  if (!v) { await supabaseAdmin.from("bot_messenger_templates").delete().eq("key", key); return NextResponse.json({ ok: true, reverted: true }); }
  const { error } = await supabaseAdmin.from("bot_messenger_templates")
    .upsert({ key, value: v.slice(0, 1800), updated_at: new Date().toISOString() }, { onConflict: "key" });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
