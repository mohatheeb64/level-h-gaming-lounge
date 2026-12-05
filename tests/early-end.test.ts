import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const src=(p:string)=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const sql=src('supabase/migrations/003_early_end_v1_7.sql');
test('early end uses shared transaction lock and reconciles due sessions first',()=>{
 assert.match(sql,/PERFORM public.lock_arena\(\);\s*--[^\n]*\n\s*PERFORM public.sync_timed_sessions\(\);/);
 assert.match(sql,/IF v_session.ended_at IS NOT NULL THEN RETURN v_session.total_due; END IF/);
});
test('early end uses stored hourly rate and caps the actual time at scheduled end',()=>{
 assert.match(sql,/GREATEST\(v_session.started_at, LEAST\(clock_timestamp\(\),v_booking.end_at\)\)/);
 assert.match(sql,/round\(v_booking.hourly_rate\*extract\(epoch from \(v_end-v_session.started_at\)\)\/3600,2\)/);
 assert.match(sql,/SET ended_at=v_end,total_due=v_due/);
 assert.match(sql,/SET status='completed' WHERE id=v_booking.id/);
 assert.match(sql,/VALUES\(p_id,v_due,'unpaid'\)/);
});
test('early-end action checks admin and UUID; RPC cannot be called by public clients',()=>{
 const s=src('app/admin/actions.ts');
 assert.ok(s.indexOf('await requireAdmin()')<s.indexOf("db.rpc('end_session'"));
 assert.match(s,/idOps = \['end_early'/);
 assert.match(s,/db.rpc\('end_session', \{ p_id: id \}\)/);
 assert.match(sql,/REVOKE ALL ON FUNCTION public.end_session\(uuid\) FROM PUBLIC, anon, authenticated/);
});
test('active console card offers confirmed early end and retains scheduled auto end',()=>{
 const s=src('app/admin/page.tsx');
 assert.match(s,/<LiveClock start=\{a.started_at\}/);
 assert.match(s,/<Action op="end_early" id=\{a.id\} confirm=/);
 assert.match(s,/Ends automatically at the scheduled time/);
});
test('sound component retains exactly three tones and null-safe audio callback',()=>{
 const s=src('components/session-end-alert.tsx');
 assert.match(s,/for \(let i = 0; i < 3; i\+\+\)/);
 assert.match(s,/if \(ctx && audio.current === ctx\)/);
 assert.match(s,/Session ended —/);
});
