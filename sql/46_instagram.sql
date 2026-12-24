-- Instagram tools — schema additions.
--
-- No new table and no new identity scheme: an Instagram bot is simply a row in
-- bot_configs whose platform is 'instagram' and whose page_id is the Instagram
-- Business account id. The existing unique key (user_id, page_id, platform)
-- already keeps one config per account, and `platform` carries no CHECK
-- constraint, so 'instagram' needs no migration of its own.
--
-- What IS new is the link back to Facebook. An Instagram Business account is
-- driven with the access token of the FACEBOOK PAGE it is connected to — there
-- is no Instagram-only token in this flow — so each config must remember which
-- page token to use, and the username, which the Graph API does not return on
-- the webhook payload.

alter table public.bot_configs
  add column if not exists ig_username       text,
  add column if not exists ig_linked_page_id text;

comment on column public.bot_configs.ig_username is
  'Instagram handle without @, for display only. Source of truth is page_id (the IG Business account id).';
comment on column public.bot_configs.ig_linked_page_id is
  'Facebook Page id whose access token drives this Instagram account. Required for platform=''instagram''.';

-- The Instagram webhook delivers entry[].id = the Instagram Business account id
-- with no user context, so every delivery is resolved by that id alone. Keep
-- that lookup on an index rather than a scan of a table that will hold a row per
-- customer per platform.
create index if not exists idx_bot_configs_instagram
  on public.bot_configs (page_id)
  where platform = 'instagram';
