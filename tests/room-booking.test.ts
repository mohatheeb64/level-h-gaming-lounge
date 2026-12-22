import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ROOM_HOUR_PRICE} from '../lib/domain.ts';
import {pushPayload} from '../lib/mobile-push-domain.ts';
import {summarize, type ReportData} from '../lib/report-domain.ts';
const src=(p:string)=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const sql=src('supabase/migrations/007_room_booking_v2_2.sql');
const rpc=sql.split('CREATE FUNCTION public.reserve_room(')[1].split('END $$;')[0];
test('whole-room price and one-hour duration are authoritative in SQL',()=>{
 assert.equal(ROOM_HOUR_PRICE,1500);
 assert.match(sql,/NEW.hourly_rate := 1500/);
 assert.match(rpc,/p_duration IS DISTINCT FROM 60/);
 assert.match(sql,/end_at=start_at\+interval '1 hour'/);
 assert.doesNotMatch(rpc.split('RETURNS jsonb')[0],/price|rate|console|joystick/);
});
test('room reservation holds both existing console slots in one locked transaction',()=>{
 assert.ok(rpc.indexOf('PERFORM public.lock_arena()')<rpc.indexOf('public.free_consoles'));
 assert.match(rpc,/count\(\*\) FROM public.free_consoles\(v_start,v_end\)\)<>2/);
 assert.match(rpc,/VALUES\(v_id,v_id,1,'online'/);
 assert.match(rpc,/VALUES\(v_id,2,'online'/);
 assert.match(rpc,/EXCEPTION WHEN exclusion_violation OR unique_violation/);
 assert.match(sql,/bookings_room_station_unique/);
 assert.match(sql,/DEFERRABLE INITIALLY DEFERRED/);
 assert.match(sql,/ROOM_PRIMARY_SESSION_ONLY/);
 assert.match(rpc,/RETURN public.lookup_booking\(p_token_hash\)/);
});
test('the second hold mirrors start, completion and cancellation but never gets its own session',()=>{
 assert.match(sql,/IF NEW.room_booking_id=NEW.id AND NEW.status IS DISTINCT FROM OLD.status/);
 assert.match(sql,/UPDATE public.bookings SET status=NEW.status WHERE room_booking_id=NEW.id AND id<>NEW.id/);
 assert.match(sql,/where source='online' and status='reserved' and start_at<=t and \(room_booking_id is null or id=room_booking_id\)/);
 assert.match(sql,/where id=p_id and \(room_booking_id is null or id=room_booking_id\)/);
 assert.match(sql,/b.console_id=c.id and b.status='active'/);
});
test('whole-room checkout is linked from home, server validates duration and uses dedicated RPC',()=>{
 assert.match(src('app/page.tsx'),/href="\/book\?room=1">Book entire room/);
 assert.match(src('lib/validation.ts'),/!v.room \|\| isRoomDuration\(v.duration\)/);
 assert.match(src('app/api/booking/route.ts'),/room \? await service\(\).rpc\('reserve_room', args\)/);
 assert.match(src('components/public-forms.tsx'),/checked\.available < \(room \? 2 : 1\)/);
 assert.match(sql,/REVOKE ALL ON FUNCTION[^;]+public.reserve_room\(date,time,integer,text,text,text\)[^;]+FROM PUBLIC,anon,authenticated/);
});
test('dashboard shows both stations but only one payment row, push alerts identify the room',()=>{
 const a=src('app/admin/page.tsx');
 assert.match(a,/room_booking_id.is.null,console_id.eq.1/);
 assert.match(a,/n === 2 && !!x.bookings.room_booking_id/);
 assert.equal(pushPayload('new_booking',0,'x').title,'Entire room — New booking');
 assert.equal(pushPayload('session_end',0,'x').title,'Entire room — Session ended');
 assert.match(sql,/NEW.id<>NEW.room_booking_id THEN RETURN NEW/);
});
test('room revenue is counted once and separated from single console and controller rates',()=>{
 const data:ReportData={timezone:'Asia/Colombo',generated_at:'2026-12-05T10:00:00Z',sessions:[],events:[{event_id:'1',session_id:'a',reference:'PZ-room',customer_name:'Test',console_id:1,room:true,source:'online',joysticks:4,created_at:'2026-12-05T09:00:00Z',status:'paid',amount:1500,actor:null}]};
 const s=summarize(data); assert.equal(s.cash.net,1500);assert.equal(s.consoles[0].net,0);assert.equal(s.consoles[2].net,1500);assert.equal(s.joysticks[3].net,0);assert.equal(s.joysticks[4].net,1500);
});
