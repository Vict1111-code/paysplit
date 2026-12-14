import { walletAdminOperation } from '../server/wallet-admin.js'
import { syncAccount } from '../server/credits.js'
import { createClient } from '@supabase/supabase-js'
import { checkPayin } from '../server/payins.js'

const reply = (status:number,body:object={}) =>
  Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}})

export default {
  async fetch(request:Request) {
    if (request.method!=='POST') return reply(405)
    const token = request.headers.get('authorization')?.match(/^Bearer (\S+)$/)?.[1]
    if (!token) return reply(401)
    const { VITE_SUPABASE_URL:url, SUPABASE_SECRET_KEY:secret, HEPAID_SECRET_KEY:key } = process.env
    if (!url || !secret) return reply(503)
    try {
      const db=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}})
      const {data:{user},error}=await db.auth.getUser(token)
      if (error || !user?.email_confirmed_at) return reply(401)
      // Parse only after getUser has verified this exact bearer token.
      const session = JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString()).session_id
      if (!session) return reply(401)
      const input=await request.json()
      const { operation, target=null, payload={} }=input
      if (operation==='wallet_review'||operation==='wallet_prepare') {
        const result=await walletAdminOperation(db,user.id,session,operation,target,payload)
        return reply(result.status,result.body)
      }
      if (!['overview','customer','settings','password_change','submit','reconcile','audit'].includes(operation))
        return reply(400)
      const payment=operation==='submit' || operation==='reconcile'
      if (payment && !key?.startsWith('hp_test_sk_'))
        return reply(503)
      if (operation==='submit' && (!Number.isSafeInteger(payload.amount) || payload.amount<1 ||
          payload.amount>999999999999 || typeof payload.revision!=='string')) return reply(400)
      const result=await db.rpc('admin_console',{actor_id:user.id,session_key:session,operation,target,payload})
      if (result.error) return reply(400)
      if (result.data?.denied) return reply(403)
      if (result.data?.blocked) return reply(409)
      if (!payment) return reply(200,result.data)
      if (operation==='reconcile' && !result.data.ok) return reply(404)
      const id=operation==='submit' ? result.data.id : target
      try {
        const state=await checkPayin(db,id,key!,operation==='submit').catch(()=>'unconfirmed')
        if (operation==='reconcile' || state==='succeeded') {
          const run=await db.from('admin_payins').select('customer').eq('id',id).single()
          if (!run.data) return reply(202,{id,state,checked:false})
          try {
            await syncAccount(db,key!,run.data.customer)
            return reply(200,{id,state,checked:true})
          } catch { return reply(202,{id,state,checked:false}) }
        }
        return reply(200,{id,state})
      } catch {
        return reply(202,{id,state:'unconfirmed'})
      }
    } catch { return reply(503) }
  }
}
