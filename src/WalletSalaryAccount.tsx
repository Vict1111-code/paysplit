import React,{useEffect,useState} from 'react'
import {client} from './client'
import type {SalaryAccount} from '../shared/wallet-customer.ts'
export function WalletSalaryAccount({userId}:{userId:string}){
 const [data,setData]=useState<SalaryAccount>(),[error,setError]=useState(''),[revision,refresh]=useState(0),[copied,setCopied]=useState('')
 useEffect(()=>{
  let active=true;setData(undefined);setError('');setCopied('')
  async function load(){
   const {data:{session}}=await client!.auth.getSession()
   if(!session||session.user.id!==userId)throw Error()
   const r=await fetch('/api/payments',{method:'POST',headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},body:JSON.stringify({action:'wallet-salary-account'})})
   if(!r.ok)throw Error()
   const result=await r.json() as SalaryAccount
   if(!Array.isArray(result.accounts)||!result.accounts.length||result.accounts.some(a=>!/^\d{10}$/.test(a.accountNumber)||typeof a.bank!=='string'||typeof a.accountName!=='string'))throw Error()
   if(active)setData(result)
  }
  load().catch(()=>{if(active)setError('Salary account details unavailable. Refresh to retry.')})
  return ()=>{active=false}
 },[userId,revision])
 return <section className="panel"><div className="heading"><h2>Dedicated salary account</h2><button onClick={()=>refresh(x=>x+1)}>Refresh account</button></div>
 <p>Sandbox only. Never send real money. Account details are from the verified local wallet registry, not a fresh provider balance check.</p>
 {error?<p role="alert">{error}</p>:!data?<p role="status">Loading account details…</p>:data.accounts.map(a=><article key={a.bank+':'+a.accountNumber}><p>{a.bank} · {a.accountName}</p><strong>{a.accountNumber}</strong>{' '}<button onClick={()=>navigator.clipboard.writeText(a.accountNumber).then(()=>setCopied('Account number copied.')).catch(()=>setCopied('Select the number to copy it.'))}>Copy number</button></article>)}
 {copied&&<p role="status">{copied}</p>}</section>
}
