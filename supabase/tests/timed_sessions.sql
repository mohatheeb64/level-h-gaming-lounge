-- Run ONLY on a disposable empty database with schema.sql, migration 002, v1.5.1 scheduler fix and migration 003 and 006 applied.
-- All fixture writes roll back. Cron is blocked by the shared advisory lock during this test.
begin;
select public.lock_arena();
do $$
declare t timestamptz:=clock_timestamp(); b1 uuid; b2 uuid; b3 uuid; w uuid; wbooking uuid; s1 uuid; n integer;
begin
 if exists(select 1 from public.bookings) then raise exception 'DISPOSABLE_EMPTY_DATABASE_REQUIRED'; end if;
 update public.cafe_settings set open_time=null,close_time=null where id=1;
 -- An overdue online session and a currently due adjacent one on console 1.
 insert into public.bookings(console_id,source,customer_name,phone,start_at,end_at,joysticks,token_hash)
 values(1,'online','Test fixture','0770000000',t-interval '60 minutes',t-interval '30 minutes',1,repeat('a',64)) returning id into b1;
 insert into public.bookings(console_id,source,customer_name,phone,start_at,end_at,joysticks,token_hash)
 values(1,'online','Test fixture','0770000000',t-interval '30 minutes',t+interval '30 minutes',4,repeat('b',64)) returning id into b2;
 perform public.sync_timed_sessions();
 if not exists(select 1 from public.gaming_sessions s join public.payments p on p.session_id=s.id where s.booking_id=b1 and s.started_at=t-interval '60 minutes' and s.ended_at=t-interval '30 minutes' and s.total_due=350 and p.amount=350 and p.status='unpaid') then raise exception 'FAIL_OVERDUE_ONLINE'; end if;
 if not exists(select 1 from public.gaming_sessions where booking_id=b2 and started_at=t-interval '30 minutes' and ended_at is null) then raise exception 'FAIL_ADJACENT_ONLINE'; end if;
 select id into s1 from public.gaming_sessions where booking_id=b2;
 -- Early ending an active online reservation records actual time, releases the slot,
 -- and is idempotent even after payment.
 perform public.end_session(s1);
 if not exists(select 1 from public.gaming_sessions gs join public.bookings bk on bk.id=gs.booking_id join public.payments pay on pay.session_id=gs.id where gs.id=s1 and bk.status='completed' and gs.ended_at<bk.end_at and gs.total_due=round(bk.hourly_rate*extract(epoch from(gs.ended_at-gs.started_at))/3600,2) and pay.amount=gs.total_due and pay.status='unpaid') then raise exception 'FAIL_MANUAL_EARLY_END'; end if;
 if not exists(select 1 from public.free_consoles(clock_timestamp(),t+interval '10 minutes') c where c=1) then raise exception 'FAIL_EARLY_RELEASE'; end if;
 update public.payments set status='paid',paid_at=clock_timestamp() where session_id=s1;
 perform public.end_session(s1);
 if not exists(select 1 from public.payments where session_id=s1 and status='paid') then raise exception 'FAIL_RETRY_PRESERVES_PAYMENT'; end if;
 if public.sync_timed_sessions()<>0 then raise exception 'FAIL_IDEMPOTENCE'; end if;
 -- Start a real manual walk-in and verify the fixed duration.
 w:=public.start_walkin(2,2,'Test fixture',30);
 select booking_id into wbooking from public.gaming_sessions where id=w;
 if not exists(select 1 from public.bookings where id=wbooking and end_at-start_at=interval '30 minutes' and status='active') then raise exception 'FAIL_WALKIN_DURATION'; end if;
 begin perform public.start_walkin(2,4,'Overlap',30); raise exception 'FAIL_OVERLAPPING_WALKIN'; exception when others then if sqlerrm<>'TIME_UNAVAILABLE' then raise; end if; end;
 -- Shift the fixture into the past inside the transaction to exercise exact automatic billing.
 update public.gaming_sessions set started_at=t-interval '90 minutes' where id=w;
 update public.bookings set start_at=t-interval '90 minutes',end_at=t-interval '60 minutes' where id=wbooking;
 perform public.sync_timed_sessions();
 if not exists(select 1 from public.gaming_sessions s join public.payments p on p.session_id=s.id where s.id=w and s.ended_at=t-interval '60 minutes' and s.total_due=450 and p.amount=450) then raise exception 'FAIL_WALKIN_AUTO_END'; end if;
 -- A second walk-in is ended manually; the scheduler cannot bill it again.
 w:=public.start_walkin(2,1,'Early walk-in',30);
 perform public.end_session(w);
 if not exists(select 1 from public.gaming_sessions gs join public.bookings bk on bk.id=gs.booking_id join public.payments pay on pay.session_id=gs.id where gs.id=w and bk.status='completed' and gs.ended_at<bk.end_at and pay.amount=gs.total_due) then raise exception 'FAIL_EARLY_WALKIN'; end if;
 perform public.end_session(w);
 if public.sync_timed_sessions()<>0 then raise exception 'FAIL_EARLY_END_IDEMPOTENCE'; end if;
 -- Future online reservation blocks a walk-in that would run into it.
 insert into public.bookings(console_id,source,customer_name,phone,start_at,end_at,joysticks,token_hash)
 values(2,'online','Test fixture','0770000000',t+interval '5 minutes',t+interval '35 minutes',1,repeat('c',64)) returning id into b3;
 begin perform public.start_walkin(2,1,'Overlap',30); raise exception 'FAIL_FUTURE_OVERLAP'; exception when others then if sqlerrm<>'TIME_UNAVAILABLE' then raise; end if; end;
 if not exists(select 1 from public.bookings where id=b3 and status='reserved') then raise exception 'FAIL_FUTURE_RESERVED'; end if;
 raise notice 'PASS: timed online start, delayed completion, adjacent booking, idempotence, fixed walk-in duration, auto-end, payment and overlap protection';
end $$;
rollback;
