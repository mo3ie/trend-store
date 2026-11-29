-- ─────────────────────────────────────────────────────────────────────────────
-- Used-market AUCTIONS + clearer terms + two-sided handover + admin review hooks.
--
-- Auction money model (bid deposit):
--   • to bid, a buyer pays a fixed deposit (market_settings.bid_deposit, default 100 LYD)
--     once — held in market_deposits (status 'held').
--   • outbid / didn't win  → deposit refunded to the wallet ('refunded').
--   • won + completes       → deposit is APPLIED to the price ('applied'); the buyer pays
--                             only (final_price − deposit) to open the escrow order.
--   • won + doesn't complete→ deposit FORFEITED ('forfeited') to the store (no-show penalty).
-- ─────────────────────────────────────────────────────────────────────────────

-- settings: deposit + the window the winner has to complete the purchase
alter table public.market_settings add column if not exists bid_deposit numeric not null default 100;
alter table public.market_settings add column if not exists auction_complete_hours int not null default 48;

-- listings: auction fields + terms agreement
alter table public.market_listings add column if not exists sale_type text not null default 'fixed';
alter table public.market_listings add column if not exists start_price numeric;
alter table public.market_listings add column if not exists bid_increment numeric not null default 10;
alter table public.market_listings add column if not exists buy_now_price numeric;
alter table public.market_listings add column if not exists reserve_price numeric;
alter table public.market_listings add column if not exists auction_ends_at timestamptz;   -- null = open-ended (seller closes)
alter table public.market_listings add column if not exists auction_closed_at timestamptz;
alter table public.market_listings add column if not exists current_bid numeric;
alter table public.market_listings add column if not exists current_bidder_id uuid;
alter table public.market_listings add column if not exists bids_count int not null default 0;
alter table public.market_listings add column if not exists winner_id uuid;
alter table public.market_listings add column if not exists complete_deadline timestamptz; -- winner must pay before this
alter table public.market_listings add column if not exists terms_agreed_at timestamptz;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'market_listings_sale_type_check') then
    alter table public.market_listings add constraint market_listings_sale_type_check check (sale_type in ('fixed','auction'));
  end if;
end $$;

-- status gains 'ended' (auction over, awaiting the winner's payment)
alter table public.market_listings drop constraint if exists market_listings_status_check;
alter table public.market_listings add constraint market_listings_status_check
  check (status in ('pending','active','reserved','sold','rejected','removed','ended'));

-- every bid (history + audit)
create table if not exists public.market_bids (
  id bigint generated always as identity primary key,
  listing_id uuid not null references public.market_listings(id),
  bidder_id uuid not null,
  amount numeric not null check (amount > 0),
  created_at timestamptz not null default now()
);
create index if not exists market_bids_listing_idx on public.market_bids(listing_id, amount desc);
alter table public.market_bids enable row level security;

-- one deposit row per (auction, bidder)
create table if not exists public.market_deposits (
  id bigint generated always as identity primary key,
  listing_id uuid not null references public.market_listings(id),
  user_id uuid not null,
  amount numeric not null,
  status text not null default 'held' check (status in ('held','refunded','applied','forfeited')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (listing_id, user_id)
);
create index if not exists market_deposits_listing_idx on public.market_deposits(listing_id, status);
alter table public.market_deposits enable row level security;

-- orders: two-sided handover (method + where + each side's confirmation) + phones + deposit + admin flag
alter table public.market_orders add column if not exists handover_method text;   -- store|meet|courier (how it actually changed hands)
alter table public.market_orders add column if not exists handover_location text;
alter table public.market_orders add column if not exists buyer_confirmed_at timestamptz;
alter table public.market_orders add column if not exists seller_confirmed_at timestamptz;
alter table public.market_orders add column if not exists buyer_phone text;
alter table public.market_orders add column if not exists seller_phone text;
alter table public.market_orders add column if not exists deposit_applied numeric not null default 0;
alter table public.market_orders add column if not exists needs_admin boolean not null default false;
