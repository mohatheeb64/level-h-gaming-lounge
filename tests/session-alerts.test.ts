import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { observeCompletions, type SessionCompletion } from '../lib/session-alerts.ts';
const a: SessionCompletion = { id: 'a', console_id: 1, ended_at: '2026-12-03T10:00:00Z' };
const b: SessionCompletion = { id: 'b', console_id: 2, ended_at: '2026-12-03T10:01:00Z' };
const c: SessionCompletion = { id: 'c', console_id: 1, ended_at: '2026-12-03T10:01:00Z' };
test('no old completion alert on initial activation', () => {
    const first = observeCompletions(null, [a]);
    assert.deepEqual(first.fresh, []);
    assert.ok(first.seen.has(a.id));
});
test('new completion rings only once despite repeated polls and duplicate records', () => {
    const first = observeCompletions(null, [a]);
    const next = observeCompletions(first.seen, [b,a,b]);
    assert.deepEqual(next.fresh, [b]);
    assert.deepEqual(observeCompletions(next.seen, [b,a]).fresh, []);
});
test('simultaneous endings on both stations are not collapsed into one event', () => {
    const first = observeCompletions(null, []);
    assert.deepEqual(observeCompletions(first.seen, [b,c]).fresh, [c,b]);
});
test('old seen events do not ring again after a transient empty poll', () => {
    const first = observeCompletions(null, [a]);
    const empty = observeCompletions(first.seen, []);
    assert.deepEqual(observeCompletions(empty.seen, [a,b]).fresh, [b]);
});
test('alert feed checks administrator access, is not cached, returns only completion metadata', () => {
    const s = readFileSync(new URL('../app/api/admin/session-alerts/route.ts', import.meta.url), 'utf8');
    assert.match(s, /auth\.getUser\(\)/);
    assert.match(s, /if \(!admin\).*403/);
    assert.match(s, /private, no-store/);
    assert.match(s, /select\('id,console_id,ended_at,bookings\(room_booking_id\)'\)/);
    assert.doesNotMatch(s, /service\(\)|SUPABASE_SERVICE_ROLE_KEY/);
});
