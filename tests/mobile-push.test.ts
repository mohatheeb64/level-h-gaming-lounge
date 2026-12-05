import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseDevice, pushPayload, retryDelay } from '../lib/mobile-push-domain.ts';
import { verifyDispatch } from '../lib/mobile-push-signature.ts';
const valid = {endpoint:'https://fcm.googleapis.com/fcm/send/ABC:DEF-ghi',keys:{p256dh:'A'.repeat(87),auth:'B'.repeat(22)}};
const read = (p: string) => readFileSync(new URL('../'+p, import.meta.url),'utf8');
test('valid Chrome endpoint and keys; disallow arbitrary hosts, non-HTTPS and malformed subscriptions', () => {
  assert.deepEqual(parseDevice(valid),valid);
  for(const endpoint of ['https://example.com/fcm/send/ABC','http://fcm.googleapis.com/fcm/send/ABC','https://fcm.googleapis.com.evil.test/fcm/send/ABC','https://fcm.googleapis.com:8443/fcm/send/ABC','https://fcm.googleapis.com/fcm/send/ABC?x=1','https://fcm.googleapis.com/other','https://example.com@fcm.googleapis.com/fcm/send/ABC']) assert.equal(parseDevice({...valid, endpoint}),null);
  assert.equal(parseDevice({...valid,keys:{...valid.keys,auth:'bad'}}),null);
  assert.equal(parseDevice(null),null);
});
test('notification types, unique stable tags, safe navigation and no customer names or phone numbers', () => {
  const a=pushPayload('session_end',2,'abc'),b=pushPayload('new_booking',2,'abc');
  assert.equal(a.title,'PS5 2 — Session ended'); assert.match(b.title,/New booking/);
  assert.notEqual(a.tag,b.tag); assert.deepEqual(a,pushPayload('session_end',2,'abc'));
  assert.equal(a.url,'/admin#consoles'); assert.equal(pushPayload('test',1,'abc').title,'Level H — Test alert');
  assert.deepEqual(Object.keys(a).sort(),['body','tag','title','url']);
});
test('signed scheduler requests reject invalid signatures, wrong secrets and expired timestamps', () => {
  const secret='a'.repeat(64); const now=String(Math.floor(Date.now()/1000));
  const sign=(ts:string)=>createHmac('sha256',secret).update('levelh-mobile-v1:'+ts).digest('hex');
  assert.equal(verifyDispatch(now,sign(now),secret),true);
  assert.equal(verifyDispatch(now,sign(now),'b'.repeat(64)),false);
  assert.equal(verifyDispatch(now,'0'.repeat(64),secret),false);
  const old=String(Number(now)-120); assert.equal(verifyDispatch(old,sign(old),secret),false);
  assert.equal(verifyDispatch(now,'zzz',secret),false);
});
test('retry delay is bounded', () => { assert.deepEqual([1,2,3,4,5,6].map(retryDelay),[15,30,60,120,120,120]); });
test('migration protects private tables, deduplicates deliveries, and keeps existing timed scheduler intact', () => {
  const sql=read('supabase/migrations/004_mobile_push_v1_8.sql');
  assert.match(sql,/ALTER TABLE public.mobile_push_devices ENABLE ROW LEVEL SECURITY/);
  assert.match(sql,/ALTER TABLE public.mobile_push_outbox ENABLE ROW LEVEL SECURITY/);
  assert.match(sql,/REVOKE ALL ON public.mobile_push_devices,public.mobile_push_outbox FROM PUBLIC,anon,authenticated/);
  assert.match(sql,/ON CONFLICT\(device_id,event_kind,event_id\) DO NOTHING/);
  assert.match(sql,/FOR UPDATE SKIP LOCKED/); assert.match(sql,/NEW.ended_at IS NULL/); assert.match(sql,/OLD.ended_at IS NOT NULL/);
  assert.match(sql,/cron.schedule\('levelh-mobile-push-v18','15 seconds'/);
  assert.doesNotMatch(sql,/CREATE OR REPLACE FUNCTION public\.(sync_timed_sessions|end_session|reserve_booking)\(/);
  assert.match(sql,/vault.decrypted_secrets/); assert.match(sql,/hmac\(/);
});
test('admin registration and dispatcher have separate authentication and server-only push settings', () => {
  const admin=read('app/api/admin/mobile-push/route.ts'),worker=read('app/api/internal/mobile-push/route.ts'),server=read('lib/mobile-push-server.ts');
  assert.match(admin,/db.auth.getUser\(\)/); assert.match(admin,/from\('admin_profiles'\)/); assert.match(admin,/Invalid request origin/);
  assert.match(worker,/verifyDispatch\(/); assert.match(worker,/eq\('lease_token', job.lease_token\)/);
  assert.match(server,/import 'server-only'/); assert.doesNotMatch(read('components/mobile-push.tsx'),/LEVELH_VAPID_PRIVATE_KEY|LEVELH_PUSH_DISPATCH_SECRET/);
});
test('service worker displays alerts without caching or intercepting management requests', () => {
  const sw=read('public/levelh-push-sw.js');
  assert.match(sw,/addEventListener\('push'/); assert.match(sw,/showNotification\(/); assert.match(sw,/addEventListener\('notificationclick'/);
  assert.doesNotMatch(sw,/addEventListener\(['"]fetch|caches\./); assert.match(read('app/admin/page.tsx'),/<SessionEndAlert\/><MobilePush\/>/);
  const manifest=JSON.parse(read('public/mobile/manifest.webmanifest')); assert.equal(manifest.start_url,'/admin'); assert.equal(manifest.display,'standalone');
});
