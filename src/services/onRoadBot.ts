// The company-services menu on the shared WhatsApp number (0930574544).
// The conversation itself lives in the On Your Road database; this only relays
// each incoming message there and sends back what it answers.
import { sendWhatsappText, markWhatsappRead } from "@/services/meta";

const BOT_URL =
  process.env.ONROAD_BOT_URL || "https://lvrdvyqpllfawquegymq.supabase.co/functions/v1/bot";
const NUMBER = "930574544";

type Msg = {
  from?: string; id?: string; type?: string;
  text?: { body?: string };
  interactive?: { button_reply?: { title?: string }; list_reply?: { title?: string } };
  button?: { text?: string };
  location?: { latitude?: number; longitude?: number };
};

export type OnRoadValue = {
  metadata?: { phone_number_id?: string; display_phone_number?: string };
  contacts?: { profile?: { name?: string } }[];
  messages?: Msg[];
};

/** Whether this event belongs to the services number (and the bot is switched on). */
export function isOnRoadNumber(v: OnRoadValue): boolean {
  const shown = String(v?.metadata?.display_phone_number ?? "").replace(/\D/g, "");
  return !!process.env.PARTNER_PAY_KEY && shown.endsWith(NUMBER);
}

export async function handleOnRoad(v: OnRoadValue): Promise<void> {
  const phoneNumberId = v.metadata?.phone_number_id;
  if (!phoneNumberId) return;
  const name = v.contacts?.[0]?.profile?.name ?? "";

  for (const m of v.messages ?? []) {
    if (!m.from || m.type === "reaction" || m.type === "system") continue;
    const text =
      m.text?.body ?? m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? m.button?.text ?? "";
    try {
      const res = await fetch(BOT_URL, {
        method: "POST",
        headers: { "content-type": "application/json", "x-partner-key": process.env.PARTNER_PAY_KEY! },
        body: JSON.stringify({
          from: m.from, id: m.id, name, text,
          lat: m.location?.latitude, lng: m.location?.longitude,
        }),
        signal: AbortSignal.timeout(20000),
      });
      if (!res.ok) throw new Error(`bot ${res.status}`);
      const { replies } = (await res.json()) as { replies?: string[] };
      if (m.id) await markWhatsappRead(phoneNumberId, m.id);
      for (const reply of replies ?? []) await sendWhatsappText(phoneNumberId, m.from, reply);
    } catch (e) {
      // Never log the sender or the message: only why it failed.
      console.error("onroad bot:", e instanceof Error ? e.message : e);
    }
  }
}
