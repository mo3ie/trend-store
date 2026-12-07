import { supabaseAdmin } from "@/lib/supabaseAdmin";
import {
  getSystemPageToken, isPageTokenAlive, sendMessengerMessage, sendMessengerAction,
  sendCommentReply, getMessengerUser,
} from "@/services/meta";
import { notifyUser } from "@/lib/notify";
import { PAGES } from "@/lib/siteGuide";

/** Store assistant for Messenger (Libyan, friendly, well-spaced). SHEIN is one capability. */
const SITE = process.env.NEXT_PUBLIC_SITE_URL || "https://www.trendstore-ly.com";
const SHEIN_SITE = process.env.SHEIN_SITE_URL || "https://order.trendstore-ly.com";
const WA = process.env.STORE_WHATSAPP || "0945798033";
const WORK_HOURS = process.env.STORE_HOURS || "السبت–الخميس: ١٠ صباحاً – ١٠ مساءً\nالجمعة: ٤ – ١٠ مساءً";

const SHEIN_RE = /https?:\/\/[^\s"'<>]*(?:shein\.com|onelink[^\s"'<>]*)[^\s"'<>]*|\b\d_[A-Za-z0-9]{6,}\b/i;
const GREET_RE = /^(ابدأ|البداية|بداية|مرحبا|مرحبًا|اهلا|أهلا|هلا|سلام|السلام|هاي|hi|hello|start|menu|القائمة|قائمة|صباح|مساء)/i;
export function hasSheinLink(text: string): boolean { return SHEIN_RE.test(String(text || "")); }
export function firstSheinLink(text: string): string | null { const m = String(text || "").match(SHEIN_RE); return m ? m[0] : null; }

// ── editable message templates (admin can change the wording) ─────────────────
export const BOT_DEFAULTS: Record<string, string> = {
  greeting: "هلا وغلا بيك في محل ترند للإلكترونيات 🌟\n\nأنا مساعدك الذكي، معاك على طول 🤝\nنقدر نساعدك في:\n\n🛒  حساب سعر سلة شي إن — ألصق رابط سلتك هنا\n📦  تصفّح المنتجات والأسعار\n❓  شرح أي خدمة خطوة بخطوة\n👨‍💼  نوصّلك بموظف لو حبيت\n\nاكتب لي شن تبي، أو اختر من تحت 👇",
  calcIntro: "📩 وصلنا رابط سلتك! جاري نحسبها لك توا… ثواني ⏳",
  buyNote: "🔒 ملاحظة: الشراء والدفع يكمل في الموقع فقط (مش هنا) — عشان أمان معلوماتك 🙏",
  quoteSummary: "🧾 قسيمة سلّتك من شي إن\n━━━━━━━━━━━━━━\n📦 عدد الأصناف: {count}\n💰 السعر التقديري: {price}\n\n(أسعار العروض · الشحن يُحسب حسب الوزن)",
  buySteps: "🛍️ حاب تطلبها؟ خطوات بسيطة:\n\n1️⃣ افتح الموقع من الزر تحت\n2️⃣ ألصق نفس رابط السلة\n3️⃣ حدّد الكميات\n4️⃣ سجّل دخولك (أو أنشئ حساب بثواني)\n5️⃣ أكمل الدفع — ونحن نشتري ونشحن لك 🚚",
  sheinHowto: "🛒 كيف تطلب من شي إن عبر ترند — خطوة بخطوة:\n\n1️⃣ في تطبيق شي إن، افتح سلتك\n2️⃣ اضغط «مشاركة» (Share) وانسخ رابط السلة\n3️⃣ ألصق الرابط هنا 👈 نحسب لك السعر بالدينار توا\n4️⃣ تحدّد الكميات وتكمل الدفع في الموقع\n5️⃣ نشتري السلة ونشحنها لك لليبيا 🚚",
  register: "📝 طريقة التسجيل في موقع ترند — سهلة:\n\n1️⃣ افتح الموقع واضغط «دخول»\n2️⃣ اختر «إنشاء حساب»\n3️⃣ اكتب اسمك ورقمك وكلمة السر\n4️⃣ أو ادخل مباشرة بحساب Google ⚡\n5️⃣ وبعدها تقدر تطلب وتتابع طلباتك وتشحن محفظتك 🎉",
  humanReply: "تمام، نبّهت فريق ترند ✅\n\n👨‍💼 موظف حيردّ عليك هنا بأقرب وقت ضمن أوقات العمل 🕒\n\nوأنا باقي معاك — تقدر تسألني أو تحسب سلة شي إن في أي وقت 🤝",
};
let TPL: Record<string, string> = { ...BOT_DEFAULTS };
let tplAt = 0;
async function loadTpl(): Promise<void> {
  if (Date.now() - tplAt < 60000) return;
  try {
    const { data } = await supabaseAdmin.from("bot_messenger_templates").select("key, value");
    const next = { ...BOT_DEFAULTS };
    for (const r of data || []) if (r.value) next[r.key as string] = r.value as string;
    TPL = next; tplAt = Date.now();
  } catch { /* keep current */ }
}
const fillVars = (str: string, vars: Record<string, string | number>) => str.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ""));

export async function getLivePageToken(pageId: string): Promise<string | null> { return pageToken(pageId); }
async function pageToken(pageId: string): Promise<string | null> {
  const cands: string[] = [];
  try {
    const { data } = await supabaseAdmin.from("connected_pages").select("page_access_token").eq("page_id", pageId);
    cands.push(...(data || []).map((r) => r.page_access_token as string).filter(Boolean));
  } catch { /* fall through */ }
  const sys = await getSystemPageToken(pageId).catch(() => null);
  if (sys) cands.push(sys);
  for (const t of cands) if (await isPageTokenAlive(pageId, t).catch(() => false)) return t;
  return cands[0] || null;
}

// ── message builders ────────────────────────────────────────────────────────
const MENU_QR = [
  { content_type: "text", title: "🛒 طلب شي إن", payload: "SHEIN" },
  { content_type: "text", title: "📦 المنتجات", payload: "SHOP" },
  { content_type: "text", title: "ℹ️ معلومات ومواعيد", payload: "INFO" },
  { content_type: "text", title: "👨‍💼 موظف", payload: "HUMAN" },
];
function textMsg(text: string, withMenu = true) {
  const m: Record<string, unknown> = { text: text.slice(0, 1900) };
  if (withMenu) m.quick_replies = MENU_QR;
  return m;
}
function buttonMsg(text: string, buttons: { title: string; url: string }[]) {
  return { attachment: { type: "template", payload: {
    template_type: "button", text: text.slice(0, 640),
    buttons: buttons.slice(0, 3).map((b) => ({ type: "web_url", title: b.title.slice(0, 20), url: b.url })),
  } } };
}
function cardsMsg(cards: { title: string; subtitle?: string; image?: string | null; url: string; btn?: string }[]) {
  return { attachment: { type: "template", payload: {
    template_type: "generic", image_aspect_ratio: "square",
    elements: cards.slice(0, 10).map((c) => ({
      title: c.title.slice(0, 80),
      subtitle: (c.subtitle || "").slice(0, 80) || undefined,
      image_url: c.image || undefined,
      buttons: [{ type: "web_url", title: (c.btn || "التفاصيل والشراء").slice(0, 20), url: c.url }],
    })),
  } } };
}

function welcome() {
  return [textMsg(TPL.greeting)];
}

// ── SHEIN quote → a list of message objects (sent by DM or by comment thread) ──
// Channel-agnostic SHEIN cart quote: reads the shared cart, converts to LYD, and saves a
// printable voucher. Both the Messenger and WhatsApp bots render from this one result.
export type QuoteResult = { ok: boolean; message?: string; items: Record<string, unknown>[]; itemCount: number; price: string; voucherUrl: string | null };
export type QuoteCtx = { source?: string; psid?: string | null; name?: string | null; pageId?: string | null };
async function logQuote(ctx: QuoteCtx | undefined, link: string, row: { item_count?: number | null; price_lyd?: number | null; price_usd?: number | null; status: string; message?: string | null }) {
  try {
    await supabaseAdmin.from("shein_quote_log").insert({
      source: ctx?.source || "messenger", psid: ctx?.psid || null, name: ctx?.name || null, page_id: ctx?.pageId || null,
      link: String(link || "").slice(0, 500), ...row,
    });
  } catch { /* logging best-effort */ }
}
export async function buildQuote(link: string, ctx?: QuoteCtx): Promise<QuoteResult> {
  try {
    const r = await fetch(`${SHEIN_SITE}/api/resolve-cart`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url: link }),
    });
    const d = await r.json();
    if (!d?.success || !Array.isArray(d.items) || !d.items.length) {
      await logQuote(ctx, link, { status: "failed", message: (d?.message || "no items").slice(0, 200) });
      return { ok: false, message: d?.message || "ما قدرت نقرا هالسلة 🙏\nتأكد إنه رابط سلة مشتركة من شي إن وأعد إرساله، أو اختر «موظف» ونساعدك.", items: [], itemCount: 0, price: "", voucherUrl: null };
    }
    let lyd: number | null = null;
    try {
      const { data: s } = await supabaseAdmin.from("settings").select("exchange_rate, profit_rate").eq("id", 1).single();
      const rate = Number(s?.exchange_rate); const comm = Number.isFinite(Number(s?.profit_rate)) ? Number(s!.profit_rate) / 100 : 0.01;
      if (rate > 0) lyd = Math.round(Number(d.estimatedPrice) * (1 + comm) * rate);
    } catch { /* show USD */ }
    const price = lyd != null ? `${lyd.toLocaleString("ar-LY")} د.ل` : `$${d.estimatedPrice}`;
    const itemCount = Number(d.itemCount) || d.items.length;
    await logQuote(ctx, link, { item_count: itemCount, price_lyd: lyd, price_usd: Number(d.estimatedPrice) || null, status: "ok" });
    // Save a printable voucher (قسيمة) the customer can open and save as PDF.
    let voucherUrl: string | null = null;
    try {
      const token = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-5);
      const items = (d.items as Record<string, unknown>[]).slice(0, 40).map((i) => ({
        name: i.name, variant: i.variant || null, unitSaleUsd: i.unitSaleUsd, unitRetailUsd: i.unitRetailUsd ?? null, image: i.image || null, quantity: i.quantity || 1,
      }));
      await supabaseAdmin.from("shein_vouchers").insert({ token, data: { items, itemCount: d.itemCount, priceLyd: lyd, priceText: price } });
      voucherUrl = `${SITE}/voucher/${token}`;
    } catch { /* voucher optional */ }
    return { ok: true, items: d.items, itemCount, price, voucherUrl };
  } catch {
    await logQuote(ctx, link, { status: "failed", message: "resolver error" });
    return { ok: false, message: "خدمة التسعير مزحومة شوية 🙏\nجرّب بعد دقيقة، أو اختر «موظف» ونكمّل معاك.", items: [], itemCount: 0, price: "", voucherUrl: null };
  }
}

async function quoteMessages(link: string, ctx?: QuoteCtx): Promise<Record<string, unknown>[]> {
  const q = await buildQuote(link, ctx);
  if (!q.ok) return [textMsg(q.message || "ما قدرت نقرا هالسلة 🙏")];
  const cards = q.items.slice(0, 10).map((i: Record<string, unknown>) => ({
    title: String(i.name || "منتج").slice(0, 80),
    subtitle: `${i.variant ? String(i.variant) + " · " : ""}$${i.unitSaleUsd}`,
    image: (i.image as string) || null, url: SHEIN_SITE, btn: "اطلبها الآن",
  }));
  const buyButtons = [{ title: "✅ أكمل الطلب", url: SHEIN_SITE }];
  if (q.voucherUrl) buyButtons.push({ title: "🧾 احفظ القسيمة", url: q.voucherUrl });
  return [
    { text: fillVars(TPL.quoteSummary, { count: q.itemCount, price: q.price }) },
    cardsMsg(cards),
    buttonMsg(`${TPL.buySteps}\n\n${TPL.buyNote}`, buyButtons),
  ];
}

// DM flow: we already have the PSID.
async function sheinFlowDM(pageId: string, psid: string, token: string, link: string) {
  await sendMessengerMessage(pageId, psid, { text: TPL.calcIntro }, token).catch(() => {});
  await sendMessengerAction(pageId, psid, "typing_on", token);
  const name = await getMessengerUser(psid, token).then((u) => u?.name || null).catch(() => null);
  for (const m of await quoteMessages(link, { source: "messenger", psid, name, pageId })) await sendMessengerMessage(pageId, psid, m, token).catch(() => {});
}

/**
 * Comment flow: a private reply to a comment is allowed only ONCE, and it returns
 * the person's chat id — we send the first "calculating…" via the comment, capture
 * that id, then send the quote itself to the chat (which is why the price wasn't arriving).
 */
export async function sheinCommentReply(pageId: string, commentId: string, link: string, pageToken: string): Promise<boolean> {
  await loadTpl();
  const first = await sendCommentReply(pageId, commentId, { text: TPL.calcIntro }, pageToken);
  const psid = first?.recipient_id;
  const name = psid ? await getMessengerUser(psid, pageToken).then((u) => u?.name || null).catch(() => null) : null;
  const msgs = await quoteMessages(link, { source: "comment", psid, name, pageId });
  if (psid) {
    for (const m of msgs) await sendMessengerMessage(pageId, psid, m, pageToken).catch(() => {});
  } else {
    // fallback: can't continue the thread — at least try one more via the comment
    for (const m of msgs) await sendCommentReply(pageId, commentId, m, pageToken).catch(() => {});
  }
  return !!first;
}

// ── info / register / how-to ──────────────────────────────────────────────────
function infoMsg(branches: { name?: string; phone?: string; addrAr?: string; mapUrl?: string }[]) {
  const br = branches.length
    ? branches.map((b) => `📍 فرع ${b.name}\n${b.addrAr || ""}${b.phone ? `\n☎️ ${b.phone}` : ""}`).join("\n\n")
    : "تواصل معنا ونرشدك لأقرب فرع.";
  // A tappable map pin — customers kept asking «ابعتلي الموقع» and getting only text.
  const first = branches.find((b) => b.mapUrl || b.addrAr);
  const mapUrl = first?.mapUrl
    || (first?.addrAr ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(first.addrAr)}` : null);
  const quickButtons: { title: string; url: string }[] = [];
  if (mapUrl) quickButtons.push({ title: "📍 موقعنا على الخريطة", url: mapUrl });
  quickButtons.push({ title: "🌐 الموقع", url: SITE });
  quickButtons.push({ title: "💬 واتساب", url: `https://wa.me/218${WA.replace(/^0/, "")}` });
  return [
    textMsg(
      "ℹ️ معلومات محل ترند للإلكترونيات\n" +
      "━━━━━━━━━━━━━━\n\n" +
      `🕒 مواعيد العمل:\n${WORK_HOURS}\n\n` +
      `${br}\n\n` +
      `📞 واتساب: ${WA}\n` +
      `🎵 تيك توك: tiktok.com/@trendstore218\n` +
      `📘 فيسبوك: facebook.com/trend_store2020`, false),
    buttonMsg("روابط سريعة 👇", quickButtons),
  ];
}
function registerMsg() {
  return [buttonMsg(TPL.register, [{ title: "📝 إنشاء حساب", url: `${SITE}/register` }, { title: "🔑 دخول", url: `${SITE}/login` }])];
}
function sheinHowToMsg() {
  return [buttonMsg(`${TPL.sheinHowto}\n\n${TPL.buyNote}`, [{ title: "🛒 افتح موقع الطلب", url: SHEIN_SITE }])];
}

// ── Deterministic FAQ (works even when the AI is down) ──────────────────────────
function couponMsg() {
  return [buttonMsg(
    "بخصوص الكوبونات والخصومات 🎟️ تقصدي:\n\n" +
    "🛍️ *منتجات محل ترند؟* أسعارنا واضحة، والعروض تبيّن على المنتج نفسه.\n" +
    "🛒 *سلة شي إن؟* نحسبها لك بسعر *البروموشن (التخفيض)* وتدفعي نفس السعر المخفّض — إحنا نشتريها ونشحنها لك.\n\n" +
    "اختاري وين تبي 👇", [
    { title: "🛍️ منتجات المتجر", url: `${SITE}/products` },
    { title: "🛒 سعر سلة شي إن", url: SHEIN_SITE },
  ])];
}
function paymentMsg() {
  return [buttonMsg(
    "💳 طرق الدفع في ترند:\n\n" +
    "• الدفع *عند الاستلام* 🚚\n" +
    "• الدفع *إلكترونياً من المحفظة* 💰 (تشحنيها عبر يُسر · مصرفي · موبي كاش · إدفالي وغيرها)\n\n" +
    "تشحني محفظتك وتدفعي بأمان، والمبلغ يُخصم وقت الطلب.", [
    { title: "💰 محفظتي", url: `${SITE}/account` },
    { title: "📦 تسوّق الآن", url: `${SITE}/products` },
  ])];
}
function shippingMsg() {
  return [buttonMsg(
    "🚚 التوصيل:\n\n" +
    "نوصّل لكل مدن ليبيا 🇱🇾، وتقدري تستلمي من المحل كمان.\n" +
    "تكلفة التوصيل تحسب حسب المدينة والوزن، ويبيّنلك المبلغ بالضبط وقت إتمام الطلب.\n" +
    "تبي تفاصيل أكثر لمدينتك؟ اختاري «موظف».", [
    { title: "📦 ابدأ الطلب", url: `${SITE}/products` },
  ])];
}
function trackingMsg() {
  return [buttonMsg(
    "📦 تتبّع طلبك:\n\nكل طلباتك وحالتها (قيد التجهيز · في الطريق · تم التسليم) تلقيها في صفحة «طلباتي» بحسابك.", [
    { title: "🧾 طلباتي", url: `${SITE}/orders` },
    { title: "👤 حسابي", url: `${SITE}/account` },
  ])];
}
function sheinAskLinkMsg() {
  return [buttonMsg(
    "🛒 تبي سعر سلة شي إن؟\nألصقي لي *رابط السلة المشتركة* من تطبيق شي إن (Share ← نسخ الرابط)، وأحسبها لك بسعر البروموشن بالدينار توا 🙏", [
    { title: "🛒 كيف أطلب من شي إن", url: SHEIN_SITE },
  ])];
}

// ── products ──────────────────────────────────────────────────────────────────
const FILLER = /\b(شن|شنو|وش|شو|عندكم|عندك|عندكو|في|فيه|بكم|كم|سعر|أسعار|اسعار|ابي|أبي|ابغى|أبغى|نبي|حاب|حابب|ممكن|هل|لو|سمحت|من فضلك|تعطيني|ودي|اريد|أريد|ابحث)\b/gi;
async function productSearch(text: string): Promise<Record<string, unknown>[]> {
  const q = String(text || "").replace(FILLER, " ").replace(/[؟?.,!]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
  if (!q) return [];
  try {
    const r = await fetch(`${SITE}/api/products?search=${encodeURIComponent(q)}&limit=10`, { cache: "no-store" });
    const d = await r.json();
    return Array.isArray(d) ? d : [];
  } catch { return []; }
}
function productCards(prods: Record<string, unknown>[]) {
  return cardsMsg(prods.slice(0, 10).map((p) => ({
    title: String(p.name || "منتج"),
    subtitle: p.price != null ? `${Number(p.price).toLocaleString("ar-LY")} د.ل` : undefined,
    image: (p.image_url as string) || null, url: `${SITE}/products/${p.id}`,
  })));
}
// Map what people say to the store's real categories (so "تلفون/جوال" finds phones).
const CAT_MAP: [RegExp, string][] = [
  [/هاتف|هواتف|تلفون|تليفون|موبايل|جوال|phone|ايفون|آيفون|سامسونج|نوكيا|شاومي|ريلمي|اوبو|أوبو|انفنكس|تكنو|هونر|ريدمي/i, "هواتف"],
  [/لابتوب|لاب توب|حاسوب|كمبيوتر|laptop|notebook|ماك بوك/i, "لابتوبات"],
  [/بلايستيشن|بلاي ستيشن|بلاي|سوني|playstation|\bps[0-9]\b|يد تحكم|دراع/i, "بلايستيشن"],
  [/سماع|شاحن|كفر|جراب|اكسسوار|إكسسوار|كيبل|وصلة|باور|سلك|حامل/i, "إكسسوارات"],
];
export async function fetchProducts(qs: string): Promise<Record<string, unknown>[]> {
  try { const r = await fetch(`${SITE}/api/products?${qs}`, { cache: "no-store" }); const d = await r.json(); return Array.isArray(d) ? d : []; } catch { return []; }
}
function priceRangeOf(text: string): { min: number | null; max: number | null } {
  const n = (s: string) => Number(String(s).replace(/[,،\s]/g, "")) || null;
  let m: RegExpMatchArray | null;
  if ((m = text.match(/(?:من|from)\s*([\d,،]{2,7})\s*(?:الى|إلى|لـ|ل|\-|to|حتى|و)\s*([\d,،]{2,7})/i))) return { min: n(m[1]), max: n(m[2]) };
  if ((m = text.match(/(?:بين|between)\s*([\d,،]{2,7})\s*(?:و|and)\s*([\d,،]{2,7})/i))) return { min: n(m[1]), max: n(m[2]) };
  if ((m = text.match(/(?:اقل من|أقل من|تحت|حتى|بحدود|في حدود|دون|under|below|<)\s*([\d,،]{2,7})/i))) return { min: null, max: n(m[1]) };
  if ((m = text.match(/(?:اكثر من|أكثر من|فوق|اغلى من|above|over|>)\s*([\d,،]{2,7})/i))) return { min: n(m[1]), max: null };
  return { min: null, max: null };
}
// Arabic brand words → the English keyword used in the catalog names (so "ايفون" finds iPhone).
const BRAND_MAP: [RegExp, string][] = [
  [/ايفون|آيفون|ابل|أبل|iphone|apple/i, "iphone"],
  [/سامسونج|سامسونغ|samsung|جالاكسي|galaxy/i, "samsung"],
  [/شاومي|شياومي|xiaomi|ريدمي|redmi|بوكو|poco/i, "xiaomi"],
  [/هونر|honor/i, "honor"], [/هواوي|huawei/i, "huawei"], [/ريلمي|realme/i, "realme"],
  [/اوبو|أوبو|oppo/i, "oppo"], [/فيفو|vivo/i, "vivo"], [/انفنكس|إنفينكس|infinix/i, "infinix"],
  [/تكنو|tecno/i, "tecno"], [/نوكيا|nokia/i, "nokia"],
];
// Product intent → cards (works WITHOUT the AI). Returns the found products + the brand/category asked.
export async function productReply(text: string): Promise<{ prods: Record<string, unknown>[]; brand: string | null; cat: string | null }> {
  let brand: string | null = null;
  for (const [re, kw] of BRAND_MAP) if (re.test(text)) { brand = kw; break; }
  let cat: string | null = null;
  for (const [re, c] of CAT_MAP) if (re.test(text)) { cat = c; break; }
  const { min, max } = priceRangeOf(text);
  const hasRange = min != null || max != null;
  let prods: Record<string, unknown>[] = [];
  if (brand) prods = await fetchProducts(`search=${encodeURIComponent(brand)}&limit=30`);
  if (!prods.length && !brand && cat) prods = await fetchProducts(`category=${encodeURIComponent(cat)}&limit=50`);
  if (!prods.length && !brand && !cat && hasRange) prods = await fetchProducts(`limit=200`); // price-only query → scan broadly
  if (!prods.length && !brand) prods = await productSearch(text);
  if (hasRange) {
    const f = prods.filter((p) => Number(p.price) > 0 && (min == null || Number(p.price) >= min) && (max == null || Number(p.price) <= max));
    if (f.length) prods = f.sort((a, b) => Number(a.price) - Number(b.price));
  }
  return { prods: prods.slice(0, 10), brand, cat };
}

async function humanFlow(pageId: string, psid: string, token: string): Promise<Record<string, unknown>[]> {
  // Log the request to the support inbox (admin panel) + alert staff.
  try {
    const prof = await getMessengerUser(psid, token);
    await supabaseAdmin.from("messenger_support").upsert({
      psid, page_id: pageId, name: prof?.name || null, last_text: "طلب التحدث مع موظف",
      status: "open", updated_at: new Date().toISOString(),
    }, { onConflict: "psid" });
    const { data: staff } = await supabaseAdmin.from("profiles").select("id").in("role", ["admin", "employee"]).limit(20);
    await Promise.all((staff || []).map((s) => notifyUser(s.id, {
      type: "support", important: true, tag: "fb-human",
      title: "💬 زبون في مسنجر يطلب موظفاً",
      body: `${prof?.name || "زبون"} — افتح «طلبات الدعم» في لوحة الإدارة للرد.`,
      link: "/admin/support",
    }).catch(() => {})));
  } catch { /* best effort */ }
  return [textMsg(TPL.humanReply)];
}

// AI-first: Trendy understands the request (price ranges, brands, general) and picks real
// products; our own catalog lookup backs it up (products when the AI gives a reply but no
// items, and everything when the AI is unreachable). The LAST 4 messages give it context.
async function aiAnswer(text: string, history: { role: string; content: string }[] = []): Promise<Record<string, unknown>[]> {
  let aiReply: string | null = null, aiProducts: Record<string, unknown>[] = [], aiPage: { href?: string; label?: string } | null = null, aiOk = false;
  try {
    const msgs = [...history.slice(-6), { role: "user", content: text.slice(0, 500) }];
    const r = await fetch(`${SITE}/api/ai/assistant`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ messages: msgs }) });
    const d = await r.json();
    const bad = !d?.reply || /صار خلل بسيط|المساعد غير متاح/.test(String(d.reply));
    if (r.ok && !bad) { aiOk = true; aiReply = String(d.reply).slice(0, 1200); aiProducts = Array.isArray(d.products) ? d.products : []; aiPage = d.page || null; }
  } catch { /* AI down */ }

  if (aiOk && aiReply) {
    // Prefer our own accurate catalog match (brand/category/price range) for the CARDS.
    // When we have real matches, use a clean intro instead of the AI's prose — a fallback
    // model sometimes answers an apologetic "ما فهمت" that reads wrong next to product cards.
    const { prods } = await productReply(text);
    // "Generic" = the AI gave NO price number AND fell back to a greeting / ask-again /
    // apology. When that happens but we DID find matching products, show a clean price
    // list instead of the empty prose (the #1 complaint: «كم سعر» answered with waffle).
    const genericAi = !/[0-9٠-٩]/.test(aiReply)
      && /ما فهمت|ما فهمنا|وضّح|وضح طلبك|نعتذر|عذرا|عذرًا|كيف نقدر نساعد|كيف نساعد|ما المقصود|قول لي|قوللي|تحب نساعدك|وين نقدر|شنو تحوس|شنو تدور|واش تدور|نعاونك|نساعدك في شنو/.test(aiReply);
    if (prods.length) return [textMsg(genericAi ? `لقيتلك هذي اللي تناسب طلبك 👇\n${priceLines(prods)}` : aiReply, false), productCards(prods), textMsg(TPL.buyNote)];
    if (aiProducts.length) return [textMsg(genericAi ? `لقيتلك هذي اللي تناسب طلبك 👇\n${priceLines(aiProducts)}` : aiReply, false), productCards(aiProducts), textMsg(TPL.buyNote)];
    if (aiPage?.href && PAGES[aiPage.href]) return [textMsg(aiReply, false), buttonMsg("افتح الصفحة المناسبة 👇", [{ title: aiPage.label || "افتح", url: `${SITE}${aiPage.href}` }])];
    return [textMsg(aiReply)];
  }

  // AI unreachable → deterministic catalog lookup (brand / category / price range).
  const { prods, brand, cat } = await productReply(text);
  if (prods.length) return [textMsg(`لقيتلك هذي من منتجاتنا 👇\n${priceLines(prods)}`, false), productCards(prods), textMsg(TPL.buyNote)];
  if (brand) {
    const alt = await fetchProducts(`category=${encodeURIComponent(cat || "هواتف")}&limit=10`);
    const nice = brand.charAt(0).toUpperCase() + brand.slice(1);
    return alt.length
      ? [textMsg(`ما عندناش ${nice} متوفر حالياً 🙏\nبس هذي متوفرة عندنا 👇`, false), productCards(alt), textMsg(TPL.buyNote)]
      : [textMsg(`ما عندناش ${nice} متوفر حالياً 🙏 — تحب نوصّلك بموظف؟`)];
  }
  return [buttonMsg(
    "ما فهمت قصدك تماماً 🙏 وضّحي لي أكثر:\n\n" +
    "📱 منتج معيّن؟ اكتبي اسمه أو ميزانيتك (مثلاً: هاتف من 1000 لـ 2000)\n" +
    "🛒 سعر سلة شي إن؟ ألصقي رابط السلة المشتركة\n" +
    "💳 دفع · 🚚 شحن · 📦 تتبّع طلب؟ اكتبيها\n" +
    "👤 أو اكتبي «موظف» ونوصّلك بأحد الفريق.",
    [{ title: "📦 المنتجات", url: `${SITE}/products` }],
  )];
}

// ── conversation memory ────────────────────────────────────────────────────────
// A plain price line per product so the customer gets a NUMBER even if the cards
// don't render in their client (the #1 complaint: "كم سعر" asked over and over).
function priceLines(prods: Record<string, unknown>[]): string {
  return prods.slice(0, 6)
    .map((p) => `• ${String(p.name || "منتج")}${p.price != null ? ` — ${Number(p.price).toLocaleString("ar-LY")} د.ل` : ""}`)
    .join("\n");
}
// The last ~10 turns of THIS customer, so every reply has context instead of
// treating each message as a brand-new conversation.
async function loadHistory(psid: string): Promise<{ role: string; content: string }[]> {
  try {
    const { data } = await supabaseAdmin.from("messenger_messages")
      .select("dir, text, created_at").eq("psid", psid)
      .order("created_at", { ascending: false }).limit(10);
    return (data || []).reverse()
      .map((r) => ({ role: r.dir === "out" ? "assistant" : "user", content: String(r.text || "").slice(0, 600) }))
      .filter((m) => m.content);
  } catch { return []; }
}
// Turn a reply object (text / button / cards) into a short line to log, so the
// support inbox shows BOTH sides and the next AI reply remembers what we said.
function replyToText(m: Record<string, unknown>): string {
  if (typeof m.text === "string") return m.text;
  const att = m.attachment as { payload?: { text?: string; elements?: { title?: string }[] } } | undefined;
  const pl = att?.payload;
  if (pl?.text) return String(pl.text);
  if (Array.isArray(pl?.elements)) {
    const names = pl!.elements!.map((e) => e.title).filter(Boolean).slice(0, 6);
    return names.length ? `[عرضت منتجات: ${names.join("، ")}]` : "";
  }
  return "";
}
// The store is in Libya and ships inside Libya only — an honest answer for the
// out-of-area customers in the logs (two from Algeria kept being misled).
const FOREIGN_RE = /الجزاير|الجزائر|تونس|المغرب|السعودي|الإمارات|الامارات|قطر|الكويت|العراق|سوريا|سورية|الأردن|الاردن|فلسطين|اليمن|السودان|موريتانيا|عمان|البحرين|\bمصر\b/;
function outsideLibyaMsg() {
  return [textMsg(
    "شكراً لتواصلك معنا 🙏\n\n" +
    "محل ترند في ليبيا 🇱🇾، ونبيع ونوصّل داخل ليبيا فقط حالياً — فما نقدرش نوصّل خارج ليبيا.\n\n" +
    "بس تقدر تسألني على الأسعار والمنتجات للاطلاع في أي وقت 🤝")];
}

// ── router ──────────────────────────────────────────────────────────────────
export async function handleMessengerEvent(pageId: string, psid: string, text: string): Promise<void> {
  await loadTpl();
  const token = await pageToken(pageId);
  if (!token) return;
  const msg = (text || "").trim();
  const P = msg.toUpperCase();
  await sendMessengerAction(pageId, psid, "mark_seen", token);
  await sendMessengerAction(pageId, psid, "typing_on", token);

  // Load this customer's recent turns BEFORE logging the new one, so the AI gets
  // real conversation context (the root cause of "every message feels brand-new").
  const history = await loadHistory(psid);
  const convoText = history.map((h) => h.content).join(" ") + " " + msg;
  const foreign = FOREIGN_RE.test(convoText);

  // Log the customer's own message for the support inbox (skip menu button payloads).
  try {
    if (msg && !["SHEIN", "SHOP", "INFO", "HUMAN", "GET_STARTED", "HELP"].includes(P)) {
      await supabaseAdmin.from("messenger_messages").insert({ psid, page_id: pageId, dir: "in", text: msg.slice(0, 500) });
      await supabaseAdmin.from("messenger_support").update({ last_text: msg.slice(0, 120), updated_at: new Date().toISOString() }).eq("psid", psid).eq("status", "open");
    }
  } catch { /* logging is best-effort */ }

  if (SHEIN_RE.test(msg)) { await sheinFlowDM(pageId, psid, token, msg); return; }

  const has = (...k: string[]) => k.some((w) => msg.includes(w));
  let replies: Record<string, unknown>[];
  if (P === "HUMAN" || has("موظف", "بشري", "اكلم", "أكلم", "حد يرد", "شكوى", "مساعدة مباشرة")) replies = await humanFlow(pageId, psid, token);
  // Out-of-area customer asking about delivery → answer honestly (works even if AI is down).
  else if (foreign && has("توصيل", "يوصل", "يصل", "توصلو", "يوصلو", "شحن", "delivery", "الدار", "بلدي", "بلادي")) replies = outsideLibyaMsg();
  else if (P === "SHEIN") replies = sheinHowToMsg();
  else if (P === "SHOP") replies = [buttonMsg("تفضّل تصفّح منتجات محل ترند 📦\nهواتف · لابتوبات · إكسسوارات والمزيد:", [{ title: "📦 المتجر", url: `${SITE}/products` }])];
  else if (P === "INFO" || has("مواعيد", "اوقات", "أوقات", "ساعات", "دوام", "فرع", "فروع", "عنوان", "وين", "موقع", "الموقع", "موقعكم", "خريطة", "مكانكم", "مكانك", "فين المحل", "وين المحل", "location", "تواصل", "اتصال")) {
    let branches: { name?: string; phone?: string; addrAr?: string }[] = [];
    try { const { data } = await supabaseAdmin.from("store_settings").select("data").eq("id", 1).single();
      branches = Array.isArray(data?.data?.branches) ? data.data.branches : []; } catch { /* none */ }
    replies = infoMsg(branches);
  }
  else if (has("تسجيل", "حساب جديد", "انشاء حساب", "إنشاء حساب", "اشتراك", "اسجل", "أسجل")) replies = registerMsg();
  else if (has("shein", "شي ان", "شي إن", "شين") && has("كيف", "طريقة", "ازاي", "اطلب")) replies = sheinHowToMsg();
  // Deterministic FAQ — these must answer even while the AI is down.
  else if (has("كوبون", "كوبونات", "خصم", "تخفيض", "بروموشن", "عرض", "عروض", "كود خصم", "coupon", "promo")) replies = couponMsg();
  else if (has("ادفع", "أدفع", "الدفع", "دفع", "مصرفي", "المصرفية", "الخدمات المصرفية", "محفظة", "فيزا", "بطاقة", "كاش", "payment")) replies = paymentMsg();
  else if (has("الشحن", "شحن", "توصيل", "التوصيل", "يوصل", "delivery", "shipping") || (has("كيلو", "وزن") && has("تكلفة", "سعر", "كم"))) replies = shippingMsg();
  else if (has("تتبع", "تتبّع", "تعقب", "حالة طلب", "حالة الطلب", "وين طلبي", "فين طلبي", "طلبي", "متى يوصل", "وصل طلبي")) replies = trackingMsg();
  else if ((has("سعر سله", "سعر سلة", "احسب سله", "احسب سلة", "حساب سلة", "حساب سله", "سعر السله", "سعر السلة") && !SHEIN_RE.test(msg))) replies = sheinAskLinkMsg();
  else if (!msg || P === "GET_STARTED" || P === "HELP" || GREET_RE.test(msg)) replies = welcome();
  else replies = await aiAnswer(msg, history);

  for (const m of replies) await sendMessengerMessage(pageId, psid, m, token).catch(() => {});

  // Log what the bot said too — completes the thread in the support inbox and
  // feeds the next reply's memory (so follow-ups like «نفسه» / «قصدي 13» work).
  try {
    const outRows = replies.map(replyToText).filter(Boolean)
      .map((t) => ({ psid, page_id: pageId, dir: "out", text: t.slice(0, 500) }));
    if (outRows.length) await supabaseAdmin.from("messenger_messages").insert(outRows);
  } catch { /* logging is best-effort */ }
}
