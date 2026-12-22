import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const sql=readFileSync(new URL('../supabase/migrations/002_timed_sessions_v1_5.sql',import.meta.url),'utf8');
const src=(name:string)=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
test('timed migration schedules a database-only job, protects history and limits privileges',()=>{
 assert.match(sql,/cron\.schedule\('levelh-timed-sessions-v15','5 seconds'/);
 assert.match(sql,/FINISH_EXISTING_ACTIVE_SESSIONS_BEFORE_UPGRADE/);
 assert.match(sql,/CANCEL_OLD_DUE_RESERVATIONS_BEFORE_UPGRADE/);
 assert.match(sql,/revoke all on function %s from public, anon, authenticated/);
});
test('scheduler source closes due sessions before opening online reservations and uses fixed timestamps',()=>{
 assert.ok(sql.indexOf('where s.ended_at is null and b.status=\'active\' and b.end_at<=t')<sql.indexOf("where source='online' and status='reserved' and start_at<=t"));
 assert.match(sql,/ended_at=r.end_at,total_due=due/);
 assert.match(sql,/values\(b.id,b.console_id,b.start_at,b.end_at,due\)/);
 assert.match(sql,/values\(r.id,due,'unpaid'\)/);
});
test('manual walk-ins have a required duration and use shared availability; admin never manually starts online reservations',()=>{
 assert.match(sql,/p_duration not between 15 and 480/);
 assert.match(sql,/e:=s\+make_interval\(mins=>p_duration\)/);
 assert.match(sql,/public.free_consoles\(s,e\)/);
 assert.match(src('app/admin/actions.ts'),/p_duration: p.data.duration/);
 assert.match(src('app/admin/page.tsx'),/<WalkinDuration consoleId=\{n\}\/>/);
 assert.doesNotMatch(src('app/admin/page.tsx'),/op="start"/);
});
