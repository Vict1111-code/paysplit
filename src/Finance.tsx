import React, { useEffect, useRef, useState } from 'react'
import {walletPlanBalances} from '../shared/wallet-customer.ts'
import type {SavingsView} from '../shared/wallet-savings.ts'
import type {BeneficiaryReport,BeneficiaryView} from '../shared/wallet-beneficiaries.ts'
import { client } from './client'
import { hundredths, money, plan, reviewPlan, type BeneficiaryMovement, type Destination, type PlanRule } from '../shared/plan.ts'

type Kind = Destination['kind']
type Bank = { name:string, code:string }
type Modal = 'activity' | 'wallet' | 'beneficiary' | 'rule' | 'delete rule' | 'remove destination'
type Page = 'wallet' | 'beneficiary' | 'rules'
type Data = {
  destinations: Destination[]
  rules: PlanRule[]
  balances: Record<string,bigint>
  salary: number
}
const categories = {
  wallet:['Savings','Emergency','Rent','Bills','Education','Travel','Investment','Other'],
  beneficiary:['Family','Personal','Rent','Utilities','Education','Bills','Other']
}
const title = { wallet:'Wallet', beneficiary:'Beneficiary' }
const value = (r: PlanRule) => r.kind === 'fixed' ? money(r.amount) : r.amount / 100 + '%'
const db = () => client!

async function bankRequest(input: object) {
  const { data } = await db().auth.getSession()
  if (!data.session) throw Error('Please sign in again.')
  const response = await fetch('/api/beneficiaries', {
    method:'POST', headers:{ 'Content-Type':'application/json', Authorization:'Bearer ' + data.session.access_token },
    body: JSON.stringify(input)
  })
  if (!response.headers.get('content-type')?.includes('application/json'))
    throw Error('Bank lookup requires the server-enabled sandbox.')
  const result = await response.json()
  if (!response.ok) throw Error(result.message || 'Could not verify this request.')
  return result
}

async function walletRequest(userId:string,action:'wallet-savings'|'wallet-beneficiaries'){
 const {data:{session}}=await db().auth.getSession()
 if(!session||session.user.id!==userId)throw Error('Please sign in again.')
 const response=await fetch('/api/payments',{method:'POST',headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},body:JSON.stringify({action})})
 if(!response.ok)throw Error('Wallet financial data unavailable. Refresh to retry.')
 return response.json()
}
async function readData(userId:string,mode:'legacy'|'wallet'):Promise<Data> {
  const [destinations,rules,balances,profile] = await Promise.all([
    db().from('destinations').select('*').eq('user_id',userId).order('created_at'),
    db().from('split_rules').select('*').eq('user_id',userId).order('priority').order('created_at'),
    mode==='legacy'?db().from('wallet_balances').select('wallet_id,balance'):Promise.resolve({data:[],error:null}),
    db().from('profiles').select('expected_kobo').eq('user_id',userId).single()
  ])
  if (!destinations.data || !rules.data || !balances.data || !profile.data)
    throw Error('Unable to load the plan. Please refresh.')
  return { destinations:destinations.data, rules:rules.data, salary:profile.data.expected_kobo ?? 0,
    balances:mode==='wallet'?walletPlanBalances(destinations.data,await walletRequest(userId,'wallet-savings')):Object.fromEntries(balances.data.map(b => [b.wallet_id,BigInt(b.balance)])) }
}

function Dialog({ close, children, busy }: { close:()=>void, children:React.ReactNode, busy:boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const node = ref.current!
    node.showModal()
    return () => node.close()
  },[])
  return <dialog className="editor" ref={ref} aria-labelledby="edit-title"
    onCancel={e => { e.preventDefault(); if (!busy) close() }}>
    <button className="close" aria-label="Close" disabled={busy} onClick={close}>×</button>
    {children}
  </dialog>
}

export function Finance({ userId, initial, showRules, accountingMode='legacy',setup=false }: { userId:string, initial:Page, showRules:()=>void,accountingMode?:'legacy'|'wallet',setup?:boolean }) {
  const [page,setPage] = useState(initial)
  const [data,setData] = useState<Data>()
  const [modal,setModal] = useState<Modal>()
  const [selected,select] = useState('')
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const [activity,setActivity] = useState<{posted_at:string,credit:string,amount_kobo:number}[]>([])
  const [transfers,setTransfers] = useState<BeneficiaryMovement[]>([])
  const [walletTransfers,setWalletTransfers]=useState<BeneficiaryView>()
  const [totalSent,setTotalSent] = useState<bigint>(0n)
  const [activityLoaded,setActivityLoaded] = useState(false)
  const working = useRef(false)
  const [banks,setBanks] = useState<Bank[]>([])
  const [accountName,setAccountName] = useState('')
  const [review,setReview] = useState<PlanRule>()
  const [filter,setFilter] = useState('all')
  const [kind,setKind] = useState<PlanRule['kind']>('fixed')
  const [search,setSearch] = useState('')
  useEffect(() => {
    let active=true;setData(undefined)
    readData(userId,accountingMode).then(d=>{if(active)setData(d)}).catch(e=>{if(active)setError(e.message)})
    return ()=>{active=false}
  },[userId,accountingMode])
  const destination = data?.destinations.find(d => d.id === selected)
  const rule = data?.rules.find(r => r.destination_id === selected)
  const label = (id:string) => data?.destinations.find(d => d.id === id)?.name
  const salary = data?.salary ?? 0
  const preview = salary && data ? plan(salary,data.rules) : null
  const reviewed = review && salary && data
    ? reviewPlan(salary,[...data.rules.filter(r => r.destination_id !== selected),review]) : null

  async function run(work:()=>Promise<void>) {
    if (working.current) return
    working.current = true
    setBusy(true)
    setError('')
    try { await work() }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not save. Please try again.') }
    finally { working.current = false; setBusy(false) }
  }
  function open(next?: Modal,id='') {
    select(id)
    setReview(undefined)
    setAccountName('')
    setError('')
    setKind(data?.rules.find(r => r.destination_id===id)?.kind ?? 'fixed')
    setModal(next)
    if (next==='activity') {
      setActivity([])
      setTransfers([])
      setWalletTransfers(undefined)
      setTotalSent(0n)
      setActivityLoaded(false)
      void run(async () => {
        const dest = data?.destinations.find(d => d.id === id)
        if(accountingMode==='wallet'){
          if(dest?.kind==='beneficiary'){
            const report=await walletRequest(userId,'wallet-beneficiaries') as BeneficiaryReport
            const match=report.beneficiaries.find(d=>d.id===id)
            if(!match)throw Error('Beneficiary activity unavailable')
            setWalletTransfers(match);setTotalSent(BigInt(match.settledKobo))
          }else{
            const report=await walletRequest(userId,'wallet-savings') as SavingsView
            const match=report.destinations.find(d=>d.id===id)
            if(!match)throw Error('Savings activity unavailable')
            setActivity(match.recent.map(e=>({posted_at:e.postedAt,credit:'wallet',amount_kobo:Number(e.amountKobo)})))
          }
        } else if (dest?.kind === 'beneficiary') {
          const [history, totals] = await Promise.all([
            db().from('allocations').select('id,created_at,requested,state')
              .eq('destination_id',id).eq('user_id',userId).eq('kind','beneficiary')
              .order('created_at',{ascending:false}).order('id',{ascending:false}).limit(25),
            db().from('beneficiary_totals').select('total_sent')
              .eq('destination_id',id).eq('user_id',userId).maybeSingle()
          ])
          if (history.error || totals.error) throw Error('Could not load beneficiary activity.')
          setTransfers(history.data)
          setTotalSent(BigInt(totals.data?.total_sent ?? '0'))
        } else {
          const rows = await db().from('journal').select('posted_at,credit,amount_kobo')
            .eq('wallet_id',id).eq('user_id',userId).order('posted_at',{ascending:false}).limit(25)
          if (rows.error) throw Error('Could not load wallet activity.')
          setActivity(rows.data)
        }
        setActivityLoaded(true)
      })
    }
    if (next==='beneficiary' && !id && !banks.length)
      void run(async () => setBanks((await bankRequest({action:'banks'})).banks))
  }
  async function saved(nextId?:string) {
    const fresh = await readData(userId,accountingMode)
    setData(fresh)
    open(nextId ? 'rule' : undefined,nextId)
  }
  async function saveRule(row:PlanRule) {
    const { created_at, destination_id, ...fields } = row
    const table = db().from('split_rules')
    const write = data?.rules.some(r => r.destination_id === destination_id)
      ? table.update(fields).eq('destination_id',destination_id)
      : table.insert({...fields,destination_id})
    const result = await write.select('destination_id').single()
    if (result.error) throw Error('Check the salary, destination and allocation. Active rules need a salary estimate, positive allocations, and cannot exceed 100% or your expected salary.')
    await saved()
    showRules()
    setFilter('all')
  }

  function submit(e:React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const get = (k:string) => String(form.get(k) ?? '').trim()
    const action = (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value')
    void run(async () => {
      if (modal === 'remove destination' || modal === 'delete rule') {
        const result = modal === 'delete rule'
          ? await db().from('split_rules').delete().eq('destination_id',selected).select().single()
          : await db().from('destinations').delete().eq('id',selected).select().single()
        if (result.error) throw Error('Remove linked rules first. Destinations with financial history must be retained.')
        return saved()
      }
      if (modal === 'rule') {
        if (review) {
          if (!reviewed?.valid) throw Error('Active rules must fit the salary and total percentage cannot exceed 100%.')
          return saveRule(review)
        }
        const amount = hundredths(get('amount'))
        if (kind === 'percentage' && amount>10000) throw Error('Percentage cannot exceed 100%.')
        if (!selected || !get('name')) throw Error('Choose a destination and name your rule.')
        const row:PlanRule = { destination_id:selected, name:get('name'), priority:Number(get('priority')),
          status:action==='draft' ? 'draft' : 'active', amount,kind,
          created_at:rule?.created_at ?? '9999' }
        if (row.status === 'draft') return saveRule(row)
        if (!salary) throw Error('Save an expected salary before activating the rule.')
        setReview(row)
        return
      }
      const fields = { name:get('name'), category:get('category'), note:get('note'),
        target_kobo:get('target') ? hundredths(get('target')) : null }
      if (!fields.name) throw Error('Enter a name.')
      let id = selected
      if (modal === 'beneficiary' && !id) {
        const input = { ...fields, number:get('number'), code:get('bank'), accountName }
        if (!accountName || action==='resolve') {
          setAccountName((await bankRequest({...input, action:'resolve'})).accountName)
          return
        }
        id = (await bankRequest({...input, action:'save'})).id
      } else {
        const table = db().from('destinations')
        const request = id ? table.update(fields).eq('id',id) : table.insert(fields)
        const result = await request.select('id').single()
        if (!result.data) throw Error('Check the fields and make sure this name is unique.')
        id = result.data.id
      }
      await saved(action==='next' ? id : undefined)
    })
  }

  const issue = error && <p role="alert">{error}</p>
  if (!data) return <section className="finance">{issue || 'Loading your plan…'}</section>
  const isRule = page==='rules'
  const available = data.destinations.filter(d => !data.rules.some(r => r.destination_id===d.id))
  const editing = modal==='wallet' || modal==='beneficiary'
  const needsLookup = modal==='beneficiary' && !destination && !accountName
  return <section className="finance">
    <div className="heading"><h1>{isRule ? 'Split Rules' : 'Destinations'}</h1>
      <button className="button" disabled={busy || (isRule && !available.length)}
        onClick={() => open(isRule ? 'rule' : page)}>+ {isRule ? 'New rule' : page==='wallet' ? 'New wallet' : 'Add beneficiary'}</button>
    </div>
    {!modal && issue}
    {accountingMode==='wallet'&&<p>Planning changes do not move funds. Active beneficiary rules hold automatic allocation until transfer fee policy is verified.</p>}
    {isRule ? <>
      {!setup&&<form className="income" onSubmit={e => {
        e.preventDefault()
        const input = new FormData(e.currentTarget).get('salary')
        void run(async () => {
          const result = await db().from('profiles').update({expected_kobo:hundredths(String(input))})
            .eq('user_id',userId).select().single()
          if (result.error) throw Error('The salary must cover your active rules.')
          await saved()
        })
      }}>
        <label>Expected salary (₦)<input name="salary" inputMode="decimal" required defaultValue={salary ? salary/100 : ''}/></label>
        <button disabled={busy}>Save estimate</button>
        {preview && <span>Estimated remainder <strong>{money(preview.remaining)}</strong></span>}
      </form>}
      {!salary && <p>Save your expected salary to preview and activate rules. You can save drafts at any time.</p>}
      {!available.length && <p>Add another destination to create a new rule. Each destination has one rule.</p>}
      <div className="tabs">{['all','active','paused','draft'].map(f =>
        <button key={f} aria-pressed={filter===f} onClick={() => setFilter(f)}>{f}</button>)}</div>
      {data.rules.filter(r => filter==='all' || r.status===filter).map(r =>
        <article className="ruleLine" key={r.destination_id}>
          <span>#{r.priority}</span><div><strong>{r.name}</strong><div>{label(r.destination_id)}</div></div>
          <span>{value(r)}</span><span>{r.status}</span>
          <button disabled={busy} onClick={() => open('rule',r.destination_id)}>Edit</button>
          <button disabled={busy} onClick={() => r.status==='active'
            ? run(() => saveRule({...r,status:'paused'})) : open('rule',r.destination_id)}>
            {r.status==='active' ? 'Pause' : r.status==='paused' ? 'Resume' : 'Activate'}</button>
          <button disabled={busy} onClick={() => open('delete rule',r.destination_id)}>Delete</button>
        </article>)}
    </> : <>
      <div className="tabs">{!setup&&(['wallet','beneficiary'] as Kind[]).map(k =>
        <button key={k} aria-pressed={page===k} onClick={() => {setPage(k); setSearch('')}}>
          {k==='wallet' ? 'Wallets' : 'Beneficiaries'}</button>)}
        <input type="search" aria-label="Search destinations" placeholder="Search by name" value={search} onChange={e => setSearch(e.target.value)}/>
      </div>
      {!data.destinations.some(d => d.kind===page) && <p>{page==='wallet' ? 'Create a wallet to start saving.' : 'Add someone you pay regularly.'}</p>}
      <div className="cards">{data.destinations.filter(d => d.kind===page && d.name.toLowerCase().includes(search.toLowerCase())).map(d => {
        const linked = data.rules.find(r => r.destination_id===d.id)
        const balance = data.balances[d.id] ?? 0n
        return <article className="panel" key={d.id}>
          <small>{d.category}</small><h2>{d.name}</h2>
          {page==='wallet' ? <><strong>{money(balance)}</strong>
            {d.target_kobo && <><progress value={Number(balance)} max={d.target_kobo} aria-label="Savings progress"/>Target {money(d.target_kobo)}</>}
          </> : <div>{d.bank} · ••••{d.account_number?.slice(-4)}<br/>{d.account_name}</div>}
          <p>{d.note}</p>
          {!setup&&<button onClick={() => open('rule',d.id)}>{linked ? 'Edit rule · '+value(linked) : '+ Create rule'}</button>}
           <div><button disabled={busy} onClick={() => open('activity',d.id)}>Activity</button>
            <button onClick={() => open(d.kind,d.id)}>Edit</button>
            <button onClick={() => open('remove destination',d.id)}>Remove</button></div>
        </article>
      })}</div>
    </>}
    {modal && <Dialog close={() => open()} busy={busy}>
      <h2 id="edit-title">{modal==='activity' ? destination?.name : editing ? (destination?'Edit ':'New ')+title[modal] :
        modal==='rule' ? review ? 'Review split' : 'Configure rule' : 'Confirm removal'}</h2>
      <form onSubmit={submit}><fieldset disabled={busy}>
        {modal==='activity' ? <>
          {destination?.kind === 'beneficiary' ? <>
            <p>{destination.bank} · ••••{destination.account_number?.slice(-4)} · {destination.account_name}</p>
            {activityLoaded && <p>Total successfully sent (excluding reversals) · <strong>{money(totalSent)}</strong></p>}
          </> : <>
            <p>Wallet balance · {money(data.balances[selected] ?? 0n)}</p>
            <p>{destination?.target_kobo ? 'Savings target · '+money(destination.target_kobo) : 'No savings target'}</p>
            <p>Wallet-to-salary return is unavailable in this sandbox.</p>
          </>}
          <p>{rule ? rule.name+' · '+value(rule)+' · '+rule.status : 'No linked rule'}</p>
          <button type="button" disabled={busy} onClick={() => open('rule',selected)}>{rule ? 'Edit linked rule' : 'Create rule'}</button>
          <h3>Recent activity (up to 25 records)</h3>
          {busy ? <p>Loading…</p> : !activityLoaded ? null : destination?.kind === 'beneficiary' ?
            accountingMode==='wallet' ? (walletTransfers?.recent.length?walletTransfers.recent.map(a=><p key={a.id}>{a.claimedAt?new Date(a.claimedAt).toLocaleDateString('en-NG'):'Not claimed'} · {money(BigInt(a.principalKobo))} · {a.state}</p>):<p>No recorded payout operations.</p>) : transfers.length ? transfers.map(a => <p key={a.id}>{new Date(a.created_at).toLocaleDateString('en-NG')} · {money(BigInt(a.requested))} · {a.state}</p>) : <p>No transfer attempts yet.</p>
            : activity.length ? activity.map((a,i) => <p key={i}>{new Date(a.posted_at).toLocaleDateString('en-NG')} · {a.credit==='wallet' ? '+' : '−'}{money(a.amount_kobo)}</p>) : <p>No posted movements yet.</p>}
        </> : editing ? <>
          <label>Name<input name="name" required maxLength={64} defaultValue={destination?.name}/></label>
          <label>Category<select name="category" defaultValue={destination?.category}>
            {categories[modal].map(c => <option key={c}>{c}</option>)}</select></label>
          {modal==='wallet' ? <label>Optional target (₦)<input name="target" inputMode="decimal"
            defaultValue={destination?.target_kobo ? destination.target_kobo/100 : ''}/></label> :
            destination ? <p>{destination.bank} · {destination.account_name}</p> : <>
              {!banks.length && !busy && <button type="button" onClick={() => run(async () => setBanks((await bankRequest({action:'banks'})).banks))}>Retry loading banks</button>}
            <label>Bank<select name="bank" required onChange={() => setAccountName('')}>
                <option value="">Select bank</option>{banks.map(b => <option key={b.code} value={b.code}>{b.name}</option>)}</select></label>
              <label>Account number<input name="number" required pattern="[0-9]{10}" inputMode="numeric" maxLength={10}
                onChange={() => setAccountName('')}/></label>
              {accountName && <p role="status">Confirm recipient · {accountName}</p>}
            </>}
          <label>{modal==='wallet' ? 'Description' : 'Narration'} (optional)<input name="note" maxLength={160} defaultValue={destination?.note}/></label>
          {needsLookup ? <button className="button" value="resolve">Verify account</button> : <>
            <button className="button" value="save">Save</button>
            {!setup&&!rule && <button value="next">Save and create split rule</button>}
          </>}
        </> : modal==='rule' ? <>
          <div hidden={!!review}>
            <label>Destination<select required disabled={!!rule} value={selected} onChange={e => select(e.target.value)}>
              <option value="">Select destination</option>
              {(rule && destination ? [destination] : available).map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select></label>
            <label>Rule name<input required maxLength={64} name="name" defaultValue={rule?.name}/></label>
            <label>Allocation<select value={kind} onChange={e => setKind(e.target.value as PlanRule['kind'])}>
              <option value="fixed">Fixed amount (₦)</option><option value="percentage">Percentage (%)</option></select></label>
            <label>{kind==='fixed' ? 'Amount (₦)' : 'Percentage (%)'}<input key={kind} name="amount" required inputMode="decimal"
              defaultValue={rule?.kind===kind ? rule.amount/100 : ''}/></label>
            <label>Priority · 1 runs first<input name="priority" type="number" min="1" max="10" required defaultValue={rule?.priority ?? 1}/></label>
          </div>
          {review && reviewed ? <>
            <p>{review.name} · {value(review)} · Priority {review.priority}</p>
            {reviewed.allocations.map(a => <p key={a.id}>{label(a.id)} · {a.status==='planned' ? money(a.amount) : 'Cannot allocate'}</p>)}
            <p>Remaining salary · {money(reviewed.remaining)}</p>
            {!reviewed.valid && <p role="alert">Adjust active rules: total percentage must not exceed 100% and every allocation must be positive and fit the salary.</p>}
            <button className="button" disabled={!reviewed.valid}>Confirm and activate</button>
            <button type="button" onClick={() => {setReview(undefined);setError('')}}>Back</button>
          </> : <>
            <button className="button" value="review">Review and activate</button>
            <button value="draft">Save as draft</button>
          </>}
        </> : <>
          <p>{modal==='delete rule' ? 'Delete '+rule?.name : 'Remove '+destination?.name}?</p>
          <button className="button">Confirm removal</button>
        </>}
        {issue}
      </fieldset></form>
    </Dialog>}
  </section>
}
