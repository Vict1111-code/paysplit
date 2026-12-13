import React, { useCallback, useEffect, useState } from 'react'
import { client } from './client'
import { money } from '../shared/plan.ts'

type Salary = { id:string, amount:number, paid_at:string, execution:string }
type Line = { credit_id:string, label:string, requested:number, state:string, priority:number }
type Review = { id:string, plan:Line[] }

function receipt(row:Salary, lines:Line[]) {
  const content = ['PaySplit · Sandbox transaction record',row.id,row.paid_at,
    'Salary received '+money(row.amount), 'Execution '+row.execution,
    ...lines.map(l => l.label+' · requested '+money(l.requested)+' · '+l.state),
    'Generated '+new Date().toISOString()].join('\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([content],{type:'text/plain;charset=utf-8'}))
  a.download = 'PaySplit-'+row.id+'.txt'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href),1000)
}

export function Activity({userId,active,refresh}:{userId:string,active:boolean,refresh:()=>Promise<void>}) {
  const [credits,setCredits] = useState<Salary[]>([])
  const [lines,setLines] = useState<Line[]>([])
  const [notes,setNotes] = useState<string[]>([])
  const [statusFilter,setStatusFilter]=useState('')
  const [review,setReview] = useState<Review>()
  const [busy,setBusy] = useState(true)
  const [notice,setNotice]=useState('')
  const [error,setError] = useState('')
  const load = useCallback(async () => {
    const [s,n] = await Promise.all([
      client!.from('salary_credits').select('id,amount,paid_at,execution').eq('user_id',userId)
        .order('paid_at',{ascending:false}).limit(25),
      client!.from('notifications').select('message').eq('user_id',userId).order('created_at',{ascending:false}).limit(5)
    ])
    if (!s.data || !n.data) throw Error()
    const entries = s.data.length ? await client!.from('allocations').select('credit_id,label,requested,state,priority')
      .in('credit_id',s.data.map(r => r.id)).order('created_at') : {data:[]}
    if (!entries.data) throw Error()
    setCredits(s.data)
    setLines(entries.data)
    setNotes(n.data.map(r => r.message))
  },[userId])
  useEffect(() => {
    load().catch(() => setError('Could not load activity.')).finally(() => setBusy(false))
  },[load])

  async function run(id?:string, confirm=false) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      if (id || active) {
        const {data} = await client!.auth.getSession()
        if (data.session?.user.id!==userId) throw Error()
        const response = await fetch('/api/payments',{method:'POST',headers:{
          'Content-Type':'application/json',Authorization:'Bearer '+data.session.access_token
        },body:JSON.stringify({id,action:!id?'sync':confirm?'manual':'preview',plan:confirm?review?.plan:undefined})})
        if (!response.ok) throw Error()
        const result = await response.json()
        if (!id) setNotice('HePaid checked · '+result.confirmed+' confirmed credits on this account.')
        else if (!confirm) {
          setReview({id,plan:result.plan})
          return
        }
      }
      setReview(undefined)
      await Promise.all([load(),refresh()])
    } catch {
      setReview(undefined)
      setError('Could not confirm the latest status. Refresh before retrying.')
    } finally { setBusy(false) }
  }

  return <section className="panel">
    <div className="heading"><h2>Recent activity</h2><button disabled={busy} onClick={() => run()}>{active?'Check deposits':'Refresh'}</button></div>
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert">{error}</p>}
    {busy && <p role="status">Checking activity…</p>}
    {!busy && !credits.length && !error && <p>No salary payments yet.</p>}
    {credits.length>0 && <label>Split status <select value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}>
      <option value="">All statuses</option>
      {['successful','partially completed','failed','pending','available','additional'].map(s=><option key={s}>{s}</option>)}
    </select></label>}
    {credits.map(row => {
      const items = lines.filter(l => l.credit_id===row.id)
      const pending = items.some(i => ['queued','pending'].includes(i.state))
      const count = items.filter(i => i.state==='succeeded').length
      const status = !items.length ? row.execution : pending ? 'pending' :
        count===items.length ? 'successful' : count ? 'partially completed' : 'failed'
      if (statusFilter && statusFilter!==status) return null
      return <details key={row.id}>
        <summary>{new Date(row.paid_at).toLocaleDateString('en-NG',{timeZone:'Africa/Lagos'})} · {money(row.amount)} · {status}</summary>
        <p style={{overflowWrap:'anywhere'}}>{row.id} · {row.execution}</p>
        {items.map((line,i) => <p key={i}>{line.label} · {money(line.requested)} · {line.state}</p>)}
        <button onClick={() => receipt(row,items)}>Download record</button>
        {row.execution==='available' && <button disabled={busy} onClick={() => run(row.id)}>Run Now</button>}
        {review?.id===row.id && <div>
          <h3>Review allocations</h3>
          {review.plan.map((l,i) => <p key={i}>{l.label} · {money(l.requested)} · {l.state==='skipped' ? 'Skip' : 'Planned'}</p>)}
          {review.plan.length ? <button className="button" disabled={busy} onClick={() => run(row.id,true)}>Confirm sandbox split</button>
            : <p>Activate at least one rule first.</p>}
          <button disabled={busy} onClick={() => setReview(undefined)}>Cancel</button>
        </div>}
      </details>
    })}
    {notes.length>0 && <details><summary>Notifications</summary>{notes.map((note,i) => <p key={i}>{note}</p>)}</details>}
  </section>
}
