"use client";
/* eslint-disable react-hooks/set-state-in-effect --
 * The OAuth callback reports its verdict in the query string and nothing else
 * carries it: the one effect below reads ?success / ?error once, shows it, and
 * strips it so a refresh cannot replay a message about something that already
 * happened. There is no render-time source to derive that from. Scoped to this
 * file, which has exactly that one case. */

/**
 * «الردّ الآليّ — إنستغرام».
 *
 * Built to the «أدوات فيسبوك» pattern on the operator's instruction ("نفس فكرة
 * ادوات فيسبوك حتكون ادوات الانستغرام") — the same header, palette, fonts and
 * bottom nav — rather than to the TikTok design language, which was a deliberate
 * departure for a different platform.
 *
 * One screen, not two. The Facebook tools put the account list and its settings
 * on separate routes; the lesson from the TikTok bot ("الواجهة تدوخ... كثرة و
 * تدويخ") was that an extra hop is an extra place to get lost. An account expands
 * in place.
 */

import { useCallback, useEffect, useState } from "react";
import {
  // lucide-react dropped its brand glyphs; Camera is the nearest neutral mark.
  Camera as Instagram, Loader2, CheckCircle, AlertCircle, Link2, Settings2,
  MessageCircle, Lock, Sparkles, ChevronDown, ChevronUp, Save, Radio,
} from "lucide-react";
import { useLang } from "@/hooks/useLang";
import { useTheme } from "@/hooks/useTheme";
import { botColors } from "@/lib/botTheme";
import FbHeader, { FbPageHead } from "@/components/fb/FbHeader";
import AdsBottomNav from "@/components/AdsBottomNav";
import { FB_FONT } from "@/lib/fbTheme";
import { BUILTIN_PRICE_WORDS } from "@/services/priceIntent";

/** Instagram's own colours, used only as an accent — the page stays on the Facebook palette. */
const IG_GRADIENT = "linear-gradient(135deg,#833AB4,#C13584,#FD1D1D,#FCAF45)";
const IG_PINK = "#C13584";

interface IgMedia {
  id: string; caption: string | null; mediaType: string;
  mediaUrl: string | null; thumbnailUrl: string | null;
  permalink: string | null; comments: number | null; likes: number | null;
}

interface IgAccountRow {
  id: string;
  page_id: string;
  page_name: string | null;
  page_picture: string | null;
  ig_username: string | null;
  ig_linked_page_id: string | null;
  enabled: boolean;
  reply_public: boolean;
  reply_private: boolean;
  ai_enabled: boolean;
  ai_persona: string | null;
  default_public_reply: string | null;
  default_private_reply: string | null;
  price_mode: string | null;
  price_keywords: string[] | null;
  webhook_subscribed: boolean | null;
  media?: IgMedia[];
}

/** The Arabic sentence for each error the callback can hand back in the URL. */
function errorText(code: string, t: (a: string, b: string) => string): string {
  switch (code) {
    case "cancelled":
      return t("أُلغي الربط قبل أن يكتمل. لم يتغيّر شيء.", "The link was cancelled before it finished. Nothing changed.");
    case "no_pages":
      return t("لم يُرجع فيسبوك أيّ صفحة. تأكّد أنّك اخترت صفحتك في شاشة الموافقة.",
               "Facebook returned no pages. Make sure you selected your page on the consent screen.");
    case "no_instagram":
      return t("لم نعثر على حساب إنستغرام أعمال مرتبط بصفحاتك. حوّل حسابك إلى «أعمال» واربطه بالصفحة من تطبيق إنستغرام، ثمّ أعد المحاولة.",
               "No Instagram Business account was found on your pages. Switch the account to Business and connect it to the page from the Instagram app, then try again.");
    case "invalid_state":
      return t("انتهت صلاحيّة الجلسة أثناء الربط. اضغط «اربط إنستغرام» مرّة أخرى.",
               "The session expired during linking. Press “Connect Instagram” again.");
    case "oauth_failed":
      return t("رفض فيسبوك الربط.", "Facebook refused the link.");
    default:
      return t("تعذّر الربط.", "The link failed.");
  }
}

export default function InstagramBotPage() {
  const { light } = useTheme();
  const c = botColors(light);
  const { t, rtl } = useLang();

  const [accounts, setAccounts] = useState<IgAccountRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [linking, setLinking] = useState(false);
  const [open, setOpen] = useState<string>("");
  const [saving, setSaving] = useState<string>("");
  const [flash, setFlash] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    const r = await fetch("/api/instagram/configs?media=1").then((x) => x.json()).catch(() => ({ accounts: [] }));
    setAccounts(r.accounts || []);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  // Read the callback's verdict out of the URL exactly once, then strip it so a
  // refresh does not replay a message about something that already happened.
  // The value exists only in the address bar and only until this effect strips
  // it, so there is nothing to derive it from during render.
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const err = p.get("error"), ok = p.get("success");
    if (!err && !ok) return;
    // A one-shot read of a URL the OAuth callback just wrote, before it is
    // stripped below. There is no render to derive this from — the value exists
    // only in the address bar, and only until this effect removes it.
    if (err) {
      const reason = p.get("reason");
      setError(errorText(err, t) + (reason ? ` (${decodeURIComponent(reason)})` : ""));
    } else {
      const n = Number(p.get("accounts") || 0);
      setFlash(n
        ? t(`تمّ ربط ${n} حساب إنستغرام ✅`, `Linked ${n} Instagram account(s) ✅`)
        : t("تمّ الربط ✅", "Linked ✅"));
    }
    window.history.replaceState({}, "", window.location.pathname);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function startLink() {
    setLinking(true); setError("");
    try {
      const r = await fetch("/api/instagram/connect").then((x) => x.json());
      if (r.url) { window.location.href = r.url; return; }
      setError(r.error || t("تعذّر بدء الربط.", "Could not start linking."));
    } catch {
      setError(t("تعذّر الاتّصال.", "Connection failed."));
    }
    setLinking(false);
  }

  function patchLocal(pageId: string, patch: Partial<IgAccountRow>) {
    setAccounts((xs) => xs.map((a) => (a.page_id === pageId ? { ...a, ...patch } : a)));
  }

  async function save(a: IgAccountRow, patch: Partial<IgAccountRow>) {
    setSaving(a.page_id);
    patchLocal(a.page_id, patch);
    const r = await fetch("/api/instagram/configs", {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ page_id: a.page_id, ...patch }),
    }).then((x) => x.json()).catch(() => null);
    if (r?.account) patchLocal(a.page_id, r.account);
    else setError(t("تعذّر الحفظ — جُرّب مرّة أخرى.", "Could not save — try again."));
    setSaving("");
  }

  // ── small presentational pieces ────────────────────────────────────────────
  const card: React.CSSProperties = {
    background: c.card, border: `1px solid ${c.border}`, borderRadius: 16,
    padding: 16, boxShadow: c.shadow, marginBottom: 14,
  };
  const input: React.CSSProperties = {
    width: "100%", background: c.input, color: c.text, border: `1px solid ${c.border}`,
    borderRadius: 10, padding: "10px 12px", fontSize: 14, fontFamily: FB_FONT, outline: "none",
  };

  function Toggle({ on, onChange, label, desc, icon }: {
    on: boolean; onChange: (v: boolean) => void; label: string; desc: string; icon: React.ReactNode;
  }) {
    return (
      <button
        type="button"
        onClick={() => onChange(!on)}
        style={{
          display: "flex", gap: 11, alignItems: "flex-start", width: "100%", textAlign: rtl ? "right" : "left",
          background: on ? `${IG_PINK}12` : c.surface, border: `1px solid ${on ? `${IG_PINK}55` : c.border}`,
          borderRadius: 12, padding: "11px 13px", cursor: "pointer", fontFamily: FB_FONT, marginBottom: 9,
        }}
      >
        <span style={{ color: on ? IG_PINK : c.muted, flexShrink: 0, marginTop: 1 }}>{icon}</span>
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: "block", fontWeight: 800, fontSize: 13.5, color: c.text }}>{label}</span>
          <span style={{ display: "block", fontSize: 12.5, color: c.muted, lineHeight: 1.65, marginTop: 2 }}>{desc}</span>
        </span>
        <span style={{
          width: 40, height: 23, borderRadius: 999, flexShrink: 0, marginTop: 2,
          background: on ? IG_PINK : c.border, position: "relative", transition: "background .15s",
        }}>
          <span style={{
            position: "absolute", top: 3, [rtl ? (on ? "left" : "right") : (on ? "right" : "left")]: 3,
            width: 17, height: 17, borderRadius: "50%", background: "#fff",
          }} />
        </span>
      </button>
    );
  }

  return (
    <div style={{ minHeight: "100vh", background: c.gradient, color: c.text, fontFamily: FB_FONT, paddingBottom: 86 }}>
      <FbHeader active="bot" mobileNav />

      <div style={{ maxWidth: 860, margin: "0 auto", padding: "16px 14px 0" }}>
        <FbPageHead
          crumbs={[{ label: t("أدوات فيسبوك", "Facebook Tools"), href: "/facebook" }, { label: t("إنستغرام", "Instagram") }]}
          icon={<Instagram size={19} />}
          accent={IG_PINK}
          title={t("الردّ الآليّ — إنستغرام", "Auto-Reply — Instagram")}
          desc={t("يردّ على تعليقات منشوراتك، ويرسل السعر في الخاص لمن يسأل عنه.",
                  "Answers comments on your posts, and sends the price privately to whoever asks for it.")}
        />

        {flash && (
          <div style={{ ...card, display: "flex", gap: 9, alignItems: "center", fontSize: 13.5, borderColor: "#20BE8355", background: light ? "#20BE830D" : "#20BE8315" }}>
            <CheckCircle size={17} color="#20BE83" /> {flash}
          </div>
        )}
        {error && (
          <div style={{ ...card, display: "flex", gap: 9, alignItems: "flex-start", fontSize: 13.5, lineHeight: 1.7, borderColor: "#e5484d55", background: light ? "#e5484d0D" : "#e5484d15" }}>
            <AlertCircle size={17} color="#e5484d" style={{ flexShrink: 0, marginTop: 2 }} /> {error}
          </div>
        )}

        {loading ? (
          <div style={{ ...card, display: "flex", gap: 9, alignItems: "center", color: c.muted, fontSize: 14 }}>
            <Loader2 size={17} className="spin" /> {t("جارٍ التحميل…", "Loading…")}
          </div>
        ) : accounts.length === 0 ? (
          // ── Nothing linked yet ────────────────────────────────────────────
          <div style={{ ...card, textAlign: "center", padding: "30px 20px" }}>
            <div style={{
              width: 62, height: 62, borderRadius: 18, background: IG_GRADIENT,
              display: "grid", placeItems: "center", margin: "0 auto 14px",
            }}>
              <Instagram size={30} color="#fff" />
            </div>
            <div style={{ fontWeight: 900, fontSize: 17, marginBottom: 7 }}>
              {t("اربط حساب إنستغرام", "Connect an Instagram account")}
            </div>
            <div style={{ color: c.muted, fontSize: 13.5, lineHeight: 1.85, maxWidth: 460, margin: "0 auto 18px" }}>
              {t("يُربط إنستغرام عبر صفحة فيسبوك المتّصلة به. تأكّد أوّلًا من أمرين في تطبيق إنستغرام: أنّ الحساب حساب «أعمال» أو «منشئ محتوى»، وأنّه مرتبط بصفحتك.",
                 "Instagram is connected through the Facebook page attached to it. First make sure of two things in the Instagram app: the account is a Business or Creator account, and it is connected to your page.")}
            </div>
            <button
              onClick={startLink}
              disabled={linking}
              style={{
                display: "inline-flex", gap: 8, alignItems: "center", background: IG_GRADIENT,
                color: "#fff", border: "none", borderRadius: 12, padding: "12px 22px",
                fontSize: 14.5, fontWeight: 800, fontFamily: FB_FONT,
                cursor: linking ? "default" : "pointer", opacity: linking ? 0.7 : 1,
              }}
            >
              {linking ? <Loader2 size={16} className="spin" /> : <Link2 size={16} />}
              {t("اربط إنستغرام", "Connect Instagram")}
            </button>
          </div>
        ) : (
          // ── Linked accounts ───────────────────────────────────────────────
          <>
            {accounts.map((a) => {
              const isOpen = open === a.page_id;
              const busy = saving === a.page_id;
              return (
                <div key={a.page_id} style={card}>
                  {/* identity + master switch */}
                  <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
                    <div style={{
                      width: 46, height: 46, borderRadius: 14, flexShrink: 0, overflow: "hidden",
                      background: IG_GRADIENT, display: "grid", placeItems: "center",
                    }}>
                      {a.page_picture
                        // eslint-disable-next-line @next/next/no-img-element
                        ? <img src={a.page_picture} alt="" width={46} height={46} style={{ objectFit: "cover" }} />
                        : <Instagram size={22} color="#fff" />}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 900, fontSize: 15 }}>
                        {a.ig_username ? `@${a.ig_username}` : a.page_name || t("حساب إنستغرام", "Instagram account")}
                      </div>
                      <div style={{ color: c.muted, fontSize: 12.5, marginTop: 2, display: "flex", gap: 7, alignItems: "center", flexWrap: "wrap" }}>
                        <Radio size={12} color={a.webhook_subscribed ? "#20BE83" : "#e5a04d"} />
                        {a.webhook_subscribed
                          ? t("متّصل ويستقبل التعليقات", "Connected and receiving comments")
                          : t("لم يُفعَّل الاستقبال بعد — شغّل البوت ليُعاد المحاولة", "Not receiving yet — turn the bot on to retry")}
                      </div>
                    </div>
                    <button
                      onClick={() => save(a, { enabled: !a.enabled })}
                      disabled={busy}
                      style={{
                        display: "inline-flex", gap: 7, alignItems: "center",
                        background: a.enabled ? IG_GRADIENT : c.surface,
                        color: a.enabled ? "#fff" : c.text,
                        border: `1px solid ${a.enabled ? "transparent" : c.border}`,
                        borderRadius: 11, padding: "9px 15px", fontSize: 13.5, fontWeight: 800,
                        fontFamily: FB_FONT, cursor: busy ? "default" : "pointer", flexShrink: 0,
                      }}
                    >
                      {busy ? <Loader2 size={14} className="spin" /> : null}
                      {a.enabled ? t("يعمل", "On") : t("متوقّف", "Off")}
                    </button>
                  </div>

                  {/* recent posts — what the bot will be answering under */}
                  {!!a.media?.length && (
                    <div style={{ display: "flex", gap: 8, overflowX: "auto", marginTop: 13, paddingBottom: 3 }}>
                      {a.media.slice(0, 12).map((m) => (
                        <a key={m.id} href={m.permalink || "#"} target="_blank" rel="noreferrer"
                           title={m.caption || ""}
                           style={{
                             width: 62, height: 62, borderRadius: 10, flexShrink: 0, overflow: "hidden",
                             background: c.surface, border: `1px solid ${c.border}`, display: "block",
                           }}>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={m.thumbnailUrl || m.mediaUrl || ""} alt="" width={62} height={62}
                               style={{ objectFit: "cover", width: "100%", height: "100%" }} />
                        </a>
                      ))}
                    </div>
                  )}

                  <button
                    onClick={() => setOpen(isOpen ? "" : a.page_id)}
                    style={{
                      display: "flex", gap: 7, alignItems: "center", width: "100%", justifyContent: "center",
                      background: "transparent", color: c.muted, border: `1px solid ${c.border}`,
                      borderRadius: 10, padding: "9px 12px", fontSize: 13, fontWeight: 700,
                      fontFamily: FB_FONT, cursor: "pointer", marginTop: 13,
                    }}
                  >
                    <Settings2 size={14} />
                    {isOpen ? t("إخفاء الإعدادات", "Hide settings") : t("الإعدادات", "Settings")}
                    {isOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                  </button>

                  {isOpen && (
                    <div style={{ marginTop: 14, borderTop: `1px solid ${c.borderSoft}`, paddingTop: 14 }}>
                      <Toggle
                        on={a.reply_public} onChange={(v) => save(a, { reply_public: v })}
                        icon={<MessageCircle size={16} />}
                        label={t("ردّ عامّ تحت التعليق", "Public reply under the comment")}
                        desc={t("يراه كلّ من يتصفّح التعليقات — فلا سعر فيه أبدًا.",
                                "Everyone scrolling the comments sees it — so it never carries a price.")}
                      />
                      <Toggle
                        on={a.reply_private} onChange={(v) => save(a, { reply_private: v })}
                        icon={<Lock size={16} />}
                        label={t("أرسل السعر في الخاص", "Send the price privately")}
                        desc={t("حين يسأل أحدهم عن السعر، يصله في رسالة خاصّة، ويبقى الردّ العامّ بلا سعر. رسالة واحدة فقط لكلّ تعليق، خلال ٧ أيّام.",
                                "When someone asks the price it reaches them in a direct message, and the public reply stays price-free. One message only per comment, within 7 days.")}
                      />
                      <Toggle
                        on={a.ai_enabled} onChange={(v) => save(a, { ai_enabled: v })}
                        icon={<Sparkles size={16} />}
                        label={t("ردّ بالذكاء الاصطناعيّ", "AI reply")}
                        desc={t("يكتب الردّ من بيانات متجرك — العنوان، الهاتف، المواعيد، التوصيل — ولا يخترع ما لا يعرفه.",
                                "Writes the reply from your shop's own data — address, phone, hours, delivery — and never invents what it does not know.")}
                      />

                      <div style={{ marginTop: 14 }}>
                        <Label c={c}>{t("أيّ التعليقات تُعدّ سؤالًا عن السعر", "Which comments count as asking the price")}</Label>
                        <div style={{ display: "flex", gap: 7, flexWrap: "wrap", marginBottom: 9 }}>
                          {([
                            ["words", t("الكلمات الجاهزة", "Built-in words")],
                            ["ai", t("الذكاء يفهمها", "Let AI decide")],
                            ["manual", t("كلماتي أنا", "My own words")],
                          ] as const).map(([v, lbl]) => (
                            <button key={v} onClick={() => save(a, { price_mode: v })}
                              style={{
                                background: (a.price_mode || "words") === v ? IG_PINK : c.surface,
                                color: (a.price_mode || "words") === v ? "#fff" : c.text,
                                border: `1px solid ${(a.price_mode || "words") === v ? IG_PINK : c.border}`,
                                borderRadius: 999, padding: "7px 14px", fontSize: 12.5, fontWeight: 700,
                                fontFamily: FB_FONT, cursor: "pointer",
                              }}>{lbl}</button>
                          ))}
                        </div>
                        {(a.price_mode || "words") === "words" && (
                          <div style={{ fontSize: 12, color: c.muted, lineHeight: 1.9, background: c.surface, border: `1px solid ${c.border}`, borderRadius: 10, padding: "9px 11px" }}>
                            {BUILTIN_PRICE_WORDS.join("، ")}
                          </div>
                        )}
                        {(a.price_mode || "words") === "manual" && (
                          <textarea
                            rows={2} style={{ ...input, resize: "vertical" }}
                            defaultValue={(a.price_keywords || []).join("، ")}
                            placeholder={t("اكتب كلماتك مفصولة بفاصلة", "Your words, comma separated")}
                            onBlur={(e) => save(a, { price_keywords: e.target.value.split(/[،,\n]/).map((s) => s.trim()).filter(Boolean) })}
                          />
                        )}
                      </div>

                      <div style={{ marginTop: 14 }}>
                        <Label c={c}>{t("الردّ العامّ الافتراضيّ", "Default public reply")}</Label>
                        <textarea
                          rows={2} style={{ ...input, resize: "vertical" }}
                          defaultValue={a.default_public_reply || ""}
                          placeholder={t("يُستعمل حين لا يكتب الذكاء ردًّا", "Used when the AI writes nothing")}
                          onBlur={(e) => save(a, { default_public_reply: e.target.value })}
                        />
                      </div>

                      <div style={{ marginTop: 12 }}>
                        <Label c={c}>{t("نصّ الرسالة الخاصّة (السعر)", "The private message (the price)")}</Label>
                        <textarea
                          rows={3} style={{ ...input, resize: "vertical" }}
                          defaultValue={a.default_private_reply || ""}
                          placeholder={t("رسالة واحدة فقط تصل للزبون — اجعلها كاملة", "Only one message reaches the customer — make it complete")}
                          onBlur={(e) => save(a, { default_private_reply: e.target.value })}
                        />
                        <div style={{ fontSize: 11.5, color: c.muted, marginTop: 5, lineHeight: 1.7 }}>
                          {t("اتركه فارغًا ليكتبه الذكاء الاصطناعيّ من بيانات متجرك.",
                             "Leave it empty and the AI writes it from your shop's data.")}
                        </div>
                      </div>

                      <div style={{ display: "flex", gap: 7, alignItems: "center", color: c.muted, fontSize: 12, marginTop: 14 }}>
                        <Save size={13} /> {t("يُحفظ كلّ تغيير تلقائيًّا.", "Every change saves itself.")}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            <button
              onClick={startLink}
              disabled={linking}
              style={{
                display: "flex", gap: 8, alignItems: "center", justifyContent: "center", width: "100%",
                background: c.card, color: c.text, border: `1px dashed ${c.border}`, borderRadius: 14,
                padding: "13px", fontSize: 13.5, fontWeight: 700, fontFamily: FB_FONT,
                cursor: linking ? "default" : "pointer", marginBottom: 14,
              }}
            >
              {linking ? <Loader2 size={15} className="spin" /> : <Link2 size={15} />}
              {t("اربط حسابًا آخر", "Connect another account")}
            </button>
          </>
        )}
      </div>

      <AdsBottomNav />
      <style>{`.spin{animation:sp 1s linear infinite}@keyframes sp{to{transform:rotate(360deg)}}`}</style>
    </div>
  );
}

function Label({ children, c }: { children: React.ReactNode; c: { muted: string } }) {
  return (
    <div style={{ fontSize: 12.5, fontWeight: 800, color: c.muted, marginBottom: 6 }}>{children}</div>
  );
}
