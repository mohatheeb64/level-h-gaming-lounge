-- Level H v1.5 timed sessions. Run on existing v1.1+ database, not the original v1.0 schema.
-- Pause new bookings and finish existing active sessions using the OLD dashboard before running.
-- Cancel any old reservations whose start time has passed. Future reservations remain unchanged.
begin;
create extension if not exists pg_cron with schema pg_catalog;
select public.lock_arena();
do $$ begin
  if exists(select 1 from public.bookings where status='active') or exists(select 1 from public.gaming_sessions where ended_at is null) then
    raise exception 'FINISH_EXISTING_ACTIVE_SESSIONS_BEFORE_UPGRADE';
  end if;
  if exists(select 1 from public.bookings where status='reserved' and start_at<=clock_timestamp()) then
    raise exception 'CANCEL_OLD_DUE_RESERVATIONS_BEFORE_UPGRADE';
  end if;
end $$;
-- Historical completed open-ended walk-ins are retained; new live bookings must have an end.
alter table public.bookings add constraint timed_live_booking_end check(status not in ('reserved','active') or end_at is not null);
create index if not exists bookings_timed_due_idx on public.bookings(start_at) where status='reserved' and source='online';
create index if not exists bookings_timed_end_idx on public.bookings(end_at) where status='active';
-- Every transition is serialized with reservations and uses stored timestamps, not job execution time.
create or replace function public.sync_timed_sessions() returns integer
language plpgsql set search_path=public,pg_temp as $$
declare t timestamptz; r record; b public.bookings%rowtype; sid uuid; due numeric; changed integer:=0;
begin
  perform public.lock_arena();
  t:=clock_timestamp();
  -- Finish old sessions FIRST, so adjacent reservations can start on the same console.
  for r in select s.id, s.booking_id, s.started_at, b.end_at, b.hourly_rate
    from public.gaming_sessions s join public.bookings b on b.id=s.booking_id
    where s.ended_at is null and b.status='active' and b.end_at<=t
    order by b.end_at, s.id
  loop
    due:=round(r.hourly_rate*extract(epoch from (r.end_at-r.started_at))/3600,2);
    update public.gaming_sessions set ended_at=r.end_at,total_due=due where id=r.id;
    update public.bookings set status='completed' where id=r.booking_id;
    insert into public.payments(session_id,amount,status) values(r.id,due,'unpaid');
    changed:=changed+1;
  end loop;
  -- After downtime, process missed online slots chronologically, including fully elapsed ones.
  for b in select * from public.bookings where source='online' and status='reserved' and start_at<=t order by start_at,id
  loop
    if exists(select 1 from public.gaming_sessions where console_id=b.console_id and ended_at is null) then
      raise exception 'TIMED_SESSION_CONFLICT';
    end if;
    if b.end_at<=t then
      due:=round(b.hourly_rate*extract(epoch from (b.end_at-b.start_at))/3600,2);
      insert into public.gaming_sessions(booking_id,console_id,started_at,ended_at,total_due)
        values(b.id,b.console_id,b.start_at,b.end_at,due) returning id into sid;
      update public.bookings set status='completed' where id=b.id;
      insert into public.payments(session_id,amount,status) values(sid,due,'unpaid');
    else
      update public.bookings set status='active' where id=b.id;
      insert into public.gaming_sessions(booking_id,console_id,started_at) values(b.id,b.console_id,b.start_at);
    end if;
    changed:=changed+1;
  end loop;
  return changed;
end $$;
-- New fixed-duration walk-in starts now; staff cannot backdate it.
drop function if exists public.start_walkin(integer,integer,text,timestamp);
create or replace function public.start_walkin(p_console integer,p_joysticks integer,p_name text,p_duration integer) returns uuid
language plpgsql set search_path=public,pg_temp as $$
declare s timestamptz; e timestamptz; b uuid; sid uuid; cfg public.cafe_settings%rowtype; ls timestamp; le timestamp;
begin
  perform public.lock_arena();
  perform public.sync_timed_sessions();
  if p_console is null or p_console not in(1,2) or p_joysticks is null or p_joysticks not in(1,2,3,4)
     or p_duration is null or p_duration not between 15 and 480 or length(coalesce(p_name,''))>100 then raise exception 'INVALID_WALKIN'; end if;
  s:=clock_timestamp(); e:=s+make_interval(mins=>p_duration);
  select * into strict cfg from public.cafe_settings where id=1;
  -- Walk-ins may operate when online booking is paused; otherwise enforce configured hours.
  if cfg.open_time is not null then
    ls:=s at time zone cfg.timezone; le:=e at time zone cfg.timezone;
    if ls::time<cfg.open_time or le::date<>ls::date or le::time>cfg.close_time then raise exception 'OUTSIDE_HOURS'; end if;
  end if;
  if not exists(select 1 from public.free_consoles(s,e) c where c=p_console) then raise exception 'TIME_UNAVAILABLE'; end if;
  insert into public.bookings(console_id,source,customer_name,start_at,end_at,joysticks,status)
    values(p_console,'walk_in',nullif(trim(p_name),''),s,e,p_joysticks,'active') returning id into b;
  insert into public.gaming_sessions(booking_id,console_id,started_at) values(b,p_console,s) returning id into sid;
  return sid;
exception when exclusion_violation or unique_violation then raise exception 'TIME_UNAVAILABLE';
end $$;
create or replace function public.start_booking(p_id uuid) returns uuid language plpgsql set search_path=public,pg_temp as $$
declare sid uuid;
begin
  perform public.lock_arena(); perform public.sync_timed_sessions();
  select id into sid from public.gaming_sessions where booking_id=p_id;
  if not found then raise exception 'AUTOMATIC_START_ONLY'; end if;
  return sid;
end $$;
create or replace function public.end_session(p_id uuid) returns numeric language plpgsql set search_path=public,pg_temp as $$
declare due numeric;
begin
  perform public.lock_arena(); perform public.sync_timed_sessions();
  select total_due into due from public.gaming_sessions where id=p_id and ended_at is not null;
  if not found then raise exception 'AUTOMATIC_END_ONLY'; end if;
  return due;
end $$;
create or replace function public.reserve_booking(p_date date,p_time time,p_duration integer,p_joysticks integer,p_name text,p_phone text,p_token_hash text) returns jsonb language plpgsql set search_path=public,pg_temp as $$ declare s1 timestamptz;e1 timestamptz;c smallint;b public.bookings%rowtype; begin perform public.lock_arena(); perform public.sync_timed_sessions(); if p_joysticks is null or p_joysticks not in(1,2,3,4) or p_name is null or length(trim(p_name)) not between 2 and 100 or p_phone is null or p_phone !~ '^[+0-9 ()-]{7,20}$' or length(regexp_replace(p_phone,'[^0-9]','','g'))<7 or p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$' then raise exception 'INVALID_CUSTOMER'; end if; select * into b from public.bookings where token_hash=p_token_hash; if found then return jsonb_build_object('reference',b.reference,'console','PS5 '||b.console_id,'start_at',b.start_at,'end_at',b.end_at,'joysticks',b.joysticks,'status',b.status,'estimate',round(b.hourly_rate*extract(epoch from (b.end_at-b.start_at))/3600,2)); end if; select s,e into s1,e1 from public.slot_bounds(p_date,p_time,p_duration); select x into c from public.free_consoles(s1,e1) x limit 1; if c is null then raise exception 'TIME_UNAVAILABLE'; end if; insert into public.bookings(console_id,source,customer_name,phone,start_at,end_at,joysticks,token_hash) values(c,'online',trim(p_name),trim(p_phone),s1,e1,p_joysticks,p_token_hash) returning * into b; return jsonb_build_object('reference',b.reference,'console','PS5 '||b.console_id,'start_at',b.start_at,'end_at',b.end_at,'joysticks',b.joysticks,'status',b.status,'estimate',round(b.hourly_rate*p_duration/60,2)); exception when exclusion_violation or unique_violation then raise exception 'TIME_UNAVAILABLE'; end $$;
create or replace function public.check_availability(p_date date,p_time time,p_duration integer) returns integer language plpgsql set search_path=public,pg_temp as $$ declare s1 timestamptz;e1 timestamptz;n integer; begin perform public.sync_timed_sessions(); select s,e into s1,e1 from public.slot_bounds(p_date,p_time,p_duration); select count(*) into n from public.free_consoles(s1,e1); return n; end $$;
create or replace function public.cancel_booking(p_id uuid) returns void language plpgsql set search_path=public,pg_temp as $$ begin perform public.lock_arena(); perform public.sync_timed_sessions(); update public.bookings set status='cancelled' where id=p_id and status='reserved' and start_at>clock_timestamp(); if not found then raise exception 'INVALID_STATUS'; end if; end $$;
create or replace function public.lookup_booking(p_hash text) returns jsonb language plpgsql set search_path=public,pg_temp as $$ begin perform public.sync_timed_sessions(); return (select jsonb_build_object('reference',b.reference,'console','PS5 '||b.console_id,'start_at',b.start_at,'end_at',b.end_at,'joysticks',b.joysticks,'status',b.status,'estimate',round(b.hourly_rate*extract(epoch from (b.end_at-b.start_at))/3600,2),'actual_due',s.total_due,'payment_status',p.status) from public.bookings b left join public.gaming_sessions s on s.booking_id=b.id left join public.payments p on p.session_id=s.id where b.token_hash=p_hash); end $$;
create or replace function public.console_snapshot() returns jsonb language plpgsql set search_path=public,pg_temp as $$ begin perform public.sync_timed_sessions(); return (select jsonb_agg(jsonb_build_object('id',c.id,'status',case when exists(select 1 from public.gaming_sessions s where s.console_id=c.id and s.ended_at is null) then 'occupied' when exists(select 1 from public.bookings b where b.console_id=c.id and b.status='reserved' and b.start_at<=now() and b.end_at>now()) then 'reserved' else 'available' end) order by c.id) from public.consoles c); end $$;
-- Replaced functions retain ACLs, but explicitly secure every entry point again.
do $$ declare f record; begin for f in select p.oid::regprocedure sig from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname=any(array['sync_timed_sessions','start_walkin','start_booking','end_session','reserve_booking','check_availability','cancel_booking','lookup_booking','console_snapshot']) loop execute format('revoke all on function %s from public, anon, authenticated',f.sig); execute format('grant execute on function %s to service_role',f.sig); end loop; end $$;
-- Run independently of Netlify and browsers. Actual accounting boundaries are exact.
select cron.schedule('levelh-timed-sessions-v15','5 seconds','select public.sync_timed_sessions();');
notify pgrst, 'reload schema';
commit;
