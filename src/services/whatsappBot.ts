// «ترندي» على واتساب — نفس عقل بوت المسنجر (ذكاء أولاً + حاسبة شي إن + منتجات)
// لكن بصياغة رسائل واتساب (نص + أزرار تفاعلية + روابط). يعيد استخدام buildQuote /
// productReply / fetchProducts من بوت المسنجر حتى يبقى المنطق واحد في القناتين.
import {
  sendWhatsappText, sendWhatsappButtons, markWhatsappRead,
} from "@/services/meta";
import {
  buildQuote, fetchProducts, productReply, firstSheinLink, hasSheinLink, BOT_DEFAULTS as T,
} from "@/services/messengerBot";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

const SITE = process.env.NEXT_PUBLIC_SITE_URL || "https://www.trendstore-ly.com";
const SHEIN_SITE = process.env.SHEIN_SITE_URL || "https://order.trendstore-ly.com";
const WA = process.env.STORE_WHATSAPP || "0945798033";
const WORK_HOURS = process.env.STORE_HOURS || "السبت–الخميس: ١٠ صباحاً – ١٠ مساءً\nالجمعة: ٤ – ١٠ مساءً";

const GREET_RE = /^(?:\s*)(?:السلام|سلام|مرحبا|مرحبتين|هلا|هاي|اهلا|أهلا|صباح|مساء|hi|hello|hey|start|بدء|ابدأ|القائمة|قائمة|menu)/i;

// ── render helpers ────────────────────────────────────────────────────────────
function productLines(prods: Record<string, unknown>[], max = 6): string {
  return prods.slice(0, max).map((p) => {
    const price = p.price != null ? `${Number(p.price).toLocaleString("ar-LY")} د.ل` : "";
    return `• ${String(p.name || "منتج")}${price ? ` — ${price}` : ""}\n${SITE}/products/${p.id}`;
  }).join("\n\n");
}

function menuButtons(phoneNumberId: string, to: string, body: string) {
  return sendWhatsappButtons(phoneNumberId, to, body, [
    { id: "PRODUCTS", title: "🛍️ المنتجات" },
    { id: "SHEIN", title: "🛒 حاسبة شي إن" },
    { id: "HUMAN", title: "👤 موظف" },
  ]).catch(() => sendWhatsappText(phoneNumberId, to, body));
}

// ── AI-first answer (same assistant as the site & Messenger) ───────────────────
async function aiReply(text: string): Promise<{ text: string; prods: Record<string, unknown>[] }> {
  let reply: string | null = null, aiProducts: Record<string, unknown>[] = [], ok = false;
  try {
    const r = await fetch(`${SITE}/api/ai/assistant`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ messages: [{ role: "user", content: text.slice(0, 500) }] }),
    });
    const d = await r.json();
    const bad = !d?.reply || /صار خلل بسيط|المساعد غير متاح/.test(String(d.reply));
    if (r.ok && !bad) { ok = true; reply = String(d.reply).slice(0, 1200); aiProducts = Array.isArray(d.products) ? d.products : []; }
  } catch { /* AI down */ }

  // Prefer our own accurate catalog match for the list; keep the AI's wording.
  const { prods, brand, cat } = await productReply(text);
  if (ok && reply) {
    if (prods.length) return { text: reply, prods };
    if (aiProducts.length) return { text: reply, prods: aiProducts };
    return { text: reply, prods: [] };
  }
  // AI unreachable → deterministic
  if (prods.length) return { text: "لقيتلك هذي من منتجاتنا 👇", prods };
  if (brand) {
    const alt = await fetchProducts(`category=${encodeURIComponent(cat || "هواتف")}&limit=6`);
    const nice = brand.charAt(0).toUpperCase() + brand.slice(1);
    return alt.length
      ? { text: `ما عندناش ${nice} متوفر حالياً 🙏\nبس هذي متوفرة عندنا 👇`, prods: alt }
      : { text: `ما عندناش ${nice} متوفر حالياً 🙏 — تحب نوصّلك بموظف؟`, prods: [] };
  }
  return { text: "حاضر 🙏 تقدر تسألني عن أي جهاز، أو حسب الميزانية (مثلاً: هاتف من 1000 لـ 2000)، أو ألصق رابط سلة شي إن، أو اكتب «موظف».", prods: [] };
}

// ── SHEIN quote on WhatsApp ────────────────────────────────────────────────────
async function sheinQuote(phoneNumberId: string, to: string, link: string) {
  await sendWhatsappText(phoneNumberId, to, T.calcIntro).catch(() => {});
  const q = await buildQuote(link, { source: "whatsapp", psid: to, pageId: phoneNumberId });
  if (!q.ok) { await sendWhatsappText(phoneNumberId, to, q.message || "ما قدرت نقرا هالسلة 🙏"); return; }
  const items = q.items.slice(0, 12)
    .map((i) => `• ${String(i.name || "منتج").slice(0, 60)}${i.variant ? ` (${i.variant})` : ""} — $${i.unitSaleUsd}`).join("\n");
  const summary = T.quoteSummary.replace(/\{count\}/g, String(q.itemCount)).replace(/\{price\}/g, q.price);
  let body = `${summary}\n\n🧾 السلة:\n${items}\n\n${T.buySteps}\n\n${T.buyNote}\n\n✅ أكمل الطلب: ${SHEIN_SITE}`;
  if (q.voucherUrl) body += `\n🧾 القسيمة: ${q.voucherUrl}`;
  await sendWhatsappText(phoneNumberId, to, body);
}

// ── staff hand-off ─────────────────────────────────────────────────────────────
async function humanFlow(phoneNumberId: string, from: string, name: string | null) {
  try {
    await supabaseAdmin.from("messenger_support").upsert(
      { psid: from, page_id: `wa:${phoneNumberId}`, name: name || null, status: "open", last_text: "طلب التحدث لموظف (واتساب)", updated_at: new Date().toISOString() },
      { onConflict: "psid" },
    );
  } catch { /* table optional */ }
  await sendWhatsappText(phoneNumberId, from,
    "تمام 🙏 سجّلت طلبك وموظف بيكلّمك في أقرب وقت خلال مواعيد العمل.\n" +
    `🕒 ${WORK_HOURS}\n📞 واتساب: ${WA}`);
}

// ── main entry ─────────────────────────────────────────────────────────────────
export async function handleWhatsappEvent(
  phoneNumberId: string, from: string, text: string, name: string | null, messageId?: string, buttonId?: string,
): Promise<void> {
  if (messageId) await markWhatsappRead(phoneNumberId, messageId);
  const raw = String(text || "").trim();
  const P = (buttonId || "").toUpperCase();
  const has = (...ws: string[]) => ws.some((w) => raw.includes(w));

  // Log the customer's own messages so staff can read the thread in «طلبات الدعم».
  try { if (raw && !buttonId) await supabaseAdmin.from("messenger_messages").insert({ psid: from, page_id: `wa:${phoneNumberId}`, dir: "in", text: raw.slice(0, 500) }); } catch { /* optional */ }

  try {
    // 1) a SHEIN shared-cart link anywhere in the message → price it.
    if (hasSheinLink(raw)) { const link = firstSheinLink(raw); if (link) { await sheinQuote(phoneNumberId, from, link); return; } }

    // 2) interactive button taps / explicit intents.
    if (P === "HUMAN" || has("موظف", "بشري", "انسان", "إنسان", "محد", "خدمة العملاء")) { await humanFlow(phoneNumberId, from, name); return; }
    if (P === "SHEIN" || has("شي ان", "شي إن", "shein", "شين")) {
      await sendWhatsappText(phoneNumberId, from, `${T.sheinHowto}\n\n${T.buyNote}\n\n🛒 افتح موقع الطلب: ${SHEIN_SITE}`); return;
    }
    if (P === "PRODUCTS" || has("المنتجات", "منتجات", "المتجر", "الكتالوج")) {
      const latest = await fetchProducts("limit=6");
      const body = "🛍️ من منتجاتنا:\n\n" + (latest.length ? productLines(latest) : `شوف الكل هنا:\n${SITE}/products`) + `\n\n📦 كل المنتجات: ${SITE}/products`;
      await sendWhatsappText(phoneNumberId, from, body); return;
    }
    if (has("مواعيد", "اوقات", "أوقات", "ساعات", "دوام", "فرع", "فروع", "عنوان", "وين", "موقعكم", "تواصل")) {
      await sendWhatsappText(phoneNumberId, from,
        "ℹ️ *محل ترند للإلكترونيات*\n" +
        `🕒 مواعيد العمل:\n${WORK_HOURS}\n\n` +
        `🌐 الموقع: ${SITE}\n📞 واتساب: ${WA}\n🎵 تيك توك: tiktok.com/@trendstore218\n📘 فيسبوك: facebook.com/trend_store2020`);
      return;
    }
    if (has("تسجيل", "حساب", "اشتراك", "سجل")) {
      await sendWhatsappText(phoneNumberId, from, `${T.register}\n\n📝 إنشاء حساب: ${SITE}/register\n🔑 دخول: ${SITE}/login`); return;
    }

    // 3) greeting / empty / menu → welcome + buttons.
    if (!raw || GREET_RE.test(raw)) {
      await menuButtons(phoneNumberId, from, `أهلاً${name ? ` ${name}` : ""} في *ترند للإلكترونيات* 👋\nأنا ترندي، نساعدك تختار منتج، نحسبلك سلة شي إن، أو نوصّلك بموظف.\nاكتب لي شن تحتاج 👇`);
      return;
    }

    // 4) anything else → AI-first answer with real products.
    const { text: reply, prods } = await aiReply(raw);
    const body = prods.length ? `${reply}\n\n${productLines(prods)}\n\n${T.buyNote}` : reply;
    await sendWhatsappText(phoneNumberId, from, body);
  } catch {
    await sendWhatsappText(phoneNumberId, from, "صار خلل بسيط 🙏 جرّب ثاني، أو اكتب «موظف» ونساعدك.").catch(() => {});
  }
}
