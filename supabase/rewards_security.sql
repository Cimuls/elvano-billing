-- ELVANO REWARDS: secure point-awarding foundation
-- Run in Supabase SQL Editor after the existing ELVANO REWARDS tables exist.
-- Do not put the Supabase service_role key in browser code.

create table if not exists public.elvano_admins (
    user_id uuid primary key references auth.users(id) on delete cascade,
    created_at timestamptz not null default now()
);

create table if not exists public.reward_point_events (
    id uuid primary key default gen_random_uuid(),
    member_user_id uuid not null references auth.users(id) on delete cascade,
    source_key text not null unique,
    unit_type text not null check (unit_type in ('PS3', 'PS4', 'STEAM_DECK')),
    duration_minutes numeric(10,2) not null check (duration_minutes > 0),
    points numeric(10,2) not null check (points > 0),
    created_by uuid not null references auth.users(id),
    created_at timestamptz not null default now()
);

-- Preserve fractional points (for example, a 30-minute session earns 1.00 or 1.50 points).
alter table public.members
    alter column total_points type numeric(10,2) using coalesce(total_points, 0)::numeric(10,2),
    alter column available_points type numeric(10,2) using coalesce(available_points, 0)::numeric(10,2);

alter table public.elvano_admins enable row level security;
alter table public.reward_point_events enable row level security;

drop policy if exists "Admins can read own admin record" on public.elvano_admins;
create policy "Admins can read own admin record"
on public.elvano_admins for select
to authenticated
using (user_id = (select auth.uid()));

drop policy if exists "Members can read own point events" on public.reward_point_events;
create policy "Members can read own point events"
on public.reward_point_events for select
to authenticated
using (member_user_id = (select auth.uid()));

grant select on public.elvano_admins to authenticated;
grant select on public.reward_point_events to authenticated;

create or replace function public.elvano_is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1
        from public.elvano_admins a
        where a.user_id = (select auth.uid())
    );
$$;

revoke all on function public.elvano_is_admin() from public;
grant execute on function public.elvano_is_admin() to authenticated;

create or replace function public.award_elvano_points(
    p_member_user_id uuid,
    p_source_key text,
    p_unit_type text,
    p_duration_minutes numeric
)
returns table(points_awarded numeric, new_available_points numeric, new_level text)
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_rate numeric;
    v_points numeric(10,2);
    v_inserted_id uuid;
    v_available numeric(10,2);
    v_total numeric(10,2);
    v_level text;
begin
    if auth.uid() is null or not public.elvano_is_admin() then
        raise exception 'Akses ditolak: hanya admin Elvano yang dapat memberikan poin.';
    end if;

    if p_source_key is null or length(trim(p_source_key)) < 8 then
        raise exception 'source_key wajib unik dan minimal 8 karakter.';
    end if;

    if p_duration_minutes is null or p_duration_minutes <= 0 then
        raise exception 'Durasi harus lebih dari 0 menit.';
    end if;

    v_rate := case upper(p_unit_type)
        when 'PS3' then 2
        when 'PS4' then 3
        when 'STEAM_DECK' then 3
        else null
    end;

    if v_rate is null then
        raise exception 'Jenis unit tidak valid.';
    end if;

    v_points := round((p_duration_minutes / 60.0) * v_rate, 2);

    insert into public.reward_point_events
        (member_user_id, source_key, unit_type, duration_minutes, points, created_by)
    values
        (p_member_user_id, trim(p_source_key), upper(p_unit_type), p_duration_minutes, v_points, auth.uid())
    on conflict (source_key) do nothing
    returning id into v_inserted_id;

    if v_inserted_id is null then
        raise exception 'Transaksi ini sudah pernah diberi poin.';
    end if;

    update public.members
    set total_points = coalesce(total_points, 0) + v_points,
        available_points = coalesce(available_points, 0) + v_points,
        level = case
            when coalesce(total_points, 0) + v_points >= 600 then 'Legend'
            when coalesce(total_points, 0) + v_points >= 300 then 'Elite'
            when coalesce(total_points, 0) + v_points >= 100 then 'Pro'
            else 'Rookie'
        end
    where user_id = p_member_user_id
    returning available_points, total_points, level
    into v_available, v_total, v_level;

    if not found then
        raise exception 'Member tidak ditemukan.';
    end if;

    return query select v_points, v_available, v_level;
end;
$$;

revoke all on function public.award_elvano_points(uuid, text, text, numeric) from public;
grant execute on function public.award_elvano_points(uuid, text, text, numeric) to authenticated;

-- Admin bootstrap:
-- 1) Register/login the owner account through Supabase Auth.
-- 2) In SQL Editor, replace the UUID below with that account's auth.users.id:
-- insert into public.elvano_admins(user_id) values ('YOUR-AUTH-USER-UUID');


-- Admin-only QR lookup: the raw QR token is never exposed through table-wide reads.
create or replace function public.lookup_elvano_member_by_qr(p_qr_token text)
returns table(member_user_id uuid, member_id text, full_name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    if auth.uid() is null or not public.elvano_is_admin() then
        raise exception 'Akses ditolak: hanya admin Elvano yang dapat mencari member.';
    end if;
    if p_qr_token is null or length(trim(p_qr_token)) < 8 then
        raise exception 'QR member tidak valid.';
    end if;
    return query
    select m.user_id, m.member_id, m.full_name
    from public.members m
    where m.qr_token = trim(p_qr_token)
    limit 1;
end;
$$;

revoke all on function public.lookup_elvano_member_by_qr(text) from public;
grant execute on function public.lookup_elvano_member_by_qr(text) to authenticated;

drop policy if exists "Admins can read point events" on public.reward_point_events;
create policy "Admins can read point events"
on public.reward_point_events for select
to authenticated
using (public.elvano_is_admin());
