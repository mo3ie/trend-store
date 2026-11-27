-- Chat between the store (admin/employee) and the customer, per store order.
-- Service-role only (RLS on, no policies): all access goes through /api routes.
create table if not exists public.order_messages (
  id          uuid primary key default gen_random_uuid(),
  order_id    uuid not null references public.store_orders(id) on delete cascade,
  sender      text not null check (sender in ('admin','customer')),
  sender_id   uuid,
  body        text not null check (char_length(body) between 1 and 1000),
  created_at  timestamptz not null default now(),
  read_at     timestamptz
);
create index if not exists order_messages_order_idx on public.order_messages(order_id, created_at);
create index if not exists order_messages_unread_idx on public.order_messages(order_id, sender) where read_at is null;
alter table public.order_messages enable row level security;
