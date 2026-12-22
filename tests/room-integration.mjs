import assert from 'node:assert/strict';
import {randomBytes,createHash} from 'node:crypto';
import {createClient} from '@supabase/supabase-js';
if(process.env.PLAYZONE_TEST_DATABASE!=='disposable')throw Error('Use a dedicated disposable test project only.');
const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY;
if(!url||!key)throw Error('Missing test credentials');
const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
const ok=async p=>{const r=await p;if(r.error)throw Error(r.error.message);return r.data;};
const empty=await db.from('bookings').select('id',{count:'exact',head:true});assert.ifError(empty.error);assert.equal(empty.count,0);
const zone='Asia/Colombo'; const date=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(Date.now()+86400000));
await ok(db.from('cafe_settings').update({timezone:zone,open_time:'08:00',close_time:'23:00'}).eq('id',1));
const name='Level H room integration';const token=()=>createHash('sha256').update(randomBytes(32)).digest('hex');
const slot={p_date:date,p_time:'12:00',p_duration:90}; const args=()=>({...slot,p_name:name,p_phone:'0770000000',p_token_hash:token()});
const cancelAll=async()=>{const rows=await ok(db.from('bookings').select('id,room_booking_id,status').eq('customer_name',name));for(const b of rows)if(b.status==='reserved'&&(!b.room_booking_id||b.room_booking_id===b.id))await ok(db.rpc('cancel_booking',{p_id:b.id}));};
try{
 const both=await Promise.all([db.rpc('reserve_room',args()),db.rpc('reserve_room',args())]);assert.equal(both.filter(r=>!r.error).length,1);assert.equal(Number(both.find(r=>!r.error).data.estimate),2250);assert.equal(both.filter(r=>r.error?.message.includes('ROOM_UNAVAILABLE')).length,1);
 assert.equal(await ok(db.rpc('check_availability',slot)),0);await cancelAll();assert.equal(await ok(db.rpc('check_availability',slot)),2);
 const mixed=await Promise.all([db.rpc('reserve_room',args()),db.rpc('reserve_booking',{...args(),p_joysticks:2})]);assert.equal(mixed.filter(r=>!r.error).length,1);assert.ok(mixed.find(r=>r.error)?.error?.message.includes('UNAVAILABLE'));
 const rows=await ok(db.from('bookings').select('console_id,room_booking_id').eq('status','reserved'));assert.equal(rows.length,mixed[0].error?1:2);
 console.log('PASS: room vs room, room vs single races; no partial room hold.');
}finally{await cancelAll();await ok(db.from('bookings').delete().eq('customer_name',name));}
