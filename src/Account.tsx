import {CustomerNotices} from './CustomerNotices'
import {settingsInput} from '../shared/customer-settings.ts'
import './customer-settings.css'
import React, { useEffect, useRef, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { passwordIssue } from '../shared/account.ts'
import { Admin, adminRequest } from './Admin'
import { Dashboard } from './Dashboard'
import { client } from './client'

const isAdmin = location.pathname.replace(/\/$/,'')==='/admin'
const titles = {
  login: 'Welcome back!', signup: 'Create an account', verify: 'Check your email',
  forgot: 'Forgot password?', recovery: 'Check your email', reset: 'Reset password',
  welcome: 'Welcome to PaySplit!', profile: 'Your profile'
}
type Step = keyof typeof titles

export function Account({ children }: { children: React.ReactNode }) {
  const [revision, refresh] = useState(0)
  const [user, setUser] = useState<User | null>(null)
  const [step, setStep] = useState<Step | null>(null)
  useEffect(() => {
    const subscription = client?.auth.onAuthStateChange((event, session) => {
      setUser(session?.user ?? null)
      if (event === 'SIGNED_OUT') setStep(null)
    })
    return () => subscription?.data.subscription.unsubscribe()
  }, [])
  if (isAdmin) return <>
    {user ? <Admin key={user.id} user={user} reset={() => setStep('forgot')}/> :
      <main className="adminLogin"><section><div className="logo"><i/>PaySplit</div>
        <h1>Admin sign in</h1><p>For authorized sandbox administrators.</p>
        <button className="button" onClick={() => setStep('login')}>Sign in</button>
        <a href="/">Customer site</a></section></main>}
    {step && <AccountDialog step={step} user={user} change={setStep}/>}
  </>
  return <>
    {user ? <Dashboard key={user.id + ':' + revision} user={user} profile={() => setStep('profile')}/> :
      <><header><a className="logo" href="#home"><i/>PaySplit</a>
      <a href="#guide">How it works</a><button className="login" onClick={() => setStep('login')}>Login ↗</button>
      <button className="button" onClick={() => setStep('signup')}>Get started →</button></header>{children}</>}
    {step && <AccountDialog step={step} user={user} change={next => { setStep(next); if (!next && step==='profile') refresh(n => n + 1) }}/>}
  </>
}

function AccountDialog({ step, user, change }: {
  step: Step, user: User | null, change: (next: Step | null) => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [email, setEmail] = useState(isAdmin ? user?.email ?? '' : '')
  const [summaries,setSummaries]=useState(true)
  const [phone, setPhone] = useState('')
  const [salary,setSalary]=useState(''),[payday,setPayday]=useState('')
  const [profileReady,setProfileReady]=useState(false),[exists,setExists]=useState(false)
  const [tab,setTab]=useState<'details'|'notices'|'security'>('details')
  const recoveryOwner=useRef<string|null>(null),resetOwner=useRef<string|null>(null)
  const locked=useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const code = step === 'verify' || step === 'recovery'
  const newPassword = step === 'signup' || step === 'reset'
  const uid = user?.id

  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  useEffect(() => {
    ref.current?.querySelector('input')?.focus()
    if (step !== 'profile' || !client || !uid) return
    let current = true
    setBusy(true)
    setProfileReady(false)
    client.from('profiles').select('phone,split_emails,expected_kobo,payday').eq('user_id', uid).maybeSingle()
      .then(({ data, error }) => {
        if (!current) return
        if (error) setError('Could not load your profile. Close and try again.')
        else { setPhone(data?.phone ?? ''); setSummaries(data?.split_emails ?? true);setSalary(data?.expected_kobo==null?'':String(data.expected_kobo/100));setPayday(data?.payday==null?'':String(data.payday));setExists(!!data);setProfileReady(true) }
        setBusy(false)
      })
    return () => { current = false }
  }, [step, uid])

  function go(next: Step, message = '') {
    setError('')
    setNotice(message)
    change(next)
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!client || busy || locked.current) return
    const form = new FormData(event.currentTarget)
    const field = (name: string) => String(form.get(name) ?? '')
    const password = field('password')
    const address = email.trim()
    const action = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value')
    const auth = client.auth
    locked.current=true
    setBusy(true)
    setError('')
    setNotice('')
    try {
      if (action === 'logout') {
        const result = await auth.signOut({ scope: 'local' })
        if (result.error) throw result.error
        change(null)
        return
      }
      if (step==='profile' && !profileReady) return setError('Profile unavailable. Close and reopen before saving.')
      if (recoveryOwner.current && ['forgot','recovery','reset'].includes(step) && (!user || user.id!==recoveryOwner.current || address!==user.email)) return setError('Account changed. Close and start again.')
      if (newPassword) {
        const issue = passwordIssue(password, field('confirm'))
        if (issue) return setError(issue)
      }
      if (step === 'login') {
        const result = await auth.signInWithPassword({ email: address, password })
        if (result.error) return setError('Check your email and password, then try again.')
        change(null)
      } else if (step === 'signup') {
        const first = field('first').trim()
        const last = field('last').trim()
        if (!first || !last) return setError('Enter both names.')
        const result = await auth.signUp({ email: address, password,
          options: { data: { first_name: first, last_name: last } } })
        if (result.error) throw result.error
        go(result.data.session ? 'welcome' : 'verify')
      } else if (step === 'forgot' || action === 'resend') {
        const result = step === 'verify'
          ? await auth.resend({ type: 'signup', email: address })
          : await auth.resetPasswordForEmail(address)
        if (result.error) throw result.error
        go(step === 'verify' ? 'verify' : 'recovery', 'Check your inbox for a new code.')
      } else if (step === 'verify' || step === 'recovery') {
        const result = await auth.verifyOtp({ email: address, token: field('token').trim(),
          type: step === 'verify' ? 'email' : 'recovery' })
        if (result.error) return setError('Invalid or expired code. Try again or request a new code.')
        if(step==='recovery'){
          if(!result.data.user||!result.data.session||recoveryOwner.current&&result.data.user.id!==recoveryOwner.current) return setError('Recovery account could not be confirmed.')
          resetOwner.current=result.data.user.id
        }
        go(step === 'verify' ? 'welcome' : 'reset')
      } else if (step === 'reset') {
        const current=await auth.getUser()
        if(current.error||!resetOwner.current||current.data.user?.id!==resetOwner.current)return setError('Verify a new recovery code first.')
        const result = await auth.updateUser({ password })
        if (result.error) throw result.error
        if (isAdmin) {
          await adminRequest('password_change')
          change(null)
        } else {resetOwner.current=null;recoveryOwner.current=null;setTab('security');go('profile', 'Password updated.')}
      } else if (uid) {
        const current=await auth.getUser()
        if(current.error||current.data.user?.id!==uid)throw Error()
        let input:ReturnType<typeof settingsInput>
        try{input=settingsInput(phone,salary,payday,summaries,exists)}catch(e){return setError(e instanceof Error?e.message:'Invalid settings.')}
        const result=exists?await client.from('profiles').update(input).eq('user_id',uid).select('user_id').single():await client.from('profiles').insert({user_id:uid,country:'NG',phone:input.phone,split_emails:input.split_emails}).select('user_id').single()
        if(result.error||result.data?.user_id!==uid)return setError('Could not save settings. Check your salary against active rules and retry.')
        setPhone(input.phone)
        change(null)
      }
    } catch {
      setError('Could not complete this request. Check your connection and try again shortly.')
    } finally {
      locked.current=false
      setBusy(false)
    }
  }

  return <dialog ref={ref} aria-labelledby="account-title" onCancel={event => {
    event.preventDefault()
    if (!busy) change(null)
  }}>
    <button className="close" aria-label="Close" disabled={busy} onClick={() => change(null)}>×</button>
    {step==='welcome' ? <span className="successMark" aria-hidden="true">✓</span> : <i aria-hidden="true"/>}
    <h2 id="account-title">{titles[step]}</h2>
    {!client ? <p>Account access is awaiting Supabase configuration. You can still try the salary planner.</p> :
    step==='welcome' ? <>
      <p>Your email is verified. Continue with your profile or explore your dashboard first.</p>
      <div className="setupSteps">
        <div><strong>1 · Verify identity</strong><p>Profile, ID and liveness</p></div>
        <div><strong>2 · Plan your split</strong><p>Wallets, people and rules</p></div>
      </div>
      <div className="setupActions">
        <button onClick={()=>change(null)}>Go to dashboard</button>
        <button className="button" onClick={()=>go('profile')}>Continue to KYC →</button>
      </div>
    </> :
    <form key={step} onSubmit={submit}>
      <fieldset disabled={busy}>
        {step === 'signup' && <p>Sandbox only. Use test details and an inbox you control.</p>}
        {step === 'signup' && <div className="names">
          <label>First name<input required maxLength={64} name="first" autoComplete="given-name"/></label>
          <label>Last name<input required maxLength={64} name="last" autoComplete="family-name"/></label>
        </div>}
        {['signup','login','forgot'].includes(step) && <label>Email address
          <input type="email" autoComplete="email" readOnly={!!user && (isAdmin || !!recoveryOwner.current)} required value={email} onChange={e => setEmail(e.target.value)}/>
        </label>}
        {(newPassword || step === 'login') && <label>Password
          <input required name="password" type="password" autoComplete={newPassword ? 'new-password' : 'current-password'}/>
        </label>}
        {newPassword && <label>Confirm password · 12 to 72 characters
          <input required name="confirm" type="password" autoComplete="new-password"/>
        </label>}
        {code && <label>Enter the verification code sent to {email}
          <input name="token" inputMode="numeric" pattern="[0-9]{6,10}" maxLength={10} required autoComplete="one-time-code"/>
        </label>}
        {step === 'profile' && <>
          <div className="settings-tabs" aria-label="Account settings">{([['details','Profile & salary'],['notices','Notifications'],['security','Security']] as const).map(([id,label])=><button type="button" key={id} aria-pressed={tab===id} onClick={()=>setTab(id)}>{label}</button>)}</div>
          {tab==='details'&&<><p>{user?.email}</p><p>{user?.user_metadata?.first_name} {user?.user_metadata?.last_name}</p>
          <label>Country<select disabled><option>Nigeria</option></select></label>
          <label>Mobile number<input type="tel" autoComplete="tel" required value={phone} onChange={e => setPhone(e.target.value)}/></label>
          {exists&&<><label>Expected monthly salary (₦)<input inputMode="decimal" value={salary} onChange={e=>setSalary(e.target.value)} placeholder="Not configured"/></label><label>Expected payday<select aria-label="Expected payday" value={payday} onChange={e=>setPayday(e.target.value)}><option value="">Not configured</option>{Array.from({length:31},(_,i)=><option key={i+1} value={i+1}>{i+1}</option>)}</select></label><p>Planning estimates only. Dedicated account details are available on the dashboard.</p></>}
          <label className="summaryChoice"><input type="checkbox" checked={summaries} onChange={e=>setSummaries(e.target.checked)}/>Email me split summaries</label><p>Service and security alerts stay enabled. In-app notices remain available.</p></>}
          {tab==='notices'&&uid&&<CustomerNotices key={uid} userId={uid}/>}
          {tab==='security'&&<><h3>Account security</h3><p>{user?.email}</p><p>{user?.email_confirmed_at?'Email verified':'Email verification required'}</p><button type="button" disabled={!user?.email_confirmed_at||!user.email} onClick={()=>{recoveryOwner.current=user!.id;resetOwner.current=null;setEmail(user!.email!);go('forgot')}}>Change password with email verification</button><p>We send a recovery code to your registered email before accepting a new password.</p></>}
        </>}
        {error && <p role="alert">{error}</p>}
        {notice && <p role="status">{notice}</p>}
        {(step!=='profile'||tab==='details')&&<button className="button" disabled={step === 'profile' && (!uid||!profileReady)}>
          {busy ? 'Please wait…' : code ? 'Verify code' : step === 'profile' ? 'Save and continue' : step === 'forgot' ? 'Send code' : 'Confirm'}
        </button>}
        {code && <button value="resend" formNoValidate>Resend code</button>}
        {step === 'login' && <>
          <button type="button" onClick={() => go('forgot')}>Forgot password?</button>
          {!isAdmin && <button type="button" onClick={() => go('signup')}>Create an account</button>}
        </>}
        {step === 'profile' ? <button value="logout" formNoValidate>Sign out</button> :
          step !== 'login' && step !== 'reset' && <button type="button" onClick={() => {if(recoveryOwner.current){recoveryOwner.current=null;resetOwner.current=null;go('profile')}else go('login')}}>{recoveryOwner.current?'Back to settings':'Back to login'}</button>}
      </fieldset>
    </form>}
  </dialog>
}
