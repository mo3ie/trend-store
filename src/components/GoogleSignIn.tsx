"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { supabase } from "@/lib/supabaseClient";

/**
 * «الدخول بقوقل» directly from our own page (Google Identity Services).
 *
 * Google hands the ID token to trendstore-ly.com and we pass it to Supabase with
 * signInWithIdToken — so the customer's Google screen says "continue to trendstore-ly.com"
 * instead of "<project>.supabase.co", and no redirect through supabase.co happens.
 *
 * Our own styled button stays visible; Google's (official) button sits invisibly on top
 * of it and takes the click. If the GIS script can't load, or NEXT_PUBLIC_GOOGLE_CLIENT_ID
 * isn't set, the overlay never appears and the click falls through to `fallback`
 * (the old Supabase OAuth redirect) — login never breaks.
 */
const CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || "";

type GsiId = {
  initialize: (o: Record<string, unknown>) => void;
  renderButton: (el: HTMLElement, o: Record<string, unknown>) => void;
};
declare global { interface Window { google?: { accounts?: { id?: GsiId } } } }

let scriptPromise: Promise<void> | null = null;
function loadGsi(): Promise<void> {
  if (window.google?.accounts?.id) return Promise.resolve();
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.async = true; s.defer = true;
    s.onload = () => (window.google?.accounts?.id ? resolve() : reject(new Error("gsi")));
    s.onerror = () => { scriptPromise = null; reject(new Error("gsi")); };
    document.head.appendChild(s);
    setTimeout(() => reject(new Error("gsi timeout")), 8000);
  });
  return scriptPromise;
}

async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export default function GoogleSignIn({
  children, fallback, onSignedIn, onError, onBusy, lang = "ar",
}: {
  children: ReactNode;                       // our visible button
  fallback: () => void;                      // old OAuth redirect
  onSignedIn: (userId: string) => void | Promise<void>;
  onError?: (msg: string) => void;
  onBusy?: (busy: boolean) => void;
  lang?: string;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const slot = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const cb = useRef({ onSignedIn, onError, onBusy });
  useEffect(() => { cb.current = { onSignedIn, onError, onBusy }; });

  useEffect(() => {
    if (!CLIENT_ID || typeof crypto?.subtle === "undefined") return;
    let dead = false;
    (async () => {
      try {
        await loadGsi();
        if (dead || !slot.current || !wrap.current) return;
        const raw = Array.from(crypto.getRandomValues(new Uint8Array(24))).map((b) => b.toString(16).padStart(2, "0")).join("");
        const hashed = await sha256Hex(raw);
        const gid = window.google!.accounts!.id!;
        gid.initialize({
          client_id: CLIENT_ID,
          nonce: hashed,
          ux_mode: "popup",
          auto_select: false,
          itp_support: true,
          callback: async (resp: { credential?: string }) => {
            if (!resp?.credential) return;
            cb.current.onBusy?.(true);
            const { data, error } = await supabase.auth.signInWithIdToken({ provider: "google", token: resp.credential, nonce: raw });
            if (error || !data.user) {
              cb.current.onBusy?.(false);
              cb.current.onError?.(error?.message || "google");
              return;
            }
            await cb.current.onSignedIn(data.user.id);
          },
        });
        const width = Math.min(400, Math.max(200, Math.round(wrap.current.getBoundingClientRect().width)));
        gid.renderButton(slot.current, { type: "standard", theme: "filled_black", size: "large", text: "continue_with", shape: "pill", width, locale: lang });
        if (!dead) setReady(true);
      } catch { /* overlay stays off → fallback button works */ }
    })();
    return () => { dead = true; };
  }, [lang]);

  return (
    <div ref={wrap} style={{ position: "relative" }}>
      <div onClick={ready ? undefined : fallback}>{children}</div>
      {/* Google's button, invisible, exactly over ours: it receives the tap. */}
      <div
        ref={slot}
        aria-hidden={!ready}
        style={{
          position: "absolute", inset: 0, overflow: "hidden", opacity: 0.0001,
          display: "flex", alignItems: "stretch", justifyContent: "center",
          pointerEvents: ready ? "auto" : "none",
          transform: "scaleY(1.4)", transformOrigin: "center",
        }}
      />
    </div>
  );
}
