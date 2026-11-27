import { supabaseAdmin as db } from "@/lib/supabaseAdmin";
import { notifyUser } from "@/lib/notify";

/**
 * Store <-> customer chat on a store order (table order_messages, service-role only).
 * Both sides call these from their own API route after checking who is asking.
 */
export type ChatSide = "admin" | "customer";
export const CHAT_MAX = 1000;

export async function listMessages(orderId: string, reader: ChatSide) {
  const { data, error } = await db.from("order_messages")
    .select("id, sender, body, created_at, read_at")
    .eq("order_id", orderId).order("created_at", { ascending: true }).limit(500);
  if (error) throw new Error(error.message);
  // opening the chat marks the other side's messages as read
  const other: ChatSide = reader === "admin" ? "customer" : "admin";
  if ((data || []).some((m) => m.sender === other && !m.read_at)) {
    await db.from("order_messages").update({ read_at: new Date().toISOString() })
      .eq("order_id", orderId).eq("sender", other).is("read_at", null);
  }
  return data || [];
}

/** Unread counts per order for one side (messages written by the other side). */
export async function unreadCounts(orderIds: string[], reader: ChatSide): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  if (!orderIds.length) return out;
  const other: ChatSide = reader === "admin" ? "customer" : "admin";
  for (let i = 0; i < orderIds.length; i += 200) {
    const { data } = await db.from("order_messages").select("order_id")
      .in("order_id", orderIds.slice(i, i + 200)).eq("sender", other).is("read_at", null).limit(5000);
    for (const r of data || []) out[r.order_id] = (out[r.order_id] || 0) + 1;
  }
  return out;
}

export function cleanBody(raw: unknown): string | null {
  const s = String(raw ?? "").replace(/\r\n/g, "\n").trim();
  if (!s || s.length > CHAT_MAX) return null;
  return s;
}

export async function sendMessage(o: { orderId: string; userId: string | null; side: ChatSide; senderId: string; body: string }) {
  if (o.side === "customer") {
    // light flood guard: at most 20 customer messages per order in 10 minutes
    const since = new Date(Date.now() - 10 * 60_000).toISOString();
    const { count } = await db.from("order_messages").select("id", { count: "exact", head: true })
      .eq("order_id", o.orderId).eq("sender", "customer").gte("created_at", since);
    if ((count || 0) >= 20) throw new Error("أرسلت رسائل كثيرة — انتظر قليلاً ثم أعد المحاولة");
  }
  const { data, error } = await db.from("order_messages")
    .insert({ order_id: o.orderId, sender: o.side, sender_id: o.senderId, body: o.body })
    .select("id, sender, body, created_at, read_at").single();
  if (error) throw new Error(error.message);

  const short = o.orderId.slice(0, 8).toUpperCase();
  const snippet = o.body.length > 120 ? o.body.slice(0, 117) + "…" : o.body;
  if (o.side === "admin") {
    await notifyUser(o.userId, {
      type: "order", important: true, tag: `chat-${o.orderId}`,
      title: "💬 رسالة من محل ترند", body: `بخصوص طلبك #${short}: ${snippet}`,
      link: `/orders?chat=${o.orderId}`,
    });
  } else {
    // tell the staff (admins + employees)
    const { data: staff } = await db.from("profiles").select("id").in("role", ["admin", "employee"]).limit(20);
    await Promise.all((staff || []).map((s) => notifyUser(s.id, {
      type: "order", important: true, tag: `chat-${o.orderId}`,
      title: "💬 رد من زبون", body: `طلب #${short}: ${snippet}`,
      link: `/admin/orders?chat=${o.orderId}`,
    })));
  }
  return data;
}
