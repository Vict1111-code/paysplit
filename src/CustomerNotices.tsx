import React,{useEffect,useState} from 'react'
import {client} from './client'
import {emailLabels,noticeCategory,parseNotices,type Notice} from '../shared/customer-settings.ts'
export function CustomerNotices({userId,transport}:{userId:string,transport?:()=>Promise<unknown>}){
 const [rows,setRows]=useState<Notice[]>(),[error,setError]=useState(false),[revision,setRevision]=useState(0),[filter,setFilter]=useState('all')
 useEffect(()=>{
  let active=true;setRows(undefined);setError(false)
  async function read(){
   if(transport)return parseNotices(await transport())
   const {data:{session}}=await client!.auth.getSession()
   if(session?.user.id!==userId)throw Error()
   const r=await client!.from('notifications').select('id,message,created_at,email_state').eq('user_id',userId).order('created_at',{ascending:false}).order('id').limit(50)
   if(r.error)throw Error()
   return parseNotices(r.data)
  }
  read().then(v=>{if(active)setRows(v)}).catch(()=>{if(active)setError(true)})
  return()=>{active=false}
 },[userId,revision,transport])
 const filtered=rows?.filter(n=>filter==='all'||noticeCategory(n.id)===filter)
 return <section className="customer-notices"><div className="settings-heading"><h3>Notification inbox</h3><button type="button" onClick={()=>setRevision(n=>n+1)}>Refresh notices</button></div><p>Latest 50 notices. Email status reflects the recorded delivery attempt, not whether a message was read.</p><label>Notice category<select aria-label="Notice category" value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">All notices</option>{['Salary','Split','Transfer','Account'].map(c=><option key={c}>{c}</option>)}</select></label>{error?<p role="alert">Notices unavailable. Refresh to retry.</p>:!rows?<p role="status">Loading notices…</p>:!filtered?.length?<p>No matching notices.</p>:filtered.map(n=><article key={n.id}><small>{noticeCategory(n.id)} · {new Date(n.created_at).toLocaleString('en-NG',{timeZone:'Africa/Lagos'})}</small><p>{n.message}</p><span>Email: {emailLabels[n.email_state]}</span></article>)}</section>
}
