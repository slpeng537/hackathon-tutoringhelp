-- The Node server is the only consumer. Keep the Data API surface service-role only.
create table public.tutor_students (
  workspace text not null,
  id uuid not null,
  data jsonb not null,
  primary key (workspace, id)
);
create table public.tutor_sessions (
  workspace text not null,
  id uuid not null,
  student_id uuid not null,
  data jsonb not null,
  summary jsonb not null,
  primary key (workspace, id),
  foreign key (workspace, student_id) references public.tutor_students (workspace, id) on delete cascade
);
create index tutor_sessions_student on public.tutor_sessions (workspace, student_id);
create table public.tutor_login_sessions (
  namespace text not null,
  token_hash text not null,
  identity jsonb not null,
  expires_at timestamptz not null,
  primary key (namespace, token_hash)
);
create index tutor_login_expiry on public.tutor_login_sessions (namespace, expires_at);
create table public.tutor_login_rates (
  namespace text not null,
  rate_key text not null,
  minute bigint not null,
  attempts integer not null,
  primary key (namespace, rate_key)
);
create table public.tutor_leases (
  workspace text not null,
  resource text not null,
  token uuid not null,
  expires_at timestamptz not null,
  primary key (workspace, resource)
);
create table public.tutor_usage (
  namespace text not null,
  id uuid not null,
  day date not null default (timezone('UTC', now())::date),
  cost numeric not null check (cost >= 0),
  event jsonb not null default '{}',
  primary key (namespace, id)
);
create index tutor_usage_day on public.tutor_usage (namespace, day);
create table public.tutor_usage_days (
  namespace text not null,
  day date not null,
  primary key (namespace, day)
);

do $$
declare t text;
begin
  foreach t in array array['tutor_students','tutor_sessions','tutor_login_sessions','tutor_login_rates','tutor_leases','tutor_usage','tutor_usage_days']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on table public.%I to service_role', t);
  end loop;
end $$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('tutor-private', 'tutor-private', false, 12582912, array['image/jpeg','application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create function public.tutor_acquire(p_workspace text, p_resource text, p_token uuid, p_seconds integer)
returns boolean language sql set search_path = '' as $$
  with claim as (
    insert into public.tutor_leases (workspace, resource, token, expires_at)
    values (p_workspace, p_resource, p_token, clock_timestamp() + make_interval(secs => p_seconds))
    on conflict (workspace, resource) do update
      set token = excluded.token, expires_at = excluded.expires_at
      where tutor_leases.expires_at <= clock_timestamp()
    returning true
  )
  select exists (select 1 from claim);
$$;

create function public.tutor_save_session(p_workspace text, p_id uuid, p_student uuid, p_token uuid, p_data jsonb, p_summary jsonb)
returns boolean language plpgsql set search_path = '' as $$
begin
  if p_token is not null then
    perform 1 from public.tutor_leases
      where workspace = p_workspace and resource = 'session:' || p_id::text
        and token = p_token and expires_at > clock_timestamp() for update;
    if not found then return false; end if;
    update public.tutor_sessions set data = p_data, summary = p_summary
      where workspace = p_workspace and id = p_id and student_id = p_student;
    return found;
  end if;
  insert into public.tutor_sessions (workspace, id, student_id, data, summary)
    values (p_workspace, p_id, p_student, p_data, p_summary);
  return true;
end;
$$;

create function public.tutor_rate(p_namespace text, p_key text, p_limit integer)
returns boolean language plpgsql set search_path = '' as $$
declare current_minute bigint := floor(extract(epoch from clock_timestamp()) / 60);
declare hits integer;
begin
  insert into public.tutor_login_rates (namespace, rate_key, minute, attempts)
    values (p_namespace, p_key, current_minute, 1)
    on conflict (namespace, rate_key) do update
      set attempts = case when tutor_login_rates.minute = current_minute then least(tutor_login_rates.attempts + 1, p_limit + 1) else 1 end,
          minute = current_minute
    returning attempts into hits;
  return hits <= p_limit;
end;
$$;

create function public.tutor_cleanup(p_namespace text)
returns void language plpgsql set search_path = '' as $$
begin
  -- Demo workspace UUIDs are random and only exist for one login. Their photos
  -- use the bundled sample, so deleting the student rows removes all demo data.
  with expired as (
    delete from public.tutor_login_sessions where namespace = p_namespace and expires_at <= now() returning identity
  )
  delete from public.tutor_students s using expired e
    where e.identity->>'demo' = 'true' and s.workspace = p_namespace || ':demo:' || (e.identity->>'id');
  delete from public.tutor_login_rates where namespace = p_namespace
    and minute < floor(extract(epoch from clock_timestamp()) / 60) - 1440;
  delete from public.tutor_leases where starts_with(workspace, p_namespace || ':') and expires_at <= now();
end;
$$;

create function public.tutor_reserve(p_namespace text, p_id uuid, p_cost numeric, p_limit numeric)
returns boolean language plpgsql set search_path = '' as $$
declare today date := timezone('UTC', now())::date;
declare spent numeric;
begin
  insert into public.tutor_usage_days (namespace, day) values (p_namespace, today) on conflict do nothing;
  perform 1 from public.tutor_usage_days where namespace = p_namespace and day = today for update;
  select coalesce(sum(cost), 0) into spent from public.tutor_usage where namespace = p_namespace and day = today;
  if spent + p_cost > p_limit then return false; end if;
  insert into public.tutor_usage (namespace, id, day, cost) values (p_namespace, p_id, today, p_cost);
  return true;
end;
$$;

revoke all on function public.tutor_acquire(text, text, uuid, integer),
  public.tutor_save_session(text, uuid, uuid, uuid, jsonb, jsonb),
  public.tutor_rate(text, text, integer), public.tutor_cleanup(text),
  public.tutor_reserve(text, uuid, numeric, numeric) from public, anon, authenticated;
grant execute on function public.tutor_acquire(text, text, uuid, integer),
  public.tutor_save_session(text, uuid, uuid, uuid, jsonb, jsonb),
  public.tutor_rate(text, text, integer), public.tutor_cleanup(text),
  public.tutor_reserve(text, uuid, numeric, numeric) to service_role;
