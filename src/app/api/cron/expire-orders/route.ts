import { NextRequest, NextResponse } from "next/server";
import { expireStaleOrders } from "@/lib/orderExpiry";

// Daily: cancel store orders left pending (unpaid, untouched) for 48 h. See lib/orderExpiry.
export async function GET(req: NextRequest) {
  const secret = (process.env.CRON_SECRET || "").trim();
  if (!secret || (req.headers.get("authorization") || "") !== `Bearer ${secret}`) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const cancelled = await expireStaleOrders();
  return NextResponse.json({ ok: true, cancelled });
}
