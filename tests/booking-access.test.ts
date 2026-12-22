import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { bookingAccessPattern, bookingNameLabel, bookingAccessFragment, createBookingAccessToken, extractBookingAccessToken } from '../lib/booking-access.ts';
const src=(p:string)=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('short tokens carry 16 random bytes and use canonical URL-safe base64',()=>{
 const tokens=Array.from({length:200},()=>createBookingAccessToken());
 assert.equal(new Set(tokens).size,tokens.length);
 for(const token of tokens){assert.equal(token.length,22);assert.match(token,bookingAccessPattern);assert.equal(Buffer.from(token,'base64url').length,16);assert.equal(Buffer.from(token,'base64url').toString('base64url'),token);assert.match(createHash('sha256').update(token).digest('hex'),/^[a-f0-9]{64}$/);}
});
test('name is a safe first-name label only, not authentication',()=>{
 assert.equal(bookingNameLabel('  José Silva '),'jose');assert.equal(bookingNameLabel('李明'),'guest');assert.equal(bookingNameLabel('Alice<script> Doe'),'alice-script');
 const token=createBookingAccessToken();assert.equal(bookingAccessFragment('Alex Brown',token),`alex~${token}`);assert.equal(extractBookingAccessToken(`other~${token}`),token);assert.equal(extractBookingAccessToken('alex'),null);
});
test('new and legacy links and manual codes resolve to the same original token',()=>{
 for(const token of [createBookingAccessToken(),'a'.repeat(64)])for(const value of [token,`#${token}`,`https://levelhgaming.lk/confirmation#${token}`,`alex~${token}`,`https://levelhgaming.lk/confirmation#alex~${token}`])assert.equal(extractBookingAccessToken(value),token);
 for(const value of ['','alex~1234','a'.repeat(65),'a'.repeat(21)+'Z','alex~','<script>~'+createBookingAccessToken()])assert.equal(extractBookingAccessToken(value),null);
});
test('booking and lookup share validation and hash only the secret; UI keeps retry token without displaying a new private link',()=>{
 assert.match(src('lib/validation.ts'),/tokenSchema = z.string\(\).regex\(bookingAccessPattern\)/);
 assert.match(src('app/api/booking/route.ts'),/p_token_hash: hash\(token\)/);
 assert.match(src('app/api/confirmation/route.ts'),/p_hash: hash\(p.data\)/);
 const ui=src('components/public-forms.tsx');assert.match(ui,/attempt.current = \{ key, token: createBookingAccessToken\(\) \}/);assert.doesNotMatch(ui,/bookingAccessFragment\(result.name, result.token\)/);assert.match(ui,/extractBookingAccessToken\(value\)/);assert.match(ui,/Find my bookings/);assert.doesNotMatch(ui,/Copy private link/);assert.doesNotMatch(ui,/minLength=\{64\}/);
});
