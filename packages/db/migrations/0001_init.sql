create table users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  adult_confirmed_at timestamptz,
  created_at timestamptz not null default now()
);

create table login_codes (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  code_hash text not null,
  attempts int not null default 0,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index login_codes_email on login_codes (email, created_at desc);

create table sessions (
  token_hash text primary key,
  user_id uuid not null references users on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references users,
  draft jsonb,
  version int not null default 1,
  current_revision_id uuid,
  story_attempts int not null default 0,
  narration_chars int not null default 0,
  last_active_at timestamptz not null default now(),
  expires_at timestamptz not null,
  reminded_at timestamptz,
  deleted_at timestamptz,
  purged_at timestamptz,
  created_at timestamptz not null default now()
);
create index projects_owner on projects (owner_id) where deleted_at is null;
create index projects_expiry on projects (expires_at) where deleted_at is null;

create table assets (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects,
  kind text not null check (kind in ('photo', 'narration', 'export')),
  state text not null check (state in ('awaiting_upload', 'uploaded', 'ready', 'rejected')),
  -- Directory for photos, exact object for narration and exports.
  private_key text not null unique,
  filename text,
  content_type text,
  digest text,
  width int,
  height int,
  bytes bigint not null default 0,
  duration_ms int,
  reject_code text,
  taken_at timestamptz,
  warnings jsonb not null default '[]',
  created_at timestamptz not null default now()
);
create index assets_project on assets (project_id, created_at);

create table revisions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects,
  revision_number int not null,
  project_version int not null,
  content jsonb,
  manifest jsonb,
  manifest_digest text,
  state text not null default 'preparing' check (state in ('preparing', 'ready', 'failed')),
  problem text,
  -- Narration promised to this preview but not recorded yet. Counts toward the limits until settled.
  reserved_chars int not null default 0,
  reserved_micros bigint not null default 0,
  created_at timestamptz not null default now(),
  unique (project_id, revision_number)
);

-- A revision someone may have paid for never changes. Purging may only erase it.
create function freeze_revision() returns trigger language plpgsql as $$
begin
  if new.content is not null and new.content is distinct from old.content then
    raise exception 'revision content is frozen';
  end if;
  if old.manifest is not null and new.manifest is not null
     and (new.manifest is distinct from old.manifest or new.manifest_digest is distinct from old.manifest_digest) then
    raise exception 'revision manifest is frozen';
  end if;
  return new;
end $$;
create trigger freeze_revision before update on revisions for each row execute function freeze_revision();

alter table projects add foreign key (current_revision_id) references revisions;

create table narration_clips (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects,
  cache_key text not null,
  asset_id uuid not null references assets,
  duration_samples int not null,
  sample_rate int not null,
  pauses jsonb not null default '[]',
  unique (project_id, cache_key)
);

create table orders (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  owner_id uuid not null references users,
  project_id uuid not null references projects,
  revision_id uuid not null references revisions,
  checkout_session_id text unique,
  checkout_url text,
  checkout_expires_at timestamptz not null,
  checkout_attempt int not null default 1,
  payment_id text unique,
  amount_cents int not null check (amount_cents > 0),
  currency text not null,
  payment_state text not null default 'pending'
    check (payment_state in ('pending', 'paid', 'expired', 'refund_requested', 'refunded')),
  duplicate boolean not null default false,
  disputed_at timestamptz,
  referral text,
  correction_deadline timestamptz,
  corrections_allowed int not null default 1,
  paid_at timestamptz,
  refunded_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index orders_one_open_checkout on orders (project_id) where payment_state = 'pending';
create index orders_owner on orders (owner_id, created_at desc);
create index orders_project on orders (project_id);

create table exports (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders,
  revision_id uuid not null references revisions,
  edition int not null check (edition between 1 and 9),
  state text not null default 'queued' check (state in ('queued', 'rendering', 'checking', 'ready', 'failed')),
  round int not null default 1,
  asset_id uuid references assets,
  error_code text,
  render_ms int,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (order_id, edition)
);

create table jobs (
  id uuid primary key default gen_random_uuid(),
  type text not null,
  dedupe_key text not null unique,
  project_id uuid references projects,
  payload jsonb not null default '{}',
  priority int not null default 0,
  state text not null default 'queued' check (state in ('queued', 'running', 'done', 'failed', 'cancelled')),
  attempts int not null default 0,
  run_after timestamptz not null default now(),
  lease_until timestamptz,
  lease_token uuid,
  last_error_code text,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index jobs_ready on jobs (priority desc, run_after) where state in ('queued', 'running');
create index jobs_project on jobs (project_id);

create table payment_events (
  provider_event_id text primary key,
  type text not null,
  received_at timestamptz not null default now(),
  handled_at timestamptz
);

create table notifications (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders,
  kind text not null,
  edition int not null default 0,
  state text not null default 'queued' check (state in ('queued', 'sent', 'failed')),
  provider_id text,
  created_at timestamptz not null default now(),
  unique (order_id, kind, edition)
);

create table usage_events (
  id bigint generated always as identity primary key,
  project_id uuid references projects,
  kind text not null,
  units int not null,
  cost_micros bigint not null,
  paid boolean not null default false,
  created_at timestamptz not null default now()
);
create index usage_events_day on usage_events (created_at);

create table rate_limits (
  key text not null,
  window_start timestamptz not null,
  hits int not null default 1,
  primary key (key, window_start)
);

create table funnel_events (
  id bigint generated always as identity primary key,
  name text not null,
  -- Keyed hash of the project id, so events cannot be joined back to a family.
  subject text,
  photo_bucket text,
  template text,
  error_category text,
  seconds_since_start int,
  created_at timestamptz not null default now()
);
create index funnel_events_name on funnel_events (name, created_at);

create table alerts (
  dedupe_key text primary key,
  kind text not null,
  order_id uuid references orders,
  created_at timestamptz not null default now(),
  notified_at timestamptz,
  resolved_at timestamptz
);

-- Supabase exposes the public schema over HTTP. With row security on and no policies,
-- its anon and authenticated roles can read nothing. The server connects as the owner.
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = current_schema() loop
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;
