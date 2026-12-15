import {AdminSimulationTransactions} from './AdminSimulationTransactions'
import {AdminFinancialTable,FinancialState} from './AdminFinancialTable'
import {AdminCustomerDirectory,AdminCustomerIdentity} from './AdminCustomerDirectory'
import {AdminWalletOverview} from './AdminWalletOverview'
import {AdminWalletRecords,type FinancialInspection} from './AdminWalletRecords'
import React, { useEffect, useState, useRef } from 'react'
import type { User } from '@supabase/supabase-js'
import { client } from './client'
import { hundredths,money } from '../shared/plan.ts'
import { eligibleReason,lagosDay,summarize,expectedSalary,type Customer,type Credit } from '../shared/admin.ts'
import { phoneNG } from '../shared/account.ts'
import './admin.css'
import { WalletAdminPanel } from './WalletAdminPanel'

type Rule = {id:string,name:string,destination:string,amount:number,priority:number,status:string,kind:string}
type Details = { simulation_enabled?:boolean,financial:FinancialInspection,profile:Customer, revision:string, rules:Rule[], destinations:{
  id:string,name:string,category:string,kind:string,bank:string,suffix:string,balance:string,target:number
}[] }
type Overview = {
  simulation_enabled?:boolean,
  admin:{first_name:string,last_name:string,phone:string},customers:Customer[],credits:Credit[],
  runs:{id:string,actor:string,customer:string,state:string,amount:number,created_at:string}[]
}
type Log = { id:number,actor:string,action:string,subject:string,logged_at:string }
const pages = ['Overview','Manage users','Transactions','Pay-ins','Audit','Settings'] as const
type Page = typeof pages[number]
const ruleValue=(r:Rule) => r.kind==='fixed' ? money(r.amount) : r.amount/100+'%'
const verified=(c:Customer)=>['verified','active'].includes(c.state)
const mask=(suffix:string|null)=>suffix ? '•••• '+suffix : 'Not set'

export async function adminRequest<T>(operation:string,target?:string,payload?:object):Promise<T> {
  const session=(await client!.auth.getSession()).data.session
  if (!session) throw Error('Sign in again.')
  const response=await fetch('/api/admin',{method:'POST',headers:{
    Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'
  },body:JSON.stringify({operation,target,payload})})
  if ([401,403].includes(response.status)) {
    await client!.auth.signOut({scope:'local'})
    throw Error('Administrator access required.')
  }
  if (response.status===409) throw Error('Account details changed or a request is pending. Refresh and review again.')
  if (!response.ok || !response.headers.get('content-type')?.includes('application/json'))
    throw Error('Admin service unavailable. Check server configuration and refresh before retrying.')
  return response.json()
}

function Stats({items}:{items:[string,React.ReactNode][]}) {
  return <section className="metrics">{items.map(([label,value]) =>
    <article key={label}>{label}<strong>{value}</strong></article>)}</section>
}

function RecordView({credit,name}:{credit:Credit,name:string}) {
  const total=summarize(credit)
  return <details>
    <summary>{name} · {money(credit.amount)} · {lagosDay(credit.paid_at)} · {total.status}</summary>
    <p>HePaid transaction · {credit.id}<br/>{credit.execution} · {new Date(credit.paid_at).toLocaleString('en-NG',{timeZone:'Africa/Lagos'})} WAT</p>
    {credit.lines.map(l => <p key={l.id}>#{l.priority} {l.label} · {l.kind} · {l.state}<br/>
      Requested {money(l.requested)} · Allocated {money(l.state==='succeeded'?l.requested:0)}
      {l.state==='skipped' && (l.requested===0 ? ' · Below one kobo' : ' · Insufficient funds, '+money(l.available)+' available')}
    </p>)}
    <p>Allocated {money(total.allocated)} · Reserved {money(total.reserved)} · Remaining {money(total.remaining)}</p>
  </details>
}

export function Admin({user,reset}:{user:User,reset:()=>void}) {
  const [page,setPage]=useState<Page>('Overview')
  const [data,setData]=useState<Overview>()
  const [detail,setDetail]=useState<Details>()
  const [audit,setAudit]=useState<Log[]>([])
  const [busy,setBusy]=useState(true)
  const [message,setMessage]=useState('')
  const [query,setQuery]=useState('')
  const [status,setStatus]=useState('')
  const [day,setDay]=useState('')
  const [tab,setTab]=useState('Transactions')
  const [review,setReview]=useState<{id:string,amount:number}>()
  const [pay,setPay]=useState(false)
  const guard=useRef(false)
  const [directoryPage,setDirectoryPage]=useState(1)

  async function reload() {
    const overview=await adminRequest<Overview>('overview')
    setData(overview)
  }
  useEffect(()=>{ reload().catch(e=>setMessage(e.message)).finally(()=>setBusy(false)) },[])
  async function run(fn:()=>Promise<void>) {
    if (busy||guard.current) return
    guard.current=true
    setBusy(true)
    setMessage('')
    try { await fn() } catch(e) { setMessage(e instanceof Error ? e.message : 'Request failed. Refresh to check status.') }
    finally { guard.current=false;setBusy(false) }
  }
  function visit(next:Page) {
    setPage(next)
    setDetail(undefined)
    setQuery('')
    setDirectoryPage(1)
    setStatus('')
    setDay('')
    setReview(undefined)
    setPay(false)
    setMessage('')
    if (next==='Audit') void run(async()=>setAudit(await adminRequest<Log[]>('audit')))
  }
  function inspect(id:string,submit=false) {
    void run(async()=>{
      const result=await adminRequest<Details>('customer',id)
      visit('Manage users')
      setDetail(result)
      setTab('Transactions')
      setPay(submit&&result.financial?.mode==='legacy')
      window.scrollTo(0,0)
    })
  }
  const signOut=<button onClick={()=>client!.auth.signOut({scope:'local'})}>Sign out</button>
  if (!data) return <div className="workspace admin"><section className="panel">
    <h2>PaySplit Admin</h2><p role="status">{busy?'Checking access…':message}</p>
    {!busy && <button onClick={()=>run(reload)}>Retry</button>} {signOut}</section></div>

  const {customers,credits,runs,admin}=data
  const names=new Map(customers.map(c=>[c.id,c.name]))
  const name=(id:string)=>names.get(id)??id
  const count=customers.filter(verified).length
  const customer=detail?.profile
  const financial=detail?.financial
  const legacy=financial?.mode==='legacy'
  const pending=(id:string)=>runs.some(r=>r.customer===id && r.state==='pending')
  const match=(value:string)=>value.toLowerCase().includes(query.trim().toLowerCase())
  const people=customers.filter(c=>match(c.name+' '+c.email) && (!status || c.state===status))
  const pagesCount=Math.max(1,Math.ceil(people.length/10)),currentPage=Math.min(directoryPage,pagesCount)
  const records=credits.filter(c=>(!customer || c.user_id===customer.id) &&
    match(name(c.user_id)+' '+c.id) && (!day || lagosDay(c.paid_at)===day) && (!status || summarize(c).status===status))
  const rules=detail?.rules.filter(r=>r.status==='active')??[]
  const ruleList=(items:Rule[])=>items.length ? items.map(r=><p key={r.id}>
    #{r.priority} {r.name} → {r.destination} · {ruleValue(r)} · {r.status}</p>) : <p>No matching rules.</p>
  const filter=(values:string[]) => <div className="tools">
    <input type="search" placeholder="Search" aria-label="Search" value={query} onChange={e=>{setQuery(e.target.value);setDirectoryPage(1)}}/>
    <select aria-label="Status" value={status} onChange={e=>{setStatus(e.target.value);setDirectoryPage(1)}}>
      <option value="">All statuses</option>{values.map(v=><option key={v}>{v}</option>)}</select>
  </div>
  const transactions=data.simulation_enabled&&!customer?<AdminSimulationTransactions request={adminRequest} name={name} inspect={inspect} compact={page==='Overview'}/>:<section className="panel"><h2>{page==='Overview'?'Recent legacy salary receipts':'Legacy salary transactions'}</h2>
    {page!=='Overview' && <div className="tools">{filter(['successful','partial','pending','failed','available','additional'])}
      <input type="date" aria-label="Payment date in Lagos" value={day} onChange={e=>setDay(e.target.value)}/></div>}
    {!records.length && <p>No matching salary receipts.</p>}
    {records.slice(0,page==='Overview'?5:undefined).map(c=><RecordView key={c.id} credit={c} name={name(c.user_id)}/>)}
  </section>
  const directory=<section className="panel admin-directory-panel">
    <h2>{page==='Overview'?'Recent users':'All users'}</h2>
    {page!=='Overview' && filter(['unverified','started','pending','failed','verified','active'])}
    <AdminCustomerDirectory customers={people.slice(page==='Overview'?0:(currentPage-1)*10,page==='Overview'?5:currentPage*10)} compact={page==='Overview'} busy={busy} pending={pending} onInspect={inspect}/>
    {page!=='Overview'&&<footer className="admin-pagination"><span>{people.length} matching customers · Page {currentPage} of {pagesCount}</span><button disabled={busy||currentPage===1} onClick={()=>setDirectoryPage(currentPage-1)}>Previous</button><button disabled={busy||currentPage===pagesCount} onClick={()=>setDirectoryPage(currentPage+1)}>Next</button></footer>}
  </section>
  const requests=<section className="panel"><h2>Legacy sandbox funding requests</h2>
    <p>Transfer status is separate from confirmed salary. Check the customer’s incoming transactions for split results.</p>
    {!runs.length && <p>No requests yet.</p>}
    {runs.map(r=><details key={r.id}><summary>{name(r.customer)} · {money(r.amount)} · {r.state}</summary>
      <p>Submitted {r.created_at} by {r.actor}<br/>Provider reference · admin_{r.id}</p>
      <button disabled={busy} onClick={()=>inspect(r.customer)}>View receipts</button>
      <button disabled={busy} onClick={()=>run(async()=>{
        const result=await adminRequest<{state:string,checked?:boolean}>('reconcile',r.id)
        await reload()
        setMessage('Transfer status · '+result.state+(result.checked?'. Deposit history refreshed. Check receipts.':'. Could not verify deposits yet.'))
      })}>Check transfer & deposits</button>
    </details>)}
  </section>

  return <div className="workspace admin admin-reference">
    <header className="admin-topbar"><a className="logo" href="/admin"><i/>PaySplit</a>
      <nav aria-label="Administrator navigation">{pages.map(p=><button key={p} disabled={busy} aria-pressed={p===page} onClick={()=>visit(p)}>{p}</button>)}</nav>
      <div className="admin-header-account"><span>{admin.first_name}</span>{signOut}</div></header>
    <div className="adminBody">
      <div className="heading admin-page-heading"><div><h1>{customer?'Users':page==='Overview'?'Welcome, '+admin.first_name:page}</h1><p>{page==='Overview'?new Date().toLocaleDateString('en-NG',{dateStyle:'full',timeZone:'Africa/Lagos'}):'Dashboard / '+page+(customer?' / '+customer.name:'')}</p></div>
        <button disabled={busy} onClick={()=>run(async()=>{
          await reload()
          if (customer) setDetail(await adminRequest<Details>('customer',customer.id))
          if (page==='Audit') setAudit(await adminRequest<Log[]>('audit'))
          setPay(false); setReview(undefined)
        })}>Refresh</button></div>
      {(busy||message) && <p role="status">{busy?'Working…':message}</p>}
      {!detail && ['Overview','Manage users'].includes(page) && <Stats items={[
        ['Total users',customers.length],['Verified users',count],['Not verified',customers.length-count],
        ...(data.simulation_enabled?[]:[['Legacy confirmed salary',money(credits.reduce((sum,c)=>sum+BigInt(c.amount),0n))] as [string,React.ReactNode]])
      ]}/>}
      {(page==='Overview'||page==='Pay-ins')&&!detail&&<AdminWalletOverview request={adminRequest} inspect={inspect} showFunding={page==='Pay-ins'}/>}
      {page==='Overview' && <div className="adminGrid">{directory}{transactions}</div>}
      {page==='Transactions' && transactions}
      {page==='Pay-ins' && !data.simulation_enabled && requests}
      {page==='Audit' && <section className="panel"><h2>Latest 100 admin events</h2>
        {audit.map(a=><p key={a.id}>{a.logged_at} · {a.action}<br/>Actor {a.actor}{a.subject && ' · Subject '+a.subject}</p>)}</section>}
      {page==='Manage users' && !detail && directory}
      {detail && customer && <>
        <AdminCustomerIdentity customer={customer}/>
        <button disabled={busy} onClick={()=>visit('Manage users')}>← All users</button>
        <Stats items={[[ 'Wallets',detail.destinations.filter(d=>d.kind==='wallet').length],
          ['Beneficiaries',detail.destinations.filter(d=>d.kind==='beneficiary').length],
          ['Active rules',rules.length],['Expected salary (₦)',expectedSalary(customer)],['Expected payday',customer.payday??'Not set']]}/>
        <section className="panel">
          <p>{customer.email} · {customer.state} · Accounting: {financial?.mode??'unavailable'}</p>{legacy&&<p>{customer.bank} {mask(customer.suffix)}</p>}{financial?.mode==='frozen'&&<p role="status">Financial records held during account migration.</p>}
          {legacy&&(eligibleReason(customer) || (pending(customer.id)?'Request pending': !pay &&
            <button className="button" onClick={()=>setPay(true)}>Test salary pay-in</button>))}
          {legacy && pay && customer.eligible && !pending(customer.id) && <>
            <h2>Review sandbox pay-in</h2>{ruleList(rules)}
            <p>Use test funds only. A second deposit in the same Lagos month won’t trigger a second automatic split.</p>
            {review ? <>
              <button className="button" disabled={busy} onClick={()=>run(async()=>{
                const response=await adminRequest<{state:string}>('submit',customer.id,{...review,revision:detail.revision})
                setReview(undefined); setPay(false)
                await reload()
                visit('Pay-ins')
                setMessage('Sandbox transfer · '+response.state+'. Check salary receipts separately.')
              })}>Confirm {money(review.amount)} to {mask(customer.suffix)}</button>
            </> : <form onSubmit={e=>{
              e.preventDefault()
              try {
                const amount=hundredths(String(new FormData(e.currentTarget).get('amount')))
                setReview({id:crypto.randomUUID(),amount})
                setMessage('')
              } catch { setMessage('Enter a positive naira amount with up to two decimal places.') }
            }}><label>Salary amount (₦)<input name="amount" inputMode="decimal" required/></label>
              <button className="button">Review amount</button></form>}
            <button disabled={busy} onClick={()=>{ setPay(false);setReview(undefined) }}>Cancel</button>
          </>}
        </section>
         <WalletAdminPanel key={customer.id} owner={customer.id} request={adminRequest} simulation={detail?.simulation_enabled===true} onCredit={async()=>{const fresh=await adminRequest<Details>('customer',customer.id);setDetail(fresh)}}/>
        <nav className="admin-inspection-tabs" aria-label="Customer inspection">{['Transactions','Split rules','Wallets','Beneficiaries','Profile & verification'].map(t=>
          <button key={t} aria-pressed={tab===t} onClick={()=>setTab(t)}>{t}</button>)}</nav>
        {financial?.mode==='wallet'&&['Transactions','Wallets','Beneficiaries'].includes(tab)?<AdminWalletRecords data={financial} tab={tab} simulation={detail?.simulation_enabled===true}/>:!legacy&&['Transactions','Wallets','Beneficiaries'].includes(tab)?<section className="panel"><p>Financial records unavailable for this accounting mode.</p></section>:tab==='Transactions' ? transactions : <section className="panel">
          {tab==='Profile & verification' ? <><h2>{customer.state}</h2>
            <p>Phone {mask(customer.phone_suffix)} · {customer.method?.toUpperCase()??'No ID check'} · Joined {lagosDay(customer.created_at)}</p>
            {legacy?<p>Salary account · {customer.bank} {mask(customer.suffix)}</p>:<p>Use wallet account review for masked salary coordinates.</p>}</> :
            tab==='Split rules' ? <AdminFinancialTable title="All Split Rules" columns={['Rule name','Destination','Priority','Allocation method','Status']} rows={detail.rules.map(r=>({key:r.id,search:[r.name,r.destination,r.status,r.kind].join(' '),cells:[r.name,r.destination,r.priority,ruleValue(r),<FinancialState state={r.status}/>]}))} empty="No saved rules."/> : <>
              <h2>{tab}</h2>
              {detail.destinations.filter(d=>d.kind===(tab==='Wallets'?'wallet':'beneficiary')).map(d=>
                <article key={d.id}><h3>{d.name} · {d.category}</h3>
                  {d.kind==='wallet'? money(BigInt(d.balance))+(d.target?' of '+money(d.target):'') : d.bank+' '+mask(d.suffix)}
                  {ruleList(detail.rules.filter(r=>r.id===d.id))}</article>)}</>}
        </section>}
      </>}
      {page==='Settings' && <div className="adminGrid admin-settings-grid">
        <section className="panel admin-settings-identity"><span className="admin-initials" aria-hidden="true">{(admin.first_name.slice(0,1)+admin.last_name.slice(0,1)).toUpperCase()}</span><h2>{admin.first_name} {admin.last_name}</h2><p>Administrator · {user.email}</p><h3>Security</h3><button onClick={reset}>Reset password by email</button><div>{signOut}</div></section>
        <section className="panel"><h2>Personal details</h2>
          <form onSubmit={e=>{
            e.preventDefault()
            const form=new FormData(e.currentTarget)
            void run(async()=>{
              const phone=phoneNG(String(form.get('phone')))
              if (!phone) throw Error('Enter a Nigerian mobile number.')
              const updated=await adminRequest<Overview['admin']>('settings',undefined,
                {first:form.get('first'),last:form.get('last'),phone})
              setData({...data,admin:updated})
              setMessage('Profile updated.')
            })
          }}>
            <label>First name<input required maxLength={64} name="first" defaultValue={admin.first_name}/></label>
            <label>Last name<input required maxLength={64} name="last" defaultValue={admin.last_name}/></label>
            <label>Phone number<input required type="tel" name="phone" defaultValue={admin.phone??''}/></label>
            <button disabled={busy} className="button">Confirm changes</button>
          </form></section>
      </div>}
    </div>
  </div>
}
