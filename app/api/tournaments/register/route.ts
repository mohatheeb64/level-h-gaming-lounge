import {z} from 'zod';
import {body,guard,json} from '@/lib/api';
import {service} from '@/lib/supabase';
export async function POST(req:Request){try{
 const g=await guard(req,'tournament-registration',10);if(g)return g;
 const p=z.object({id:z.uuid(),name:z.string().trim().min(2).max(100),phone:z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/)}).safeParse(await body(req));
 if(!p.success)return json({error:'Check your registration details.'},400);
 const {data,error}=await service().rpc('register_tournament',{p_id:p.data.id,p_name:p.data.name,p_phone:p.data.phone});
 if(error){const messages:Record<string,string>={REGISTRATION_CLOSED:'Registration is closed.',TOURNAMENT_FULL:'All tournament places are taken.',ALREADY_REGISTERED:'This phone number is already registered. Contact the café to make changes.',INVALID_CUSTOMER:'Check your name and phone number.'};return json({error:messages[error.message]||'Registration unavailable. Please try again.'},messages[error.message]?409:503);}
 return json({reference:data},201);
}catch{return json({error:'Invalid request or service unavailable.'},400);}}
