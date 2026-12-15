import {ProfileSettingsLayout,ProfileDetailsFields,type ProfileIdentity} from './ProfileSettingsLayout'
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
  const identity:ProfileIdentity={id:uid??'',first:typeof user?.user_metadata?.first_name==='string'?user.user_metadata.first_name:'',last:typeof user?.user_metadata?.last_name==='string'?user.user_metadata.last_name:'',email:user?.email??'',createdAt:user?.created_at??'',verifiedEmail:!!user?.email_confirmed_at}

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

  return <dialog ref={ref} className={step==='profile'?'account-settings-dialog':undefined} aria-labelledby="account-title" onCancel={event => {
    event.preventDefault()
    if (!busy) change(null)
  }}>
    <button className="close" aria-label="Close" disabled={busy} onClick={() => change(null)}>×</button>
    {step==='welcome' ? <span className="successMark" aria-hidden="true">✓</span> : step!=='profile'&&<i aria-hidden="true"/>}
    <h2 id="account-title">{step==='profile'?'Profile & Settings':titles[step]}</h2>{step==='profile'&&<p className="profile-breadcrumb">Dashboard / Profile &amp; Settings</p>}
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
        {step === 'profile' && <ProfileSettingsLayout identity={identity} onClose={()=>change(null)}>
          <div className="settings-tabs" aria-label="Account settings">{([['details','Profile & salary'],['notices','Notifications'],['security','Security']] as const).map(([id,label])=><button type="button" key={id} aria-pressed={tab===id} onClick={()=>setTab(id)}>{label}</button>)}</div>
          {tab==='details'&&<ProfileDetailsFields identity={identity} phone={phone} setPhone={setPhone} salary={salary} setSalary={setSalary} payday={payday} setPayday={setPayday} summaries={summaries} setSummaries={setSummaries} exists={exists}/>}
          {tab==='notices'&&uid&&<section className="profile-section"><CustomerNotices key={uid} userId={uid}/></section>}
          {tab==='security'&&<><h3>Security</h3><section className="profile-section profile-security"><div><h4>Password</h4><p>{identity.email}</p><p>{identity.verifiedEmail?'Email verified':'Email verification required'}</p></div><button type="button" disabled={!user?.email_confirmed_at||!user.email} onClick={()=>{recoveryOwner.current=user!.id;resetOwner.current=null;setEmail(user!.email!);go('forgot')}}>Change password with email verification</button><p className="profile-field-note">We send a recovery code to your registered email before accepting a new password.</p></section></>}
        </ProfileSettingsLayout>}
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
