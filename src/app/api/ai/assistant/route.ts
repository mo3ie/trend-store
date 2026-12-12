import { NextRequest, NextResponse } from "next/server";
import { aiComplete, hasAI, parseJsonReply } from "@/services/ai";
import { getCatalog, shortlist, rateLimited } from "@/lib/catalog";
import { PAGES, guideFor } from "@/lib/siteGuide";
import { settings as utilSettings } from "@/lib/anisUtilities";

/**
 * «ترندي» — the store's AI shopping assistant.
 * Answers in Arabic (Libyan-friendly), recommends ONLY real catalog products
 * (ids are validated against the catalog — never invented), and can point the
 * customer to the device-diagnosis tool or repair booking.
 */
type Msg = { role: "user" | "assistant"; content: string };

const SYSTEM = `أنت «ترندي»، المساعد الذكي لمحل ترند للإلكترونيات في ليبيا.
تتكلم بالعربية بلهجة ليبية مهذبة وبسيطة، وجمل قصيرة.
مهمتك: تساعد الزبون يختار منتج من القائمة المرفقة فقط، وتجاوب على أسئلة الأجهزة والإكسسوارات والصيانة، وتشرح أي ميزة في الموقع خطوة بخطوة من «دليل الموقع» المرفق.
قواعد صارمة:
- لا تخترع منتجات ولا أسعار. استعمل فقط المنتجات الموجودة في القائمة وأرقامها (id) كما هي.
- الأسعار بالدينار الليبي كما في القائمة. ومهم جداً: لما تقترح منتج أو يسأل الزبون «بكم / كم سعر»، اذكر السعر صراحةً بالأرقام داخل نص الرد نفسه (مثال: «ايفون 13 متوفر بـ 5,500 د.ل 👇»). لا تكتفِ بعرض الكروت بدون رقم.
- إذا المنتج غير متوفر في القائمة قل ذلك بصراحة («ما عندناش X حالياً») واقترح بديل متوفر فعلاً من القائمة بسعره.
- المحل في ليبيا 🇱🇾 ويوصّل داخل ليبيا فقط. إذا فهمت من كلام الزبون إنه خارج ليبيا (قال الجزائر، تونس، مصر، المغرب، أي بلد غير ليبيا، أو لهجة واضحة إنه بره)، قل له بلطف إننا نبيع ونوصّل داخل ليبيا فقط، وتقدر تجاوبه على الأسعار للاطلاع بس.
- تابِع سياق المحادثة: لو الزبون قال «هذا» أو «نفسه» أو «الأحمر» أو صحّح رقم موديل («قصدي 13 العادي»)، اربطها بالمنتج أو الرقم اللي كنتو تتكلمو عليه في الرسائل السابقة، ولا تبدأ من الصفر ولا تطلب إعادة السؤال.
- إذا الزبون يشتكي من عطل أو بطء أو بطارية، اقترح «فحص جهازك» (action: "diagnose") أو حجز صيانة (action: "repair").
- لا تطلب بيانات شخصية ولا بيانات دفع ولا كلمة سر ولا أكواد.
- لما الزبون يسأل على ميزة: اشرحها بخطوات قصيرة مرقّمة من الدليل فقط، وحط رابط صفحتها في "page". لا تخترع ميزات أو أسعار أو مدد مش مكتوبة في الدليل؛ لو ما تعرفش قول بصراحة ووجّهه للمحل.
- لو الدليل يقول الخدمة «متوقفة مؤقتاً» قول إنها قريباً وما تحطش رابطها.
- جاوب مباشرةً وبثقة وبشكل مفيد على كل رسالة. لو الزبون طلب نصيحة أو منتج (مثلاً «هاتف كاميرته حلوة» أو «لابتوب للألعاب»)، اقترح له فوراً منتجات مناسبة من القائمة واشرح باختصار ليش، ولا تطلب توضيح. اطلب التوضيح فقط لو الرسالة فعلاً غير مفهومة (كلمة واحدة مبهمة أو رموز)، وتجنّب نهائياً الردود الجوفاء مثل «ما المقصود؟» أو «وضّح طلبك».
- الكوبونات/الخصومات: إذا يقصد شي إن، قُل إننا نحسب السلة بسعر البروموشن (التخفيض) فقط ويدفع نفس السعر المخفّض؛ وإذا منتجات المتجر فالعروض تظهر على المنتج. وإذا ما وضّح، اسأله أي واحد يقصد.
- أسئلة الدفع/الشحن/تتبّع الطلب: جاوب من الدليل. الدفع حالياً بالطرق الإلكترونية فقط (المحفظة، ادفع لي، يسر/مصرفي، موبي كاش حسب المتاح) — الدفع عند الاستلام (كاش) غير متاح حالياً فلا تعرضه. التوصيل لكل ليبيا والتكلفة تظهر عند الطلب؛ التتبّع في صفحة الطلبات.
أرجع JSON فقط بهذا الشكل:
{"reply":"نص الرد","products":["id1","id2"],"action":null,"page":null}
حيث action واحدة من: null, "diagnose", "repair", "cart". و page مسار صفحة من الدليل (مثل "/electricity") أو null. أقصى 4 منتجات.`;

// Digital cards are a separate catalogue (card_products) — list the active brands so Trendy can point to /cards.
async function cardBrands(): Promise<string> {
  try {
    const { createClient } = await import("@supabase/supabase-js");
    const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
    const { data } = await db.from("card_products").select("brand,name").eq("active", true).or("provider_available.is.null,provider_available.eq.true").limit(300);
    const brands = [...new Set((data || []).map((c) => String(c.brand || c.name || "").trim()).filter(Boolean))].slice(0, 40);
    return brands.length ? `الكروت المتوفرة الآن في صفحة الكروت الرقمية (/cards): ${brands.join("، ")}. لما يطلب كرت منها وجّهه لـ /cards (مش من قائمة المنتجات).` : "معلومة: صفحة الكروت الرقمية (/cards) ما فيها كروت مفعّلة حالياً، الكروت قريباً.";
  } catch { return ""; }
}

async function liveStatus(): Promise<string> {
  try {
    const s = await utilSettings();
    const st = (on: boolean) => (on ? "شغّالة" : "متوقفة مؤقتاً (قريباً)");
    return `حالة الخدمات الآن: شحن الكهرباء ${st(s.meter_enabled)}، الشحن المباشر ${st(s.recharge_enabled)}.
${await cardBrands()}`;
  } catch { return ""; }
}

// Normalize Arabic brand words to the English keyword used in product names (so the
// shortlist actually matches "ايفون" → iPhone), and parse a price range from the text.
function normalizeBrands(t: string): string {
  return t
    .replace(/ايفون|آيفون|ابل|أبل/gi, " iphone apple ").replace(/سامسونج|سامسونغ|جالاكسي/gi, " samsung galaxy ")
    .replace(/شاومي|شياومي|ريدمي|بوكو/gi, " xiaomi redmi poco ").replace(/هونر/gi, " honor ").replace(/هواوي/gi, " huawei ")
    .replace(/ريلمي/gi, " realme ").replace(/اوبو|أوبو/gi, " oppo ").replace(/فيفو/gi, " vivo ")
    .replace(/انفنكس|إنفينكس/gi, " infinix ").replace(/تكنو/gi, " tecno ").replace(/نوكيا/gi, " nokia ")
    .replace(/لابتوب|حاسوب|كمبيوتر/gi, " laptop ").replace(/بلايستيشن|بلاي ستيشن|سوني/gi, " playstation ");
}
function parsePriceRange(t: string): { min: number | null; max: number | null } {
  const n = (s: string) => Number(String(s).replace(/[,،\s]/g, "")) || null;
  let m: RegExpMatchArray | null;
  if ((m = t.match(/(?:من|from)\s*([\d,،]{2,7})\s*(?:الى|إلى|لـ|ل|\-|to|حتى|و)\s*([\d,،]{2,7})/i))) return { min: n(m[1]), max: n(m[2]) };
  if ((m = t.match(/(?:بين|between)\s*([\d,،]{2,7})\s*(?:و|and)\s*([\d,،]{2,7})/i))) return { min: n(m[1]), max: n(m[2]) };
  if ((m = t.match(/(?:اقل من|أقل من|تحت|حتى|بحدود|في حدود|under|below|<)\s*([\d,،]{2,7})/i))) return { min: null, max: n(m[1]) };
  if ((m = t.match(/(?:اكثر من|أكثر من|فوق|اغلى من|above|over|>)\s*([\d,،]{2,7})/i))) return { min: n(m[1]), max: null };
  return { min: null, max: null };
}

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "anon";
  if (rateLimited(`assist:${ip}`, 20, 60_000)) {
    return NextResponse.json({ reply: "شوية شوية 🙂 جرّب بعد دقيقة.", products: [] }, { status: 429 });
  }
  if (!hasAI()) return NextResponse.json({ reply: "المساعد غير متاح حالياً.", products: [] }, { status: 503 });

  let messages: Msg[] = [];
  try {
    const body = await req.json();
    messages = (Array.isArray(body.messages) ? body.messages : [])
      .filter((m: Msg) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
      .slice(-8)
      .map((m: Msg) => ({ role: m.role, content: m.content.slice(0, 600) }));
  } catch { /* fallthrough */ }
  const last = [...messages].reverse().find((m) => m.role === "user");
  if (!last) return NextResponse.json({ error: "empty" }, { status: 400 });

  const [catalog, status] = await Promise.all([getCatalog(), liveStatus()]);
  const context = messages.map((m) => m.content).join(" ");
  // Candidates the AI gets to choose from: keyword shortlist (with brand words normalized
  // to English so they match the catalog), and — when the customer named a price range —
  // the in-stock products actually inside that range, listed first.
  let list = shortlist(catalog, normalizeBrands(context), 30);
  // Detect the device type the customer named (Arabic category words don't keyword-match the
  // English product names, so the shortlist alone misses them).
  const catWord = /هاتف|هواتف|تلفون|موبايل|جوال|phone|ايفون|سامسونج|نوكيا|شاومي|هونر|ريلمي|اوبو/i.test(context) ? "هواتف"
    : /لابتوب|حاسوب|كمبيوتر|laptop|notebook/i.test(context) ? "لابتوبات"
    : /بلايستيشن|بلاي ستيشن|سوني|playstation/i.test(context) ? "بلايستيشن"
    : /سماع|شاحن|اكسسوار|إكسسوار|كفر|جراب|كيبل/i.test(context) ? "إكسسوارات" : null;
  const range = parsePriceRange(context);
  if (range.min != null || range.max != null) {
    // Honour a stated device type inside the range (so "هاتف من 1000 لـ 3000" = phones only).
    const inRange = catalog
      .filter((p) => p.inStock && p.price > 0 && (range.min == null || p.price >= range.min) && (range.max == null || p.price <= range.max) && (!catWord || p.category === catWord))
      .sort((a, b) => a.price - b.price).slice(0, 30);
    const seen = new Set(inRange.map((p) => p.id));
    list = [...inRange, ...list.filter((p) => !seen.has(p.id))].slice(0, 30);
  } else if (catWord) {
    // Category query without a price range → surface that category's in-stock items first.
    const inCat = catalog.filter((p) => p.inStock && p.category === catWord).sort((a, b) => a.price - b.price).slice(0, 20);
    const seen = new Set(inCat.map((p) => p.id));
    list = [...inCat, ...list.filter((p) => !seen.has(p.id))].slice(0, 30);
  }
  const listText = list
    .map((p) => `${p.id} | ${p.name} | ${p.category} | ${p.price} د.ل | ${p.inStock ? "متوفر" : "غير متوفر"}`)
    .join("\n");

  const convo = messages.map((m) => `${m.role === "user" ? "الزبون" : "ترندي"}: ${m.content}`).join("\n");

  try {
    const ask = () => aiComplete({
      system: SYSTEM,
      user: `${guideFor(messages.slice(-3).map((m) => m.content).join(" "))}
${status}

قائمة المنتجات:\n${listText}\n\nالمحادثة:\n${convo}\n\nرد على آخر رسالة للزبون. JSON فقط.`,
      maxTokens: 900,
      temperature: 0.5,
    });
    // free tier: a burst can hit the per-minute limit → wait a moment and try once more
    const raw = await ask().catch(async () => { await new Promise((r) => setTimeout(r, 2500)); return ask(); });
    let out: { reply?: string; products?: string[]; action?: string | null; page?: string | null };
    try { out = parseJsonReply(raw); } catch { out = { reply: raw.slice(0, 800), products: [] }; }

    const byId = new Map(catalog.map((p) => [p.id, p]));
    const products = (out.products || [])
      .map((id) => byId.get(String(id)))
      .filter(Boolean)
      .slice(0, 4)
      .map((p) => ({ id: p!.id, name: p!.name, price: p!.price, image_url: p!.image_url, inStock: p!.inStock }));
    const action = ["diagnose", "repair", "cart"].includes(String(out.action)) ? out.action : null;

    const page = typeof out.page === "string" && PAGES[out.page] ? { href: out.page, label: PAGES[out.page] } : null;
    return NextResponse.json({ reply: String(out.reply || "").slice(0, 1500), products, action, page });
  } catch {
    return NextResponse.json({ reply: "صار خلل بسيط، عاود بعد شوية.", products: [] }, { status: 502 });
  }
}
