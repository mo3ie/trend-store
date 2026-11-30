// Unified AI text completion. Picks the cheapest configured provider so the
// whole app (ad-copy, AI targeting, the reply bot) can run on a near-zero-cost
// open model instead of Claude:
//   1. Groq   (GROQ_API_KEY)   — free/near-zero, OpenAI-compatible, Llama 3.3 70B
//   2. Gemini (GEMINI_API_KEY) — generous free tier, Gemini Flash
//   3. Claude (ANTHROPIC_API_KEY) — original fallback
// Returns the model's text, or throws. `hasAI()` reports whether any provider is
// configured (callers 503 / fall back when not).

import { supabaseAdmin } from "@/lib/supabaseAdmin";

type Provider = "groq" | "cerebras" | "gemini" | "deepseek" | "anthropic";

// Fire-and-forget token accounting (for the admin usage counter). Handles OpenAI-style
// (prompt_tokens/completion_tokens), Gemini (usageMetadata), and Anthropic (input/output).
function logUsage(provider: Provider, model: string, u: Record<string, unknown> | undefined) {
  const n = (...ks: string[]) => { for (const k of ks) { const v = Number((u || {})[k]); if (v) return v; } return 0; };
  const pt = n("prompt_tokens", "promptTokenCount", "input_tokens");
  const ct = n("completion_tokens", "candidatesTokenCount", "output_tokens");
  if (!pt && !ct) return;
  try { supabaseAdmin.from("ai_usage_log").insert({ provider, model, prompt_tokens: pt, completion_tokens: ct }).then(undefined, () => {}); } catch { /* best-effort */ }
}

// All configured providers, in cost/preference order. aiComplete tries them in turn so a
// bad key / rate limit / outage on one falls through to the next instead of failing.
// Groq (free) and Cerebras (free) first; then Gemini (free); then DeepSeek (cheap paid) and
// Claude (paid) as reliable last resorts. Set any of these keys in the env to enable it.
function configuredProviders(): { provider: Provider; key: string }[] {
  const list: { provider: Provider; key: string }[] = [];
  const groq = (process.env.GROQ_API_KEY || "").trim();
  if (groq) list.push({ provider: "groq", key: groq });
  // DeepSeek is cheap but reliable — put it right after Groq so when Groq's daily cap is hit
  // the bot stays smart, instead of falling to the flaky free tiers first.
  const deepseek = (process.env.DEEPSEEK_API_KEY || "").trim();
  if (deepseek) list.push({ provider: "deepseek", key: deepseek });
  const cerebras = (process.env.CEREBRAS_API_KEY || "").trim();
  if (cerebras) list.push({ provider: "cerebras", key: cerebras });
  const gemini = (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || "").trim();
  if (gemini) list.push({ provider: "gemini", key: gemini });
  const anthropic = (process.env.ANTHROPIC_API_KEY || "").trim();
  if (anthropic) list.push({ provider: "anthropic", key: anthropic });
  return list;
}

export function hasAI(): boolean {
  return configuredProviders().length > 0;
}

export interface AIParams {
  system: string;
  user: string;
  maxTokens?: number;
  temperature?: number;
  /**
   * How hard a reasoning model may think before answering.
   *
   * `gpt-oss` is a REASONING model: thinking is where its quality comes from. It
   * was pinned to "low" everywhere after it once spent the entire token budget
   * thinking and returned an empty answer — a real failure, and the right fix at
   * the time, but it was applied globally and so it also capped the one caller
   * whose whole job is ideas. The content planner was being told not to think.
   *
   * So the ceiling is now per-call. It stays "low" by default, because the bot
   * answers comments in seconds and under a shared free daily budget, and raising
   * it there would buy nothing. Callers that trade latency and tokens for better
   * output ask for more, and MUST pass a token budget large enough that thinking
   * cannot starve the answer — which is what caused the empty replies.
   */
  reasoningEffort?: "low" | "medium" | "high";
}

async function callProvider(p: { provider: Provider; key: string }, params: AIParams, maxTokens: number, temperature: number): Promise<string> {
  if (p.provider === "groq") {
    // Try several open models in order — if one is deprecated/overloaded/empty, fall
    // through to the next instead of failing the whole request. (Groq accounts vary.)
    const models = [
      ...(process.env.GROQ_MODEL ? [process.env.GROQ_MODEL] : []),
      "openai/gpt-oss-120b", "openai/gpt-oss-20b",
      "llama-3.3-70b-versatile", "llama-3.1-8b-instant", "qwen/qwen3-32b",
    ].filter((m, i, a) => a.indexOf(m) === i);
    let lastErr: Error | null = null;
    for (const model of models) {
      try {
        const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${p.key}` },
          body: JSON.stringify({
            model, max_tokens: maxTokens, temperature,
            ...(model.includes("gpt-oss") ? { reasoning_effort: params.reasoningEffort ?? "low" } : {}),
            messages: [{ role: "system", content: params.system }, { role: "user", content: params.user }],
          }),
          cache: "no-store",
        });
        if (!res.ok) { lastErr = new Error(`groq_${res.status}_${model}`); if (res.status === 429) break; continue; }
        const data = await res.json() as { choices?: Array<{ message?: { content?: string } }>; usage?: Record<string, unknown> };
        const txt = (data.choices?.[0]?.message?.content || "").trim();
        if (txt) { logUsage("groq", model, data.usage); return txt; }
        lastErr = new Error(`groq_empty_${model}`);
      } catch (e) { lastErr = e instanceof Error ? e : new Error("groq_err"); }
    }
    throw lastErr || new Error("groq_failed");
  }

  // Cerebras (free, fast) and DeepSeek (cheap, reliable) are both OpenAI-compatible.
  if (p.provider === "cerebras" || p.provider === "deepseek") {
    const base = p.provider === "cerebras" ? "https://api.cerebras.ai/v1/chat/completions" : "https://api.deepseek.com/v1/chat/completions";
    const models = p.provider === "cerebras"
      ? [process.env.CEREBRAS_MODEL || "llama-3.3-70b", "llama3.1-8b"]
      : [process.env.DEEPSEEK_MODEL || "deepseek-chat"];
    let lastErr: Error | null = null;
    for (const model of models) {
      try {
        const res = await fetch(base, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${p.key}` },
          body: JSON.stringify({ model, max_tokens: maxTokens, temperature, messages: [{ role: "system", content: params.system }, { role: "user", content: params.user }] }),
          cache: "no-store",
          signal: AbortSignal.timeout(20000),
        });
        if (!res.ok) { lastErr = new Error(`${p.provider}_${res.status}_${model}`); if (res.status === 401 || res.status === 403) break; continue; }
        const data = await res.json() as { choices?: Array<{ message?: { content?: string } }>; usage?: Record<string, unknown> };
        const text = (data.choices?.[0]?.message?.content || "").trim();
        if (text) { logUsage(p.provider, model, data.usage); return text; }
        lastErr = new Error(`${p.provider}_empty_${model}`);
      } catch (e) { lastErr = e instanceof Error ? e : new Error(`${p.provider}_err`); }
    }
    throw lastErr || new Error(`${p.provider}_failed`);
  }

  if (p.provider === "gemini") {
    // Model names vary by key/region (a wrong one 404s), so try a chain and keep the first
    // that answers. Only a real auth failure (401/403) stops the chain.
    const models = [...new Set([
      ...(process.env.GEMINI_MODEL ? [process.env.GEMINI_MODEL] : []),
      "gemini-2.5-flash", "gemini-flash-latest", "gemini-2.0-flash", "gemini-1.5-flash",
    ])];
    let lastErr: Error | null = null;
    for (const model of models) {
      try {
        const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(p.key)}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            system_instruction: { parts: [{ text: params.system }] },
            contents: [{ role: "user", parts: [{ text: params.user }] }],
            generationConfig: { maxOutputTokens: maxTokens, temperature },
          }),
          cache: "no-store",
          signal: AbortSignal.timeout(12000), // don't let a slow/overloaded model hang the bot
        });
        if (!res.ok) { lastErr = new Error(`gemini_${res.status}_${model}`); if (res.status === 401 || res.status === 403) break; continue; }
        const data = await res.json() as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>; usageMetadata?: Record<string, unknown> };
        const text = (data.candidates?.[0]?.content?.parts || []).map((x) => x.text || "").join("").trim();
        if (text) { logUsage("gemini", model, data.usageMetadata); return text; }
        lastErr = new Error(`gemini_empty_${model}`);
      } catch (e) { lastErr = e instanceof Error ? e : new Error("gemini_err"); }
    }
    throw lastErr || new Error("gemini_failed");
  }

  // anthropic
  const model = process.env.BOT_AI_MODEL || "claude-sonnet-5";
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": p.key, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({
      model, max_tokens: maxTokens, system: params.system,
      messages: [{ role: "user", content: params.user }],
    }),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`anthropic_${res.status}`);
  const data = await res.json() as { content?: Array<{ type: string; text?: string }>; usage?: Record<string, unknown> };
  logUsage("anthropic", model, data.usage);
  return (data.content || []).filter((b) => b.type === "text").map((b) => b.text || "").join("").trim();
}

export async function aiComplete(params: AIParams): Promise<string> {
  const providers = configuredProviders();
  if (providers.length === 0) throw new Error("no_ai_provider");
  const maxTokens = params.maxTokens ?? 800;
  const temperature = params.temperature ?? 0.7;

  let lastErr: unknown;
  for (const p of providers) {
    try {
      const out = await callProvider(p, params, maxTokens, temperature);
      if (out) return out;
      lastErr = new Error(`${p.provider}_empty`);
    } catch (e) {
      lastErr = e; // try the next provider (bad key, rate limit, outage)
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("ai_failed");
}

// Extract a JSON object from a model reply that may be fenced or prefixed.
export function parseJsonReply<T>(text: string): T {
  const stripped = text.replace(/^```json\s*|^```\s*|\s*```$/gm, "").trim();
  const start = stripped.indexOf("{");
  const end = stripped.lastIndexOf("}");
  const slice = start >= 0 && end > start ? stripped.slice(start, end + 1) : stripped;
  return JSON.parse(slice) as T;
}
