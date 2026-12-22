import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {closureState, overlapsClosure} from '../lib/closure-domain.ts';
const start='2026-12-07T04:00:00Z', end='2026-12-07T07:00:00Z';
const closure={start_at:start,end_at:end,reason:'Maintenance'};
const src=(p:string)=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('scheduled, active and expired closure use exact boundaries',()=>{
 assert.equal(closureState(null), 'open');
 assert.equal(closureState(closure,Date.parse(start)-1),'scheduled');
 assert.equal(closureState(closure,Date.parse(start)),'closed');
 assert.equal(closureState(closure,Date.parse(end)-1),'closed');
 assert.equal(closureState(closure,Date.parse(end)),'open');
});
test('indefinite closure stays closed until cleared',()=>{assert.equal(closureState({...closure,end_at:null},Date.parse(end)+86400000),'closed');});
test('session overlap allows exact closure boundaries but blocks partial or complete overlap',()=>{
 const before='2026-12-07T03:00:00Z', after='2026-12-07T08:00:00Z';
 assert.equal(overlapsClosure(closure,before,start),false);
 assert.equal(overlapsClosure(closure,end,after),false);
 assert.equal(overlapsClosure(closure,before,end),true);
 assert.equal(overlapsClosure(closure,start,after),true);
 assert.equal(overlapsClosure(closure,before,after),true);
 assert.equal(overlapsClosure(closure,'2026-12-07T05:00:00Z','2026-12-07T06:00:00Z'),true);
 assert.equal(overlapsClosure({...closure,end_at:null},end,after),true);
});
test('SQL uses shared arena lock, half-open ranges, insert guard, conflict check and no destructive booking operations',()=>{
 const sql=src('supabase/migrations/009_cafe_closure_v2_5.sql');
 assert.match(sql,/BEFORE INSERT OR UPDATE OF start_at,end_at ON public\.bookings/);
 assert.match(sql,/tstzrange\(c.start_at,c.end_at,'\[\)'\) && tstzrange\(p_start,p_end,'\[\)'\)/);
 assert.match(sql,/PERFORM public\.lock_arena\(\)/);
 assert.match(sql,/p_mode='save' AND v_count=0/);
 assert.match(sql,/b.id=b.room_booking_id/);
 assert.match(sql,/PERFORM public\.assert_cafe_open\(s1,e1\)/);
 assert.match(sql,/REVOKE ALL ON FUNCTION[\s\S]+FROM PUBLIC, anon, authenticated/);
 assert.doesNotMatch(sql,/(DELETE FROM|UPDATE|TRUNCATE) public\.(bookings|payments|gaming_sessions)/i);
});
test('admin action requires authentication and updates both public routes',()=>{
 const a=src('app/admin/closure-actions.ts');
 assert.match(a,/await requireAdmin\(\)/);
 assert.match(a,/revalidatePath\('\/'\)/);
 assert.match(a,/revalidatePath\('\/book'\)/);
 assert.match(src('lib/api.ts'),/CAFE_CLOSED/);
 assert.match(src('app/admin/actions.ts'),/CAFE_CLOSED/);
 for(const p of ['app/page.tsx','app/book/page.tsx'])assert.match(src(p),/<ClosureNotice/);
});
