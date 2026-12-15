import {AccountLoadError,readAccountWithRetry,retryableAccountStatus} from '../shared/account-bootstrap.ts'
import {CustomerNotices} from './CustomerNotices'
import {DashboardHome,DashboardDialog} from './DashboardHome'
import {loadHome} from './dashboard-home-data'
import {WalletAnalytics} from './WalletAnalytics'
import {WalletSplitRuns} from './WalletSplitRuns'
import {SalarySetup} from './SalarySetup'
import {NativeKyc} from './NativeKyc'
import {WalletSalaryAccount} from './WalletSalaryAccount'
import {WalletHistoryView} from './WalletHistoryView'
import React, { useCallback, useEffect, useState, useRef } from 'react'
import type { User } from '@supabase/supabase-js'
import { Statements } from './Statements'
import { Activity } from './Activity'
import { Finance } from './Finance'
import './finance.css'
import './kyc.css'
import { client } from './client'

type Status = {
  state: 'started' | 'pending' | 'failed' | 'verified' | 'active'
  method: 'bvn' | 'nin'
  account_number: string | null
  bank: string | null
  account_name: string | null
}

export function Dashboard({ user, profile }: { user: User, profile: () => void }) {
  const [homeDialog,setHomeDialog]=useState<'account'|'activity'|'notifications'|'onboarding'|'analytics'>()
  const [createWallet,setCreateWallet]=useState(false)
  const [analyticsRevision,setAnalyticsRevision]=useState(0)
  const [salarySetup,setSalarySetup]=useState(false)
  const [page,setPage] = useState<'dashboard'|'wallet'|'rules'|'transactions'>('dashboard')
  const [data, setData] = useState<{ profile: boolean, status: Status | null, payday?: number, wallets: bigint, received: bigint, allocated: bigint, remaining: bigint, reserved: bigint }>()
  const [accounting,setAccounting] = useState<{mode:'legacy'|'frozen'|'wallet',salary_kobo?:string,savings_kobo?:string,reserved_kobo?:string,spendable_kobo?:string,onboarding?:boolean}>()
  const [method, setMethod] = useState('bvn')
  const [message, setMessage] = useState('')
  const [loadingAccount,setLoadingAccount]=useState(true)
  const [accountError,setAccountError]=useState(false)
  const accountRequest=useRef<Promise<void>|null>(null)
  const [busy, setBusy] = useState(false)
  const [canRestart, setCanRestart] = useState(false)
  const [nativeKyc,setNativeKyc]=useState(false)
  const inFlight = useRef(false)
  const autoCheckedAt = useRef(0)
  const load = useCallback(():Promise<void> => {
    if(accountRequest.current)return accountRequest.current
    setLoadingAccount(true);setAccountError(false)
    const request=readAccountWithRetry(async()=>{
      const {data:{session},error}=await client!.auth.getSession()
      if(error||!session||session.user.id!==user.id)throw new AccountLoadError(false)
      let response:Response
      try{response=await fetch('/api/payments',{method:'POST',headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},body:JSON.stringify({action:'accounting'}),signal:AbortSignal.timeout(10000)})}
      catch{throw new AccountLoadError(true)}
      if(!response.ok)throw new AccountLoadError(retryableAccountStatus(response.status))
      const mode=await response.json()
      if(!['legacy','frozen','wallet'].includes(mode?.mode))throw new AccountLoadError(false)
      const enrolling=mode.mode==='frozen'&&mode.onboarding===true
      if(mode.mode==='legacy'||enrolling){
        const [p,k,balances,summary]=await Promise.all([
          client!.from('profiles').select('payday').eq('user_id',user.id).maybeSingle(),
          client!.from('onboarding').select('method,state,account_number,bank,account_name').eq('user_id',user.id).maybeSingle(),
          mode.mode==='legacy'?client!.from('wallet_balances').select('balance'):Promise.resolve({data:[],error:null,status:200}),
          mode.mode==='legacy'?client!.from('salary_summary').select('*').eq('user_id',user.id).maybeSingle():Promise.resolve({data:null,error:null,status:200})
        ])
        const failed=[p,k,balances,summary].filter(r=>r.error)
        if(failed.length)throw new AccountLoadError(failed.every(r=>retryableAccountStatus(r.status)||r.status===0))
        const legacy=mode.mode==='legacy'
        setData({received:legacy?BigInt(summary.data?.received??0):0n,allocated:legacy?BigInt(summary.data?.allocated??0):0n,remaining:legacy?BigInt(summary.data?.remaining??0):0n,reserved:legacy?BigInt(summary.data?.reserved??0):0n,wallets:legacy?balances.data!.reduce((sum,b)=>sum+BigInt(b.balance),0n):0n,profile:!!p.data,status:k.data,payday:p.data?.payday})
        if(k.data)setMethod(k.data.method)
        if(enrolling)setPage('dashboard')
      }else setData(undefined)
      setAccounting(mode);setAnalyticsRevision(n=>n+1)
    }).catch(e=>{setAccounting(undefined);setData(undefined);setAccountError(true);throw e}).finally(()=>{setLoadingAccount(false);accountRequest.current=null})
    accountRequest.current=request
    return request
  }, [user.id])

  useEffect(() => {
    void load().catch(()=>{})
  }, [load])

  async function act(action: 'start' | 'check' | 'restart' | 'payday', day?: number) {
    if (inFlight.current) return
    inFlight.current = true
    setMessage('')
    setBusy(true)
    try {
      if (action === 'payday') {
        const saved = await client!.from('profiles').update({ payday: day }).eq('user_id', user.id)
          .select('payday').single()
        if (saved.error) throw saved.error
        setMessage('Expected payday saved.')
      } else {
        const { data: { session } } = await client!.auth.getSession()
        if (!session || session.user.id !== user.id) throw Error()
        const response = await fetch('/api/onboarding', {
          method: 'POST', headers: { Authorization: 'Bearer ' + session.access_token,
            'Content-Type': 'application/json' }, body: JSON.stringify({ action, method })
        })
        if (!response.headers.get('content-type')?.includes('application/json')) {
          setMessage('Verification requires the PaySplit API. Use the server-enabled sandbox.')
          return
        }
        const result = await response.json()
        setCanRestart(result.canRestart === true)
        setMessage(result.message ?? (result.state === 'pending' ? 'Verification is still in progress.' : result.state === 'failed' ? 'Verification unsuccessful. Start a new check.' : ''))
        if (!response.ok && !result.message) throw Error()
      }
      await load()
    } catch {
      setMessage('Unable to save or check your progress. Check your connection and try again.')
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  const enrolling=accounting?.mode==='frozen'&&accounting.onboarding===true
  const status = accounting?.mode==='legacy'||enrolling?data?.status:undefined
  useEffect(() => {
    if (nativeKyc || !status || !['started','pending','verified'].includes(status.state)) return
    const refresh = () => {
      if (document.visibilityState !== 'visible' || inFlight.current) return
      if (Date.now() - autoCheckedAt.current >= 30_000) {
        autoCheckedAt.current = Date.now()
        void act('check')
      } else void load().catch(() => {})
    }
    window.addEventListener('focus', refresh)
    const timer = window.setInterval(refresh, 15000)
    return () => { window.removeEventListener('focus', refresh); window.clearInterval(timer) }
  }, [status?.state, load,nativeKyc])
  const active = status?.state === 'active'
  const verified = status?.state === 'verified'
  const first = user.user_metadata.first_name

  const mode=accounting?.mode==='wallet'?'wallet':'legacy'
  const homeLoad=useCallback(()=>loadHome(user.id,mode,data),[user.id,mode,data])
  const go=(p:typeof page)=>{setCreateWallet(false);setPage(p);if(p==='dashboard')void load().catch(()=>{})}
  const ready=mode==='wallet'||!!active,hasProfile=mode==='wallet'||!!data?.profile
  const actions={configure:()=>setSalarySetup(true),create:()=>{setCreateWallet(true);setPage('wallet')},transactions:()=>go('transactions'),rules:()=>go('rules'),wallets:()=>go('wallet'),account:()=>setHomeDialog('account'),activity:()=>setHomeDialog('activity'),notifications:()=>setHomeDialog('notifications'),onboard:()=>setHomeDialog('onboarding')}
  const name=typeof first==='string'?first.trim().replace(/^./,c=>c.toUpperCase()):''
  const permitted=accounting?.mode==='legacy'||accounting?.mode==='wallet'
  const header=<header><a className="logo" href="#dashboard" onClick={e=>{e.preventDefault();go('dashboard')}}><i/>Paysplit</a>{permitted&&<nav aria-label="Main navigation">{([['dashboard','Dashboard'],['transactions','Transactions'],['wallet','Destination'],['rules','Split Rules']] as const).map(([id,label])=><button key={id} aria-pressed={page===id} onClick={()=>go(id)}>{label}</button>)}</nav>}<div className="dash-header-actions"><button aria-label="Search transactions" onClick={()=>go('transactions')} disabled={!permitted}><svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/></svg></button><button aria-label="Notifications" disabled={!permitted} onClick={()=>setHomeDialog('notifications')}><svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M6 9a6 6 0 0 1 12 0c0 6 3 6 3 8H3c0-2 3-2 3-8M10 21h4"/></svg></button><button onClick={profile} aria-label="My profile">◉ {name||'Profile'}</button></div></header>
  const kyc=data?(<section className="panel kyc-flow" id="setup">
        <aside className="kyc-steps" aria-label="Account verification progress"><h3>Complete KYC</h3><ol><li data-done={data.profile}>Profile Basics</li><li data-done={verified||active}>Identity Verification</li><li data-done={verified||active}>Biometrics / Liveness</li></ol><p>Identity and liveness are completed through Dojah. Verification is confirmed only by provider evidence.</p></aside><div className="kyc-fields">
        <small>ACCOUNT SETUP</small>
        <h2>{!data.profile ? 'Profile basics' : active ? 'Salary account' : verified ? 'Set up your salary account' : 'Identity verification'}</h2>
        {!data.profile ? <>
          <p>Add your country and phone number to continue with identity verification.</p>
          <button className="button" onClick={profile}>Complete profile →</button>
        </> : active ? <>
          <p>{status.bank} · {status.account_name}</p><strong>{status.account_number}</strong>{' '}
          <button onClick={() => navigator.clipboard.writeText(status.account_number!)
            .then(() => setMessage('Account number copied.')).catch(() => setMessage('Select the account number to copy it.'))}>Copy number</button>
          <p>Sandbox only. Never send real money.</p>
        </> : <NativeKyc key={user.id} userId={user.id} onComplete={load} onAvailability={setNativeKyc}>
          <p>{verified?'A previous identity verification is recorded. Check salary account status.':'Your previous verification attempt is preserved. No new Dojah window will open.'}</p>
          <button type="button" disabled={busy} onClick={()=>act('check')}>Check verification status</button>
          {canRestart&&<p>Previous session unavailable. Contact the assessment operator for account review before switching verification methods.</p>}
        </NativeKyc>}
      </div></section>):null
  if(!permitted&&!enrolling)return <div className="workspace figma-workspace">{header}<section className="panel account-bootstrap" aria-busy={loadingAccount}><h2>{accounting?.mode==='frozen'?'Account temporarily restricted':loadingAccount?'Loading your dashboard…':'Account unavailable'}</h2><p role={accountError&&!loadingAccount?'alert':'status'}>{accounting?.mode==='frozen'?'Financial activity is temporarily unavailable during account migration.':loadingAccount?'Securely checking your account.':accountError?'We could not verify your account. Retry or sign in again.':'Checking account access.'}</p>{!loadingAccount&&<button onClick={()=>void load().catch(()=>{})}>Retry account check</button>}</section></div>
  return <div className="workspace figma-workspace">{header}
   {message&&<p role="status">{message}</p>}
   {enrolling?<section className="finance">{kyc}</section>:page==='dashboard'?(data||mode==='wallet'?<DashboardHome key={user.id+':'+mode} name={name} ready={ready} profile={hasProfile} load={homeLoad} revision={analyticsRevision} actions={actions}/>:<section className="finance"><p>Loading your account…</p><button onClick={()=>load().catch(()=>setMessage('Unable to load account.'))}>Refresh</button></section>):page==='transactions'?(mode==='wallet'?<WalletHistoryView userId={user.id}/>:<Statements userId={user.id}/>):hasProfile?<Finance key={user.id+':'+page+':'+createWallet} userId={user.id} initial={page} showRules={()=>go('rules')} accountingMode={mode} initialCreate={createWallet}/>:<section className="finance"><h2>Complete your profile</h2><button onClick={profile}>Add your phone number first →</button></section>}
   {homeDialog==='onboarding'&&!enrolling&&data&&<DashboardDialog title="Complete Onboarding" close={()=>setHomeDialog(undefined)}>{kyc}</DashboardDialog>}
   {homeDialog==='account'&&<DashboardDialog title="Salary account details" close={()=>setHomeDialog(undefined)}>{mode==='wallet'?<WalletSalaryAccount userId={user.id}/>:active&&status?<section className="panel"><p>{status.bank} · {status.account_name}</p><strong>{status.account_number}</strong><button onClick={()=>navigator.clipboard.writeText(status.account_number!).then(()=>setMessage('Account number copied.')).catch(()=>setMessage('Select account number to copy.'))}>Copy number</button><p>Sandbox only. Never send real money.</p></section>:<p>Account not yet available.</p>}</DashboardDialog>}
   {homeDialog==='activity'&&<DashboardDialog title="Salary split runs" close={()=>setHomeDialog(undefined)}>{mode==='wallet'?<WalletSplitRuns userId={user.id} refresh={load}/>:<Activity active={!!active} userId={user.id} refresh={load}/>}</DashboardDialog>}
   {homeDialog==='notifications'&&<DashboardDialog title="Notifications" close={()=>setHomeDialog(undefined)}><CustomerNotices key={user.id} userId={user.id}/></DashboardDialog>}
   {homeDialog==='analytics'&&mode==='wallet'&&<DashboardDialog title="Financial analytics" close={()=>setHomeDialog(undefined)}><WalletAnalytics userId={user.id} revision={analyticsRevision} onConfigure={()=>{setHomeDialog(undefined);setSalarySetup(true)}} onRules={()=>{setHomeDialog(undefined);go('rules')}}/></DashboardDialog>}
   {mode==='wallet'&&page==='dashboard'&&!enrolling&&<section className="finance" style={{paddingBottom:20,marginTop:0}}><button onClick={()=>setHomeDialog('analytics')}>View detailed analytics ›</button></section>}
   {salarySetup&&!enrolling&&<SalarySetup key={user.id} userId={user.id} mode={mode} onClose={()=>setSalarySetup(false)} onFinish={()=>{setSalarySetup(false);go('dashboard')}}/>}</div>
}
