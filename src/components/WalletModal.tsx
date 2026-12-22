"use client";

import { useState, useEffect } from "react";
import { Wallet, X, ArrowDownCircle, ArrowUpCircle, Phone, Hash, CreditCard, Send, UserCheck, Loader2, AlertCircle } from "lucide-react";

type Transaction = {
  id: string;
  amount: number;
  type: "credit" | "debit";
  method: string;
  status: string;
  note?: string;
  created_at: string;
  /** Present only on transfer legs: the other party's display name. */
  counterparty_name?: string | null;
};

// معاملات مخفية مؤقتاً حتى إصلاح إشعار التأكيد (NEXT_PUBLIC_MOAMALAT_ENABLED=true يعيدها).
const MOAMALAT_ON = process.env.NEXT_PUBLIC_MOAMALAT_ENABLED === "true";
const PAYMENT_METHODS = [
  { id: "edfali",       label: "ادفع لي",  icon: "🏧", desc: "محفظة ادفع لي"        },
  ...(MOAMALAT_ON ? [{ id: "moamalat", label: "معاملات", icon: "💳", desc: "بوابة معاملات" }] : []),
  { id: "mobicash",     label: "موبي كاش",  icon: "📲", desc: "بطاقة موبي كاش"       },
  { id: "yusor",        label: "يسر باي",   icon: "💳", desc: "بطاقة مصرفية (يسر)"   },
  { id: "masarafi",     label: "مصرفي باي", icon: "🏛️", desc: "مصرف الجمهورية"      },
  // prepaid_card temporarily disabled: no card-inventory validation exists yet,
  // so it must not be selectable until a real card system is built (see /api/wallet).
];

const METHOD_LABELS: Record<string, string> = {
  mobicash: "موبي كاش", masrefypay: "مصرفي", edfali: "ادفع لي",
  prepaid_card: "كرت شحن", cash: "نقداً", moamalat: "معاملات",
  yousrpay: "يسر باي", yusor: "يسر باي", masarafi: "مصرفي باي", credit: "إيداع", debit: "سحب", transfer: "تحويل",
};

function timeStr(iso: string) {
  return new Date(iso).toLocaleDateString("ar-LY", { day: "2-digit", month: "2-digit", year: "numeric" });
}

interface Props {
  onClose: () => void;
  /**
   * Direct-payment mode. Pass the exact price and the modal becomes a checkout
   * sheet: it opens straight on the payment methods, locks the amount, and calls
   * `onPaid` once the money has actually landed — the caller then completes the
   * purchase it was in the middle of.
   *
   * All three are optional, so every existing `<WalletModal onClose=... />` in
   * the store keeps behaving exactly as before.
   */
  payAmount?: number;
  payLabel?: string;
  onPaid?: (newBalance: number) => void;
}

export default function WalletModal({ onClose, payAmount, payLabel, onPaid }: Props) {
  const payMode = typeof payAmount === "number" && payAmount > 0;
  const [balance,      setBalance]      = useState(0);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loading,      setLoading]      = useState(true);
  const [tab,          setTab]          = useState<"overview" | "recharge" | "transfer">(payMode ? "recharge" : "overview");

  const [method,      setMethod]      = useState("");
  const [amount,      setAmount]      = useState(payMode ? String(payAmount) : "");
  const [phone,       setPhone]       = useState("");
  const [reference,   setReference]   = useState("");
  const [recharging,  setRecharging]  = useState(false);
  const [rechMsg,     setRechMsg]     = useState("");

  const [cardNumber,    setCardNumber]    = useState("");

  // ── Transfer ───────────────────────────────────────────────────────────────
  // A transfer cannot be undone, so the flow is deliberately two steps: look the
  // recipient up and show their NAME, then send. The sender confirms a person,
  // not a string they typed.
  const [toQuery,    setToQuery]    = useState("");
  const [toAmount,   setToAmount]   = useState("");
  const [toNote,     setToNote]     = useState("");
  const [lookupBusy, setLookupBusy] = useState(false);
  const [recipient,  setRecipient]  = useState<{ id: string; name: string; email: string | null; phone: string | null } | null>(null);
  const [trMsg,      setTrMsg]      = useState("");
  const [trErr,      setTrErr]      = useState("");
  const [sending,    setSending]    = useState(false);

  // OTP step — shared by Edfali (phone-based) and MobiCash (card-based)
  const [otpStep,       setOtpStep]       = useState<null | "sending" | "otp">(null);
  const [otpProvider,   setOtpProvider]   = useState<"edfali" | "mobicash" | "bank">("edfali");
  const [edfaliSession, setEdfaliSession] = useState("");
  const [otpTxId,       setOtpTxId]       = useState("");
  const [otpCode,       setOtpCode]       = useState("");
  const [confirming,    setConfirming]    = useState(false);

  useEffect(() => {
    fetch("/api/wallet")
      .then(r => r.json())
      .then(d => { setBalance(d.balance || 0); setTransactions(d.transactions || []); })
      .finally(() => setLoading(false));
  }, []);

  const selectedMethod = PAYMENT_METHODS.find(m => m.id === method);

  function resetOtp() {
    setOtpStep(null); setEdfaliSession(""); setOtpTxId(""); setOtpCode("");
  }

  async function handleRecharge() {
    setRechMsg("");
    if (!method) { setRechMsg("يرجى اختيار طريقة الشحن"); return; }
    const amt = parseFloat(amount);
    if (!amt || amt < 10) { setRechMsg("الحد الأدنى للشحن 10 د"); return; }
    if (method === "edfali" && !phone.trim()) { setRechMsg("يرجى إدخال رقم هاتف ادفع لي"); return; }
    if (method === "mobicash" && cardNumber.replace(/\D/g, "").length < 5) { setRechMsg("يرجى إدخال رقم بطاقة موبي كاش"); return; }
    if (method === "prepaid_card" && !reference.trim()) { setRechMsg("يرجى إدخال رقم الكرت"); return; }
    if ((method === "yusor" || method === "masarafi") && cardNumber.replace(/\D/g, "").length < 9) { setRechMsg("رقم البطاقة يجب أن يكون 9 أرقام على الأقل"); return; }

    setRecharging(true);

    // ── ادفع لي: Adfali 2-step ──────────────────────────────────────────────
    if (method === "edfali") {
      try {
        setOtpProvider("edfali");
        setOtpStep("sending");
        const r = await fetch("/api/wallet/topup", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ amount: amt, method: "edfali", phone: phone.trim() }),
        });
        const d = await r.json();
        if (!r.ok || !d.sessionId) {
          setRechMsg(d.error || "فشل إرسال رمز التحقق");
          resetOtp();
          setRecharging(false);
          return;
        }
        setEdfaliSession(d.sessionId);
        setOtpTxId(d.txId);
        setOtpStep("otp");
      } catch {
        setRechMsg("خطأ في الاتصال بالخادم");
        resetOtp();
        setRecharging(false);
      }
      setRecharging(false);
      return;
    }

    // ── يسر باي / مصرفي باي: bank card → OTP from the bank ────────────────────
    if (method === "yusor" || method === "masarafi") {
      try {
        setOtpProvider("bank");
        setOtpStep("sending");
        const r = await fetch("/api/wallet/bank-topup", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ provider: method, amount: amt, identityCard: cardNumber.replace(/\D/g, "") }),
        });
        const d = await r.json();
        if (!r.ok || !d.txId) { setRechMsg(d.error || "فشل إرسال رمز التحقق"); resetOtp(); setRecharging(false); return; }
        setOtpTxId(d.txId);
        setOtpStep("otp");
      } catch {
        setRechMsg("خطأ في الاتصال بالخادم");
        resetOtp();
      }
      setRecharging(false);
      return;
    }

    // ── موبي كاش: card charge then OTP ───────────────────────────────────────
    if (method === "mobicash") {
      try {
        setOtpProvider("mobicash");
        setOtpStep("sending");
        const r = await fetch("/api/wallet/topup", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ amount: amt, method: "mobicash", cardNumber: cardNumber.replace(/\D/g, "") }),
        });
        const d = await r.json();
        if (!r.ok || !d.mobicash) {
          setRechMsg(d.error || "فشل إرسال رمز التحقق");
          resetOtp();
          setRecharging(false);
          return;
        }
        setOtpTxId(d.txId);
        setOtpStep("otp");
      } catch {
        setRechMsg("خطأ في الاتصال بالخادم");
        resetOtp();
      }
      setRecharging(false);
      return;
    }

    // ── Moamalat Lightbox ────────────────────────────────────────────────────
    if (method === "moamalat") {
      try {
        const r = await fetch("/api/wallet/topup", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ amount: amt, method: "moamalat" }),
        });
        const d = await r.json();
        if (!r.ok || !d.lightbox) { setRechMsg(d.error || "فشل إنشاء جلسة الدفع"); setRecharging(false); return; }

        await new Promise<void>((resolve, reject) => {
          if (document.getElementById("moamalat-lb-wallet")) { resolve(); return; }
          const script = document.createElement("script");
          script.id = "moamalat-lb-wallet";
          script.src = d.scriptUrl;
          script.onload = () => resolve();
          script.onerror = () => reject(new Error("فشل تحميل بوابة معاملات"));
          document.head.appendChild(script);
        });

        await new Promise(r => setTimeout(r, 300));

        const lb = (window as any).Lightbox;
        if (!lb?.Checkout) {
          setRechMsg("نافذة الدفع غير متاحة — يرجى تعطيل مانع الإعلانات وإعادة المحاولة");
          setRecharging(false);
          return;
        }

        lb.Checkout.configure = {
          MID:               d.MID,
          TID:               d.TID,
          AmountTrxn:        d.AmountTrxn,
          MerchantReference: d.MerchantReference,
          TrxDateTime:       d.TrxDateTime,
          SecureHash:        d.SecureHash,
          completeCallback:  async () => {
            const fresh = await fetch("/api/wallet").then(r => r.json());
            setBalance(fresh.balance || 0);
            setTransactions(fresh.transactions || []);
            if (payMode) {
              setRechMsg("✅ تم الدفع بنجاح — جارٍ إتمام العملية…");
              onPaid?.(fresh.balance || 0);
              return;
            }
            setRechMsg("✅ تم شحن المحفظة بنجاح!");
            setAmount(""); setMethod("");
            setTimeout(() => setTab("overview"), 1500);
          },
          errorCallback: () => {
            setRechMsg("فشل الدفع — يرجى المحاولة مجدداً");
            setRecharging(false);
          },
          cancelCallback: () => {
            setRecharging(false);
          },
        };
        lb.Checkout.showLightbox();
        setRecharging(false);
      } catch (err: any) {
        setRechMsg(err.message || "خطأ في تحميل بوابة الدفع");
        setRecharging(false);
      }
      return;
    }

    // ── كرت شحن ─────────────────────────────────────────────────────────────
    try {
      const r = await fetch("/api/wallet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: amt, method, reference: reference.trim() || null }),
      });
      const d = await r.json();
      if (!r.ok) { setRechMsg(d.error || "فشل الطلب"); return; }
      setRechMsg("✅ تم شحن المحفظة بنجاح!");
      setAmount(""); setReference(""); setMethod("");
      const fresh = await fetch("/api/wallet").then(r => r.json());
      setBalance(fresh.balance || 0);
      setTransactions(fresh.transactions || []);
    } finally {
      setRecharging(false);
    }
  }

  async function confirmOtp() {
    if (!otpCode || otpCode.length < 4) return;
    setConfirming(true);
    setRechMsg("");
    try {
      const url  = otpProvider === "bank" ? "/api/wallet/bank-confirm" : otpProvider === "mobicash" ? "/api/wallet/mobicash-confirm" : "/api/wallet/edfali-confirm";
      const body = otpProvider === "mobicash" || otpProvider === "bank"
        ? { txId: otpTxId, otp: otpCode }
        : { sessionId: edfaliSession, otp: otpCode, txId: otpTxId };
      const r = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const d = await r.json();
      if (!r.ok) { setRechMsg(d.error || "رمز التحقق غير صحيح"); return; }
      setBalance(d.newBalance);
      const fresh = await fetch("/api/wallet").then(r => r.json());
      setTransactions(fresh.transactions || []);
      resetOtp();
      if (payMode) {
        // The payment succeeded; the caller finishes the purchase it started.
        setRechMsg("✅ تم الدفع بنجاح — جارٍ إتمام العملية…");
        onPaid?.(d.newBalance);
        return;
      }
      setRechMsg("✅ تم شحن المحفظة بنجاح!");
      setAmount(""); setPhone(""); setCardNumber(""); setMethod("");
      setTimeout(() => setTab("overview"), 1500);
    } catch {
      setRechMsg("خطأ في تأكيد الدفع");
    } finally {
      setConfirming(false);
    }
  }

  async function lookupRecipient() {
    setTrErr(""); setTrMsg(""); setRecipient(null);
    const term = toQuery.trim();
    if (!term) { setTrErr("أدخل البريد أو رقم الهاتف"); return; }
    setLookupBusy(true);
    try {
      const r = await fetch(`/api/wallet/transfer?q=${encodeURIComponent(term)}`);
      const d = await r.json();
      if (!d.found) { setTrErr(d.message || "لم يُعثر على الحساب"); return; }
      setRecipient(d.recipient);
    } catch {
      setTrErr("تعذّر الاتصال بالخادم");
    } finally {
      setLookupBusy(false);
    }
  }

  async function sendTransfer() {
    setTrErr(""); setTrMsg("");
    if (!recipient) { setTrErr("ابحث عن المستلم أولاً"); return; }
    const amt = parseFloat(toAmount);
    if (!amt || amt <= 0) { setTrErr("أدخل مبلغاً صحيحاً"); return; }
    if (amt > balance) { setTrErr(`رصيدك ${balance.toFixed(2)} د — لا يكفي`); return; }

    setSending(true);
    try {
      const r = await fetch("/api/wallet/transfer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to: toQuery.trim(), amount: amt, note: toNote.trim() }),
      });
      const d = await r.json();
      if (!r.ok) { setTrErr(d.message || d.error || "فشل التحويل"); return; }
      setBalance(d.newBalance);
      const fresh = await fetch("/api/wallet").then((x) => x.json());
      setTransactions(fresh.transactions || []);
      setTrMsg(`✅ تم تحويل ${amt.toFixed(2)} د إلى ${d.recipient?.name || "المستلم"}`);
      setToQuery(""); setToAmount(""); setToNote(""); setRecipient(null);
    } catch {
      setTrErr("تعذّر الاتصال بالخادم");
    } finally {
      setSending(false);
    }
  }

  return (
    <div
      className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-end md:items-center justify-center p-4"
      onClick={(e) => { if (e.target === e.currentTarget && !otpStep) onClose(); }}
    >
      <div className="bg-[var(--surface)] border border-purple-500/30 rounded-3xl w-full max-w-md shadow-[0_20px_60px_rgba(0,0,0,0.7)] flex flex-col max-h-[90vh] overflow-hidden">

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-purple-500/15 shrink-0">
          <div className="flex items-center gap-2">
            <Wallet size={18} className="text-purple-400" />
            <span className="font-bold">محفظتي</span>
          </div>
          <button onClick={onClose} className="text-[var(--muted-2)] hover:text-[var(--text)] transition-colors">
            <X size={20} />
          </button>
        </div>

        {/* Balance card */}
        <div className="mx-5 mt-4 p-5 rounded-2xl bg-gradient-to-br from-purple-900/60 to-blue-900/40 border border-purple-500/30 shrink-0">
          <p className="text-[var(--muted)] text-xs mb-1">الرصيد الحالي</p>
          {loading ? (
            <div className="h-9 w-24 bg-white/10 rounded-xl animate-pulse" />
          ) : (
            <p className="text-3xl font-black bg-gradient-to-r from-purple-300 to-blue-300 bg-clip-text text-transparent">
              {balance.toFixed(2)} <span className="text-lg">د</span>
            </p>
          )}
          <p className="text-[var(--muted-2)] text-xs mt-2">دينار ليبي</p>
        </div>

        {/* Tabs */}
        <div className={`flex gap-2 px-5 mt-4 shrink-0 ${payMode ? "hidden" : ""}`}>
          {([
            ["overview", "المعاملات"],
            ["recharge", "شحن"],
            ["transfer", "تحويل"],
          ] as const).map(([t, label]) => (
            <button
              key={t}
              onClick={() => { if (!otpStep) setTab(t); }}
              className={`flex-1 py-2 rounded-xl text-sm font-medium transition-all ${
                tab === t ? "bg-purple-600 text-[var(--text)]" : "bg-white/5 text-[var(--muted)] hover:text-[var(--text)] border border-[var(--border)]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-3 min-h-0">

          {tab === "overview" && (
            <>
              {loading ? (
                <div className="py-8 text-center text-[var(--muted-2)] text-sm">جاري التحميل...</div>
              ) : transactions.length === 0 ? (
                <div className="py-10 text-center text-[var(--muted-2)]">
                  <Wallet size={36} className="mx-auto mb-3 opacity-20" />
                  <p className="text-sm">لا توجد معاملات بعد</p>
                  <button onClick={() => setTab("recharge")}
                    className="mt-3 px-4 py-2 rounded-xl bg-purple-600/20 text-purple-400 text-sm hover:bg-purple-600/30 transition-colors">
                    شحن الرصيد الآن
                  </button>
                </div>
              ) : (
                transactions.map(tx => (
                  <div key={tx.id} className="flex items-center gap-3 p-3.5 rounded-2xl bg-white/5 border border-[var(--border)]">
                    <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                      tx.type === "credit" ? "bg-green-500/15" : "bg-red-500/15"
                    }`}>
                      {tx.type === "credit"
                        ? <ArrowDownCircle size={18} className="text-green-400" />
                        : <ArrowUpCircle size={18} className="text-red-400" />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-[var(--text)]">
                        {tx.counterparty_name
                          ? (tx.type === "debit" ? `تحويل إلى ${tx.counterparty_name}` : `تحويل من ${tx.counterparty_name}`)
                          : (tx.note || METHOD_LABELS[tx.method] || tx.method)}
                      </p>
                      <p className="text-xs text-[var(--muted-2)]">{timeStr(tx.created_at)}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className={`font-black text-sm ${tx.type === "credit" ? "text-green-400" : "text-red-400"}`}>
                        {tx.type === "credit" ? "+" : "-"}{tx.amount} د
                      </p>
                      <span className={`text-[10px] px-2 py-0.5 rounded-full ${
                        tx.status === "completed" ? "bg-green-500/15 text-green-400"
                        : tx.status === "failed"  ? "bg-red-500/15 text-red-400"
                        : "bg-yellow-500/15 text-yellow-400"
                      }`}>
                        {tx.status === "completed" ? "مكتمل" : tx.status === "failed" ? "فشل" : "معلق"}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </>
          )}

          {tab === "recharge" && !otpStep && (
            <div className="space-y-4">
              {/* Amount — fixed and unchangeable when paying for something specific,
                  so the price shown at checkout is exactly what gets charged. */}
              {payMode ? (
                <div className="rounded-xl bg-purple-500/10 border border-purple-500/30 px-4 py-3">
                  <div className="text-[var(--muted)] text-xs mb-1">{payLabel || "المبلغ المطلوب"}</div>
                  <div className="text-2xl font-black text-purple-300">{payAmount} د.ل</div>
                </div>
              ) : (
              <div>
                <label className="text-[var(--muted)] text-xs mb-2 block">المبلغ (د.ل)</label>
                <input
                  type="number"
                  value={amount}
                  onChange={e => setAmount(e.target.value)}
                  placeholder="أدخل المبلغ"
                  min="5"
                  className="w-full px-4 py-3 rounded-xl bg-[var(--input)] border border-purple-500/30 text-[var(--text)] text-sm focus:outline-none focus:border-purple-500/60 transition-all"
                />
                <div className="flex gap-2 mt-2">
                  {[20, 50, 100, 200].map(v => (
                    <button key={v} type="button" onClick={() => setAmount(v.toString())}
                      className={`flex-1 py-1.5 rounded-xl text-xs font-medium transition-all ${
                        amount === v.toString() ? "bg-purple-600 text-[var(--text)]" : "bg-white/5 text-[var(--muted)] border border-[var(--border)] hover:text-[var(--text)]"
                      }`}>
                      {v} د
                    </button>
                  ))}
                </div>
              </div>
              )}

              {/* Method */}
              <div>
                <label className="text-[var(--muted)] text-xs mb-2 block">{payMode ? "اختر طريقة الدفع" : "طريقة الشحن"}</label>
                <div className="grid grid-cols-2 gap-2">
                  {PAYMENT_METHODS.map(m => (
                    <button key={m.id} type="button"
                      onClick={() => { setMethod(m.id); setRechMsg(""); setPhone(""); setCardNumber(""); }}
                      className={`p-3 rounded-xl text-right transition-all border ${
                        method === m.id
                          ? "bg-purple-600/20 border-purple-500/60 text-[var(--text)]"
                          : "bg-white/5 border-[var(--border)] text-[var(--muted)] hover:text-[var(--text)] hover:bg-white/10"
                      }`}>
                      <span className="text-lg">{m.icon}</span>
                      <p className="text-xs font-semibold mt-1">{m.label}</p>
                      <p className="text-[10px] text-[var(--muted-2)]">{m.desc}</p>
                    </button>
                  ))}
                </div>
              </div>

              {/* Phone for edfali */}
              {method === "edfali" && (
                <div>
                  <label className="text-[var(--muted)] text-xs mb-2 flex items-center gap-1 block">
                    <Phone size={12} /> رقم هاتف ادفع لي
                  </label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={e => setPhone(e.target.value)}
                    placeholder="9xxxxxxxx"
                    maxLength={9}
                    className="w-full px-4 py-3 rounded-xl bg-[var(--input)] border border-purple-500/30 text-[var(--text)] text-sm focus:outline-none focus:border-purple-500/60 transition-all"
                  />
                  <p className="text-[var(--muted-2)] text-xs mt-1">بدون الصفر — مثال: 918621511</p>
                </div>
              )}

              {/* Card number for MobiCash */}
              {method === "mobicash" && (
                <div>
                  <label className="text-[var(--muted)] text-xs mb-2 flex items-center gap-1 block">
                    <CreditCard size={12} /> رقم بطاقة موبي كاش
                  </label>
                  <input
                    type="tel"
                    inputMode="numeric"
                    value={cardNumber}
                    onChange={e => setCardNumber(e.target.value.replace(/\D/g, "").slice(0, 19))}
                    placeholder="رقم البطاقة"
                    className="w-full px-4 py-3 rounded-xl bg-[var(--input)] border border-purple-500/30 text-[var(--text)] text-sm focus:outline-none focus:border-purple-500/60 transition-all font-mono"
                    style={{ direction: "ltr" }}
                  />
                  <p className="text-[var(--muted-2)] text-xs mt-1">سيصلك رمز تحقق على هاتفك المرتبط بالبطاقة</p>
                </div>
              )}

              {/* Bank card for Yusor / Masarafi */}
              {(method === "yusor" || method === "masarafi") && (
                <div>
                  <label className="text-[var(--muted)] text-xs mb-2 flex items-center gap-1 block">
                    <CreditCard size={12} /> {method === "yusor" ? "رقم البطاقة المصرفية (يسر باي)" : "رقم بطاقة مصرف الجمهورية"}
                  </label>
                  <input
                    type="tel"
                    inputMode="numeric"
                    value={cardNumber}
                    onChange={e => setCardNumber(e.target.value.replace(/\D/g, "").slice(0, 19))}
                    placeholder="رقم البطاقة"
                    className="w-full px-4 py-3 rounded-xl bg-[var(--input)] border border-purple-500/30 text-[var(--text)] text-sm focus:outline-none focus:border-purple-500/60 transition-all font-mono"
                    style={{ direction: "ltr" }}
                  />
                  <p className="text-[var(--muted-2)] text-xs mt-1">المصرف يبعثلك رمز تحقق على هاتفك المسجّل</p>
                </div>
              )}

              {/* Reference for prepaid card */}
              {method === "prepaid_card" && (
                <div>
                  <label className="text-[var(--muted)] text-xs mb-2 flex items-center gap-1 block">
                    <Hash size={12} /> رقم الكرت
                  </label>
                  <input
                    type="text"
                    value={reference}
                    onChange={e => setReference(e.target.value)}
                    placeholder="أدخل رقم كرت الشحن"
                    className="w-full px-4 py-3 rounded-xl bg-[var(--input)] border border-purple-500/30 text-[var(--text)] text-sm focus:outline-none focus:border-purple-500/60 transition-all font-mono"
                  />
                </div>
              )}

{rechMsg && (
                <p className={`text-sm p-3 rounded-xl border ${
                  rechMsg.startsWith("✅")
                    ? "bg-green-500/10 border-green-500/20 text-green-400"
                    : "bg-red-500/10 border-red-500/20 text-red-400"
                }`}>
                  {rechMsg}
                </p>
              )}

              <button
                onClick={handleRecharge}
                disabled={recharging}
                className="w-full py-3 rounded-2xl font-bold text-white bg-gradient-to-r from-purple-600 to-blue-500 hover:opacity-90 transition-opacity disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {recharging ? (
                  <><span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" /> جاري...</>
                ) : method === "edfali" ? (
                  <>🏧 إرسال رمز التحقق {amount ? `— ${amount} د` : ""}</>
                ) : method === "mobicash" ? (
                  <>📲 إرسال رمز التحقق {amount ? `— ${amount} د` : ""}</>
                ) : (
                  <>شحن {amount ? `${amount} د` : ""}</>
                )}
              </button>
            </div>
          )}

          {/* ── Edfali OTP step ─────────────────────────────────────── */}
          {tab === "recharge" && otpStep === "sending" && (
            <div className="py-16 text-center">
              <div className="w-14 h-14 border-4 border-purple-500/30 border-t-purple-500 rounded-full animate-spin mx-auto mb-5" />
              <p className="text-[var(--muted)] text-sm">جاري إرسال رمز التحقق...</p>
            </div>
          )}

          {tab === "recharge" && otpStep === "otp" && (
            <div className="space-y-5 py-4">
              <div className="text-center">
                <div className="text-5xl mb-3">🔐</div>
                <h3 className="font-bold text-[var(--text)] mb-1">رمز التحقق</h3>
                {otpProvider === "mobicash" || otpProvider === "bank" ? (
                  <p className="text-[var(--muted)] text-sm">
                    أُرسل رمز التحقق إلى هاتفك المرتبط بالبطاقة — صالح لمدة <strong>5 دقائق</strong>
                  </p>
                ) : (
                  <p className="text-[var(--muted)] text-sm">
                    أُرسل رمز مكوّن من <strong>4 أرقام</strong> إلى هاتفك{" "}
                    <strong className="text-purple-400">{phone}</strong>
                  </p>
                )}
              </div>

              <input
                type="tel"
                inputMode="numeric"
                maxLength={8}
                placeholder={otpProvider === "edfali" ? "0000" : "000000"}
                value={otpCode}
                onChange={e => setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 8))}
                className="w-full px-4 py-4 rounded-2xl bg-[var(--input)] border border-purple-500/40 text-[var(--text)] text-3xl text-center font-black tracking-widest focus:outline-none focus:border-purple-500 transition-all"
                style={{ direction: "ltr" }}
                autoFocus
              />

              {rechMsg && (
                <p className="text-sm p-3 rounded-xl border bg-red-500/10 border-red-500/20 text-red-400 text-center">
                  {rechMsg}
                </p>
              )}

              <button
                onClick={confirmOtp}
                disabled={confirming || otpCode.length < 4}
                className="w-full py-3.5 rounded-2xl font-bold text-white bg-gradient-to-r from-purple-600 to-blue-500 disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {confirming
                  ? <><span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" /> جاري التأكيد...</>
                  : <>تأكيد شحن {amount} د.ل ✓</>
                }
              </button>

              <button
                onClick={() => { resetOtp(); setRechMsg(""); }}
                className="w-full py-2.5 text-sm text-[var(--muted-2)] hover:text-[var(--muted)] transition-colors"
              >
                ← رجوع
              </button>
            </div>
          )}

          {tab === "transfer" && (
            <div className="space-y-4">
              {/* Step 1 — who */}
              <div>
                <label className="text-[var(--muted)] text-xs mb-2 block">المستلم (بريد إلكتروني أو رقم هاتف)</label>
                <div className="flex gap-2">
                  <input
                    value={toQuery}
                    onChange={e => { setToQuery(e.target.value); setRecipient(null); setTrErr(""); }}
                    onKeyDown={e => { if (e.key === "Enter") lookupRecipient(); }}
                    placeholder="name@mail.com أو 09xxxxxxxx"
                    className="flex-1 min-w-0 px-4 py-3 rounded-xl bg-[var(--input)] border border-purple-500/30 text-[var(--text)] text-sm focus:outline-none focus:border-purple-500/60 transition-all"
                  />
                  <button
                    type="button"
                    onClick={lookupRecipient}
                    disabled={lookupBusy || !toQuery.trim()}
                    className="px-4 rounded-xl bg-purple-600/20 border border-purple-500/40 text-sm font-bold text-purple-300 disabled:opacity-40 shrink-0"
                  >
                    {lookupBusy ? <Loader2 size={16} className="animate-spin" /> : "بحث"}
                  </button>
                </div>
              </div>

              {/* The confirmation that makes this safe: a NAME before any money moves. */}
              {recipient && (
                <div className="rounded-xl bg-green-500/10 border border-green-500/30 px-4 py-3 flex items-center gap-3">
                  <UserCheck size={18} className="text-green-400 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[var(--text)] truncate">{recipient.name}</p>
                    <p className="text-[11px] text-[var(--muted-2)] truncate" dir="ltr">
                      {recipient.email || recipient.phone || ""}
                    </p>
                  </div>
                </div>
              )}

              {/* Step 2 — how much */}
              <div>
                <label className="text-[var(--muted)] text-xs mb-2 block">المبلغ (د.ل)</label>
                <input
                  type="number"
                  value={toAmount}
                  onChange={e => setToAmount(e.target.value)}
                  placeholder="0.00"
                  min="1"
                  disabled={!recipient}
                  className="w-full px-4 py-3 rounded-xl bg-[var(--input)] border border-purple-500/30 text-[var(--text)] text-sm focus:outline-none focus:border-purple-500/60 disabled:opacity-40 transition-all"
                />
                <div className="flex items-center justify-between mt-2">
                  <div className="flex gap-2">
                    {[10, 25, 50].map(v => (
                      <button key={v} type="button" disabled={!recipient} onClick={() => setToAmount(String(v))}
                        className="px-3 py-1.5 rounded-xl text-xs font-medium bg-white/5 text-[var(--muted)] border border-[var(--border)] hover:text-[var(--text)] disabled:opacity-40">
                        {v} د
                      </button>
                    ))}
                  </div>
                  <span className="text-[11px] text-[var(--muted-2)]">رصيدك {balance.toFixed(2)} د</span>
                </div>
              </div>

              <div>
                <label className="text-[var(--muted)] text-xs mb-2 block">ملاحظة (اختياري)</label>
                <input
                  value={toNote}
                  onChange={e => setToNote(e.target.value.slice(0, 140))}
                  placeholder="سبب التحويل"
                  disabled={!recipient}
                  className="w-full px-4 py-3 rounded-xl bg-[var(--input)] border border-purple-500/30 text-[var(--text)] text-sm focus:outline-none focus:border-purple-500/60 disabled:opacity-40 transition-all"
                />
              </div>

              {trErr && (
                <p className="text-sm p-3 rounded-xl border bg-red-500/10 border-red-500/20 text-red-400 flex items-start gap-2">
                  <AlertCircle size={15} className="shrink-0 mt-0.5" /> {trErr}
                </p>
              )}
              {trMsg && (
                <p className="text-sm p-3 rounded-xl border bg-green-500/10 border-green-500/20 text-green-400">
                  {trMsg}
                </p>
              )}

              <button
                onClick={sendTransfer}
                disabled={sending || !recipient || !toAmount}
                className="w-full py-3.5 rounded-2xl font-bold text-white bg-gradient-to-r from-purple-600 to-blue-500 disabled:opacity-40 flex items-center justify-center gap-2"
              >
                {sending
                  ? <><Loader2 size={16} className="animate-spin" /> جاري التحويل…</>
                  : <><Send size={16} /> تحويل{recipient ? ` إلى ${recipient.name}` : ""}</>}
              </button>

              <p className="text-[11px] text-[var(--muted-2)] text-center leading-relaxed">
                التحويل فوري ولا يمكن التراجع عنه. تأكّد من اسم المستلم قبل الإرسال.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
