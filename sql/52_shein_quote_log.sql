-- Log of every SHEIN cart-read attempt (who tried, from where, the result) → small admin report.
create table if not exists public.shein_quote_log (
  id bigint generated always as identity primary key,
  source text not null default 'messenger',       -- messenger | comment | whatsapp | site
  psid text, name text, page_id text,
  link text,
  item_count int, price_lyd numeric, price_usd numeric,
  status text not null default 'ok',               -- ok | failed
  message text,
  created_at timestamptz not null default now()
);
create index if not exists shein_quote_log_time_idx on public.shein_quote_log(created_at desc);
alter table public.shein_quote_log enable row level security;
