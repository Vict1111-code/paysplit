import React,{useCallback,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {AdminWalletOverview} from '../../src/AdminWalletOverview'
import {AdminWalletRecords,type FinancialInspection} from '../../src/AdminWalletRecords'
import {WalletAnalytics} from '../../src/WalletAnalytics'
import {CustomerNotices} from '../../src/CustomerNotices'
import {DashboardDialog} from '../../src/DashboardHome'
import type {WalletOverview} from '../../shared/admin-wallet-overview'
import '../../src/style.css'
import '../../src/product.css'
import '../../src/finance.css'
import '../../src/admin.css'
import '../../src/customer-settings.css'

const owner='af000000-0000-4000-8000-000000000001'
const requestId='af000000-0000-4000-8000-000000000008'
const payment='af000000-0000-4000-8000-000000000009'
const created='2026-12-15T00:00:00Z'
const report:WalletOverview={state:'available',owners:1,frozen:0,net_received:'100000',receipts:1,salary:'75000',savings:'25000',reserved:'0',spendable:'75000',unresolved_payouts:0,unposted_credits:0,funding:{total:1,ready:0,submitting:0,unposted:0,cancelled:0,posted:1},recent_funding:[{id:requestId,customer:owner,amount:'100000',state:'confirmed',funding_cycle:'2026-12-01',created_at:created,posted:true}],recovery:{owners:1,unqueued:0,due:1,leased:0,expired:0,last_held:0,last_error:0,oldest_due_seconds:0}}
const records:Extract<FinancialInspection,{mode:'wallet'}>={mode:'wallet',analytics:{cycle:'2026-12-01',balances:{salary_kobo:'75000',savings_kobo:'25000',reserved_kobo:'0',spendable_kobo:'75000'},income:{expected:'100000',payday:25},targets:{configured:1,met:0},months:[]},savings:{totalKobo:'25000',destinations:[{id:'fixture-wallet',name:'Emergency savings',category:'Emergency',note:'',targetKobo:'100000',balanceKobo:'25000',progressBasisPoints:2500,contributionCount:1,recent:[]}]},history:{truncated:false,rows:[{reference:'deposit:'+payment,postedAt:created,kind:'salary',direction:'credit',amountKobo:'100000'}]},beneficiaries:{settledKobo:'0',reservedKobo:'0',postedFeeKobo:'0',beneficiaries:[{id:'fixture-beneficiary',name:'Family support',category:'Family',bank:'Fixture bank',accountSuffix:'0091',settledKobo:'0',reservedKobo:'0',postedFeeKobo:'0',operationCount:0,recent:[]}]},splits:{rows:[{payment,cycle:'2026-12-01',intent:'automatic',createdAt:created,source:'admin',gross:100000,net:100000,plannedRemainder:75000,lines:[{destination:'Emergency savings',priority:1,requested:25000,available:100000,state:'saved',reason:null}]}]}}
const notices=[{id:'deposit:wallet:fixture',message:'Confirmed salary credit',created_at:created,email_state:'sent'},{id:'done:wallet:fixture',message:'Salary split processed',created_at:created,email_state:'suppressed'},{id:'failed:wallet:fixture',message:'Transfer failed',created_at:created,email_state:'queued'}]
const analytics={cycle:'2026-12-01',balances:{mode:'wallet',state:'available',salary_kobo:'75000',savings_kobo:'25000',reserved_kobo:'0',spendable_kobo:'75000'},income:{expected:'100000',payday:25},targets:{configured:1,met:0},months:Array.from({length:6},(_,i)=>({cycle:'2026-'+String(i+7).padStart(2,'0')+'-01',payments:i===5?1:0,gross:i===5?'100000':'0',net:i===5?'100000':'0',saved:i===5?'25000':'0',sent:'0',fees:'0',rules:i===5?1:0,settled:i===5?1:0,skipped:0}))}
function Fixture(){
 const [analyticsMode,setAnalyticsMode]=useState('closed')
 const analyticsTransport=useCallback(async()=>analyticsMode==='invalid'?{...analytics,months:[]}:analyticsMode==='large'?{...analytics,months:analytics.months.map((m,i)=>i===5?{...m,gross:'900719925474099399',net:'900719925474099399'}:m)}:analytics,[analyticsMode])
 const [mode,setMode]=useState('available'),[noticeMode,setNoticeMode]=useState('available'),[ownerSeen,setOwnerSeen]=useState(''),[tab,setTab]=useState('Transactions'),[open,setOpen]=useState(false)
 const request=useCallback(async<T,>(action:string):Promise<T>=>{if(action!=='wallet_overview'||mode==='error')throw Error('Fixture failure');return (mode==='disabled'?{state:'disabled'}:mode==='invalid'?{...report,spendable:'1'}:report) as T},[mode])
 const transport=useCallback(async()=>{if(noticeMode==='error')throw Error('Fixture unavailable');return noticeMode==='empty'?[]:noticeMode==='invalid'?[...notices,notices[0]]:notices},[noticeMode])
 return <div className="workspace admin"><div className="adminBody"><h1>Final acceptance fixture</h1><p>All records synthetic; no network or payment actions.</p><label>Report fixture<select aria-label="Report fixture" value={mode} onChange={e=>setMode(e.target.value)}>{['available','disabled','error','invalid'].map(v=><option key={v}>{v}</option>)}</select></label>
 <AdminWalletOverview request={request} inspect={setOwnerSeen} showFunding={true}/><p>Inspected owner: {ownerSeen||'none'}</p>
 <nav aria-label="Inspection tabs">{['Transactions','Wallets','Beneficiaries'].map(t=><button key={t} aria-pressed={tab===t} onClick={()=>setTab(t)}>{t}</button>)}</nav><AdminWalletRecords data={records} tab={tab}/>
 <label>Inbox fixture<select aria-label="Inbox fixture" value={noticeMode} onChange={e=>setNoticeMode(e.target.value)}>{['available','empty','error','invalid'].map(v=><option key={v}>{v}</option>)}</select></label><button onClick={()=>setOpen(true)}>Open notification inbox</button>
 {open&&<DashboardDialog title="Notifications" close={()=>setOpen(false)}><CustomerNotices key={noticeMode} userId={owner} transport={transport}/></DashboardDialog>}
 <button onClick={()=>setAnalyticsMode('available')}>Open analytics fixture</button>
 {analyticsMode!=='closed'&&<section aria-label="Analytics fixture"><label>Analytics fixture state<select value={analyticsMode} onChange={e=>setAnalyticsMode(e.target.value)}><option value="available">available</option><option value="invalid">invalid</option><option value="large">large</option></select></label><WalletAnalytics key={analyticsMode} userId={owner} revision={0} onConfigure={()=>{}} onRules={()=>{}} transport={analyticsTransport}/></section>}
 </div></div>
}
createRoot(document.getElementById('root')!).render(<Fixture/>)
