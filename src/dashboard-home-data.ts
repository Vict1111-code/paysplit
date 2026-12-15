import {client} from './client'
import {parseAnalytics} from '../shared/wallet-analytics.ts'
import {parseHistory} from '../shared/transaction-directory.ts'
import {historyLabels} from '../shared/wallet-history.ts'
import {kobo,legacyMonths,cycles,type Home,type Item,type Wallet} from '../shared/dashboard-home.ts'
type Legacy={wallets:bigint,remaining:bigint,reserved:bigint,payday?:number,status:{bank:string|null,account_name:string|null,account_number:string|null}|null}
export async function loadHome(owner:string,mode:'legacy'|'wallet',legacy?:Legacy):Promise<Home>{
 const c=client!
 const {data:{session}}=await c.auth.getSession()
 if(!session||session.user.id!==owner)throw Error('Sign in again')
 async function api(action:string){const r=await fetch('/api/payments',{method:'POST',headers:{Authorization:'Bearer '+session!.access_token,'Content-Type':'application/json'},body:JSON.stringify({action})});if(!r.ok)throw Error('Dashboard unavailable');return r.json()}
 const [notes,rules]=await Promise.all([c.from('notifications').select('message').eq('user_id',owner).order('created_at',{ascending:false}).limit(5),c.from('split_rules').select('destination_id',{count:'exact',head:true}).eq('user_id',owner).eq('status','active')])
 if(notes.error||rules.error||rules.count===null)throw Error('Dashboard unavailable')
 const common={notices:notes.data.map(n=>String(n.message)),rules:rules.count}
 if(mode==='wallet'){
  const [raw,s,h,a]=await Promise.all([api('wallet-analytics'),api('wallet-savings'),api('wallet-history'),api('wallet-salary-account')])
  const d=parseAnalytics({...raw,balances:{...raw.balances,mode:'wallet',state:'available'}})
  if(!Array.isArray(s.destinations)||!Array.isArray(a.accounts)||!a.accounts.length)throw Error('Incomplete dashboard')
  const wallets:Wallet[]=s.destinations.map((w:any)=>({id:String(w.id),name:String(w.name),category:String(w.category),balance:kobo(w.balanceKobo),target:w.targetKobo===null?null:kobo(w.targetKobo)}))
  if(wallets.reduce((n,w)=>n+w.balance,0n)!==kobo(d.balances.savings_kobo))throw Error('Savings changed. Refresh.')
  return {...common,balance:kobo(d.balances.spendable_kobo),reserved:kobo(d.balances.reserved_kobo),savings:kobo(d.balances.savings_kobo),payday:d.income.payday,months:d.months.map(m=>({cycle:m.cycle,net:kobo(m.net),saved:kobo(m.saved),sent:kobo(m.sent),fees:kobo(m.fees)})),wallets,accounts:a.accounts.filter((x:any)=>typeof x.bank==='string'&&typeof x.accountName==='string'&&/^\d{10}$/.test(x.accountNumber)),activity:parseHistory(h).rows.slice(0,25).map(r=>({id:r.reference,label:(r.simulation?'Simulated ':'')+(r.destination??historyLabels[r.kind]),kind:r.kind==='saving'?'wallet':r.kind==='salary'?'salary':r.kind.includes('fee')?'fee':'beneficiary',date:r.postedAt,state:r.simulation?'simulated':'posted',amount:kobo(r.amountKobo),direction:r.direction}))}
 }
 if(!legacy)throw Error('Account unavailable')
 const periods=cycles()
 const [cr,d,b,r,s]=await Promise.all([c.from('salary_credits').select('id,cycle,amount',{count:'exact'}).eq('user_id',owner).gte('cycle',periods[0]).lte('cycle',periods[5]).limit(501),c.from('destinations').select('id,name,category,target_kobo',{count:'exact'}).eq('user_id',owner).eq('kind','wallet').order('created_at').limit(201),c.from('wallet_balances').select('wallet_id,balance',{count:'exact'}).limit(201),c.from('allocations').select('id,label,kind,created_at,requested,state').eq('user_id',owner).order('created_at',{ascending:false}).limit(25),c.from('salary_credits').select('id,paid_at,amount').eq('user_id',owner).order('paid_at',{ascending:false}).limit(25)])
 if(cr.error||d.error||b.error||r.error||s.error||cr.count!==cr.data.length||d.count!==d.data.length||b.count!==b.data.length||cr.data.length>500||d.data.length>200||b.data.length>200)throw Error('Incomplete dashboard')
 const entries=[]
 for(let i=0;i<cr.data.length;i+=50){
  const q=await c.from('allocations').select('credit_id,kind,state,requested',{count:'exact'}).eq('user_id',owner).in('credit_id',cr.data.slice(i,i+50).map(x=>x.id)).limit(1000)
  if(q.error||q.count!==q.data.length)throw Error('Incomplete allocation history')
  entries.push(...q.data)
 }
 const amounts=new Map(b.data.map(w=>[w.wallet_id,kobo(w.balance)]))
 const wallets:Wallet[]=d.data.map(w=>({id:w.id,name:w.name,category:w.category,balance:amounts.get(w.id)??0n,target:w.target_kobo===null?null:kobo(w.target_kobo)}))
 if(wallets.reduce((n,w)=>n+w.balance,0n)!==legacy.wallets)throw Error('Savings changed. Refresh.')
 const activity:Item[]=[...r.data.map(x=>({id:x.id,label:x.label,kind:x.kind,date:x.created_at,state:x.state,amount:kobo(x.requested),direction:x.state==='succeeded'?'debit':'none'})),...s.data.map(x=>({id:x.id,label:'Salary credit',kind:'salary',date:x.paid_at,state:'posted',amount:kobo(x.amount),direction:'credit'}))].sort((a,b)=>Date.parse(b.date)-Date.parse(a.date)).slice(0,25)
 const a=legacy.status
 return {...common,balance:legacy.remaining,reserved:legacy.reserved,savings:legacy.wallets,payday:legacy.payday??null,months:legacyMonths(periods,cr.data,entries),wallets,activity,accounts:a?.bank&&a.account_name&&a.account_number?[{bank:a.bank,accountName:a.account_name,accountNumber:a.account_number}]:[]}
}
