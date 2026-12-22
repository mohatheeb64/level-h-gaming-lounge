import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeBookingPhone, phoneLookupLabel } from '../lib/booking-phone.ts';
const src=(p:string)=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const sql=src('supabase/migrations/013_phone_booking_lookup_v2_8_1.sql');
test('Sri Lankan local and international phone formats match',()=>{
 for(const n of ['077 123 4567','+94 77 123 4567','94771234567','0094 77 123 4567','(077) 123-4567']) assert.equal(normalizeBookingPhone(n),'94771234567');
 assert.equal(normalizeBookingPhone('+65 8123 4567'),'6581234567');
});
test('invalid phone input does not produce a lookup key',()=>{
 for(const n of ['',null,123456789,'abcdefg','0771234567x','123','+1234567890123456','() - () -']) assert.equal(normalizeBookingPhone(n),null);
});
test('lookup projects only session data and excludes linked room duplicate and completed records',()=>{
 const query=sql.split('CREATE OR REPLACE FUNCTION public.lookup_bookings_by_phone')[1].split('REVOKE ALL')[0];
 assert.match(query,/room_booking_id IS NULL OR room_booking_id=id/);
 assert.match(query,/source='online'/);assert.match(query,/end_at>now\(\)/);assert.match(query,/status IN \('reserved','active','cancelled'\)/);
 assert.match(query,/LIMIT 20/);assert.doesNotMatch(query,/customer_name|token_hash|reference|payment|hourly_rate|actual_due/);
 assert.match(sql,/FROM PUBLIC,anon,authenticated/);assert.match(sql,/TO service_role/);
});
test('phone endpoint limits attempts and sends no-store response without exposing DB errors',()=>{
 const api=src('app/api/confirmation/route.ts');assert.match(api,/phone_lookup_ip/);assert.match(api,/phone_lookup_global/);assert.match(api,/phone_lookup_number/);assert.match(api,/createHmac/);assert.match(api,/if \(g\) return g/);assert.match(api,/lookup_bookings_by_phone/);assert.match(src('lib/api.ts'),/Cache-Control': 'no-store'/);
});
test('phone form only posts number and shows limited status; old fragment supported',()=>{
 const ui=src('components/public-forms.tsx');assert.match(ui,/\{ phone: number \}/);assert.match(ui,/lookup\(t, true\)/);assert.match(ui,/b.room\?'Entire room':'Single PS5'/);assert.doesNotMatch(ui,/Copy private link/);assert.equal(phoneLookupLabel('active'),'In progress');assert.equal(phoneLookupLabel('cancelled'),'Cancelled');
});
