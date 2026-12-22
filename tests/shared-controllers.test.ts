import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const src=(p:string)=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const sql=src('supabase/migrations/010_shared_controllers_v2_6.sql');
// Independent reference model for the SQL peak algorithm (not a live DB test).
type Hold={start:number;end:number;units:number;status?:string};
function remaining(start:number,end:number,holds:Hold[]){
 const overlapping=holds.filter(h=>!['cancelled','completed'].includes(h.status||'')&&h.start<end&&h.end>start);
 const points=[start,...overlapping.map(h=>h.start).filter(t=>t>start)];
 return Math.max(0,6-Math.max(...points.map(t=>overlapping.filter(h=>h.start<=t&&h.end>t).reduce((s,h)=>s+h.units,0))));
}
test('four controllers on one PS5 leaves two; two leaves four',()=>{assert.equal(remaining(0,60,[{start:0,end:60,units:4}]),2);assert.equal(remaining(0,60,[{start:0,end:60,units:2}]),4);});
test('partial overlap blocks four even if the other session starts later',()=>{assert.equal(remaining(0,90,[{start:60,end:120,units:4}]),2);assert.equal(remaining(30,90,[{start:0,end:60,units:4}]),2);});
test('sequential reservations reuse controllers and exact boundaries release them',()=>{assert.equal(remaining(0,120,[{start:0,end:60,units:4},{start:60,end:120,units:4}]),2);assert.equal(remaining(60,120,[{start:0,end:60,units:4}]),6);});
test('completed and cancelled sessions release controllers; room uses six only',()=>{assert.equal(remaining(0,60,[{start:0,end:60,units:4,status:'completed'},{start:0,end:60,units:4,status:'cancelled'}]),6);assert.equal(remaining(0,60,[{start:0,end:60,units:6},{start:0,end:60,units:0}]),0);});
test('database guard serializes, counts room once, checks overlapping intervals, and protects existing records',()=>{assert.match(sql,/SELECT public\.lock_arena\(\)/);assert.match(sql,/PERFORM public\.lock_arena\(\)/);assert.match(sql,/WHEN p_id=p_room THEN 6 ELSE 0/);assert.match(sql,/units\+public\.controller_peak\(NEW.start_at,NEW.end_at,NEW.id\)>6/);assert.match(sql,/BEFORE INSERT OR UPDATE OF status,start_at,end_at,joysticks,room_booking_id/);assert.match(sql,/EXISTING_CONTROLLER_CONFLICT/);assert.match(sql,/h.end_at>c.t/);assert.match(sql,/REVOKE ALL ON FUNCTION[\s\S]+FROM PUBLIC, anon, authenticated/);assert.doesNotMatch(sql,/(DELETE FROM|UPDATE|TRUNCATE) public\.(bookings|payments|gaming_sessions)/i);});
test('public and admin check availability and show capacity errors',()=>{assert.match(src('app/api/availability/route.ts'),/check_controller_availability/);assert.match(src('components/public-forms.tsx'),/checked.controllersAvailable < n/);assert.match(src('components/public-forms.tsx'),/controllerBlocked/);assert.match(src('lib/api.ts'),/CONTROLLERS_UNAVAILABLE/);assert.match(src('app/admin/actions.ts'),/CONTROLLERS_UNAVAILABLE/);const admin=src('app/api/admin/controller-availability/route.ts');assert.match(admin,/auth.getUser/);assert.match(admin,/admin_profiles/);assert.match(admin,/check_walkin_controllers/);assert.match(src('components/admin-live.tsx'),/disabled=\{count!==null&&n>count\}/);});
