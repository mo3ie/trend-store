import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { listMessages, sendMessage, cleanBody } from "@/lib/orderChat";

type Params = Promise<{ id: string }>;

async function staff(req: NextRequest) {
  const auth = req.headers.get("authorization");
  if (!auth?.startsWith("Bearer ")) return null;
  const { data: { user } } = await supabaseAdmin.auth.getUser(auth.slice(7));
  if (!user) return null;
  const { data: p } = await supabaseAdmin.from("profiles").select("role").eq("id", user.id).single();
  return ["admin", "employee"].includes(String(p?.role)) ? user : null;
}

// GET — chat on one store order (staff)
export async function GET(req: NextRequest, { params }: { params: Params }) {
  const { id } = await params;
  if (!(await staff(req))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  try { return NextResponse.json(await listMessages(id, "admin")); }
  catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 500 }); }
}

// POST { body } — staff writes to the customer; the customer gets bell + phone push
export async function POST(req: NextRequest, { params }: { params: Params }) {
  const { id } = await params;
  const me = await staff(req);
  if (!me) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const body = cleanBody((await req.json().catch(() => ({})))?.body);
  if (!body) return NextResponse.json({ error: "اكتب رسالة (حتى 1000 حرف)" }, { status: 400 });
  const { data: order } = await supabaseAdmin.from("store_orders").select("id, user_id").eq("id", id).maybeSingle();
  if (!order) return NextResponse.json({ error: "الطلب غير موجود" }, { status: 404 });
  try { return NextResponse.json(await sendMessage({ orderId: id, userId: order.user_id, side: "admin", senderId: me.id, body })); }
  catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 500 }); }
}
