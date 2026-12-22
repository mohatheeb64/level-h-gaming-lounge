export type PaymentStatus = 'all' | 'paid' | 'unpaid' | 'missing';
export type ReportRange = {from:string;to:string;status:PaymentStatus};
export type ReportSession = {session_id:string;reference:string;customer_name:string|null;console_id:number;room?:boolean;source:'online'|'walk_in';joysticks:number;hourly_rate:number;started_at:string;ended_at:string;seconds:number;total_due:number;amount:number|null;status:'paid'|'unpaid'|null;paid_at:string|null};
export type ReportEvent = {event_id:string;session_id:string;reference:string;customer_name:string|null;console_id:number;room?:boolean;source:'online'|'walk_in';joysticks:number;created_at:string;status:'paid'|'unpaid';amount:number;actor:string|null};
export type ReportData = {timezone:string;generated_at:string;sessions:ReportSession[];events:ReportEvent[]};
export type Query = Record<string,string|string[]|undefined>;
export const dateLabel = (d:Date) => d.toISOString().slice(0,10);
const parseDay = (x:unknown) => {if(typeof x!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(x)||x<'1900-01-01'||x>'9998-12-31') return null;const t=Date.parse(x+'T00:00:00Z');return Number.isFinite(t)&&dateLabel(new Date(t))===x?t:null;};
export function presetRanges(today:string) {
  const t=parseDay(today);if(t===null)throw new Error('Invalid local date');
  const d=new Date(t), y=d.getUTCFullYear(),m=d.getUTCMonth();
  const date=(year:number,month:number,day:number)=>dateLabel(new Date(Date.UTC(year,month,day)));
  const monday=t-((d.getUTCDay()+6)%7)*86400000;
  return [{name:'Today',from:today,to:today},{name:'This week',from:dateLabel(new Date(monday)),to:dateLabel(new Date(monday+6*86400000))},{name:'This month',from:date(y,m,1),to:date(y,m+1,0)},{name:'Last month',from:date(y,m-1,1),to:date(y,m,0)},{name:'This year',from:date(y,0,1),to:date(y,11,31)},{name:'Last year',from:date(y-1,0,1),to:date(y-1,11,31)}];
}
export function parseRange(q:Query,today:string):ReportRange|null {
  const def=presetRanges(today)[2];const from=q.from??def.from,to=q.to??def.to,status=q.status??'all';
  const a=parseDay(from),b=parseDay(to);
  if(typeof from!=='string'||typeof to!=='string'||a===null||b===null||b<a||b-a>365*86400000||typeof status!=='string'||!['all','paid','unpaid','missing'].includes(status))return null;
  return {from,to,status:status as PaymentStatus};
}
export const cents=(x:number|null)=>Math.round(Number(x??0)*100);
export const localDay=(stamp:string,zone:string)=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(stamp)).map(x=>[x.type,x.value]));return `${p.year}-${p.month}-${p.day}`;};
export const localStamp=(stamp:string|null,zone:string)=>stamp?new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(new Date(stamp)):'—';
export const sourceName=(s:string)=>s==='online'?'Online':'Walk-in';
export const statusName=(s:string|null)=>s==='paid'?'Paid':s==='unpaid'?'Unpaid':'Missing payment';
export const durationLabel=(seconds:number)=>{const s=Math.max(0,Math.floor(seconds));return `${Math.floor(s/3600)}h ${Math.floor(s%3600/60)}m ${s%60}s`;};
export const signedCents=(e:ReportEvent)=>e.status==='paid'?cents(e.amount):-cents(e.amount);
export const filterSessions=(data:ReportData,status:PaymentStatus)=>data.sessions.filter(s=>status==='all'||(status==='missing'?s.status===null:s.status===status));
function eventTotals(rows:ReportEvent[]) {let collected=0,reversed=0;for(const e of rows){if(e.status==='paid')collected+=cents(e.amount);else reversed+=cents(e.amount);}return {collected:collected/100,reversed:reversed/100,net:(collected-reversed)/100,count:rows.length};}
export function summarize(data:ReportData) {
  const cash=eventTotals(data.events);let billed=0,paid=0,unpaid=0,missing=0,seconds=0;
  for(const s of data.sessions){billed+=cents(s.total_due);seconds+=Number(s.seconds);if(s.status==='paid')paid+=cents(s.amount);else if(s.status==='unpaid')unpaid+=cents(s.amount);else missing+=cents(s.total_due);}
  const breakdown=(label:string,filter:(e:ReportEvent)=>boolean)=>({label,...eventTotals(data.events.filter(filter))});
  const days=new Map<string,ReportEvent[]>();for(const e of data.events){const k=localDay(e.created_at,data.timezone);const rows=days.get(k)||[];rows.push(e);days.set(k,rows);}
  return {cash,billed:billed/100,paid:paid/100,unpaid:unpaid/100,missing:missing/100,seconds,completed:data.sessions.length,
    daily:[...days.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([label,rows])=>({label,...eventTotals(rows)})),
    sources:[breakdown('Online',e=>e.source==='online'),breakdown('Walk-in',e=>e.source==='walk_in')],
    consoles:[...[1,2].map(n=>breakdown(`PS5 ${n}`,e=>!e.room&&e.console_id===n)),breakdown("Entire room",e=>!!e.room)],joysticks:[...[1,2,3,4].map(n=>breakdown(`${n} joystick${n===1?'':'s'}`,e=>!e.room&&e.joysticks===n)),breakdown("Entire room",e=>!!e.room)]};
}
export function rangeParams(r:ReportRange) {return new URLSearchParams({from:r.from,to:r.to,status:r.status}).toString();}
export function pageNumber(value:unknown,total:number,size=25){const n=typeof value==='string'&&/^\d+$/.test(value)?Number(value):1;return Math.max(1,Math.min(Math.max(1,Math.ceil(total/size)),Number.isFinite(n)?n:1));}
