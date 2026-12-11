create extension if not exists pgcrypto with schema extensions;
create extension if not exists supabase_vault with schema vault;
create extension if not exists pg_cron;
create extension if not exists pg_net;

create type public.event_status as enum ('DRAFT','PENDING_REVIEW','REJECTED','APPROVED','SCHEDULED','ACTIVE','CLOSED','DRAWING','DRAWN','DRAW_FAILED','COMPLETED','SUSPENDED','CANCELLED');
create type public.member_role as enum ('VIEWER','MANAGER','OWNER');
create type public.entry_condition as enum ('ACCOUNT_ONLY');

create table public.profiles (
  id uuid primary key references auth.users, nickname text not null check (char_length(nickname) between 1 and 30),
  role text not null default 'USER' check (role in ('USER','BUSINESS','ADMIN')), age_verified_at timestamptz,
  deleted_at timestamptz, is_demo boolean not null default false
);
create table public.user_consents (
  user_id uuid references public.profiles, kind text check (kind in ('TERMS','PRIVACY','MARKETING','SHIPPING')),
  version text, accepted_at timestamptz not null default now(), withdrawn_at timestamptz,
  primary key (user_id,kind,version)
);
create table public.businesses (
  id uuid primary key default gen_random_uuid(), name text not null, registration_number text not null unique,
  status text not null default 'PENDING' check (status in ('PENDING','APPROVED','REJECTED','SUSPENDED')),
  is_demo boolean not null default false, created_at timestamptz not null default now()
);
create table public.business_members (
  business_id uuid references public.businesses, user_id uuid references public.profiles, role public.member_role not null,
  primary key (business_id,user_id)
);
create table public.business_verifications (
  business_id uuid primary key references public.businesses, document_path text not null, reason text, reviewed_at timestamptz
);
create table public.brands (
  id uuid primary key default gen_random_uuid(), business_id uuid not null references public.businesses,
  name text not null, color text not null default '#6558F5' check (color ~ '^#[0-9a-fA-F]{6}$'), unique (id,business_id)
);
create table public.products (
  id uuid primary key default gen_random_uuid(), business_id uuid not null references public.businesses,
  name text not null, description text not null, unique (id,business_id)
);
create table public.product_images (
  id uuid primary key default gen_random_uuid(), business_id uuid not null references public.businesses,
  product_id uuid not null, image_url text not null, position integer not null default 0,
  foreign key (product_id,business_id) references public.products(id,business_id)
);
create table public.plans (
  code text primary key, name text not null, price_krw integer not null check(price_krw>=0),
  billing text not null check(billing in ('PER_EVENT','MONTHLY','FREE')),
  period text not null check(period in ('EVENT','MONTH','LIFETIME')), max_events_per_period integer not null check(max_events_per_period>0),
  max_entries_per_event integer not null check(max_entries_per_event>0), max_entries_per_period integer check(max_entries_per_period>0),
  features jsonb not null default '{"brand_design":false,"analytics":false,"multi_brand":false,"team":false}'
);
insert into public.plans values
 ('FREE','무료',0,'FREE','LIFETIME',1,100,100,default),
 ('SINGLE','단건',19900,'PER_EVENT','EVENT',1,1000,1000,'{"brand_design":true,"analytics":true,"multi_brand":false,"team":false}'),
 ('BUSINESS','비즈니스',49000,'MONTHLY','MONTH',5,5000,5000,'{"brand_design":true,"analytics":true,"multi_brand":false,"team":true}'),
 ('AGENCY','에이전시',149000,'MONTHLY','MONTH',20,5000,null,'{"brand_design":true,"analytics":true,"multi_brand":true,"team":true}');
create table public.subscriptions (
  business_id uuid primary key references public.businesses, plan_code text not null references public.plans, active_until timestamptz
);
create table public.events (
  id uuid primary key default gen_random_uuid(), slug text not null unique, business_id uuid not null references public.businesses,
  brand_id uuid not null, product_id uuid not null, title text not null, category text not null check(category in ('디지털','패션','뷰티','생활용품','식품','취미','기타')),
  status public.event_status not null default 'DRAFT', total_numbers integer not null check(total_numbers between 1 and 100000),
  max_entries integer not null check(max_entries between 1 and total_numbers), entry_count integer not null default 0 check(entry_count between 0 and max_entries),
  winner_count integer not null check(winner_count between 1 and max_entries), alternate_count integer not null check(alternate_count between 0 and winner_count),
  claim_deadline_days integer not null default 7 check(claim_deadline_days between 3 and 14), prize_value_krw integer not null check(prize_value_krw>=0),
  list_price_krw integer not null check(list_price_krw>=0), tax_payer text not null check(tax_payer in ('WINNER','BUSINESS')),
  entry_condition public.entry_condition not null default 'ACCOUNT_ONLY', shipping_info text not null default '', event_terms text not null default '',
  start_at timestamptz not null, end_at timestamptz not null, announce_at timestamptz not null,
  is_demo boolean not null default false, created_at timestamptz not null default now(),
  unique(id,business_id), check (start_at < end_at and end_at <= announce_at),
  foreign key (brand_id,business_id) references public.brands(id,business_id),
  foreign key (product_id,business_id) references public.products(id,business_id)
);
create index events_state_schedule on public.events(status,start_at,end_at);
create table public.event_blocked_numbers (
  event_id uuid references public.events, number integer check(number>0), primary key(event_id,number)
);
create table public.event_entries (
  id uuid primary key default gen_random_uuid(), public_id uuid not null unique default gen_random_uuid(),
  event_id uuid not null references public.events, user_id uuid not null references public.profiles,
  number integer not null check(number>0), status text not null default 'VALID' check(status in ('VALID','VOIDED')),
  voided_reason text, created_at timestamptz not null default now(), unique(event_id,number), unique(event_id,user_id)
);
create index event_entries_user on public.event_entries(user_id,created_at desc);
create table public.event_favorites (
  event_id uuid references public.events, user_id uuid references public.profiles, primary key(event_id,user_id)
);
create table public.event_snapshots (
  event_id uuid primary key references public.events, payload jsonb not null, created_at timestamptz not null default now()
);
create table public.draw_commitments (
  event_id uuid primary key references public.events, commitment text not null, beacon_round bigint not null,
  list_hash text, frozen_at timestamptz, created_at timestamptz not null default now()
);
create table public.draw_candidates (
  event_id uuid references public.events, public_id uuid not null, number integer not null, nickname_mask text not null,
  primary key(event_id,public_id), unique(event_id,number)
);
create table public.draw_results (
  event_id uuid primary key references public.events, seed text not null, beacon_round bigint not null, beacon text not null,
  signature text not null, ordered_ids uuid[] not null, result_hash text not null, drawn_at timestamptz not null default now()
);
create table public.winner_claims (
  id uuid primary key default gen_random_uuid(), event_id uuid not null, business_id uuid not null, entry_id uuid not null references public.event_entries,
  rank integer not null check(rank>0), is_alternate boolean not null, deadline_at timestamptz,
  status text not null check(status in ('PENDING','ACCEPTED','DECLINED','EXPIRED','PROMOTED')),
  replaces_claim_id uuid references public.winner_claims unique, foreign key(event_id,business_id) references public.events(id,business_id),
  unique(event_id,rank), unique(event_id,entry_id)
);
create table public.shipments (
  claim_id uuid primary key references public.winner_claims, business_id uuid not null references public.businesses,
  recipient bytea, address bytea, phone bytea, carrier text, tracking_no text,
  status text not null default 'PREPARING' check(status in ('PREPARING','SHIPPED','DELIVERED')),
  delivered_at timestamptz,purge_after timestamptz
);
create table public.entitlements (
  id uuid primary key default gen_random_uuid(), business_id uuid not null references public.businesses,
  plan_code text not null references public.plans, event_id uuid unique references public.events,
  created_at timestamptz not null default now()
);
create table public.usage_records (
  id bigint generated always as identity primary key, business_id uuid not null references public.businesses, event_id uuid not null references public.events,
  plan_code text not null references public.plans, period_key text not null, kind text not null check(kind in ('RESERVE','RELEASE')),
  entries integer not null check(entries>0), created_at timestamptz not null default now()
);
create index usage_period on public.usage_records(business_id,plan_code,period_key);
create table public.business_payments (
  id uuid primary key default gen_random_uuid(), business_id uuid not null references public.businesses,
  plan_code text not null references public.plans, amount integer not null check(amount>=0),
  mode text not null default 'TEST' check(mode='TEST'), status text not null default 'SUCCEEDED' check(status in ('PENDING','SUCCEEDED','FAILED')),
  created_at timestamptz not null default now()
);
create table public.notifications (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles, title text not null, href text,
  read_at timestamptz, created_at timestamptz not null default now()
);
create table public.analytics_events (
  id bigint generated always as identity primary key, business_id uuid not null references public.businesses, event_id uuid not null references public.events,
  kind text not null check(kind in ('VIEW','ENTRY')), visitor_hash text, source text, medium text, campaign text, created_at timestamptz not null default now()
);
create index analytics_event_time on public.analytics_events(event_id,created_at);
create table public.analytics_daily (
  business_id uuid not null references public.businesses, event_id uuid references public.events, day date, kind text check(kind in ('VIEW','ENTRY')),
  source text, medium text, campaign text, count bigint not null, primary key(event_id,day,kind,source,medium,campaign)
);
create table public.reports (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles, event_id uuid not null references public.events,
  reason text not null, resolved_at timestamptz, created_at timestamptz not null default now()
);
create table public.prohibited_rules (term text primary key, enabled boolean not null default true);
insert into public.prohibited_rules(term) values ('대박'),('일확천금'),('배당');
create table public.team_invitations (
  id uuid primary key default gen_random_uuid(), business_id uuid not null references public.businesses,
  email text not null, role public.member_role not null check(role<>'OWNER'),
  token uuid not null unique default gen_random_uuid(), expires_at timestamptz not null default now()+interval '7 days',
  accepted_at timestamptz
);
create table public.rate_limit_buckets (
  actor text, action text, bucket timestamptz, hits integer not null, primary key(actor,action,bucket)
);
create table public.admin_logs (
  id bigint generated always as identity primary key, actor uuid, action text not null, target uuid,
  payload jsonb not null default '{}', prev_hash text not null default '', row_hash text not null default '',
  created_at timestamptz not null default now()
);
create table public.draw_audit_logs (like public.admin_logs including all);

