import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { getSystemPageToken, isPageTokenAlive, sendMessengerMessage, sendMessengerAction, sendCommentReply } from "@/services/meta";
import { notifyUser } from "@/lib/notify";
import { PAGES } from "@/lib/siteGuide";

/**
 * Messenger assistant for the whole store (SHEIN is one capability).
 * - SHEIN share link → "calculating…" note, then an instant cart quote.
 * - Products/price questions → the store AI + product cards (image/price/link).
 * - Curated step-by-step answers: how to order SHEIN, registration, contact/branches/hours.
 * - "Talk to a human" → alerts the staff and reassures the customer.
 * - Everywhere: a reminder that buying is completed on the website (never in chat).
 */
const SITE = process.env.NEXT_PUBLIC_SITE_URL || "https://www.trendstore-ly.com";
const SHEIN_SITE = process.env.SHEIN_SITE_URL || "https://order.trendstore-ly.com";
const WA = process.env.STORE_WHATSAPP || "0945798033";
const WORK_HOURS = process.env.STORE_HOURS || "السبت–الخميس: ١٠ صباحاً – ١٠ مساءً · الجمعة: ٤ – ١٠ مساءً";
const BUY_NOTE = "🔒 ملاحظة: إتمام الشراء والدفع يتم في الموقع فقط (مش هنا) — لأمان معلوماتك.";

const SHEIN_RE = /https?:\/\/[^\s"'<>]*(?:shein\.com|onelink[^\s"'<>]*)[^\s"'<>]*|\b\d_[A-Za-z0-9]{6,}\b/i;
const GREET_RE = /^(ابدأ|البداية|بداية|مرحبا|مرحبًا|اهلا|أهلا|هلا|السلام|هاي|hi|hello|start|menu|القائمة|قائمة)\b/i;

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
function textMsg(text: string, withMenu = true) {
  const m: Record<string, unknown> = { text: text.slice(0, 1900) };
  if (withMenu) m.quick_replies = MENU_QR;
  return m;
}
function buttonMsg(text: string, buttons: { title: string; url: string }[]) {
  return {
    attachment: { type: "template", payload: {
      template_type: "button", text: text.slice(0, 640),
      buttons: buttons.slice(0, 3).map((b) => ({ type: "web_url", title: b.title.slice(0, 20), url: b.url })),
    } },
  };
}
function cardsMsg(cards: { title: string; subtitle?: string; image?: string | null; url: string; btn?: string }[]) {
  return {
    attachment: { type: "template", payload: {
      template_type: "generic", image_aspect_ratio: "square",
      elements: cards.slice(0, 10).map((c) => ({
        title: c.title.slice(0, 80),
        subtitle: (c.subtitle || "").slice(0, 80) || undefined,
        image_url: c.image || undefined,
        buttons: [{ type: "web_url", title: (c.btn || "التفاصيل والشراء").slice(0, 20), url: c.url }],
      })),
    } },
  };
}
const MENU_QR = [
  { content_type: "text", title: "🛒 طلب شي إن", payload: "SHEIN" },
  { content_type: "text", title: "📦 المنتجات", payload: "SHOP" },
  { content_type: "text", title: "ℹ️ معلومات ومواعيد", payload: "INFO" },
  { content_type: "text", title: "👨‍💼 موظف", payload: "HUMAN" },
];

function welcome() {
  return [
    textMsg("أهلاً بك في محل ترند للإلكترونيات 👋\nأنا مساعدك الذكي، معاك على مدار الساعة. أقدر أساعدك في:\n\n🛒 حساب سعر سلة شي إن (ألصق رابط السلة هنا)\n📦 تصفّح المنتجات والأسعار\n❓ شرح أي خدمة خطوة بخطوة\n👨‍💼 توصيلك بموظف لو حبيت\n\nاكتب سؤالك، أو اختر من الأزرار 👇"),
  ];
}

// ── intents ─────────────────────────────────────────────────────────────────
async function sheinFlow(pageId: string, psid: string, token: string, link: string) {
  await sendMessengerMessage(pageId, psid, { text: "📩 وصلنا رابط سلتك! جاري حسابها الآن… ثوانٍ من فضلك ⏳" }, token).catch(() => {});
  await sendMessengerAction(pageId, psid, "typing_on", token);
  const out = await sheinQuote(link);
  for (const m of out) await sendMessengerMessage(pageId, psid, m, token).catch(() => {});
}

async function sheinQuote(link: string): Promise<Record<string, unknown>[]> {
  try {
    const r = await fetch(`${SHEIN_SITE}/api/resolve-cart`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url: link }),
    });
    const d = await r.json();
    if (!d?.success || !Array.isArray(d.items) || !d.items.length) {
      return [textMsg(d?.message || "تعذّر قراءة هذه السلة 🙏 تأكد أنه رابط سلة مشتركة من شي إن وأعد الإرسال، أو اختر «موظف» لمساعدتك.")];
    }
    let lyd: number | null = null;
    try {
      const { data: s } = await supabaseAdmin.from("settings").select("exchange_rate, profit_rate").eq("id", 1).single();
      const rate = Number(s?.exchange_rate); const comm = Number.isFinite(Number(s?.profit_rate)) ? Number(s!.profit_rate) / 100 : 0.01;
      if (rate > 0) lyd = Math.round(Number(d.estimatedPrice) * (1 + comm) * rate);
    } catch { /* show USD */ }
    const cards = d.items.slice(0, 10).map((i: Record<string, unknown>) => ({
      title: String(i.name || "منتج").slice(0, 80),
      subtitle: `${i.variant ? String(i.variant) + " · " : ""}$${i.unitSaleUsd}`,
      image: (i.image as string) || null,
      url: SHEIN_SITE, btn: "اطلبها الآن",
    }));
    const price = lyd != null ? `💰 السعر التقديري: ${lyd.toLocaleString("ar-LY")} د.ل` : `💰 الإجمالي: $${d.estimatedPrice}`;
    return [
      { text: `🛒 سلّتك من شي إن — ${d.itemCount} صنف\n${price}\n(أسعار العروض · الشحن يُحسب حسب الوزن)` },
      cardsMsg(cards),
      buttonMsg(`لتحديد الكميات وإتمام الدفع، افتح الموقع 👇\n${BUY_NOTE}`, [{ title: "✅ أكمل الطلب", url: SHEIN_SITE }]),
    ];
  } catch {
    return [textMsg("خدمة التسعير مشغولة الآن 🙏 جرّب بعد قليل، أو اختر «موظف».")];
  }
}

function infoMsg(branches: { name?: string; phone?: string; addrAr?: string }[]) {
  const br = branches.length
    ? branches.map((b) => `• فرع ${b.name}: ${b.addrAr || ""}${b.phone ? `\n  ☎️ ${b.phone}` : ""}`).join("\n")
    : "تواصل معنا وسنرشدك لأقرب فرع.";
  return [
    textMsg(`ℹ️ معلومات محل ترند للإلكترونيات\n\n🕒 مواعيد العمل:\n${WORK_HOURS}\n\n📍 الفروع:\n${br}\n\n📞 واتساب: ${WA}`),
    buttonMsg("روابط سريعة:", [
      { title: "🌐 الموقع", url: SITE },
      { title: "💬 واتساب", url: `https://wa.me/218${WA.replace(/^0/, "")}` },
      { title: "📘 فيسبوك", url: "https://www.facebook.com/trend_store2020" },
    ]),
  ];
}

function registerMsg() {
  return [
    buttonMsg("📝 طريقة التسجيل في موقع ترند:\n\n1) افتح الموقع واضغط «دخول»\n2) اختر «إنشاء حساب»\n3) اكتب اسمك ورقم هاتفك وكلمة السر\n4) أو ادخل مباشرة بحساب Google\n5) بعدها تقدر تطلب وتتابع طلباتك وتشحن محفظتك\n\nابدأ من هنا 👇", [
      { title: "📝 إنشاء حساب", url: `${SITE}/register` },
      { title: "🔑 تسجيل الدخول", url: `${SITE}/login` },
    ]),
  ];
}

function sheinHowToMsg() {
  return [
    buttonMsg("🛒 كيف تطلب من شي إن عبر ترند — خطوة بخطوة:\n\n1) في تطبيق شي إن، افتح سلتك\n2) اضغط «مشاركة» (Share) وانسخ رابط السلة\n3) ألصق الرابط هنا 👈 نحسب لك السعر بالدينار فوراً\n4) تحدّد الكميات وتكمل الدفع في الموقع\n5) نشتري السلة ونشحنها لك لليبيا\n\n" + BUY_NOTE, [
      { title: "🛒 افتح موقع شي إن", url: SHEIN_SITE },
    ]),
  ];
}

async function humanFlow(pageId: string, psid: string): Promise<Record<string, unknown>[]> {
  // Alert the staff through the store's own notifications (bell + phone push).
  try {
    const { data: staff } = await supabaseAdmin.from("profiles").select("id").in("role", ["admin", "employee"]).limit(20);
    await Promise.all((staff || []).map((s) => notifyUser(s.id, {
      type: "support", important: true, tag: "fb-human",
      title: "💬 زبون في مسنجر يطلب موظفاً",
      body: "افتح صندوق رسائل صفحة فيسبوك للرد على الزبون.",
      link: "/admin",
    }).catch(() => {})));
  } catch { /* best effort */ }
  return [textMsg("تم تنبيه فريق ترند ✅\nحيردّ عليك موظف هنا في أقرب وقت ضمن أوقات العمل 🕒\nوتقدر تكمل معي للأسئلة السريعة أو حساب سلة شي إن.")];
}

async function aiAnswer(text: string): Promise<Record<string, unknown>[]> {
  try {
    const r = await fetch(`${SITE}/api/ai/assistant`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ messages: [{ role: "user", content: text.slice(0, 500) }] }),
    });
    const d = await r.json();
    const reply = String(d?.reply || "ممكن توضّح أكثر؟ أو اختر من الأزرار 👇").slice(0, 1200);
    const out: Record<string, unknown>[] = [{ text: reply }];
    const prods = Array.isArray(d?.products) ? d.products : [];
    if (prods.length) {
      out.push(cardsMsg(prods.map((p: Record<string, unknown>) => ({
        title: String(p.name || "منتج"),
        subtitle: p.price != null ? `${Number(p.price).toLocaleString("ar-LY")} د.ل${p.inStock === false ? " · غير متوفر" : ""}` : undefined,
        image: (p.image_url as string) || null,
        url: `${SITE}/products/${p.id}`,
      }))));
      out.push(textMsg(BUY_NOTE));
    } else if (d?.page?.href && PAGES[d.page.href]) {
      out.push(buttonMsg("افتح الصفحة المناسبة 👇", [{ title: d.page.label || "افتح", url: `${SITE}${d.page.href}` }]));
    } else {
      out[out.length - 1] = textMsg(reply);
    }
    return out;
  } catch {
    return [textMsg("صار خلل بسيط 🙏 عاود بعد شوية أو اختر «موظف».")];
  }
}

/** Does this text contain a SHEIN cart link / code? (used by the comment feature) */
export function hasSheinLink(text: string): boolean { return SHEIN_RE.test(String(text || "")); }
export function firstSheinLink(text: string): string | null { const m = String(text || "").match(SHEIN_RE); return m ? m[0] : null; }

/**
 * TREND-only feature: a customer drops a SHEIN cart link in a COMMENT on an enabled post;
 * we price it and send the result privately in Messenger (with a "complete on the site" button).
 * Returns true if a private quote was sent.
 */
export async function sheinCommentReply(pageId: string, commentId: string, link: string, pageToken: string): Promise<boolean> {
  try {
    await sendCommentReply(pageId, commentId, { text: "📩 وصلنا رابط سلتك! جاري حسابها الآن… ⏳" }, pageToken).catch(() => {});
    const out = await sheinQuote(link);
    for (const m of out) await sendCommentReply(pageId, commentId, m, pageToken).catch(() => {});
    return true;
  } catch { return false; }
}

// ── router ──────────────────────────────────────────────────────────────────
export async function handleMessengerEvent(pageId: string, psid: string, text: string): Promise<void> {
  const token = await pageToken(pageId);
  if (!token) return;
  const msg = (text || "").trim();
  const P = msg.toUpperCase();
  await sendMessengerAction(pageId, psid, "mark_seen", token);
  await sendMessengerAction(pageId, psid, "typing_on", token);

  // SHEIN link → its own flow (sends its own waiting + messages)
  if (SHEIN_RE.test(msg)) { await sheinFlow(pageId, psid, token, msg); return; }

  let replies: Record<string, unknown>[];
  const has = (...k: string[]) => k.some((w) => msg.includes(w));

  if (P === "HUMAN" || has("موظف", "بشري", "مساعدة مباشرة", "اكلم", "أكلم", "حد يرد", "شكوى")) replies = await humanFlow(pageId, psid);
  else if (P === "SHEIN") replies = sheinHowToMsg();
  else if (P === "SHOP") replies = [buttonMsg("تصفّح منتجات محل ترند — هواتف، لابتوبات، إكسسوارات والمزيد:", [{ title: "📦 المتجر", url: `${SITE}/products` }])];
  else if (P === "INFO" || has("مواعيد", "اوقات", "أوقات", "ساعات", "دوام", "فرع", "فروع", "عنوان", "وين", "موقعكم", "تواصل", "رقم", "اتصال")) {
    let branches: { name?: string; phone?: string; addrAr?: string }[] = [];
    try { const { data } = await supabaseAdmin.from("store_settings").select("data").eq("id", 1).single();
      branches = Array.isArray(data?.data?.branches) ? data.data.branches : []; } catch { /* none */ }
    replies = infoMsg(branches);
  }
  else if (has("تسجيل", "حساب جديد", "انشاء حساب", "إنشاء حساب", "اشتراك", "اسجل", "أسجل")) replies = registerMsg();
  else if (has("شي ان", "شي إن", "شين", "shein") && has("كيف", "طريقة", "ازاي", "ابي اطلب", "أبي اطلب", "اطلب")) replies = sheinHowToMsg();
  else if (!msg || P === "GET_STARTED" || P === "HELP" || GREET_RE.test(msg)) replies = welcome();
  else replies = await aiAnswer(msg);

  for (const m of replies) await sendMessengerMessage(pageId, psid, m, token).catch(() => {});
}
