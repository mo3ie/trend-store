/**
 * Serve a resized, compressed version of a Supabase Storage image through the
 * Pro image-transformation CDN instead of the raw object.
 *
 * Why this exists: a product card was loading the full original — a 1.6 MB PNG —
 * once per product per page view, across four apps sharing one Supabase project.
 * That is what blew the project's egress quota and 402'd the whole catalogue.
 * The CDN returns a 400px WebP of that same image at ~38 KB (≈96% less), cached
 * at the edge, so the origin is hit once and every later view is cheap.
 *
 * Only our own Supabase public objects are rewritten. Anything else — imgur,
 * SHEIN thumbnails, generated (pollinations/AI) images, data URLs, blobs, empty
 * values — passes through untouched, so callers can wrap every <img> safely.
 */
const SUPA_HOST = "grazynglhjuuxesgusgd.supabase.co";
const OBJECT_PATH = "/storage/v1/object/public/";
const RENDER_PATH = "/storage/v1/render/image/public/";

export function cdnImg(url?: string | null, width = 400, quality = 55): string {
  if (!url || typeof url !== "string") return url || "";
  // Only transform our own Supabase Storage public objects.
  if (!url.includes(SUPA_HOST) || !url.includes(OBJECT_PATH)) return url;
  // Already a render URL (don't double-wrap).
  if (url.includes(RENDER_PATH)) return url;
  const base = url.replace(OBJECT_PATH, RENDER_PATH);
  const sep = base.includes("?") ? "&" : "?";
  // Width only (no height) keeps the aspect ratio — no cropping. The browser's
  // Accept header makes Supabase return WebP automatically where supported.
  return `${base}${sep}width=${width}&quality=${quality}`;
}
