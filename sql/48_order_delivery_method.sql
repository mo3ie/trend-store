-- 48: how the customer receives the order — home delivery or pickup from a shop branch.
-- Additive only; existing orders are delivery. branch_id (POS booking) is NOT touched.
alter table store_orders add column if not exists delivery_method text not null default 'delivery';
alter table store_orders add column if not exists pickup_branch text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'store_orders_delivery_method_chk') then
    alter table store_orders add constraint store_orders_delivery_method_chk check (delivery_method in ('delivery','pickup'));
  end if;
end $$;
