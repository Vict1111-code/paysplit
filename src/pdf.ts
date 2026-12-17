import pdfMake from 'pdfmake/build/pdfmake'
import fonts from 'pdfmake/build/vfs_fonts'
import type { Content, TDocumentDefinitions } from 'pdfmake/interfaces'
import { decimal, type Statement, type Entry } from '../shared/statement.ts'

pdfMake.addVirtualFileSystem(fonts)

function document(title:string,content:Content[]):TDocumentDefinitions {
  return {
    info:{title:'PaySplit • '+title},pageSize:'A4',pageMargins:[40,48,40,60],
    defaultStyle:{font:'Roboto',fontSize:10,color:'#122139',lineHeight:1.25},
    footer:(page,count)=>({text:'PaySplit sandbox    /    Test funds only    /    '+page+' of '+count,
      margin:[40,18],fontSize:9,color:'#485b72'}),
    content:[
      {text:'PaySplit   /   SANDBOX',color:'#08669c',bold:true,fontSize:13},
      {text:title,fontSize:24,bold:true,margin:[0,14,0,8]},
      ...content,
      {text:'Generated '+new Date().toISOString()+' • No real money moved.',fontSize:9,margin:[0,20,0,0]}
    ]
  }
}

export function statementPdf(s:Statement) {
  const header=['Date (WAT)','Movement and reference','Debit','Credit','Balance']
  return pdfMake.createPdf(document('Salary account statement',[
    {text:s.start+' to '+s.end+'   /   NGN   /   Posted entries only',margin:[0,0,0,18]},
    {columns:[['Opening',s.opening],['Credits',s.incoming],['Debits',s.outgoing],['Closing',s.closing]].map(([name,value])=>({
      stack:[String(name),{text:decimal(BigInt(value)),fontSize:12,bold:true}]
    })),margin:[0,0,0,20]},
    {layout:'lightHorizontalLines',fontSize:9,table:{headerRows:1,widths:[57,'*',75,75,75],
      body:[header.map(text=>({text,bold:true,fillColor:'#dcefff'})),...s.rows.map(r=>[
        r.day,{stack:[r.description,{text:r.reference,fontSize:7,color:'#485b72'}]},
        r.debit==='salary'?decimal(BigInt(r.amount_kobo)):'—',
        r.credit==='salary'?decimal(BigInt(r.amount_kobo)):'—',decimal(r.balance)
      ])]}},
    s.rows.length?'':'No posted movements in this period.'
  ]))
}

export function receiptPdf(row:Entry) {
  const [kind,id]=row.reference.split(':')
  const fields=[
    ['Movement',row.description],['Amount','NGN '+decimal(BigInt(row.amount_kobo))],
    ['Salary account',row.debit==='salary'?'Debit':'Credit'],
    ['Posted (WAT)',new Date(row.posted_at).toLocaleString('en-GB',{timeZone:'Africa/Lagos'})],
    ['Journal reference',row.reference],
    ...(kind==='payout'||kind==='return'?[['Provider reference','ps_'+id]]:[]),
    ['Status','Posted']
  ]
  return pdfMake.createPdf(document('Transaction receipt',[
    {layout:'lightHorizontalLines',table:{widths:[130,'*'],body:fields.map(([label,value])=>[
      {text:label,color:'#485b72',margin:[0,8,0,8]},{text:value,bold:true,margin:[0,8,0,8]}])}},
    'This receipt records one posted movement. Later reversals appear separately in the statement.'
  ]))
}

import {historyLabels,type HistoryEntry} from '../shared/wallet-history.ts'
import type {WalletStatement} from '../shared/wallet-statement.ts'
export function walletStatementPdf(s:WalletStatement){
 const d=(v:string)=>decimal(BigInt(v))
 return pdfMake.createPdf(document(s.simulation?'SIMULATION — salary ledger statement':'Wallet salary ledger statement',[
 {text:s.start+' to '+s.end+' / NGN / Posted entries only',margin:[0,0,0,14]},
 s.simulation?'Test funds only. Savings and beneficiary allocations are simulated. This is not proof of bank settlement.':'Internal savings allocations are salary ledger debits, not external transfers. Pending reservations are excluded. This is not a provider wallet balance statement.',
 {columns:[['Opening',s.openingKobo],['Credits',s.incomingKobo],['Debits',s.outgoingKobo],['Closing',s.closingKobo]].map(([name,value])=>({
 stack:[name,{text:d(value),fontSize:12,bold:true}]
 })),margin:[0,14,0,18]},
 {layout:'lightHorizontalLines',fontSize:9,table:{headerRows:1,widths:[57,'*',75,75,75],body:[
 ['Date (WAT)','Movement and reference','Debit','Credit','Balance'].map(text=>({text,bold:true,fillColor:'#dcefff'})),
 ...s.rows.map(r=>[r.day,{stack:[historyLabels[r.kind],{text:r.reference,fontSize:7,color:'#485b72'}]},
 r.direction==='debit'?d(r.amountKobo):'—',r.direction==='credit'?d(r.amountKobo):'—',d(r.balanceKobo)])]}},
 s.rows.length?'':'No posted movements in this period.'
 ]))
}
export function walletEntryPdf(r:HistoryEntry){
 const fields=[['Movement',historyLabels[r.kind]],['Amount','NGN '+decimal(BigInt(r.amountKobo))],
 ['Salary ledger',r.direction==='debit'?'Debit':'Credit'],['Posted (WAT)',new Date(r.postedAt).toLocaleString('en-GB',{timeZone:'Africa/Lagos'})],
 ['Journal reference',r.reference],['Status',r.simulation?'Simulated — no bank settlement':'Posted']]
 return pdfMake.createPdf(document(r.simulation?'SIMULATION — transaction receipt':'Wallet journal receipt',[
 {layout:'lightHorizontalLines',table:{widths:[130,'*'],body:fields.map(([label,value])=>[
 {text:label,color:'#485b72',margin:[0,8,0,8]},{text:value,bold:true,margin:[0,8,0,8]}])}},
 r.simulation?'Test receipt only. No real money moved or bank settlement occurred.':'Records a posted journal movement only; not proof of bank settlement. Later reversals appear separately.'
 ]))
}

import type {SimulationReport} from './SimulationPanel'
export function simulationStatementPdf(s:SimulationReport){
 const rows:string[][]=[]
 for(const c of s.credits){
  rows.push([new Date(c.credited_at).toLocaleDateString('en-GB',{timeZone:'Africa/Lagos'}),'Simulated salary credit\n'+c.id,decimal(BigInt(c.amount_kobo)),'Simulated'])
  if(c.run)for(const l of c.allocations)rows.push([new Date(c.run.executed_at).toLocaleDateString('en-GB',{timeZone:'Africa/Lagos'}),l.destination_name+' / '+l.destination_kind+'\n'+c.id,decimal(BigInt(l.amount_kobo)),l.status==='planned'?'Simulated completed':l.status])
 }
 return pdfMake.createPdf(document('SIMULATION — test statement',[
  'Not a bank statement or proof of settlement. No real funds or external bank credits. All amounts in NGN; simulated fees are zero.',
  {columns:[['Received',s.received_kobo],['Available',s.available_kobo],['Savings',s.savings_kobo],['Beneficiaries',s.beneficiary_kobo]].map(([name,value])=>({stack:[name,{text:decimal(BigInt(value)),bold:true,fontSize:12}]})),margin:[0,14,0,18]},
  s.truncated?'Latest 200 deposits only. Totals cover all simulated deposits.':'All recorded simulated deposits.',
  {layout:'lightHorizontalLines',fontSize:9,table:{headerRows:1,widths:[60,'*',75,95],body:[['Date (WAT)','Movement / reference','Amount','Status'].map(text=>({text,bold:true,fillColor:'#dcefff'})),...rows]}},
  'Simulated statement for assessment use only.'
 ]))
}
