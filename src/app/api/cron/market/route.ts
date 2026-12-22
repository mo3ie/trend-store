import { NextRequest, NextResponse } from "next/server";
import { db, autoComplete, closeAuction, forfeitWinner } from "@/lib/market";

// Runs often: (1) end timed auctions, (2) forfeit winners who didn't pay in time,
// (3) flag handed-over orders the buyer never confirmed for admin verification.
export async function GET(req: NextRequest) {
  const secret = (process.env.CRON_SECRET || "").trim();
  if (!secret || (req.headers.get("authorization") || "") !== `Bearer ${secret}`) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const nowIso = new Date().toISOString();

  // 1) timed auctions whose end time passed → close & pick winner
  const { data: ending } = await db.from("market_listings").select("id")
    .eq("sale_type", "auction").eq("status", "active").not("auction_ends_at", "is", null).lt("auction_ends_at", nowIso).limit(100);
  let closed = 0;
  for (const l of ending || []) { await closeAuction(l.id).catch(() => {}); closed++; }

  // 2) auction winners who didn't complete payment in time → forfeit deposit
  const { data: overdue } = await db.from("market_listings").select("id")
    .eq("status", "ended").not("complete_deadline", "is", null).lt("complete_deadline", nowIso).limit(100);
  let forfeited = 0;
  for (const l of overdue || []) if (await forfeitWinner(l.id).catch(() => false)) forfeited++;

  // 3) orders past the inspection window with no buyer confirmation → notify admins
  const { data: orders } = await db.from("market_orders").select("*").eq("status", "handed_over").eq("needs_admin", false).lt("confirm_deadline", nowIso).limit(200);
  let flagged = 0;
  for (const o of orders || []) if (await autoComplete(o)) flagged++;

  return NextResponse.json({ ok: true, auctions_closed: closed, deposits_forfeited: forfeited, orders_flagged: flagged });
}
