import 'server-only';
import {configured,service} from './supabase';
export type Tournament={id:string;title:string;game:string;description:string;start_at:string;end_at:string;capacity:number;entry_fee:number;cancelled:boolean};
export type Offer={code:string;title:string;description:string;percent:number;start_at:string;end_at:string;enabled:boolean;booking_scope:OfferScope};
export type OfferScope='single'|'room'|'both';
export const offerScopeLabel=(scope:OfferScope)=>scope==='single'?'Single PS5 only':scope==='room'?'Entire room only':'Both booking types';
export async function readPublicEvents():Promise<{tournaments:Tournament[];offers:Offer[];available:boolean}> {
 if(!configured())return {tournaments:[],offers:[],available:false};
 try{const db=service(), now=new Date().toISOString();const [t,o]=await Promise.all([db.from('tournaments').select('id,title,game,description,start_at,end_at,capacity,entry_fee,cancelled').eq('cancelled',false).gt('end_at',now).order('start_at').limit(100),db.from('promotional_offers').select('code,title,description,percent,start_at,end_at,enabled,booking_scope').eq('enabled',true).gt('end_at',now).order('start_at').limit(100)]);
 if(t.error||o.error)return {tournaments:[],offers:[],available:false};return {tournaments:t.data as Tournament[],offers:o.data as Offer[],available:true};}catch{return {tournaments:[],offers:[],available:false};}
}
