/**
 * Libyan contact phone for orders. Accepts what people actually type
 * (spaces, dashes, +218 / 00218 / 218 prefix, Arabic-Indic digits) and
 * returns the local form 0XXXXXXXXX (10 digits), or null if it isn't a phone.
 */
export function normalizeLyPhone(input: unknown): string | null {
  let s = String(input ?? "")
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[\s\-().]/g, "");
  if (s.startsWith("+")) s = s.slice(1);
  if (s.startsWith("00")) s = s.slice(2);
  if (s.startsWith("218")) s = s.slice(3);
  if (/^[1-9]\d{8}$/.test(s)) s = "0" + s;
  return /^0[1-9]\d{8}$/.test(s) ? s : null;
}
