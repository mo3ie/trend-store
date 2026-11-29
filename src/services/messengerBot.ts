import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { getSystemPageToken, isPageTokenAlive, sendMessengerMessage, sendMessengerAction } from "@/services/meta";
import { PAGES } from "@/lib/siteGuide";

/**
 * Messenger assistant for the whole store (not SHEIN only).
 * - A SHEIN share link → instant cart quote (via the order site's /api/resolve-cart).
 * - Anything else → the store's AI assistant (Trendy) answers + a helpful link.
 * - Greeting / menu → welcome + buttons to the main sections.
 * Payments and data entry always finish on the website (links), never in chat.
 */
const SITE = process.env.NEXT_PUBLIC_SITE_URL || "https://www.trendstore-ly.com";
const SHEIN_SITE = process.env.SHEIN_SITE_URL || "https://order.trendstore-ly.com";

const SHEIN_RE = /https?:\/\/[^\s"'<>]*(?:shein\.com|onelink[^\s"'<>]*)[^\s"'<>]*|\b\d_[A-Za-z0-9]{6,}\b/i;
const GREET_RE = /^(ابدأ|البداية|بداية|مرحبا|مرحبًا|هلا|السلام|هاي|hi|hello|start|menu|القائمة|قائمة|مساعدة|help)\b/i;

async function pageToken(pageId: string): Promise<string | null> {
  // A page can have several stored token rows (some stale); add the system token too,
  // and return the first one that's actually alive.
  const cands: string[] = [];
  try {
    const { data } = await supabaseAdmin.from("connected_pages").select("page_access_token").eq("page_id", pageId);
    cands.push(...(data || []).map((r) => r.page_access_token as string).filter(Boolean));
  } catch { /* fall through */ }
  const sys = await getSystemPageToken(pageId).catch(() => null);
  if (sys) cands.push(sys);
  for (const t of cands) {
    if (await isPageTokenAlive(pageId, t).catch(() => false)) return t;
  }
  return cands[0] || null;
}

// A row of up to 3 web-link buttons.
function buttonMsg(text: string, buttons: { title: string; url: string }[]) {
  return {
    attachment: {
      type: "template",
      payload: {
        template_type: "button",
        text: text.slice(0, 640),
        buttons: buttons.slice(0, 3).map((b) => ({ type: "web_url", title: b.title.slice(0, 20), url: b.url })),
      },
    },
  };
}
const MENU_QR = {
  quick_replies: [
    { content_type: "text", title: "🛒 طلب شي إن", payload: "SHEIN" },
    { content_type: "text", title: "📦 المتجر", payload: "SHOP" },
    { content_type: "text", title: "🧾 طلباتي", payload: "ORDERS" },
    { content_type: "text", title: "❓ مساعدة", payload: "HELP" },
  ],
};

function welcome() {
  return buttonMsg(
    "أهلاً بك في محل ترند 👋\nأنا مساعدك الذكي. أقدر:\n• أحسب سعر سلة شي إن (ألصق رابط السلة هنا)\n• أدلّك على المنتجات والخدمات\n• أرد على أي سؤال عن المتجر\nاكتب سؤالك، أو اختر:",
    [
      { title: "🛒 طلب شي إن", url: SHEIN_SITE },
      { title: "📦 تصفّح المتجر", url: `${SITE}/products` },
      { title: "🧾 حسابي وطلباتي", url: `${SITE}/orders` },
    ],
  );
}

async function sheinQuote(link: string): Promise<Record<string, unknown>[]> {
  try {
    const r = await fetch(`${SHEIN_SITE}/api/resolve-cart`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: link }),
    });
    const d = await r.json();
    if (!d?.success || !Array.isArray(d.items) || !d.items.length) {
      return [{ text: d?.message || "تعذّر قراءة هذه السلة. تأكد أنه رابط سلة مشتركة من شي إن وأعد المحاولة." }];
    }
    // USD → LYD using the same settings the site quotes from.
    let lyd: number | null = null;
    try {
      const { data: s } = await supabaseAdmin.from("settings").select("exchange_rate, profit_rate").eq("id", 1).single();
      const rate = Number(s?.exchange_rate); const comm = Number.isFinite(Number(s?.profit_rate)) ? Number(s!.profit_rate) / 100 : 0.01;
      if (rate > 0) lyd = Math.round(Number(d.estimatedPrice) * (1 + comm) * rate);
    } catch { /* show USD only */ }

    const lines = d.items.slice(0, 8).map((i: Record<string, unknown>) => {
      const v = i.variant ? ` (${String(i.variant)})` : "";
      return `• ${String(i.name).slice(0, 48)}${v} — $${i.unitSaleUsd}`;
    }).join("\n");
    const more = d.items.length > 8 ? `\n…و${d.items.length - 8} صنف آخر` : "";
    const price = lyd != null ? `💰 السعر التقديري: ${lyd.toLocaleString("ar-LY")} د.ل` : `💰 الإجمالي: $${d.estimatedPrice}`;
    return [
      { text: `🛒 سلّتك من شي إن — ${d.itemCount} صنف\n${price}\n(أسعار العروض، والشحن يُحسب حسب الوزن)\n\n${lines}${more}` },
      buttonMsg("لإكمال الطلب وتحديد الكميات والدفع، افتح الموقع:", [{ title: "✅ أكمل الطلب", url: SHEIN_SITE }]),
    ];
  } catch {
    return [{ text: "خدمة التسعير مشغولة الآن، جرّب بعد قليل." }];
  }
}

async function aiAnswer(text: string): Promise<Record<string, unknown>[]> {
  try {
    const r = await fetch(`${SITE}/api/ai/assistant`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ messages: [{ role: "user", content: text.slice(0, 500) }] }),
    });
    const d = await r.json();
    const reply = String(d?.reply || "ممكن توضح أكثر؟").slice(0, 900);
    const out: Record<string, unknown>[] = [];
    const page = d?.page?.href && PAGES[d.page.href] ? { title: d.page.label || "افتح الصفحة", url: `${SITE}${d.page.href}` } : null;
    if (page) out.push(buttonMsg(reply, [page]));
    else out.push({ text: reply, ...MENU_QR });
    return out;
  } catch {
    return [{ text: "صار خلل بسيط، عاود بعد شوية.", ...MENU_QR }];
  }
}

export async function handleMessengerEvent(pageId: string, psid: string, text: string): Promise<void> {
  const token = await pageToken(pageId);
  if (!token) return;
  const msg = (text || "").trim();
  await sendMessengerAction(pageId, psid, "mark_seen", token);
  await sendMessengerAction(pageId, psid, "typing_on", token);

  let replies: Record<string, unknown>[];
  const P = msg.toUpperCase();
  if (SHEIN_RE.test(msg)) replies = await sheinQuote(msg);
  else if (P === "SHEIN") replies = [buttonMsg("ألصق رابط سلة شي إن هنا وأحسبها لك فوراً 🛒", [{ title: "🛒 موقع شي إن", url: SHEIN_SITE }])];
  else if (P === "SHOP") replies = [buttonMsg("تصفّح منتجات محل ترند:", [{ title: "📦 المتجر", url: `${SITE}/products` }])];
  else if (P === "ORDERS") replies = [buttonMsg("حسابك وطلباتك:", [{ title: "🧾 طلباتي", url: `${SITE}/orders` }])];
  else if (!msg || P === "HELP" || P === "GET_STARTED" || GREET_RE.test(msg)) replies = [welcome()];
  else replies = await aiAnswer(msg);

  for (const m of replies) {
    await sendMessengerMessage(pageId, psid, m, token).catch(() => {});
  }
}
