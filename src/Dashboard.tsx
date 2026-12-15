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
  const [busy, setBusy] = useState(false)
  const [link, setLink] = useState('')
  const [canRestart, setCanRestart] = useState(false)
  const [nativeKyc,setNativeKyc]=useState(false)
  const inFlight = useRef(false)
  const autoCheckedAt = useRef(0)
  const load = useCallback(async () => {
    const {data:{session}}=await client!.auth.getSession()
    if(!session||session.user.id!==user.id) throw Error()
    const modeResponse=await fetch('/api/payments',{method:'POST',headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},body:JSON.stringify({action:'accounting'})})
    if(!modeResponse.ok) {setAccounting(undefined);setData(undefined);throw Error()}
    const mode=await modeResponse.json()
    if(!['legacy','frozen','wallet'].includes(mode?.mode)){setAccounting(undefined);setData(undefined);throw Error()}
    setAccounting(mode)
    setAnalyticsRevision(n=>n+1)
    if(mode.mode==='frozen'&&mode.onboarding===true){
      const [p,k]=await Promise.all([client!.from('profiles').select('payday').eq('user_id',user.id).maybeSingle(),client!.from('onboarding').select('method,state,account_number,bank,account_name').eq('user_id',user.id).maybeSingle()])
      if(p.error||k.error)throw Error()
      setData({profile:!!p.data,status:k.data,payday:p.data?.payday,wallets:0n,received:0n,allocated:0n,remaining:0n,reserved:0n})
      if(k.data)setMethod(k.data.method)
      setPage('dashboard');return
    }
    if(mode.mode!=='legacy'){setData(undefined);return}
    const [p, k, balances, summary] = await Promise.all([
      client!.from('profiles').select('payday').eq('user_id', user.id).maybeSingle(),
      client!.from('onboarding').select('method,state,account_number,bank,account_name')
        .eq('user_id', user.id).maybeSingle(),
      client!.from('wallet_balances').select('balance'),
      client!.from('salary_summary').select('*').eq('user_id',user.id).maybeSingle()
    ])
    if (summary.error || p.error || k.error || balances.error) throw Error()
    setData({ received: BigInt(summary.data?.received ?? 0), allocated: BigInt(summary.data?.allocated ?? 0),
      remaining: BigInt(summary.data?.remaining ?? 0), reserved: BigInt(summary.data?.reserved ?? 0), wallets: balances.data.reduce((sum, b) => sum + BigInt(b.balance), 0n), profile: !!p.data, status: k.data, payday: p.data?.payday })
    if (k.data) setMethod(k.data.method)
  }, [user.id])

  useEffect(() => {
    load().catch(() => setMessage('Unable to load your account. Please refresh.'))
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
        setLink(typeof result.code === 'string' && response.ok && !result.state && !result.message ? 'https://identity.dojah.io/verify/' + encodeURIComponent(result.code) : '')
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
  const awaitingEvidence = status?.state === 'pending'
  const active = status?.state === 'active'
  const verified = status?.state === 'verified'
  const canStart = !status || status.state === 'failed'
  const first = user.user_metadata.first_name

  const mode=accounting?.mode==='wallet'?'wallet':'legacy'
  const homeLoad=useCallback(()=>loadHome(user.id,mode,data),[user.id,mode,data])
  const go=(p:typeof page)=>{setCreateWallet(false);setPage(p);if(p==='dashboard')void load().catch(()=>setMessage('Unable to refresh account.'))}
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
          <p>{verified ? 'Identity verified. Request your dedicated sandbox collection account.' :
            'Use only provider test data. Complete your checks on Dojah and return here; PaySplit checks the result automatically.'}</p>
          {status?.state === 'failed' && <p role="alert">Verification was unsuccessful. Start a new check.</p>}
          {canStart && <fieldset><legend>Identity document</legend>
            {['bvn','nin'].map(id => <label key={id}><input type="radio" name="method" checked={method === id}
              disabled={busy} onChange={() => setMethod(id)}/>{id.toUpperCase()}</label>)}</fieldset>}
          {awaitingEvidence && <p role="status">Verification submitted. Waiting for provider review or biometric evidence. You do not need to reopen the session.</p>}
          {!verified && !awaitingEvidence && (link ? <a className="button" href={link} target="_blank" rel="noopener noreferrer">Open Dojah ↗</a> :
            <button className="button" disabled={busy} onClick={() => act('start')}>
              {canStart ? 'Start verification' : 'Resume verification'}</button>)}
          {canRestart && !verified && !canStart && <button disabled={busy} onClick={() => act('restart')}>Restart unavailable verification</button>}
          {!canStart && <button disabled={busy} onClick={() => act('check')}>
            {verified ? 'Request salary account' : 'Check verification status'}</button>}
        </NativeKyc>}
      </div></section>):null
  if(!permitted&&!enrolling)return <div className="workspace">{header}<section className="panel"><h2>{accounting?.mode==='frozen'?'Account temporarily restricted':'Checking account'}</h2><p>{accounting?.mode==='frozen'?'Financial activity is temporarily unavailable during account migration.':message||'Checking your accounting mode before loading financial information.'}</p><button onClick={()=>load().catch(()=>setMessage('Unable to check account. Please refresh.'))}>Refresh</button></section></div>
  return <div className="workspace figma-workspace">{header}
   {message&&<p role="status">{message}</p>}
   {enrolling?<section className="finance">{kyc}</section>:page==='dashboard'?(data||mode==='wallet'?<DashboardHome key={user.id+':'+mode} name={name} ready={ready} profile={hasProfile} load={homeLoad} revision={analyticsRevision} actions={actions}/>:<section className="finance"><p>Loading your account…</p><button onClick={()=>load().catch(()=>setMessage('Unable to load account.'))}>Refresh</button></section>):page==='transactions'?(mode==='wallet'?<WalletHistoryView userId={user.id}/>:<Statements userId={user.id}/>):hasProfile?<Finance key={user.id+':'+page+':'+createWallet} userId={user.id} initial={page} showRules={()=>go('rules')} accountingMode={mode} initialCreate={createWallet}/>:<section className="finance"><h2>Complete your profile</h2><button onClick={profile}>Add your phone number first →</button></section>}
   {homeDialog==='onboarding'&&!enrolling&&data&&<DashboardDialog title="Complete Onboarding" close={()=>setHomeDialog(undefined)}>{kyc}</DashboardDialog>}
   {homeDialog==='account'&&<DashboardDialog title="Salary account details" close={()=>setHomeDialog(undefined)}>{mode==='wallet'?<WalletSalaryAccount userId={user.id}/>:active&&status?<section className="panel"><p>{status.bank} · {status.account_name}</p><strong>{status.account_number}</strong><button onClick={()=>navigator.clipboard.writeText(status.account_number!).then(()=>setMessage('Account number copied.')).catch(()=>setMessage('Select account number to copy.'))}>Copy number</button><p>Sandbox only. Never send real money.</p></section>:<p>Account not yet available.</p>}</DashboardDialog>}
   {homeDialog==='activity'&&<DashboardDialog title="Salary split runs" close={()=>setHomeDialog(undefined)}>{mode==='wallet'?<WalletSplitRuns userId={user.id} refresh={load}/>:<Activity active={!!active} userId={user.id} refresh={load}/>}</DashboardDialog>}
   {homeDialog==='notifications'&&<DashboardDialog title="Notifications" close={()=>setHomeDialog(undefined)}><DashboardNotices userId={user.id}/></DashboardDialog>}
   {homeDialog==='analytics'&&mode==='wallet'&&<DashboardDialog title="Financial analytics" close={()=>setHomeDialog(undefined)}><WalletAnalytics userId={user.id} revision={analyticsRevision} onConfigure={()=>{setHomeDialog(undefined);setSalarySetup(true)}} onRules={()=>{setHomeDialog(undefined);go('rules')}}/></DashboardDialog>}
   {mode==='wallet'&&page==='dashboard'&&!enrolling&&<section className="finance" style={{paddingBottom:20,marginTop:0}}><button onClick={()=>setHomeDialog('analytics')}>View detailed analytics ›</button></section>}
   {salarySetup&&!enrolling&&<SalarySetup key={user.id} userId={user.id} mode={mode} onClose={()=>setSalarySetup(false)} onFinish={()=>{setSalarySetup(false);go('dashboard')}}/>}</div>
}
function DashboardNotices({userId}:{userId:string}){
 const [notes,setNotes]=useState<string[]>(),[error,setError]=useState(false)
 useEffect(()=>{let active=true;client!.from('notifications').select('message').eq('user_id',userId).order('created_at',{ascending:false}).limit(25).then(r=>{if(active){if(r.error)setError(true);else setNotes(r.data.map(n=>n.message))}});return()=>{active=false}},[userId])
 return error?<p role="alert">Notifications unavailable.</p>:!notes?<p>Loading notifications…</p>:notes.length?<div>{notes.map((n,i)=><p key={i}>{n}</p>)}</div>:<p>No notifications yet.</p>
}
