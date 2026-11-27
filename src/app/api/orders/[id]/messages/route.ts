import { createServerClient } from "@supabase/ssr";
import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { listMessages, sendMessage, cleanBody } from "@/lib/orderChat";

type Params = Promise<{ id: string }>;

async function ownOrder(req: NextRequest, id: string) {
  const sb = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: { get: (n) => req.cookies.get(n)?.value, set: () => {}, remove: () => {} },
  });
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return { user: null, order: null };
  const { data: order } = await supabaseAdmin.from("store_orders").select("id, user_id")
    .eq("id", id).eq("user_id", user.id).is("deleted_at", null).maybeSingle();
  return { user, order };
}

// GET — the customer's chat with the store about their own order
export async function GET(req: NextRequest, { params }: { params: Params }) {
  const { id } = await params;
  const { user, order } = await ownOrder(req, id);
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  if (!order) return NextResponse.json({ error: "الطلب غير موجود" }, { status: 404 });
  try { return NextResponse.json(await listMessages(id, "customer")); }
  catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 500 }); }
}

// POST { body } — customer writes to the store
export async function POST(req: NextRequest, { params }: { params: Params }) {
  const { id } = await params;
  const { user, order } = await ownOrder(req, id);
  if (!user) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  if (!order) return NextResponse.json({ error: "الطلب غير موجود" }, { status: 404 });
  const body = cleanBody((await req.json().catch(() => ({})))?.body);
  if (!body) return NextResponse.json({ error: "اكتب رسالة (حتى 1000 حرف)" }, { status: 400 });
  try { return NextResponse.json(await sendMessage({ orderId: id, userId: user.id, side: "customer", senderId: user.id, body })); }
  catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 429 }); }
}
