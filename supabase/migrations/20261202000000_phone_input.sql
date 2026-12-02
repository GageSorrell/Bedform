-- Bedform phone input relay (q56.3): private session, lease and quota state.
--
-- Everything lives in the private phone_input schema. No Data API role (anon, authenticated,
-- service_role, authenticator) can see it; only the relay, connecting with the database URL, calls
-- these functions. Rows hold pairing metadata, digests, deadlines and counters. Typed text and image
-- bytes never reach the database, and neither does the image acknowledgement.
--
-- Every function takes the relay's clock as p_now, so the relay owns its timers and tests can drive
-- them with a simulated clock.

create schema if not exists phone_input;

-- The schema's USAGE privilege is the barrier: without it no other role can reach any object here.
-- Per-schema default privileges cannot take back global ones (such as EXECUTE for PUBLIC), so the
-- end of this migration revokes on every object it created, and later migrations must do the same.
revoke all on schema phone_input from public;

-- Project-wide switches. Operators disable public admission with phone_input.set_public_admission.
create table phone_input.settings
(
    id               boolean primary key default true check (id),
    public_admission boolean not null default true,
    updated_at       timestamptz not null default now()
);

insert into phone_input.settings default values;

-- One outbound BDS socket per add-on. The id is stable across resumes; the lease names the socket
-- that currently owns it.
create table phone_input.connection
(
    id              uuid primary key,
    ip              text not null check (char_length(ip) between 1 and 64),
    addon_id        text not null check (char_length(addon_id) between 1 and 64),
    addon_name      text not null check (char_length(addon_name) between 1 and 48),
    resume_digest   text not null check (char_length(resume_digest) = 64),
    lease           uuid,
    lease_seen_at   timestamptz,
    disconnected_at timestamptz,
    created_at      timestamptz not null,
    ended_at        timestamptz
);

create unique index connection_resume_digest_key on phone_input.connection (resume_digest);
create index connection_live_ip on phone_input.connection (ip) where ended_at is null;

create table phone_input.session
(
    id                    uuid primary key,
    connection_id         uuid not null references phone_input.connection (id) on delete cascade,
    ip                    text not null,
    addon_id              text not null,
    player_digest         text not null check (char_length(player_digest) = 64),
    kind                  text not null check (kind in ('keyboard', 'image')),
    addon_name            text not null,
    purpose               text check (char_length(purpose) <= 80),
    max_edge              integer check (max_edge between 1 and 2048),
    max_bytes             integer check (max_bytes between 1 and 2097152),
    terminal_controls     boolean not null default false,
    timing                jsonb not null,
    state                 text not null default 'open' check (state in ('open', 'claimed', 'approved', 'terminal')),
    paused                boolean not null default false,
    -- Digest of the pairing code. Kept after approval so that a second phone presenting a consumed
    -- code ends the session; cleared on termination.
    code_digest           text check (char_length(code_digest) = 64),
    code_expires_at       timestamptz not null,
    opened_at             timestamptz,
    proof                 text check (proof ~ '^[0-9]{4}$'),
    claim_expires_at      timestamptz,
    phone_resume_digest   text check (char_length(phone_resume_digest) = 64),
    phone_lease           uuid,
    phone_lease_seen_at   timestamptz,
    phone_disconnected_at timestamptz,
    approved_at           timestamptz,
    lifetime_deadline     timestamptz,
    grace_deadline        timestamptz,
    idle                  jsonb,
    idle_deadline         timestamptz,
    acked_seq             bigint not null default 0,
    rejections            integer not null default 0,
    version               bigint not null default 0,
    created_at            timestamptz not null,
    terminal_reason       text,
    terminated_at         timestamptz,
    check ((state = 'terminal') = (terminal_reason is not null)),
    check (state <> 'terminal' or (code_digest is null and phone_resume_digest is null and phone_lease is null and proof is null))
);

-- Codes are unique among every session that still holds one, which is every non-terminal session.
create unique index session_code_digest_key on phone_input.session (code_digest) where code_digest is not null;
create unique index session_phone_resume_digest_key on phone_input.session (phone_resume_digest) where phone_resume_digest is not null;
create index session_live_connection on phone_input.session (connection_id) where state <> 'terminal';
create index session_live_player on phone_input.session (addon_id, player_digest) where state <> 'terminal';
create index session_live on phone_input.session (state) where state <> 'terminal';
create index session_terminated_at on phone_input.session (terminated_at) where state = 'terminal';

-- Everything a worker needs about a session, without the code, player or resume digests.
create view phone_input.session_view as
select s.id, s.connection_id, s.ip, s.addon_id, s.kind, s.addon_name, s.purpose, s.max_edge, s.max_bytes,
       s.terminal_controls, s.timing, s.state, s.paused, s.proof, s.phone_lease, s.claim_expires_at, s.approved_at,
       s.lifetime_deadline, s.grace_deadline, s.idle, s.idle_deadline, s.acked_seq, s.rejections, s.version,
       s.created_at, s.terminal_reason, s.terminated_at
  from phone_input.session s;

-- Fixed-window byte quotas (BDS IP, and BDS IP plus add-on) and guess counters (phone IP and
-- project-wide). Workers reserve from these atomically.
create table phone_input.quota
(
    key          text not null,
    window_start timestamptz not null,
    amount       bigint not null check (amount >= 0),
    primary key (key, window_start)
);

create table phone_input.guess
(
    key          text not null,
    window_start timestamptz not null,
    amount       integer not null check (amount >= 0),
    primary key (key, window_start)
);

create function phone_input.ms(p_ms bigint)
returns interval
language sql
immutable
set search_path = ''
as $$ select make_interval(secs => p_ms / 1000.0) $$;

create function phone_input.timing_ms(p_timing jsonb, p_name text)
returns bigint
language sql
immutable
set search_path = ''
as $$ select (p_timing ->> p_name)::bigint $$;

-- When a socket counts as gone: its recorded disconnect, or its lease going stale without one.
create function phone_input.lost_at(p_disconnected_at timestamptz, p_lease uuid, p_seen_at timestamptz, p_ttl_ms integer)
returns timestamptz
language sql
immutable
set search_path = ''
as $$
    select coalesce(p_disconnected_at, case when p_lease is not null then p_seen_at + phone_input.ms(p_ttl_ms) end)
$$;

-- The single terminal transition. The first reason wins: a session that is already terminal is left
-- untouched. Termination revokes the code, the pending claim and proof, the approval, both socket
-- leases and the phone resume credential.
create function phone_input.end_session(p_session uuid, p_reason text, p_now timestamptz)
returns boolean
language plpgsql
set search_path = ''
as $$
begin
    update phone_input.session
       set state = 'terminal',
           terminal_reason = p_reason,
           terminated_at = p_now,
           paused = false,
           code_digest = null,
           proof = null,
           claim_expires_at = null,
           phone_resume_digest = null,
           phone_lease = null,
           grace_deadline = null,
           idle_deadline = null,
           version = version + 1
     where id = p_session
       and state <> 'terminal';
    return found;
end;
$$;

-- Requests termination on behalf of a party. A BDS request must name its own connection and a phone
-- request its current lease; a null owner means the relay itself.
create function phone_input.terminate
(
    p_session    uuid,
    p_reason     text,
    p_now        timestamptz,
    p_connection uuid default null,
    p_phone_lease uuid default null
)
returns table (terminated boolean, reason text, kind text, connection_id uuid, created_at timestamptz, approved_at timestamptz)
language plpgsql
set search_path = ''
as $$
declare
    v_row phone_input.session;
begin
    select * into v_row from phone_input.session s where s.id = p_session for update;
    if not found then
        return;
    end if;

    if (p_connection is not null and v_row.connection_id <> p_connection)
        or (p_phone_lease is not null and v_row.phone_lease is distinct from p_phone_lease and v_row.state <> 'terminal')
    then
        return;
    end if;

    if v_row.state = 'terminal' then
        return query select false, v_row.terminal_reason, v_row.kind, v_row.connection_id, v_row.created_at, v_row.approved_at;
        return;
    end if;

    perform phone_input.end_session(p_session, p_reason, p_now);
    return query select true, p_reason, v_row.kind, v_row.connection_id, v_row.created_at, v_row.approved_at;
end;
$$;

create function phone_input.admission_open()
returns boolean
language sql
stable
set search_path = ''
as $$ select coalesce((select public_admission from phone_input.settings where id), false) $$;

create function phone_input.connect
(
    p_id            uuid,
    p_ip            text,
    p_addon_id      text,
    p_addon_name    text,
    p_resume_digest text,
    p_lease         uuid,
    p_now           timestamptz,
    p_max_per_ip    integer,
    p_max_project   integer
)
returns text
language plpgsql
set search_path = ''
as $$
begin
    if not phone_input.admission_open() then
        return 'admission_closed';
    end if;

    perform pg_advisory_xact_lock(hashtextextended('phone_input:ip:' || p_ip, 0));
    if (select count(*) from phone_input.connection c where c.ip = p_ip and c.ended_at is null) >= p_max_per_ip then
        return 'connection_limit';
    end if;

    if (select count(*) from phone_input.connection c where c.ended_at is null) >= p_max_project then
        return 'capacity';
    end if;

    insert into phone_input.connection (id, ip, addon_id, addon_name, resume_digest, lease, lease_seen_at, created_at)
    values (p_id, p_ip, p_addon_id, p_addon_name, p_resume_digest, p_lease, p_now, p_now);
    return 'ok';
end;
$$;

-- Moves a BDS connection to a fresh socket lease. Fails once the connection has been lost for longer
-- than the resume window, or when the presented IP differs.
create function phone_input.resume_connection
(
    p_resume_digest text,
    p_ip            text,
    p_addon_id      text,
    p_lease         uuid,
    p_now           timestamptz,
    p_window_ms     integer,
    p_lease_ttl_ms  integer
)
returns table (id uuid, previous_lease uuid, addon_id text, addon_name text)
language plpgsql
set search_path = ''
as $$
declare
    v_row phone_input.connection;
begin
    select * into v_row from phone_input.connection c where c.resume_digest = p_resume_digest for update;
    -- Checked before the lease moves, so a resume for another address or add-on takes nothing.
    if not found or v_row.ended_at is not null or v_row.ip <> p_ip or v_row.addon_id <> p_addon_id then
        return;
    end if;

    if phone_input.lost_at(v_row.disconnected_at, v_row.lease, v_row.lease_seen_at, p_lease_ttl_ms) + phone_input.ms(p_window_ms) <= p_now then
        return;
    end if;

    if not phone_input.admission_open() then
        return;
    end if;

    update phone_input.connection c
       set lease = p_lease, lease_seen_at = p_now, disconnected_at = null
     where c.id = v_row.id;
    return query select v_row.id, v_row.lease, v_row.addon_id, v_row.addon_name;
end;
$$;

create function phone_input.disconnect_connection(p_id uuid, p_lease uuid, p_now timestamptz)
returns boolean
language plpgsql
set search_path = ''
as $$
begin
    update phone_input.connection c
       set lease = null, disconnected_at = p_now
     where c.id = p_id and c.lease = p_lease and c.ended_at is null;
    return found;
end;
$$;

-- Refreshes the leases a worker still holds, so the sweep can tell live sockets from lost ones.
create function phone_input.touch(p_connection_leases uuid[], p_phone_leases uuid[], p_now timestamptz)
returns void
language sql
set search_path = ''
as $$
    update phone_input.connection c set lease_seen_at = p_now
     where c.lease = any (p_connection_leases) and c.ended_at is null;
    update phone_input.session s set phone_lease_seen_at = p_now
     where s.phone_lease = any (p_phone_leases) and s.state <> 'terminal';
$$;

create function phone_input.open_session
(
    p_id                uuid,
    p_connection        uuid,
    p_lease             uuid,
    p_player_digest     text,
    p_kind              text,
    p_purpose           text,
    p_max_edge          integer,
    p_max_bytes         integer,
    p_terminal_controls boolean,
    p_timing            jsonb,
    p_code_digest       text,
    p_now               timestamptz,
    p_max_per_connection integer,
    p_max_project       integer
)
returns table (status text, superseded uuid[])
language plpgsql
set search_path = ''
as $$
declare
    v_connection phone_input.connection;
    v_superseded uuid[] := '{}';
    v_id uuid;
begin
    if not phone_input.admission_open() then
        return query select 'admission_closed'::text, v_superseded;
        return;
    end if;

    select * into v_connection from phone_input.connection c where c.id = p_connection for update;
    if not found or v_connection.ended_at is not null or v_connection.lease is distinct from p_lease then
        return query select 'lease_lost'::text, v_superseded;
        return;
    end if;

    -- A newer session for the same player and add-on replaces the older one.
    for v_id in
        select s.id from phone_input.session s
         where s.addon_id = v_connection.addon_id
           and s.player_digest = p_player_digest
           and s.state <> 'terminal'
         order by s.id
           for update
    loop
        if phone_input.end_session(v_id, 'superseded', p_now) then
            v_superseded := v_superseded || v_id;
        end if;
    end loop;

    if (select count(*) from phone_input.session s where s.connection_id = p_connection and s.state <> 'terminal') >= p_max_per_connection then
        return query select 'session_limit'::text, v_superseded;
        return;
    end if;

    if (select count(*) from phone_input.session s where s.state <> 'terminal') >= p_max_project then
        return query select 'capacity'::text, v_superseded;
        return;
    end if;

    begin
        insert into phone_input.session
        (
            id, connection_id, ip, addon_id, player_digest, kind, addon_name, purpose, max_edge, max_bytes,
            terminal_controls, timing, code_digest, code_expires_at, created_at
        )
        values
        (
            p_id, p_connection, v_connection.ip, v_connection.addon_id, p_player_digest, p_kind,
            v_connection.addon_name, p_purpose, p_max_edge, p_max_bytes, p_terminal_controls, p_timing,
            p_code_digest, p_now + phone_input.ms(phone_input.timing_ms(p_timing, 'codeLifetimeMs')), p_now
        );
    exception when unique_violation then
        return query select 'code_collision'::text, v_superseded;
        return;
    end;

    return query select 'ok'::text, v_superseded;
end;
$$;

-- Ends a session whose earliest deadline has passed. Returns the reason when it ended one.
create function phone_input.expire_due(p_session uuid, p_now timestamptz, p_window_ms integer, p_lease_ttl_ms integer)
returns text
language plpgsql
set search_path = ''
as $$
declare
    v_reason text;
begin
    select d.reason into v_reason
      from phone_input.session s
      join phone_input.connection c on c.id = s.connection_id
     cross join lateral
     (
        select x.reason
          from (values
            (case when s.opened_at is null then 'code_expired_never_opened' else 'code_expired_unclaimed' end,
             case when s.state = 'open' then s.code_expires_at end),
            ('proof_timeout', case when s.state = 'claimed' then s.claim_expires_at end),
            ('claim_abandoned', case when s.state = 'claimed'
                then phone_input.lost_at(s.phone_disconnected_at, s.phone_lease, s.phone_lease_seen_at, p_lease_ttl_ms) + phone_input.ms(p_window_ms) end),
            ('lifetime_reached', case when s.state = 'approved' then s.lifetime_deadline end),
            ('reconnect_grace_expired', case when s.state = 'approved' then s.grace_deadline end),
            (case when s.idle ->> 'mode' = 'closed' then 'page_closed' else 'idle_timeout' end,
             case when s.state = 'approved' then s.idle_deadline end),
            ('phone_connection_lost', case when s.state = 'approved'
                then phone_input.lost_at(s.phone_disconnected_at, s.phone_lease, s.phone_lease_seen_at, p_lease_ttl_ms) + phone_input.ms(p_window_ms) end),
            ('bds_connection_lost',
                coalesce(c.ended_at, phone_input.lost_at(c.disconnected_at, c.lease, c.lease_seen_at, p_lease_ttl_ms) + phone_input.ms(p_window_ms)))
          ) as x (reason, due)
         where x.due is not null and x.due <= p_now
         order by x.due, x.reason
         limit 1
     ) d
     where s.id = p_session and s.state <> 'terminal';

    if v_reason is null then
        return null;
    end if;

    if phone_input.end_session(p_session, v_reason, p_now) then
        return v_reason;
    end if;

    return null;
end;
$$;

-- Applies every due deadline, for the sessions of all workers, including sessions whose sockets are
-- gone. Workers call it on a short interval; concurrent sweeps skip rows another sweep holds.
create function phone_input.sweep(p_now timestamptz, p_window_ms integer, p_lease_ttl_ms integer, p_limit integer)
returns table (session_id uuid, reason text, kind text, connection_id uuid, created_at timestamptz, approved_at timestamptz)
language plpgsql
set search_path = ''
as $$
declare
    v_row record;
    v_reason text;
begin
    for v_row in
        select s.id, s.kind, s.connection_id, s.created_at, s.approved_at
          from phone_input.session s
          join phone_input.connection c on c.id = s.connection_id
         where s.state <> 'terminal'
           and least
               (
                   case when s.state = 'open' then s.code_expires_at end,
                   case when s.state = 'claimed' then s.claim_expires_at end,
                   case when s.state = 'claimed' or s.state = 'approved'
                       then phone_input.lost_at(s.phone_disconnected_at, s.phone_lease, s.phone_lease_seen_at, p_lease_ttl_ms) + phone_input.ms(p_window_ms) end,
                   case when s.state = 'approved' then least(s.lifetime_deadline, s.grace_deadline, s.idle_deadline) end,
                   coalesce(c.ended_at, phone_input.lost_at(c.disconnected_at, c.lease, c.lease_seen_at, p_lease_ttl_ms) + phone_input.ms(p_window_ms))
               ) <= p_now
         order by s.created_at
         limit p_limit
           for update of s skip locked
    loop
        v_reason := phone_input.expire_due(v_row.id, p_now, p_window_ms, p_lease_ttl_ms);
        if v_reason is not null then
            return query select v_row.id, v_reason, v_row.kind, v_row.connection_id, v_row.created_at, v_row.approved_at;
        end if;
    end loop;

    -- A lost connection with no remaining sessions simply ends; its resume credential stops working.
    update phone_input.connection c
       set ended_at = p_now, lease = null
     where c.ended_at is null
       and phone_input.lost_at(c.disconnected_at, c.lease, c.lease_seen_at, p_lease_ttl_ms) + phone_input.ms(p_window_ms) <= p_now
       and not exists (select 1 from phone_input.session s where s.connection_id = c.id and s.state <> 'terminal');
end;
$$;

-- Lookup without claim. Records that the page opened but never extends any deadline.
create function phone_input.lookup(p_code_digest text, p_now timestamptz, p_window_ms integer, p_lease_ttl_ms integer)
returns table
(
    session_id uuid, state text, kind text, addon_name text, purpose text, max_edge integer, max_bytes integer,
    code_expires_at timestamptz, expired_reason text, connection_id uuid, created_at timestamptz
)
language plpgsql
set search_path = ''
as $$
declare
    v_row phone_input.session;
    v_reason text;
begin
    select * into v_row from phone_input.session s where s.code_digest = p_code_digest for update;
    if not found then
        return;
    end if;

    v_reason := phone_input.expire_due(v_row.id, p_now, p_window_ms, p_lease_ttl_ms);
    if v_reason is not null then
        return query select v_row.id, 'terminal'::text, v_row.kind, null::text, null::text, null::integer, null::integer,
                            null::timestamptz, v_reason, v_row.connection_id, v_row.created_at;
        return;
    end if;

    update phone_input.session s set opened_at = coalesce(s.opened_at, p_now) where s.id = v_row.id;
    return query select v_row.id, v_row.state, v_row.kind, v_row.addon_name, v_row.purpose, v_row.max_edge, v_row.max_bytes,
                        v_row.code_expires_at, null::text, v_row.connection_id, v_row.created_at;
end;
$$;

-- Claims an unclaimed code for one phone. A claim on a code that is already claimed or consumed ends
-- the session, because the code has leaked to a second phone.
create function phone_input.claim
(
    p_code_digest   text,
    p_acknowledged  boolean,
    p_resume_digest text,
    p_lease         uuid,
    p_proof         text,
    p_now           timestamptz,
    p_window_ms     integer,
    p_lease_ttl_ms  integer
)
returns table
(
    status text, session_id uuid, connection_id uuid, kind text, reason text, addon_name text, purpose text,
    max_edge integer, max_bytes integer, terminal_controls boolean, claim_expires_at timestamptz, created_at timestamptz
)
language plpgsql
set search_path = ''
as $$
declare
    v_row phone_input.session;
    v_reason text;
    v_expires timestamptz;
begin
    if not phone_input.admission_open() then
        return query select 'admission_closed'::text, null::uuid, null::uuid, null::text, null::text, null::text, null::text,
                            null::integer, null::integer, null::boolean, null::timestamptz, null::timestamptz;
        return;
    end if;

    select * into v_row from phone_input.session s where s.code_digest = p_code_digest for update;
    if not found then
        return query select 'not_found'::text, null::uuid, null::uuid, null::text, null::text, null::text, null::text,
                            null::integer, null::integer, null::boolean, null::timestamptz, null::timestamptz;
        return;
    end if;

    v_reason := phone_input.expire_due(v_row.id, p_now, p_window_ms, p_lease_ttl_ms);
    if v_reason is not null then
        return query select 'terminated'::text, v_row.id, v_row.connection_id, v_row.kind, v_reason, null::text, null::text,
                            null::integer, null::integer, null::boolean, null::timestamptz, v_row.created_at;
        return;
    end if;

    if v_row.state <> 'open' then
        perform phone_input.end_session(v_row.id, 'second_phone_claim', p_now);
        return query select 'terminated'::text, v_row.id, v_row.connection_id, v_row.kind, 'second_phone_claim'::text, null::text,
                            null::text, null::integer, null::integer, null::boolean, null::timestamptz, v_row.created_at;
        return;
    end if;

    if v_row.kind = 'image' and p_acknowledged is not true then
        return query select 'acknowledgement_required'::text, null::uuid, null::uuid, v_row.kind, null::text, null::text, null::text,
                            null::integer, null::integer, null::boolean, null::timestamptz, null::timestamptz;
        return;
    end if;

    v_expires := p_now + phone_input.ms(phone_input.timing_ms(v_row.timing, 'approvalWindowMs'));
    update phone_input.session s
       set state = 'claimed',
           opened_at = coalesce(s.opened_at, p_now),
           phone_resume_digest = p_resume_digest,
           phone_lease = p_lease,
           phone_lease_seen_at = p_now,
           phone_disconnected_at = null,
           proof = p_proof,
           claim_expires_at = v_expires,
           version = s.version + 1
     where s.id = v_row.id;

    return query select 'ok'::text, v_row.id, v_row.connection_id, v_row.kind, null::text, v_row.addon_name, v_row.purpose,
                        v_row.max_edge, v_row.max_bytes, v_row.terminal_controls, v_expires, v_row.created_at;
end;
$$;

-- Approval binds the claimed phone. The code stays recorded (consumed) so that a leaked copy ends the
-- session instead of pairing a second phone.
create function phone_input.approve
(
    p_session       uuid,
    p_connection    uuid,
    p_idle          jsonb,
    p_idle_deadline timestamptz,
    p_now           timestamptz,
    p_window_ms     integer,
    p_lease_ttl_ms  integer
)
returns table (status text, reason text, lifetime_deadline timestamptz, version bigint)
language plpgsql
set search_path = ''
as $$
declare
    v_row phone_input.session;
    v_reason text;
    v_deadline timestamptz;
begin
    select * into v_row from phone_input.session s where s.id = p_session and s.connection_id = p_connection for update;
    if not found then
        return query select 'not_found'::text, null::text, null::timestamptz, null::bigint;
        return;
    end if;

    v_reason := phone_input.expire_due(p_session, p_now, p_window_ms, p_lease_ttl_ms);
    if v_reason is not null then
        return query select 'terminated'::text, v_reason, null::timestamptz, null::bigint;
        return;
    end if;

    -- An already terminal session was ended by an earlier transition, which reported it.
    if v_row.state = 'terminal' then
        return query select 'not_found'::text, null::text, null::timestamptz, null::bigint;
        return;
    end if;

    if v_row.state <> 'claimed' then
        return query select 'not_claimed'::text, null::text, null::timestamptz, null::bigint;
        return;
    end if;

    v_deadline := p_now + phone_input.ms(phone_input.timing_ms(v_row.timing, 'lifetimeMs'));
    update phone_input.session s
       set state = 'approved',
           proof = null,
           claim_expires_at = null,
           approved_at = p_now,
           lifetime_deadline = v_deadline,
           idle = p_idle,
           idle_deadline = p_idle_deadline,
           version = s.version + 1
     where s.id = p_session;

    return query select 'ok'::text, null::text, v_deadline, v_row.version + 1;
end;
$$;

-- Optimistic update of the idle budget (and acknowledged sequence). Returns the new version, or null
-- when the caller's version is stale or the session has ended.
create function phone_input.update_idle
(
    p_session       uuid,
    p_version       bigint,
    p_idle          jsonb,
    p_idle_deadline timestamptz,
    p_acked_seq     bigint
)
returns bigint
language plpgsql
set search_path = ''
as $$
declare
    v_version bigint;
begin
    update phone_input.session s
       set idle = p_idle,
           idle_deadline = case when s.paused then null else p_idle_deadline end,
           acked_seq = greatest(s.acked_seq, coalesce(p_acked_seq, s.acked_seq)),
           version = s.version + 1
     where s.id = p_session and s.version = p_version and s.state = 'approved'
    returning s.version into v_version;
    return v_version;
end;
$$;

-- The player left BDS. Before approval this ends the session; after approval it starts the reconnect
-- grace (or ends at once with a zero grace) and freezes the idle budget.
create function phone_input.player_left
(
    p_session    uuid,
    p_connection uuid,
    p_version    bigint,
    p_idle       jsonb,
    p_now        timestamptz
)
returns table (status text, reason text, grace_deadline timestamptz, version bigint)
language plpgsql
set search_path = ''
as $$
declare
    v_row phone_input.session;
    v_grace bigint;
begin
    select * into v_row from phone_input.session s where s.id = p_session and s.connection_id = p_connection for update;
    if not found or v_row.state = 'terminal' then
        return query select 'not_found'::text, v_row.terminal_reason, null::timestamptz, null::bigint;
        return;
    end if;

    if v_row.state <> 'approved' then
        perform phone_input.end_session(p_session, 'player_left_before_approval', p_now);
        return query select 'terminated'::text, 'player_left_before_approval'::text, null::timestamptz, null::bigint;
        return;
    end if;

    v_grace := phone_input.timing_ms(v_row.timing, 'disconnectGraceMs');
    if v_grace <= 0 then
        perform phone_input.end_session(p_session, 'reconnect_grace_expired', p_now);
        return query select 'terminated'::text, 'reconnect_grace_expired'::text, null::timestamptz, null::bigint;
        return;
    end if;

    if v_row.paused then
        return query select 'ok'::text, null::text, v_row.grace_deadline, v_row.version;
        return;
    end if;

    if v_row.version <> p_version then
        return query select 'conflict'::text, null::text, null::timestamptz, v_row.version;
        return;
    end if;

    update phone_input.session s
       set paused = true,
           grace_deadline = p_now + phone_input.ms(v_grace),
           idle = p_idle,
           idle_deadline = null,
           version = s.version + 1
     where s.id = p_session;

    return query select 'ok'::text, null::text, p_now + phone_input.ms(v_grace), v_row.version + 1;
end;
$$;

create function phone_input.player_rejoined
(
    p_session       uuid,
    p_connection    uuid,
    p_version       bigint,
    p_idle          jsonb,
    p_idle_deadline timestamptz,
    p_now           timestamptz,
    p_window_ms     integer,
    p_lease_ttl_ms  integer
)
returns table (status text, reason text, version bigint)
language plpgsql
set search_path = ''
as $$
declare
    v_row phone_input.session;
    v_reason text;
begin
    select * into v_row from phone_input.session s where s.id = p_session and s.connection_id = p_connection for update;
    if not found or v_row.state = 'terminal' then
        return query select 'not_found'::text, v_row.terminal_reason, null::bigint;
        return;
    end if;

    v_reason := phone_input.expire_due(p_session, p_now, p_window_ms, p_lease_ttl_ms);
    if v_reason is not null then
        return query select 'terminated'::text, v_reason, null::bigint;
        return;
    end if;

    if not v_row.paused then
        return query select 'ok'::text, null::text, v_row.version;
        return;
    end if;

    if v_row.version <> p_version then
        return query select 'conflict'::text, null::text, v_row.version;
        return;
    end if;

    update phone_input.session s
       set paused = false, grace_deadline = null, idle = p_idle, idle_deadline = p_idle_deadline, version = s.version + 1
     where s.id = p_session;
    return query select 'ok'::text, null::text, v_row.version + 1;
end;
$$;

-- Moves a phone to a fresh socket lease. Fails for ended sessions and once the phone has been gone for
-- longer than the resume window, in which case the session ends.
create function phone_input.resume_phone
(
    p_resume_digest text,
    p_lease         uuid,
    p_now           timestamptz,
    p_window_ms     integer,
    p_lease_ttl_ms  integer
)
returns table
(
    session_id uuid, connection_id uuid, previous_lease uuid, state text, kind text, paused boolean, proof text,
    acked_seq bigint, version bigint, addon_name text, purpose text, max_edge integer, max_bytes integer,
    terminal_controls boolean, reason text, created_at timestamptz, approved_at timestamptz
)
language plpgsql
set search_path = ''
as $$
declare
    v_row phone_input.session;
    v_reason text;
begin
    select * into v_row from phone_input.session s where s.phone_resume_digest = p_resume_digest for update;
    if not found then
        return;
    end if;

    v_reason := phone_input.expire_due(v_row.id, p_now, p_window_ms, p_lease_ttl_ms);
    if v_reason is not null then
        return query select v_row.id, v_row.connection_id, null::uuid, 'terminal'::text, v_row.kind, false, null::text,
                            v_row.acked_seq, v_row.version, null::text, null::text, null::integer, null::integer, null::boolean,
                            v_reason, v_row.created_at, v_row.approved_at;
        return;
    end if;

    update phone_input.session s
       set phone_lease = p_lease, phone_lease_seen_at = p_now, phone_disconnected_at = null, version = s.version + 1
     where s.id = v_row.id;

    return query select v_row.id, v_row.connection_id, v_row.phone_lease, v_row.state, v_row.kind, v_row.paused, v_row.proof,
                        v_row.acked_seq, v_row.version + 1, v_row.addon_name, v_row.purpose, v_row.max_edge, v_row.max_bytes,
                        v_row.terminal_controls, null::text, v_row.created_at, v_row.approved_at;
end;
$$;

-- The phone socket went away. A closed page abandons a pending claim at once; otherwise the phone has
-- the resume window to come back.
create function phone_input.phone_disconnected(p_session uuid, p_lease uuid, p_closed boolean, p_now timestamptz)
returns table (status text, reason text, state text, version bigint)
language plpgsql
set search_path = ''
as $$
declare
    v_row phone_input.session;
begin
    select * into v_row from phone_input.session s where s.id = p_session for update;
    if not found or v_row.state = 'terminal' or v_row.phone_lease is distinct from p_lease then
        return query select 'stale'::text, null::text, v_row.state, v_row.version;
        return;
    end if;

    if p_closed and v_row.state = 'claimed' then
        perform phone_input.end_session(p_session, 'claim_abandoned', p_now);
        return query select 'terminated'::text, 'claim_abandoned'::text, 'terminal'::text, v_row.version + 1;
        return;
    end if;

    update phone_input.session s
       set phone_lease = null, phone_disconnected_at = p_now, version = s.version + 1
     where s.id = p_session;
    return query select 'ok'::text, null::text, v_row.state, v_row.version + 1;
end;
$$;

-- Counts a BDS rejection of an upload; the limit-th rejection ends the session.
create function phone_input.record_rejection(p_session uuid, p_connection uuid, p_limit integer, p_now timestamptz)
returns table (rejections integer, terminated boolean)
language plpgsql
set search_path = ''
as $$
declare
    v_count integer;
begin
    update phone_input.session s
       set rejections = s.rejections + 1, version = s.version + 1
     where s.id = p_session and s.connection_id = p_connection and s.state = 'approved'
    returning s.rejections into v_count;

    if v_count is null then
        return;
    end if;

    if v_count >= p_limit then
        return query select v_count, phone_input.end_session(p_session, 'upload_rejections', p_now);
        return;
    end if;

    return query select v_count, false;
end;
$$;

-- The content-policy decline and the pre-claim End session control. Only an unclaimed code qualifies.
create function phone_input.decline(p_code_digest text, p_reason text, p_now timestamptz, p_window_ms integer, p_lease_ttl_ms integer)
returns table (status text, session_id uuid, kind text, connection_id uuid, created_at timestamptz)
language plpgsql
set search_path = ''
as $$
declare
    v_row phone_input.session;
    v_reason text;
begin
    if p_reason not in ('acknowledgement_declined', 'phone_ended') then
        return query select 'invalid'::text, null::uuid, null::text, null::uuid, null::timestamptz;
        return;
    end if;

    select * into v_row from phone_input.session s where s.code_digest = p_code_digest for update;
    if not found then
        return query select 'not_found'::text, null::uuid, null::text, null::uuid, null::timestamptz;
        return;
    end if;

    v_reason := phone_input.expire_due(v_row.id, p_now, p_window_ms, p_lease_ttl_ms);
    if v_reason is not null then
        return query select 'not_found'::text, v_row.id, v_row.kind, v_row.connection_id, v_row.created_at;
        return;
    end if;

    if v_row.state <> 'open' then
        return query select 'claimed'::text, null::uuid, null::text, null::uuid, null::timestamptz;
        return;
    end if;

    perform phone_input.end_session(v_row.id, p_reason, p_now);
    return query select 'ok'::text, v_row.id, v_row.kind, v_row.connection_id, v_row.created_at;
end;
$$;

-- What a worker needs to revalidate the sessions it serves. Excludes digests.
create function phone_input.session_states(p_ids uuid[])
returns setof phone_input.session_view
language sql
stable
set search_path = ''
as $$
    select * from phone_input.session_view v where v.id = any (p_ids)
$$;

-- The sessions a resumed BDS connection still owns.
create function phone_input.live_sessions(p_connection uuid)
returns setof phone_input.session_view
language sql
stable
set search_path = ''
as $$
    select * from phone_input.session_view v where v.connection_id = p_connection and v.state <> 'terminal'
$$;

-- The page's unload beacon, authenticated by the phone resume credential. A pending claim is
-- abandoned at once. After approval the phone lease ends (so its socket closes) and the relay cuts the
-- idle budget to the closed-page budget; the credential still allows a reload to resume.
create function phone_input.page_closed(p_resume_digest text, p_now timestamptz)
returns table (status text, session_id uuid, state text)
language plpgsql
set search_path = ''
as $$
declare
    v_row phone_input.session;
begin
    select * into v_row from phone_input.session s where s.phone_resume_digest = p_resume_digest for update;
    if not found then
        return query select 'not_found'::text, null::uuid, null::text;
        return;
    end if;

    if v_row.state = 'claimed' then
        perform phone_input.end_session(v_row.id, 'claim_abandoned', p_now);
        return query select 'terminated'::text, v_row.id, 'terminal'::text;
        return;
    end if;

    update phone_input.session s
       set phone_lease = null, phone_disconnected_at = coalesce(s.phone_disconnected_at, p_now), version = s.version + 1
     where s.id = v_row.id;
    return query select 'ok'::text, v_row.id, v_row.state;
end;
$$;

create function phone_input.connection_states(p_ids uuid[])
returns table (id uuid, lease uuid, ended_at timestamptz)
language sql
stable
set search_path = ''
as $$
    select c.id, c.lease, c.ended_at from phone_input.connection c where c.id = any (p_ids)
$$;

-- Atomically adds p_amount to every key's window, or to none of them when any key would exceed its
-- limit. Keys are locked in a fixed order so concurrent workers cannot deadlock.
create function phone_input.consume_quota(p_keys text[], p_limits bigint[], p_amount bigint, p_window timestamptz)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
    v_index integer;
    v_amount bigint;
begin
    if p_amount < 0 or cardinality(p_keys) <> cardinality(p_limits) then
        return false;
    end if;

    begin
        for v_index in select i from unnest(p_keys) with ordinality as k (key, i) order by k.key loop
            insert into phone_input.quota as q (key, window_start, amount)
            values (p_keys[v_index], p_window, p_amount)
            on conflict (key, window_start) do update
               set amount = q.amount + excluded.amount
             where q.amount + excluded.amount <= p_limits[v_index]
            returning q.amount into v_amount;

            if v_amount is null or v_amount > p_limits[v_index] then
                raise exception using errcode = 'PIQ01';
            end if;
            v_amount := null;
        end loop;
    exception when sqlstate 'PIQ01' then
        return false;
    end;

    return true;
end;
$$;

create function phone_input.consume_guess(p_keys text[], p_limits integer[], p_window timestamptz)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
    v_index integer;
    v_amount integer;
begin
    if cardinality(p_keys) <> cardinality(p_limits) then
        return false;
    end if;

    begin
        for v_index in select i from unnest(p_keys) with ordinality as k (key, i) order by k.key loop
            insert into phone_input.guess as g (key, window_start, amount)
            values (p_keys[v_index], p_window, 1)
            on conflict (key, window_start) do update
               set amount = g.amount + 1
             where g.amount + 1 <= p_limits[v_index]
            returning g.amount into v_amount;

            if v_amount is null or v_amount > p_limits[v_index] then
                raise exception using errcode = 'PIG01';
            end if;
            v_amount := null;
        end loop;
    exception when sqlstate 'PIG01' then
        return false;
    end;

    return true;
end;
$$;

-- Deletes expired counters, ended connections and old terminal sessions. Terminal rows keep only the
-- reason, kind and timing, which the pilot uses to tune the defaults.
create function phone_input.cleanup(p_now timestamptz, p_window_ms integer, p_retention_ms bigint)
returns void
language sql
set search_path = ''
as $$
    delete from phone_input.quota q where q.window_start < p_now - 2 * phone_input.ms(p_window_ms);
    delete from phone_input.guess g where g.window_start < p_now - 2 * phone_input.ms(p_window_ms);
    delete from phone_input.session s where s.state = 'terminal' and s.terminated_at < p_now - phone_input.ms(p_retention_ms);
    delete from phone_input.connection c
     where c.ended_at < p_now - phone_input.ms(p_retention_ms)
       and not exists (select 1 from phone_input.session s where s.connection_id = c.id);
$$;

-- Operator controls, for the SQL editor or the CLI. Workers notice within their revalidation interval,
-- send the final status and close both sockets.
create function phone_input.operator_revoke(p_session uuid, p_now timestamptz default now())
returns boolean
language sql
set search_path = ''
as $$ select phone_input.end_session(p_session, 'operator_revoked', p_now) $$;

create function phone_input.set_public_admission(p_enabled boolean, p_now timestamptz default now())
returns integer
language plpgsql
set search_path = ''
as $$
declare
    v_count integer := 0;
    v_id uuid;
begin
    update phone_input.settings set public_admission = p_enabled, updated_at = p_now where id;
    if p_enabled then
        return 0;
    end if;

    for v_id in select s.id from phone_input.session s where s.state <> 'terminal' order by s.id for update loop
        if phone_input.end_session(v_id, 'admission_disabled', p_now) then
            v_count := v_count + 1;
        end if;
    end loop;

    update phone_input.connection c set ended_at = p_now, lease = null where c.ended_at is null;
    return v_count;
end;
$$;

-- Belt and braces: nothing in this schema is reachable by any role but its owner.
revoke all on all tables in schema phone_input from public;
revoke all on all sequences in schema phone_input from public;
revoke execute on all functions in schema phone_input from public;

do $$
declare
    v_role text;
begin
    foreach v_role in array array['anon', 'authenticated', 'service_role', 'authenticator'] loop
        if exists (select 1 from pg_roles where rolname = v_role) then
            execute format('revoke all on schema phone_input from %I', v_role);
            execute format('revoke all on all tables in schema phone_input from %I', v_role);
            execute format('revoke all on all sequences in schema phone_input from %I', v_role);
            execute format('revoke execute on all functions in schema phone_input from %I', v_role);
        end if;
    end loop;
end;
$$;
