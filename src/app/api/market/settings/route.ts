import { NextResponse } from "next/server";
import { settings } from "@/lib/market";

// Public: the market rules shown on the sell/listing pages (commission, protection, deposit…).
export async function GET() {
  const s = await settings();
  return NextResponse.json(s);
}
