-- Contact phone is required for every store order (collected at checkout).
alter table public.store_orders add column if not exists phone text;
