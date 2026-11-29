import { NextRequest, NextResponse } from "next/server";
import { getUser } from "@/lib/apiAuth";
import { placeBid, completeAuction, closeAuction, db } from "@/lib/market";

// POST { action: "bid"|"complete"|"close", listing_id, amount?, delivery? }
export async function POST(req: NextRequest) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "سجّل الدخول أولاً" }, { status: 401 });
  const { action, listing_id, amount, delivery } = await req.json().catch(() => ({}));
  const id = String(listing_id || "");
  try {
    if (action === "bid") {
      const r = await placeBid(id, user.id, Number(amount));
      return NextResponse.json({ success: true, ...r });
    }
    if (action === "complete") {
      const r = await completeAuction(id, user.id, String(delivery || "store"));
      return NextResponse.json({ success: true, ...r });
    }
    if (action === "close") {
      // only the seller may close their own open-ended auction early
      const { data: l } = await db.from("market_listings").select("seller_id,status,sale_type").eq("id", id).maybeSingle();
      if (!l || l.sale_type !== "auction" || l.status !== "active") return NextResponse.json({ error: "المزاد غير متاح" }, { status: 409 });
      if (l.seller_id !== user.id) return NextResponse.json({ error: "البائع فقط" }, { status: 403 });
      await closeAuction(id);
      return NextResponse.json({ success: true });
    }
    return NextResponse.json({ error: "إجراء غير معروف" }, { status: 400 });
  } catch (e) {
    const m = (e as Error).message;
    if (m === "INSUFFICIENT_DEPOSIT") return NextResponse.json({ error: "رصيد المحفظة ما يكفي للعربون", code: "INSUFFICIENT" }, { status: 402 });
    if (m === "INSUFFICIENT") return NextResponse.json({ error: "رصيد المحفظة غير كافي لإكمال الدفع", code: "INSUFFICIENT" }, { status: 402 });
    return NextResponse.json({ error: m }, { status: 409 });
  }
}
