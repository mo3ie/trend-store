import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { getAuthUser, isAdmin } from "@/lib/authUser";
import { notifyAdmins } from "@/lib/notify";
import { getLivePageToken } from "@/services/messengerBot";
import { sendMessengerTag } from "@/services/meta";

export const runtime = "nodejs";
export const maxDuration = 60;

/*
 * Daily watch over OUR OWN subscriptions (hosting, DB, server, domains, WhatsApp…).
 * For every active service with a renewal date, it fires a reminder when the days
 * remaining hit one of the service's notify_days (default 14/7/3/0) — and keeps
 * nagging daily once a service is overdue. Each (day-threshold) fires once.
 *
 * Channels: the admin bell + the owner's phone (always, via notifyAdmins); a
 * Messenger message to the owner when OWNER_PSID + OWNER_PAGE_ID are set; an email
 * when RESEND_API_KEY + OWNER_EMAIL are set. Missing channels are skipped silently.
 *
 * Auth = CRON_SECRET (cron) or a logged-in admin (the «افحص الآن» button).
 * Runs daily from vercel.json cron.
 */

type Sub = {
  id: string; name: string; renews_on: string | null; notify_days: number[] | null;
  critical: boolean | null; cycle: string | null; cost: number | null; currency: string | null;
  auto_renew: boolean | null;
  active: boolean | null; last_notified_on: string | null; last_notified_threshold: number | null;
};

const todayUTC = () => { const d = new Date(); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); };
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const pad = (n: number) => String(n).padStart(2, "0");
function daysUntil(renews: string): number {
  const [y, m, d] = renews.split("-").map(Number);
  if (!y || !m || !d) return NaN;
  return Math.round((Date.UTC(y, m - 1, d) - todayUTC()) / 86_400_000);
}
/** Next renewal date one cycle after `renews` (clamps the day to the target month's length). */
function advanceDate(renews: string, cycle: string): string {
  const [y, m, d] = renews.split("-").map(Number);
  if (cycle === "yearly") return `${y + 1}-${pad(m)}-${pad(d)}`;
  let nm = m + 1, ny = y;
  if (nm > 12) { nm = 1; ny += 1; }
  const daysInMonth = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${ny}-${pad(nm)}-${pad(Math.min(d, daysInMonth))}`;
}

async function authed(req: NextRequest): Promise<boolean> {
  const secret = (process.env.CRON_SECRET || "").trim();
  if (secret && (req.headers.get("authorization") || "") === `Bearer ${secret}`) return true;
  const user = await getAuthUser().catch(() => null);
  return !!(user && (await isAdmin(user.id)));
}

function message(s: Sub, left: number): { title: string; body: string } {
  const money = s.cost != null ? ` (${s.cost} ${s.currency || ""})` : "";
  if (left < 0) return { title: `🔴 اشتراك منتهٍ: ${s.name}`, body: `انتهى منذ ${-left} يوم (${s.renews_on})${money}. جدّده فوراً لتجنّب انقطاع الخدمة.` };
  if (left === 0) return { title: `🚨 ينتهي اليوم: ${s.name}`, body: `اليوم آخر يوم (${s.renews_on})${money}. جدّده الآن!` };
  return { title: `⏳ تذكير تجديد: ${s.name}`, body: `ينتهي خلال ${left} يوم (${s.renews_on})${money}. جهّز التجديد قبل الموعد.` };
}

async function emailOwner(subject: string, text: string): Promise<boolean> {
  const key = (process.env.RESEND_API_KEY || "").trim();
  const to = (process.env.OWNER_EMAIL || "").trim();
  if (!key || !to) return false;
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ from: process.env.OWNER_EMAIL_FROM || "تنبيهات ترند <onboarding@resend.dev>", to: [to], subject, text }),
    });
    return r.ok;
  } catch { return false; }
}

async function messengerOwner(text: string): Promise<boolean> {
  const psid = (process.env.OWNER_PSID || "").trim();
  const pageId = (process.env.OWNER_PAGE_ID || "").trim();
  if (!psid || !pageId) return false;
  try {
    const token = await getLivePageToken(pageId);
    if (!token) return false;
    await sendMessengerTag(pageId, psid, text, token);
    return true;
  } catch { return false; }
}

async function run() {
  const { data } = await supabaseAdmin.from("service_subscriptions").select("*").eq("active", true);
  const subs = (data || []) as Sub[];
  const today = isoDay(todayUTC());
  const fired: { name: string; left: number; channels: string[] }[] = [];

  for (const s of subs) {
    if (!s.renews_on) continue;
    const left = daysUntil(s.renews_on);
    if (Number.isNaN(left)) continue;

    // Auto-renewing monthly/yearly services roll forward on their own once the date
    // passes (a charge, not an expiry) — a one-time heads-up, then the next date.
    if (left < 0 && s.auto_renew && (s.cycle === "monthly" || s.cycle === "yearly")) {
      let next = s.renews_on; let g = 0;
      while (daysUntil(next) < 0 && g++ < 60) next = advanceDate(next, s.cycle);
      if (s.last_notified_on !== today) {
        const title = `🔄 موعد تجديد: ${s.name}`;
        const body = `حان موعد التجديد (${s.cycle === "yearly" ? "سنوي" : "شهري"}). الموعد القادم: ${next}. تأكّد أن الدفع تمّ ووسيلة الدفع فعّالة.`;
        await notifyAdmins({ type: "warning", title, body, link: "/admin/services" }).catch(() => {});
        await messengerOwner(`${title}\n${body}`).catch(() => {});
        await emailOwner(title, `${body}\n\nإدارة الاشتراكات: https://trendstore-ly.com/admin/services`).catch(() => {});
        fired.push({ name: s.name, left, channels: ["rolled-forward"] });
      }
      await supabaseAdmin.from("service_subscriptions")
        .update({ renews_on: next, last_notified_on: today, last_notified_threshold: null })
        .eq("id", s.id);
      continue;
    }

    const thresholds = (s.notify_days && s.notify_days.length ? s.notify_days : [14, 7, 3, 0]);
    // Which threshold applies today: an exact match, or -1 for anything overdue (nags daily).
    const threshold = left < 0 ? -1 : (thresholds.includes(left) ? left : null);
    if (threshold === null) continue;

    // De-dup: skip if we already fired this exact threshold today.
    if (s.last_notified_on === today && s.last_notified_threshold === threshold) continue;

    const { title, body } = message(s, left);
    const link = "/admin/services";
    const channels: string[] = [];

    await notifyAdmins({ type: "warning", title, body, link, important: left <= 3 }).then(() => channels.push("bell+push")).catch(() => {});
    if (await messengerOwner(`${title}\n${body}`)) channels.push("messenger");
    if (await emailOwner(title, `${body}\n\nإدارة الاشتراكات: https://trendstore-ly.com/admin/services`)) channels.push("email");

    await supabaseAdmin.from("service_subscriptions")
      .update({ last_notified_on: today, last_notified_threshold: threshold })
      .eq("id", s.id);
    fired.push({ name: s.name, left, channels });
  }
  return fired;
}

export async function GET(req: NextRequest) {
  if (!(await authed(req))) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const fired = await run();
  return NextResponse.json({ ok: true, fired, count: fired.length });
}

export async function POST(req: NextRequest) {
  if (!(await authed(req))) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const fired = await run();
  return NextResponse.json({ ok: true, fired, count: fired.length });
}
