import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const src=(p:string)=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const sql=src('supabase/migrations/012_offer_scope_v2_7_1.sql');
const fn=(name:string)=>sql.split(`FUNCTION public.${name}(`)[1].split('END $$;')[0];
test('existing offers retain both types and scope is constrained',()=>{
 assert.match(sql,/booking_scope text NOT NULL DEFAULT 'both'\s+CHECK \(booking_scope IN \('single','room','both'\)\)/);
 assert.match(sql,/BEGIN;\s*SELECT public.lock_arena/);
 assert.match(sql,/COMMIT;\s*$/);
 assert.doesNotMatch(sql,/DELETE FROM|TRUNCATE|ALTER TABLE public.bookings|DROP TABLE/i);
});
test('scope is checked for full-slot quotes and final reservations, and before discounting',()=>{
 const h=fn('promo_percent_for_slot'),q=fn('quote_promo'),r=fn('reserve_with_promo');
 assert.match(h,/SELECT percent,booking_scope INTO n,scope/);
 assert.match(h,/enabled AND start_at<=p_start AND end_at>=p_end/);
 assert.match(h,/p_room IS NULL OR \(scope<>'both' AND scope<>CASE WHEN p_room THEN 'room' ELSE 'single' END\)/);
 assert.match(h,/RAISE EXCEPTION 'INVALID_PROMO_SCOPE'/);
 assert.match(q,/promo_percent_for_slot\(p_code,a,b,p_room\)/);
 assert.match(r,/n:=public.promo_percent_for_slot\(p_code,a,e1,p_room\);[\s\S]*n IS DISTINCT FROM p_expected[\s\S]*reserve_room[\s\S]*UPDATE public.bookings SET promo_code/);
 assert.match(r,/WHERE id=b.id OR room_booking_id=b.id/);
 assert.match(src('app/api/availability/route.ts'),/quote_promo.*p_room:room/);
 assert.match(src('app/api/booking/route.ts'),/reserve_with_promo.*p_room:room/);
});
test('offer editor validates and saves chosen scope under the same lock',()=>{
 const a=src('app/admin/events/actions.ts'),p=src('app/admin/events/page.tsx'),s=fn('save_promotional_offer');
 assert.match(a,/scope:z.enum\(\['single','room','both'\]\)/);
 assert.match(a,/p_scope:v.scope/);
 for(const scope of ['single','room','both'])assert.ok(p.includes(`name="scope" value="${scope}"`));
 assert.match(p,/offerScopeLabel\(x.booking_scope\)/);
 assert.match(s,/PERFORM public.lock_arena/);
 assert.match(s,/p_scope IS NULL OR p_scope NOT IN/);
 assert.match(s,/booking_scope=EXCLUDED.booking_scope/);
});
test('public cards show eligibility and link to the matching booking types',()=>{
 const p=src('app/events/page.tsx');
 assert.match(src('lib/events-server.ts'),/select\('code,title,description,percent,start_at,end_at,enabled,booking_scope'\)/);
 assert.match(p,/offerScopeLabel\(o.booking_scope\)/);
 assert.match(p,/o.booking_scope!=='room'&&<Link href="\/book"/);
 assert.match(p,/o.booking_scope!=='single'&&<Link href="\/book\?room=1"/);
 assert.match(src('lib/api.ts'),/\['INVALID_PROMO_SCOPE','INVALID_PROMO'/);
 assert.match(src('components/public-forms.tsx'),/Code not applied/);
});
test('old signatures are removed and new RPCs remain server-only',()=>{
 assert.match(sql,/DROP FUNCTION public.quote_promo\(text,date,time,integer\)/);
 assert.match(sql,/DROP FUNCTION public.save_promotional_offer\(text,text,text,integer,timestamp,timestamp\)/);
 assert.match(sql,/DROP FUNCTION public.promo_percent_for_slot\(text,timestamptz,timestamptz\)/);
 assert.match(sql,/REVOKE ALL ON FUNCTION[\s\S]*FROM PUBLIC,anon,authenticated/);
 assert.match(sql,/GRANT EXECUTE ON FUNCTION[\s\S]*TO service_role/);
});
