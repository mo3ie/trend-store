import { createClient } from "@supabase/supabase-js";

/**
 * One free prize per person, for life.
 *
 * A winner of the daily gift OR a weekly game is never crowned again — whichever
 * prize, and whichever place (1st, 2nd or 3rd). This is the single source of
 * truth for "has this person already won", shared by the gift draw, the weekly
 * game finalisation and the entry screen, so all three agree.
 *
 * Gift winners are matched on three signals (account, phone hash, device hash)
 * because the gift stores them; game winners are matched on account only (that
 * is all the leaderboard knows). Signals are the same salted hashes the entries
 * were tied to.
 */
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);

export type PastWinners = { users: Set<string>; phones: Set<string>; devices: Set<string> };

/**
 * Everyone who has ever won. `beforeDay` (a Libya day string) limits gift wins
 * to days strictly before it — used when screening that same day's draw so the
 * day's own (not-yet-set) winner isn't counted; game winners are always prior.
 */
export async function pastWinners(beforeDay?: string): Promise<PastWinners> {
  const users = new Set<string>(), phones = new Set<string>(), devices = new Set<string>();

  let gq = db.from("daily_draws")
    .select("day,winner_user_id,winner_phone_hash,winner_device_hash")
    .not("winner_user_id", "is", null);
  if (beforeDay) gq = gq.lt("day", beforeDay);
  const { data: gifts } = await gq;
  for (const w of gifts || []) {
    if (w.winner_user_id) users.add(w.winner_user_id as string);
    if (w.winner_phone_hash) phones.add(w.winner_phone_hash as string);
    if (w.winner_device_hash) devices.add(w.winner_device_hash as string);
  }

  const { data: weeks } = await db.from("game_weeks").select("winners").not("winners", "is", null);
  for (const row of weeks || []) {
    const list = Array.isArray(row.winners) ? (row.winners as { user_id?: string }[]) : [];
    for (const x of list) if (x?.user_id) users.add(x.user_id);
  }

  return { users, phones, devices };
}

/** Has this person already won — by account, phone or device? */
export async function everWon(
  userId: string,
  phoneHash?: string | null,
  deviceHash?: string | null,
  beforeDay?: string,
): Promise<boolean> {
  const p = await pastWinners(beforeDay);
  return p.users.has(userId) || (!!phoneHash && p.phones.has(phoneHash)) || (!!deviceHash && p.devices.has(deviceHash));
}
