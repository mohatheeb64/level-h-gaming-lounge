'use server';
import {z} from 'zod';
import {redirect} from 'next/navigation';
import {revalidatePath} from 'next/cache';
import {requireAdmin,service} from '@/lib/supabase';
const field=(f:FormData,k:string)=>String(f.get(k)||'').trim();
const local=z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
const code=z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{3,24}$/);
function finish(msg:string,ok=false):never{if(ok){for(const p of ['/','/book','/events','/admin','/admin/events'])revalidatePath(p);}redirect('/admin/events?'+(ok?'success':'error')+'='+encodeURIComponent(msg));}
export async function manageEvent(f:FormData){await requireAdmin();const db=service(),op=field(f,'op');let result:{error:{message:string}|null};
 if(op==='tournament_create'){
 const p=z.object({title:z.string().min(1).max(100),game:z.string().min(1).max(100),description:z.string().max(1000),start:local,end:local,capacity:z.coerce.number().int().min(2).max(128),fee:z.coerce.number().min(0).max(99999999)}).safeParse(Object.fromEntries(['title','game','description','start','end','capacity','fee'].map(k=>[k,field(f,k)])));if(!p.success||p.data.end<=p.data.start)finish('Check the tournament details and dates.');const v=p.data;
 result=await db.rpc('create_tournament',{p_title:v.title,p_game:v.game,p_description:v.description,p_start:v.start,p_end:v.end,p_capacity:v.capacity,p_fee:v.fee});
 }else if(op==='offer_save'){
 const p=z.object({code,title:z.string().min(1).max(100),description:z.string().max(500),percent:z.coerce.number().int().min(1).max(90),scope:z.enum(['single','room','both']),start:local,end:local}).safeParse(Object.fromEntries(['code','title','description','percent','scope','start','end'].map(k=>[k,field(f,k)])));if(!p.success||p.data.end<=p.data.start)finish('Check the offer details and dates.');const v=p.data;
 result=await db.rpc('save_promotional_offer',{p_code:v.code,p_title:v.title,p_description:v.description,p_percent:v.percent,p_start:v.start,p_end:v.end,p_scope:v.scope});
 }else if(op==='offer_disable'){
 const p=code.safeParse(field(f,'code'));if(!p.success)finish('Invalid code.');result=await db.rpc('disable_promotional_offer',{p_code:p.data});
 }else if(op==='tournament_cancel'||op==='registration_cancel'){
 const p=z.uuid().safeParse(field(f,'id'));if(!p.success)finish('Invalid record.');result=await db.rpc(op==='tournament_cancel'?'cancel_tournament':'cancel_tournament_registration',{p_id:p.data});
 }else finish('Unknown action.');
 if(result.error){const messages:Record<string,string>={TIME_UNAVAILABLE:'An existing booking overlaps the tournament. Choose another time.',CAFE_CLOSED:'The café is closed during the selected period.',TOURNAMENT_UNAVAILABLE:'Another tournament overlaps that period.',OUTSIDE_HOURS:'Choose a time within café opening hours.',INVALID_EVENT_TIME:'Choose a future start and a later end.',INVALID_EVENT:'This record is no longer available.',INVALID_OFFER:'Check the offer validity dates and discount.'};finish(messages[result.error.message]||'Could not save. Check the details and v2.7 and v2.7.1 SQL migrations.');}
 finish('Saved successfully.',true);
}
