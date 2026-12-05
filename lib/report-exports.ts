import 'server-only';
import { Workbook } from 'exceljs';
import { jsPDF } from 'jspdf';
import { autoTable } from 'jspdf-autotable';
import { reportTables, type Cell } from './report-tables';
import type { ReportData, ReportRange } from './report-domain';
export async function excelReport(data:ReportData,range:ReportRange):Promise<ArrayBuffer>{
 const wb=new Workbook();wb.creator='Level H Gaming Lounge';wb.created=new Date(data.generated_at);
 for(const table of reportTables(data,range)){
  const sheet=wb.addWorksheet(table.title,{views:[{state:'frozen',ySplit:1}]});
  sheet.columns=table.headers.map((header,i)=>({header,key:`c${i}`,width:table.widths[i]}));
  for(const row of table.rows) sheet.addRow(row); // Untrusted text stays a string, never an Excel formula.
  const head=sheet.getRow(1);head.height=27;head.font={bold:true,color:{argb:'FFFFFFFF'}};head.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF173A55'}};head.alignment={vertical:'middle',wrapText:true};
  if(table.title!=='Summary') sheet.autoFilter={from:{row:1,column:1},to:{row:Math.max(1,sheet.rowCount),column:table.headers.length}};
  for(const i of table.moneyCols) sheet.getColumn(i+1).numFmt='"LKR "#,##0.00;[Red]-"LKR "#,##0.00';
  sheet.eachRow((row,i)=>{if(i===1)return;row.alignment={vertical:'top',wrapText:true};row.height=32;if(i%2===0)row.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFF0F5FA'}};});
  if(table.title==='Summary'){sheet.getColumn(1).width=48;sheet.getColumn(2).width=75;for(const i of [8,9,10,13,14,15,16])sheet.getCell(i,2).numFmt='"LKR "#,##0.00;[Red]-"LKR "#,##0.00';}
 }
 const bytes=await wb.xlsx.writeBuffer();return Uint8Array.from(new Uint8Array(bytes)).buffer;
}
// Built-in PDF fonts support Latin text only. The print view and Excel retain full Unicode.
export const pdfCell=(c:Cell,monetary=false)=>typeof c==='number'?(monetary?c.toFixed(2):String(c)):c.replace(/[^\x20-\x7E\xA0-\xFF]/g,'?');
export function pdfReport(data:ReportData,range:ReportRange):ArrayBuffer{
 const doc=new jsPDF({orientation:'landscape',unit:'mm',format:'a4',compress:true});
 const tables=reportTables(data,range);
 const header=()=>{doc.setFont('helvetica','bold');doc.setFontSize(14);doc.setTextColor(24,48,72);doc.text('LEVEL H GAMING LOUNGE | FINANCIAL REPORT',10,12);doc.setFont('helvetica','normal');doc.setFontSize(9);doc.text(`${range.from} to ${range.to} (inclusive) | ${data.timezone} | Currency: LKR`,10,18);};
 for(let i=0;i<tables.length;i++){
  if(i>0)doc.addPage();const t=tables[i];
  autoTable(doc,{startY:32,margin:{top:32,bottom:14,left:10,right:10},head:[t.headers],body:t.rows.length?t.rows.map((row,k)=>row.map((c,j)=>pdfCell(c,t.moneyCols.includes(j)||(i===0&&j===1&&[6,7,8,11,12,13,14].includes(k))))):[['No records']],theme:'striped',styles:{font:'helvetica',fontSize:i>=3?6.3:9,cellPadding:i>=3?1.5:2.5,overflow:'linebreak',valign:'top'},headStyles:{fillColor:[23,58,85],textColor:[255,255,255]},rowPageBreak:'avoid',columnStyles:Object.fromEntries(t.moneyCols.map(n=>[n,{halign:'right' as const}])),didDrawPage:()=>{header();doc.setFontSize(11);doc.setFont('helvetica','bold');doc.text(t.title,10,26);}});
 }
 const pageCount=doc.getNumberOfPages();for(let p=1;p<=pageCount;p++){doc.setPage(p);doc.setFont('helvetica','normal');doc.setFontSize(7);doc.setTextColor(70,80,90);doc.text('Private business record. Unsupported characters appear as ?. Use Excel or Print / Save PDF for full text.',10,201);doc.text(`${p} / ${pageCount}`,287,201,{align:'right'});}
 return doc.output('arraybuffer');
}
