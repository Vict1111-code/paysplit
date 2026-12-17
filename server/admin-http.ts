import {simulationProjection} from './simulation-interface.js'
import {simulationAdmin,simulationEnabled} from './simulation.js'
import {databaseSecret} from './providers.js'
import {sandboxAdminAllowed} from './sandbox-financial-hold.js'
import {parseWalletOverview} from '../shared/admin-wallet-overview.js'
import {adminFinancialInspection} from './admin-financial-inspection.js'
import type {SupabaseClient} from '@supabase/supabase-js'
import {walletAdminOperation,type SubmitFunding} from './wallet-admin.js'
type AdminDependencies={
 submitFunding?:SubmitFunding,
 env:()=>Record<string,string|undefined>,
 client:(url:string,secret:string)=>SupabaseClient,
 checkPayin:(db:SupabaseClient,id:string,key:string,submit:boolean)=>Promise<string>,
 syncAccount:(db:SupabaseClient,key:string,owner:string)=>Promise<unknown>
}
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)
const reply = (status:number,body:object={}) =>
  Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}})

export function createAdminHandler(deps:AdminDependencies) { return {
  async fetch(request:Request) {
    if (request.method!=='POST') return reply(405)
    const token = request.headers.get('authorization')?.match(/^Bearer (\S+)$/)?.[1]
    if (!token) return reply(401)
    const env=deps.env()
    const { VITE_SUPABASE_URL:url, HEPAID_SECRET_KEY:key } = env
    try {
      const secret=databaseSecret(env)
      if(!url||!secret)return reply(503)
      const db=deps.client(url,secret)
      const {data:{user},error}=await db.auth.getUser(token)
      if (error || !user?.email_confirmed_at || !uuid(user.id)) return reply(401)
      // Parse only after getUser has verified this exact bearer token.
      let session:unknown
      try {
        const parts=token.split('.')
        if(parts.length!==3||parts.some(p=>!p||!/^[A-Za-z0-9_-]+$/.test(p))) return reply(401)
        const claims:unknown=JSON.parse(Buffer.from(parts[1],'base64url').toString())
        if(!record(claims)||claims.sub!==user.id) return reply(401)
        session=claims.session_id
      } catch { return reply(401) }
      if (!uuid(session)) return reply(401)
      let input:unknown
      try { input=await request.json() } catch { return reply(400) }
      if(!record(input))return reply(400)
      const {operation,target=null,payload={}}=input
      if(typeof operation!=='string'||(target!==null&&!uuid(target))||!record(payload))return reply(400)
      if(operation==='simulation_summary'||operation==='simulation_credit'){
        const result=await simulationAdmin(db,user.id,session,target,operation,payload,env)
        return reply(result.status,result.body)
      }
      if(operation==='simulation_transactions'){
        if(target!==null||Object.keys(payload).length)return reply(400)
        if(!simulationEnabled(env))return reply(200,{state:'disabled'})
        const r=await db.rpc('simulation_admin_transactions',{actor_id:user.id,session_key:session})
        if(r.error)return reply(503)
        if(r.data?.state==='denied')return reply(403)
        if(r.data?.state!=='available'||r.data.simulation!==true)return reply(503)
        return reply(200,r.data)
      }
      if(!sandboxAdminAllowed(operation,env))return reply(503,{code:'SANDBOX_FINANCIAL_HELD'})
      if(operation==='wallet_overview'){
        if(target!==null||Object.keys(payload).length)return reply(400)
        if(deps.env().PAYSPLIT_ACCOUNTING_FENCE!=='true')return reply(200,{state:'disabled'})
        const r=await db.rpc(simulationEnabled(env)?'simulation_admin_overview':'wallet_admin_overview',{actor_id:user.id,session_key:session})
        if(r.error)return reply(503)
        if(r.data?.state==='denied')return reply(403)
        return reply(200,parseWalletOverview(r.data))
      }
      if (operation==='wallet_review'||operation==='wallet_prepare'||operation==='wallet_cancel'||operation==='wallet_submit') {
        const result=await walletAdminOperation(db,user.id,session,operation,target,payload,env,deps.submitFunding)
        return reply(result.status,result.body)
      }
      if (!['overview','customer','settings','password_change','submit','reconcile','audit'].includes(operation))
        return reply(400)
      const payment=operation==='submit' || operation==='reconcile'
      if (payment && !key?.startsWith('hp_test_sk_'))
        return reply(503)
      if (operation==='submit' && (typeof payload.amount!=='number' || !Number.isSafeInteger(payload.amount) || payload.amount<1 ||
          payload.amount>999999999999 || typeof payload.revision!=='string')) return reply(400)
      const result=await db.rpc('admin_console',{actor_id:user.id,session_key:session,operation,target,payload})
      if (result.error) return reply(400)
      if (result.data?.denied) return reply(403)
      if (result.data?.blocked) return reply(409)
      if(operation==='customer'){
        if(!target||result.data?.profile?.id!==target)return reply(409)
        let financial:Awaited<ReturnType<typeof adminFinancialInspection>>
        if(simulationEnabled(env)){
          const mode=await db.rpc('wallet_accounting_mode',{owner_id:target})
          if(mode.error||!['legacy','frozen','wallet'].includes(mode.data))return reply(503)
          if(mode.data==='wallet'){
            const sim=await simulationAdmin(db,user.id,session,target,'simulation_summary',{},env)
            if(sim.status!==200||sim.body.state!=='ready')return reply(sim.status===200?409:sim.status,sim.body)
            const projected=await simulationProjection(db,target,sim.body)
            financial={mode:'wallet',analytics:projected.analytics,savings:projected.savings,history:projected.history,beneficiaries:projected.beneficiaries,splits:projected.splits}
          }else financial={mode:mode.data}
        }else financial=await adminFinancialInspection(db,target,deps.env())
        // A second authorized customer read after the financial projections
        // prevents returning records after membership/session revocation.
        if(financial.mode!=='legacy'){
          const check=await db.rpc('admin_console',{actor_id:user.id,session_key:session,operation:'customer',target,payload:{}})
          if(check.error)return reply(503)
          if(check.data?.denied)return reply(403)
          if(check.data?.profile?.id!==target||check.data.revision!==result.data.revision)return reply(409)
        }
        return reply(200,{...result.data,financial,...(financial.mode==='wallet'&&simulationEnabled(env)?{simulation_enabled:true}:{})})
      }
      if(operation==='overview'&&simulationEnabled(env))return reply(200,{...result.data,simulation_enabled:true})
      if (!payment) return reply(200,result.data)
      if (operation==='reconcile' && !result.data.ok) return reply(404)
      const id=operation==='submit' ? result.data.id : target
      try {
        const state=await deps.checkPayin(db,id,key!,operation==='submit').catch(()=>'unconfirmed')
        if (operation==='reconcile' || state==='succeeded') {
          const run=await db.from('admin_payins').select('customer').eq('id',id).single()
          if (!run.data) return reply(202,{id,state,checked:false})
          try {
            await deps.syncAccount(db,key!,run.data.customer)
            return reply(200,{id,state,checked:true})
          } catch { return reply(202,{id,state,checked:false}) }
        }
        return reply(200,{id,state})
      } catch {
        return reply(202,{id,state:'unconfirmed'})
      }
    } catch { return reply(503) }
  }
} }
