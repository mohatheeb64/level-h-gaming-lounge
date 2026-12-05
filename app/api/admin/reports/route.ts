import { reportAdmin, reportContext, fetchReport } from '@/lib/report-server';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const headers={'Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow'};
const fail=(message:string,status:number)=>new Response(message,{status,headers:{...headers,'Content-Type':'text/plain; charset=utf-8'}});
export async function GET(req:Request){
 try{
  if(!await reportAdmin())return fail('Administrator sign-in required.',403);
  const params=new URL(req.url).searchParams;
  if(['from','to','status','format'].some(k=>params.getAll(k).length>1))return fail('Invalid report parameters.',400);
  const format=params.get('format');if(format!=='xlsx'&&format!=='pdf')return fail('Choose xlsx or pdf.',400);
  const {range}=await reportContext(Object.fromEntries(params));if(!range)return fail('Invalid date range or status. Select up to 366 days.',400);
  const data=await fetchReport(range.from,range.to);
  const {excelReport,pdfReport}=await import('@/lib/report-exports');
  const body=format==='xlsx'?await excelReport(data,range):pdfReport(data,range);
  return new Response(body,{headers:{...headers,'Content-Type':format==='xlsx'?'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':'application/pdf','Content-Disposition':`attachment; filename="LevelH_${range.from}_${range.to}.${format}"`}});
 }catch(e){if(e instanceof Error&&e.message.includes('Choose a shorter date range'))return fail('Too many records. Choose a shorter date range.',413);console.error('Level H report export failed');return fail('Report export failed. Check the reporting migration and installed export packages, or select a shorter date range.',503);}
}
