import React,{useState} from 'react'
import {createRoot} from 'react-dom/client'
import {DestinationActivity,DestinationDetail,savingsActivity,payoutActivity} from '../../src/DestinationActivity'
import type {SavingsView} from '../../shared/wallet-savings'
import type {BeneficiaryView} from '../../shared/wallet-beneficiaries'
import {DestinationDirectory} from '../../src/DestinationDirectory'
import type {Destination,PlanRule} from '../../shared/plan'
import '../../src/style.css'
import '../../src/product.css'
import '../../src/finance.css'
const d=(id:string,kind:Destination['kind'],name:string,category:string,target:number|null=null):Destination=>({id,kind,name,category,note:'',target_kobo:target,bank:kind==='beneficiary'?'Fixture Bank':null,account_number:kind==='beneficiary'?'0000000091':null,account_name:kind==='beneficiary'?'Fixture Person':null})
const destinations=[d('a','wallet','Emergency fund','Emergency',100000),d('b','wallet','Rent fund','Rent',50000),d('c','beneficiary','Family support','Family'),...Array.from({length:11},(_,i)=>d('x'+i,'beneficiary','Recipient '+i,'Bills'))]
const rules:PlanRule[]=[{destination_id:'c',name:'Family',kind:'fixed',amount:10000,priority:1,status:'paused',created_at:'2026-12-14'}]
const report:SavingsView={totalKobo:'95000',destinations:[{id:'a',name:'Emergency fund',category:'Emergency',note:'',targetKobo:'100000',balanceKobo:'25000',progressBasisPoints:2500,contributionCount:1,recent:[{reference:'saving:fixture:a',postedAt:'2026-12-14T12:00:00Z',kind:'saving',direction:'debit',amountKobo:'25000'}]},{id:'b',name:'Rent fund',category:'Rent',note:'',targetKobo:'50000',balanceKobo:'70000',progressBasisPoints:10000,contributionCount:1,recent:[{reference:'saving:fixture:b',postedAt:'2026-12-15T01:00:00Z',kind:'saving',direction:'debit',amountKobo:'70000'}]}]}
const beneficiary:BeneficiaryView={id:'c',name:'Family support',category:'Family',bank:'Fixture Bank',accountSuffix:'0091',settledKobo:'10000',reservedKobo:'22000',postedFeeKobo:'1000',operationCount:2,recent:[{id:'fixture-pending',state:'pending',principalKobo:'20000',feeBudgetKobo:'2000',observedFeeKobo:'1000',postedFeeKobo:'0',claimedAt:'2026-12-15T01:00:00Z'},{id:'fixture-settled',state:'succeeded',principalKobo:'10000',feeBudgetKobo:'1000',observedFeeKobo:'1000',postedFeeKobo:'1000',claimedAt:'2026-12-14T12:00:00Z'}]}
const rows=savingsActivity(report),balances={a:25000n,b:70000n}
function Fixture(){const [kind,setKind]=useState<Destination['kind']>('wallet'),[action,setAction]=useState(''),[selected,setSelected]=useState('')
 const d=destinations.find(d=>d.id===selected)
 const act=(a:string,id:string)=>{setAction(a+':'+id);if(a==='activity')setSelected(id)}
 return <div className="workspace"><section className="finance"><p role="status">Action: {action}</p>{d?<DestinationDetail key={d.id} destination={d} rule={rules.find(r=>r.destination_id===d.id)} balance={balances[d.id as keyof typeof balances]??0n} rows={d.kind==='wallet'?rows.filter(r=>r.destinationId===d.id):payoutActivity(d,beneficiary,[])} beneficiary={d.kind==='beneficiary'?beneficiary:undefined} settled={10000n} loaded={true} busy={false} error="" scope="Synthetic history" onBack={()=>setSelected('')} onEdit={()=>act(d.kind,d.id)} onRule={()=>act('rule',d.id)}/>:<><DestinationDirectory key={kind} kind={kind} destinations={destinations} rules={rules} balances={balances} busy={false} setup={false} onKind={setKind} onAction={act}/>{kind==='wallet'&&<DestinationActivity title="All Wallet Activity" rows={rows} scope="Latest 25 posted contributions per wallet" onDetails={id=>act('activity',id)}/>}</>}</section></div>}
createRoot(document.getElementById('root')!).render(<Fixture/>)
