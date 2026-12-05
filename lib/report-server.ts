import 'server-only';
import { authClient, configured, service } from './supabase';
import { dateInZone } from './domain';
import { parseRange, type Query, type ReportData } from './report-domain';
export async function reportAdmin(){
  if(!configured())return false;
  const db=await authClient();const {data:{user},error}=await db.auth.getUser();if(error||!user)return false;
  const profile=await db.from('admin_profiles').select('id').eq('id',user.id).maybeSingle();return !profile.error&&!!profile.data;
}
export async function reportContext(q:Query){
  const db=service();const cfg=await db.from('cafe_settings').select('timezone').eq('id',1).single();
  if(cfg.error||!cfg.data)throw new Error('Could not read café settings.');
  const today=dateInZone(cfg.data.timezone),range=parseRange(q,today);
  return {today,range};
}
export async function fetchReport(from:string,to:string):Promise<ReportData>{
  const {data,error}=await service().rpc('financial_report',{p_from:from,p_to:to});
  if(error){if(error.message.includes('REPORT_TOO_LARGE'))throw new Error('Too many records. Choose a shorter date range.');throw new Error('Could not load reports. Check that the v1.9 reporting migration has been applied.');}
  if(!data||!Array.isArray(data.sessions)||!Array.isArray(data.events))throw new Error('Unexpected report data.');
  return data as ReportData;
}
