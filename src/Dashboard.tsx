import {WalletSplitRuns} from './WalletSplitRuns'
import {SalarySetup} from './SalarySetup'
import {NativeKyc} from './NativeKyc'
import {WalletSalaryAccount} from './WalletSalaryAccount'
import {WalletBeneficiaryView} from './WalletBeneficiaryView'
import {WalletSavingsView} from './WalletSavingsView'
import {WalletHistoryView} from './WalletHistoryView'
import React, { useCallback, useEffect, useState, useRef } from 'react'
import type { User } from '@supabase/supabase-js'
import { money } from '../shared/plan.ts'
import { Statements } from './Statements'
import { Activity } from './Activity'
import { Finance } from './Finance'
import './finance.css'
import './kyc.css'
import { client } from './client'
import { nextPayday } from '../shared/payday.ts'

type Status = {
  state: 'started' | 'pending' | 'failed' | 'verified' | 'active'
  method: 'bvn' | 'nin'
  account_number: string | null
  bank: string | null
  account_name: string | null
}

export function Dashboard({ user, profile }: { user: User, profile: () => void }) {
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
  const date = data?.payday ? nextPayday(data.payday).toLocaleDateString('en-NG',
    { timeZone: 'UTC', dateStyle: 'medium' }) : 'Not set'

  if(accounting?.mode==='wallet') return <div className="workspace"><header><a className="logo" href="#dashboard"><i/>PaySplit</a><nav>{([['dashboard','Dashboard'],['wallet','Destinations'],['rules','Split rules'],['transactions','Transactions']] as const).map(([id,label])=><button key={id} aria-pressed={page===id} onClick={()=>setPage(id)}>{label}</button>)}</nav><button onClick={profile}>My profile</button></header>
    {page==='dashboard'?<><section className="panel"><h2>Wallet accounting</h2><button className="button" onClick={()=>setSalarySetup(true)}>Configure salary partitions</button><p>Sandbox only. Automatic internal savings require verified salary; external transfers remain held until fees are confirmed.</p><section className="metrics">{[['Spendable salary',accounting.spendable_kobo],['Savings',accounting.savings_kobo],['Reserved',accounting.reserved_kobo]].map(([label,value])=><article key={label}>{label}<strong>{typeof value==='string'&&/^\d+$/.test(value)?money(BigInt(value)):'Unavailable'}</strong></article>)}</section><button onClick={()=>load().catch(()=>setMessage('Unable to check account. Please refresh.'))}>Refresh balances</button>{message&&<p role="status">{message}</p>}</section><WalletSalaryAccount key={user.id} userId={user.id}/><WalletSplitRuns key={user.id} userId={user.id} refresh={load}/><WalletSavingsView userId={user.id}/><WalletBeneficiaryView userId={user.id}/></>:page==='transactions'?<WalletHistoryView userId={user.id}/>:<Finance key={user.id+':'+page} userId={user.id} initial={page} showRules={()=>setPage('rules')} accountingMode="wallet"/>}{salarySetup&&<SalarySetup key={user.id} userId={user.id} mode="wallet" onClose={()=>setSalarySetup(false)} onFinish={()=>{setSalarySetup(false);setPage('dashboard');void load().catch(()=>setMessage('Refresh balances to view saved plan.'))}}/>}</div>
  if(accounting?.mode!=='legacy'&&!enrolling)return <div className="workspace"><header><a className="logo" href="#dashboard"><i/>PaySplit</a><button onClick={profile}>My profile</button></header><section className="panel"><h2>{accounting?.mode==='frozen'?'Account temporarily restricted':'Checking account'}</h2><p>{accounting?.mode==='frozen'?'Financial activity is temporarily unavailable during account migration.':message||'Checking your accounting mode before loading financial information.'}</p><button onClick={()=>load().catch(()=>setMessage('Unable to check account. Please refresh.'))}>Refresh</button></section></div>
  return <div className="workspace">
    <header><a className="logo" href="#dashboard"><i/>PaySplit</a>
      {!enrolling&&<nav>
        <button aria-pressed={page==='dashboard'} onClick={() => setPage('dashboard')}>Dashboard</button>
        <button aria-pressed={page==='transactions'} onClick={()=>setPage('transactions')}>Transactions</button>
        <button aria-pressed={page==='wallet'} onClick={() => setPage('wallet')}>Destinations</button>
        <button aria-pressed={page==='rules'} onClick={() => setPage('rules')}>Split rules</button>
      </nav>}
      <button onClick={profile}>My profile</button></header>
    {page==='transactions' ? <Statements userId={user.id}/> : page!=='dashboard' ? data?.profile ? <Finance key={page} userId={user.id} initial={page} showRules={() => setPage('rules')}/> :
      <section className="finance"><h2>Complete your profile</h2><button onClick={profile}>Add your phone number first →</button></section>
    : <><div className="welcome" id="dashboard"><div>
      <h1>Welcome{typeof first === 'string' ? ', ' + first : ''}!</h1>
      {data?.profile&&!enrolling&&<button className="button" onClick={()=>setSalarySetup(true)}>Configure salary partitions</button>}
      <p>{active ? 'Your sandbox salary account is ready. This is not live identity verification.' : 'Finish setting up your PaySplit account.'}</p>
    </div></div>
    {message && <div role="status">{message}</div>}
    {!data ? <div>{message ? <button onClick={() => location.reload()}>Reload account</button> : 'Loading your account…'}</div> :
    <div className="content">
      {!enrolling&&<section className="metrics">
        {['Salary received','Split allocation','Wallet balance','Next expected salary'].map((label, i) =>
          <article key={label}>{label}<strong>{i === 3 ? date : i === 2 ? money(data.wallets) : money(i===0 ? data.received : data.allocated)}</strong></article>)}
      </section>}
      <section className="panel kyc-flow" id="setup">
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
      </div></section>
      <section className="panel">
        <small>PLANNING</small><h2>Expected payday</h2>
        <p>This date is an estimate. Splits require a confirmed salary deposit.</p>
        {data.profile && <form onSubmit={e => {
          e.preventDefault()
          act('payday', Number(new FormData(e.currentTarget).get('day')))
        }}><label>Day of month
          <input type="number" name="day" min="1" max="31" required defaultValue={data.payday ?? ''}/></label>
          <button disabled={busy}>Save payday</button></form>}
      </section>
      {!enrolling&&<><Activity active={active} userId={user.id} refresh={load}/>
      <section className="panel"><h2>Available salary</h2><strong>{money(data.remaining)}</strong><p>Reserved for transfers · {money(data.reserved)}</p><h2>Wallets</h2><button onClick={() => setPage('wallet')}>View wallets →</button></section></>}
    </div>}</>}
  {salarySetup&&!enrolling&&<SalarySetup key={user.id} userId={user.id} mode="legacy" onClose={()=>setSalarySetup(false)} onFinish={()=>{setSalarySetup(false);setPage('dashboard');void load().catch(()=>setMessage('Refresh to view saved plan.'))}}/>}</div>
}
