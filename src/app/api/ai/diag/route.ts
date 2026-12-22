import { NextResponse } from "next/server";
import { getAuthUser, isAdmin } from "@/lib/authUser";

export const runtime = "nodejs";

/** Admin-only: shows the real Groq status per model (to diagnose Trendy's AI). */
export async function GET() {
  const u = await getAuthUser().catch(() => null);
  if (!u || !(await isAdmin(u.id))) return NextResponse.json({ error: "للمشرف فقط" }, { status: 403 });

  const key = (process.env.GROQ_API_KEY || "").trim();
  if (!key) return NextResponse.json({ keySet: false, note: "GROQ_API_KEY غير مضبوط في الإعدادات" });

  const models = ["openai/gpt-oss-120b", "openai/gpt-oss-20b", "llama-3.3-70b-versatile", "llama-3.1-8b-instant"];
  const out: Record<string, string> = {};
  for (const model of models) {
    try {
      const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
        body: JSON.stringify({ model, max_tokens: 20, temperature: 0.2, ...(model.includes("gpt-oss") ? { reasoning_effort: "low" } : {}), messages: [{ role: "user", content: "قل: تمام" }] }),
        cache: "no-store",
      });
      const text = await res.text();
      out[model] = res.ok ? `OK (${res.status})` : `${res.status}: ${text.slice(0, 160)}`;
    } catch (e) { out[model] = "ERR " + (e as Error).message; }
  }
  return NextResponse.json({ keySet: true, keyLen: key.length, models: out });
}
