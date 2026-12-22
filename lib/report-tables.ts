import { durationLabel, localStamp, signedCents, sourceName, statusName, summarize, filterSessions, type ReportData, type ReportRange } from './report-domain';
export type Cell = string|number;
export type TableData = {title:string;headers:string[];rows:Cell[][];moneyCols:number[];widths:number[]};
export function reportTables(data:ReportData,range:ReportRange):TableData[]{
  const s=summarize(data),zone=data.timezone;
  return [
    {title:'Summary',headers:['Metric','Value'],moneyCols:[],widths:[44,32],rows:[
      ['From (inclusive)',range.from],['To (inclusive)',range.to],['Time zone',zone],['Generated at',localStamp(data.generated_at,zone)],['Session filter',range.status],['Currency','LKR'],
      ['Payments marked paid',s.cash.collected],['Payments marked unpaid (reversals)',s.cash.reversed],['Net recorded collections',s.cash.net],['Completed sessions',s.completed],['Total session duration',durationLabel(s.seconds)],['Completed-session charges',s.billed],['Currently paid on completed sessions',s.paid],['Currently unpaid on completed sessions',s.unpaid],['Missing payment records (charges)',s.missing],['Payment status events',s.cash.count],
      ['Basis','Collections: event date. Sessions: end date.'],['Note','Payment reversals are status changes, not confirmed refunds.'],['Note','Current balances are as of report generation, not historical month-end.']
    ]},
    {title:'Daily collections',headers:['Local date','Collected (LKR)','Reversed (LKR)','Net (LKR)','Events'],moneyCols:[1,2,3],widths:[18,22,22,22,12],rows:s.daily.map(x=>[x.label,x.collected,x.reversed,x.net,x.count])},
    {title:'Revenue breakdown',headers:['Group','Category','Collected (LKR)','Reversed (LKR)','Net (LKR)','Events'],moneyCols:[2,3,4],widths:[18,22,22,22,22,12],rows:[...s.sources.map(x=>['Booking source',x.label,x.collected,x.reversed,x.net,x.count]),...s.consoles.map(x=>['Console',x.label,x.collected,x.reversed,x.net,x.count]),...s.joysticks.map(x=>['Joysticks',x.label,x.collected,x.reversed,x.net,x.count])]},
    {title:'Completed sessions',headers:['Booking reference','Customer','Console','Source','Joysticks','Effective hourly rate (LKR)','Actual start','Actual end','Seconds','Charge (LKR)','Payment amount (LKR)','Current status','Paid at'],moneyCols:[5,9,10],widths:[40,27,12,15,12,19,25,25,15,20,23,20,25],rows:filterSessions(data,range.status).map(x=>[x.reference,x.customer_name||'Walk-in guest',x.room ? "Entire room" : `PS5 ${x.console_id}`,sourceName(x.source),x.room ? "Room package" : x.joysticks,Number(x.hourly_rate),localStamp(x.started_at,zone),localStamp(x.ended_at,zone),Number(x.seconds),Number(x.total_due),x.amount===null?'':Number(x.amount),statusName(x.status),x.paid_at?localStamp(x.paid_at,zone):''])},
    {title:'Payment events',headers:['Event ID','Booking reference','Customer','Console','Source','Joysticks','Event time','Action','Amount (LKR)','Net change (LKR)','Actor ID'],moneyCols:[8,9],widths:[18,40,27,12,15,12,25,23,20,23,40],rows:data.events.map(x=>[x.event_id,x.reference,x.customer_name||'Walk-in guest',x.room ? "Entire room" : `PS5 ${x.console_id}`,sourceName(x.source),x.room ? "Room package" : x.joysticks,localStamp(x.created_at,zone),x.status==='paid'?'Marked paid':'Marked unpaid / reversal',Number(x.amount),signedCents(x)/100,x.actor||''])}
  ];
}
