import type {SupabaseClient} from '@supabase/supabase-js'
import {simulationCustomer,simulationRpc} from './simulation.js'
import {projectSimulation,simulationReview,simulationStatement,type SimReport} from '../shared/simulation-projection.js'
import type {Config} from './providers.js'
export async function simulationProjection(db:SupabaseClient,owner:string,report:SimReport){
 const [d,p]=await Promise.all([db.from('destinations').select('id,kind,name,category,note,target_kobo,bank,account_number',{count:'exact'}).eq('user_id',owner).order('created_at').limit(501),db.from('profiles').select('expected_kobo,payday').eq('user_id',owner).single()])
 if(d.error||p.error||!d.data||!p.data||d.count!==d.data.length||d.data.length>500)throw Error('Incomplete simulation configuration')
 return projectSimulation(report,d.data,p.data)
}
export const simulationActions=new Set(['accounting','wallet-analytics','wallet-savings','wallet-beneficiaries','wallet-history','wallet-statement','wallet-split-history','wallet-split-review','wallet-split-run'])
export async function simulationInterface(db:SupabaseClient,owner:string,token:string,body:Record<string,unknown>,env:Config){
 const summary=await simulationCustomer(db,owner,token,{action:'simulation-summary'},env)
 if(summary.status!==200||summary.body.state!=='ready')return {status:summary.status===200?409:summary.status,body:summary.body}
 if(body.action==='wallet-split-run'){
  return simulationCustomer(db,owner,token,{action:'simulation-run',credit:body.payment,revision:body.revision,confirm:body.confirm},env)
 }
 const p=await simulationProjection(db,owner,summary.body)
 switch(body.action){
 case 'accounting':return {status:200,body:{mode:'wallet',state:'available',...p.analytics.balances,simulation_enabled:true}}
 case 'wallet-analytics':return {status:200,body:p.analytics}
 case 'wallet-savings':return {status:200,body:p.savings}
 case 'wallet-beneficiaries':return {status:200,body:p.beneficiaries}
 case 'wallet-history':return {status:200,body:p.history}
 case 'wallet-split-history':return {status:200,body:p.splits}
 case 'wallet-statement':return {status:200,body:simulationStatement(p.entries,body.start,body.end)}
 case 'wallet-split-review':{
  const open=p.credits.filter(c=>!c.run).sort((a,b)=>Date.parse(a.credited_at)-Date.parse(b.credited_at)||a.id.localeCompare(b.id))[0]
  if(!open)return {status:200,body:{state:'no_credit'}}
  const review=await simulationCustomer(db,owner,token,{action:'simulation-review',credit:open.id},env)
  return {status:review.status,body:simulationReview(review.body)}
 }
 default:return {status:400,body:{}}
 }
}
