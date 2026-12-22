import { createHash, randomUUID, timingSafeEqual } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { doPTrans, onlineConfTrans } from "@/lib/adfali";
import * as mobicash from "@/lib/mobicash";
import * as yusor from "@/lib/yusor";
import * as masarafi from "@/lib/masarafi";

// Bank payments for our other app ("على طريقك"), so the merchant credentials
// stay here only. Server to server: every call must carry PARTNER_PAY_KEY, and
// while that variable is unset the route does not exist.

type Method = "edfali" | "mobicash" | "yusor" | "masarafi";

const configured: Record<Method, () => boolean> = {
  edfali:   () => !!(process.env.EDFALI_MOBILE && process.env.EDFALI_PIN),
  mobicash: () => !!process.env.MOBICASH_API_KEY,
  yusor:    () => !!(process.env.YUSOR_USER_ID && process.env.YUSOR_PIN && process.env.YUSOR_PROVIDER_ID),
  masarafi: () => !!(process.env.MUSRFY_USER_ID && process.env.MUSRFY_PIN && process.env.MUSRFY_PROVIDER_ID),
};
// these gateways take whole dinars only and would silently round
const wholeOnly: Method[] = ["edfali", "yusor", "masarafi"];

function authorised(req: NextRequest, key: string): boolean {
  const digest = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(digest(req.headers.get("x-partner-key") ?? ""), digest(key));
}

export async function POST(req: NextRequest) {
  const key = process.env.PARTNER_PAY_KEY;
  if (!key) return NextResponse.json({ error: "not found" }, { status: 404 });
  if (!authorised(req, key)) return NextResponse.json({ error: "unauthorised" }, { status: 401 });

  const body = await req.json().catch(() => null);
  const action = body?.action;
  if (action === "methods") {
    return NextResponse.json({
      methods: (Object.keys(configured) as Method[]).filter((m) => configured[m]()),
      wholeOnly,
    });
  }

  const method = body?.method as Method;
  if (!Object.hasOwn(configured, method) || !configured[method]()) {
    return NextResponse.json({ error: "method_unavailable" }, { status: 400 });
  }

  try {
    if (action === "start") {
      const amount = Number(body.amount);
      const account = String(body.account ?? "").replace(/\D/g, "");
      if (!(amount > 0 && amount <= 5000) || !account) {
        return NextResponse.json({ error: "bad_request" }, { status: 400 });
      }
      if (wholeOnly.includes(method) && !Number.isInteger(amount)) {
        return NextResponse.json({ error: "amount_not_whole" }, { status: 400 });
      }
      let session: string;
      if (method === "edfali") session = await doPTrans(account, amount);
      else if (method === "mobicash") {
        session = (await mobicash.initiateCardPayment({ cardNumber: account, amount, description: `On Your Road ${String(body.reference ?? "")}` })).paymentUuid;
      } else {
        const bank = method === "yusor" ? yusor : masarafi;
        const { token } = await bank.signin();
        session = (await bank.openSession(token, { amount, identityCard: account, transactionId: randomUUID() })).token;
      }
      return NextResponse.json({ session });
    }

    if (action === "confirm") {
      const session = String(body.session ?? "");
      const otp = String(body.otp ?? "").trim();
      if (!session || !otp) return NextResponse.json({ error: "bad_request" }, { status: 400 });
      if (method === "edfali") await onlineConfTrans(session, otp);
      else if (method === "mobicash") await mobicash.verifyOtp({ paymentUuid: session, otp });
      else await (method === "yusor" ? yusor : masarafi).completeSession(session, otp);
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  } catch (err) {
    // the bank answered or could not be reached: pass its own words on
    const message = (err as Error).message;
    console.error(`[partner/pay] ${method} ${action}:`, message);
    // a confirm that timed out or could not be read may still have taken the money
    const uncertain = action === "confirm" && /مهلة|تعذّر|لا تستجيب|لم يستجب|HTTP [0-9]{3}/.test(message);
    return NextResponse.json({ error: "bank", message, uncertain }, { status: 502 });
  }
}
