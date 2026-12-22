import { authClient, configured, service } from '@/lib/supabase';
import { dbError, json } from '@/lib/api';
import { isPackageDuration } from '@/lib/domain';
export const dynamic = 'force-dynamic';
export async function GET(req: Request) {
    try {
        if (!configured()) return json({error:'Database unavailable.'},503);
        const db=await authClient();
        const {data:{user},error:authError}=await db.auth.getUser();
        if(authError||!user) return json({error:'Sign in again.'},401);
        const {data:admin,error:profileError}=await db.from('admin_profiles').select('id').eq('id',user.id).maybeSingle();
        if(profileError) return json({error:'Could not verify administrator.'},503);
        if(!admin) return json({error:'Administrator access required.'},403);
        const q=new URL(req.url).searchParams;
        const consoleId=Number(q.get('console')),duration=Number(q.get('duration'));
        if(![1,2].includes(consoleId)||!isPackageDuration(duration)) return json({error:'Invalid walk-in details.'},400);
        const {data,error}=await service().rpc('check_walkin_controllers',{p_console:consoleId,p_duration:duration});
        return error?dbError(error):json(data);
    } catch {return json({error:'Controller availability temporarily unavailable.'},503);}
}
