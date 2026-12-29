-- Accounts: what was agreed to, when they last signed in, and a closed state that keeps order records.
alter table users
  add column terms_version text,
  add column terms_accepted_at timestamptz,
  add column last_sign_in_at timestamptz not null default now(),
  add column auth_id uuid,
  add column closed_at timestamptz;
alter table sessions add column operator_until timestamptz;
alter table projects add column permission_confirmed_at timestamptz;

-- Orders: the offer as it was sold, a delivery deadline, and money that went back.
alter table orders
  add column offer jsonb,
  add column terms_version text,
  add column due_at timestamptz,
  add column refunded_cents int not null default 0,
  add column refund_reason text,
  add column refund_requested_at timestamptz,
  -- Part of the idempotency key. Raised only after the processor clearly refused, because it repeats a stored refusal.
  add column refund_attempt int not null default 1,
  add column dispute_state text check (dispute_state in ('open', 'won', 'lost'));
update orders set
  offer = jsonb_build_object('sku', 'birthday-film', 'version', 1, 'name', 'MemoryFilm, one full HD film', 'priceCents', amount_cents, 'currency', currency,
    'quantity', 1, 'width', 1920, 'height', 1080, 'corrections', 1, 'correctionHours', 24, 'deliverHours', 24, 'keepDays', 30),
  due_at = paid_at + interval '24 hours',
  refunded_cents = case when payment_state = 'refunded' then amount_cents else 0 end,
  dispute_state = case when disputed_at is not null then 'open' end;
alter table orders alter column offer set not null;
-- Lets the previous version of the app keep taking orders if this release is rolled back.
alter table orders alter column offer set default '{"sku": "birthday-film", "version": 1, "name": "MemoryFilm, one full HD film", "priceCents": 1000, "currency": "usd",
  "quantity": 1, "width": 1920, "height": 1080, "corrections": 1, "correctionHours": 24, "deliverHours": 24, "keepDays": 30}';
alter table orders add constraint refund_within_payment check (refunded_cents between 0 and amount_cents);

-- What was sold does not change after the sale, whatever happens to the price list.
create function freeze_offer() returns trigger language plpgsql as $$
begin
  if new.offer is distinct from old.offer or new.amount_cents <> old.amount_cents or new.currency <> old.currency then
    raise exception 'the offer on an order is frozen';
  end if;
  return new;
end $$;
create trigger freeze_offer before update on orders for each row execute function freeze_offer();

-- A refund notice can arrive before the payment notice it belongs to.
create table early_refunds (
  payment_id text primary key,
  refunded_cents int not null,
  created_at timestamptz not null default now()
);

create table support_cases (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders,
  number int not null,
  kind text not null check (kind in ('late', 'wrong', 'download', 'refund', 'other')),
  message text,
  reply text,
  state text not null default 'open' check (state in ('open', 'answered')),
  created_at timestamptz not null default now(),
  answered_at timestamptz,
  unique (order_id, number)
);

create table operator_keys (
  user_id uuid primary key references users on delete cascade,
  sealed_secret text not null,
  last_step bigint not null default 0,
  created_at timestamptz not null default now()
);
create table operator_log (
  id bigint generated always as identity primary key,
  operator_id uuid references users,
  action text not null,
  order_id uuid references orders,
  detail text,
  created_at timestamptz not null default now()
);

create index notifications_order on notifications (order_id);
create index exports_order on exports (order_id);
create index orders_due on orders (due_at) where payment_state = 'paid';
create index narration_clips_asset on narration_clips (asset_id);

do $$
declare t text;
begin
  foreach t in array array['early_refunds', 'support_cases', 'operator_keys', 'operator_log'] loop
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;
