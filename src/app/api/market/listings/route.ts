import { NextRequest, NextResponse } from "next/server";
import { getUser } from "@/lib/apiAuth";
import { db, settings, CONDITIONS } from "@/lib/market";
import { notifyAdmins } from "@/lib/notify";

// GET: public browse of active listings (?q ?category ?condition ?min ?max ?sort=new|cheap|expensive ?mine=1)
export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  if (p.get("mine")) {
    const user = await getUser();
    if (!user) return NextResponse.json({ error: "غير مسجل" }, { status: 401 });
    const { data } = await db.from("market_listings").select("*").eq("seller_id", user.id).order("created_at", { ascending: false });
    return NextResponse.json({ listings: data || [] });
  }
  let q = db.from("market_listings").select("id,title,category,brand,model,storage,condition,battery_health,price,images,city,diag_report_id,created_at,status,sale_type,current_bid,start_price,bids_count,auction_ends_at")
    .in("status", ["active", "reserved"]).limit(120);
  const text = (p.get("q") || "").trim().replace(/[%,()]/g, " ");
  if (text) q = q.or(`title.ilike.%${text}%,brand.ilike.%${text}%,model.ilike.%${text}%`);
  if (p.get("category")) q = q.eq("category", p.get("category")!);
  if (p.get("type") === "auction") q = q.eq("sale_type", "auction").eq("status", "active");
  if (p.get("condition") && CONDITIONS[p.get("condition")!]) q = q.eq("condition", p.get("condition")!);
  if (Number(p.get("min")) > 0) q = q.gte("price", Number(p.get("min")));
  if (Number(p.get("max")) > 0) q = q.lte("price", Number(p.get("max")));
  const sort = p.get("sort");
  q = sort === "cheap" ? q.order("price") : sort === "expensive" ? q.order("price", { ascending: false }) : q.order("created_at", { ascending: false });
  const { data } = await q;
  return NextResponse.json({ listings: data || [] });
}

// POST: create a listing (goes to admin review first)
export async function POST(req: NextRequest) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "سجّل الدخول باش تبيع" }, { status: 401 });
  const b = await req.json().catch(() => ({}));
  const s = await settings();
  const title = String(b.title || "").trim().slice(0, 100);
  const images = (Array.isArray(b.images) ? b.images : []).filter((u: unknown) => typeof u === "string" && /^https:\/\//.test(u)).slice(0, 8);
  if (title.length < 3) return NextResponse.json({ error: "اكتب اسم الجهاز" }, { status: 400 });
  if (!CONDITIONS[b.condition]) return NextResponse.json({ error: "اختر حالة الجهاز" }, { status: 400 });
  if (images.length < 2) return NextResponse.json({ error: "ارفع صورتين على الأقل للجهاز" }, { status: 400 });
  if (b.agree_terms !== true) return NextResponse.json({ error: "لازم توافق على شروط النشر أولاً" }, { status: 400 });

  const isAuction = b.sale_type === "auction";
  // fixed → price; auction → starting price. Both must clear the minimum.
  const price = Math.round(Number(isAuction ? b.start_price : b.price));
  if (!(price >= s.min_price)) return NextResponse.json({ error: `أقل ${isAuction ? "سعر بداية" : "سعر"} ${s.min_price} د.ل` }, { status: 400 });
  // auction start must cover the deposit, else the winner would pay more than the price.
  if (isAuction && price < s.bid_deposit) return NextResponse.json({ error: `سعر بداية المزاد لازم يكون ${s.bid_deposit} د.ل على الأقل (قيمة العربون)` }, { status: 400 });

  // auction-only validation
  let auctionCols: Record<string, unknown> = {};
  if (isAuction) {
    const increment = Math.max(1, Math.round(Number(b.bid_increment) || 10));
    const buyNow = b.buy_now_price ? Math.round(Number(b.buy_now_price)) : null;
    const reserve = b.reserve_price ? Math.round(Number(b.reserve_price)) : null;
    if (buyNow != null && !(buyNow > price)) return NextResponse.json({ error: "سعر «اشترِ الآن» لازم يكون أعلى من سعر البداية" }, { status: 400 });
    if (reserve != null && reserve < price) return NextResponse.json({ error: "السعر الأدنى (reserve) ما يصحّش أقل من سعر البداية" }, { status: 400 });
    let endsAt: string | null = null;
    if (b.auction_ends_at) {
      const t = new Date(b.auction_ends_at).getTime();
      const maxEnd = Date.now() + 14 * 864e5;
      if (!(t > Date.now() + 30 * 60e3)) return NextResponse.json({ error: "وقت نهاية المزاد لازم يكون بعد نصف ساعة على الأقل" }, { status: 400 });
      if (t > maxEnd) return NextResponse.json({ error: "أقصى مدة للمزاد 14 يوم" }, { status: 400 });
      endsAt = new Date(t).toISOString();
    }
    auctionCols = { sale_type: "auction", start_price: price, bid_increment: increment, buy_now_price: buyNow, reserve_price: reserve, auction_ends_at: endsAt, current_bid: null, bids_count: 0 };
  }

  const { count } = await db.from("market_listings").select("id", { count: "exact", head: true }).eq("seller_id", user.id).in("status", ["pending", "active", "ended"]);
  if ((count || 0) >= 10) return NextResponse.json({ error: "عندك 10 إعلانات نشطة — احذف واحد قبل ما تضيف" }, { status: 429 });
  const bh = Number(b.battery_health);
  const { data, error } = await db.from("market_listings").insert({
    seller_id: user.id, title, price, images, condition: b.condition, terms_agreed_at: new Date().toISOString(), ...auctionCols,
    category: String(b.category || "هواتف").slice(0, 40), brand: String(b.brand || "").slice(0, 40) || null, model: String(b.model || "").slice(0, 60) || null,
    storage: String(b.storage || "").slice(0, 20) || null, color: String(b.color || "").slice(0, 30) || null,
    battery_health: bh >= 1 && bh <= 100 ? Math.round(bh) : null, description: String(b.description || "").slice(0, 2000) || null,
    city: String(b.city || "").slice(0, 40) || null, diag_report_id: /^[0-9a-f-]{36}$/i.test(b.diag_report_id || "") ? b.diag_report_id : null,
  }).select("id").single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  await notifyAdmins({ type: "market", link: "/admin/market", title: isAuction ? "🔨 مزاد جديد ينتظر المراجعة" : "🆕 إعلان جديد ينتظر المراجعة", body: `«${title}» — ${price.toLocaleString("ar-LY")} د.ل. راجع واقبل أو ارفض.` });
  return NextResponse.json({ success: true, id: data.id });
}

