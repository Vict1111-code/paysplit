import {simulationActions,simulationInterface} from '../server/simulation-interface.js'
import {simulationEnabled,simulationCustomer,simulationRpc} from '../server/simulation.js'
import {sandboxFinancialHold,sandboxPaymentAllowed} from '../server/sandbox-financial-hold.js'
import {ownWalletAnalytics} from '../server/wallet-analytics.js'
import {reviewManual,runManual,ownSplitHistory} from '../server/wallet-manual.js'
import {ownWalletSalaryAccount} from '../server/wallet-salary-account.js'
import {ownWalletBeneficiaries} from '../server/wallet-beneficiaries.js'
import {ownWalletSavings} from '../server/wallet-savings.js'
import {ownWalletStatement} from '../server/wallet-statement.js'
import {ownWalletHistory} from '../server/wallet-history.js'
import {runWalletRecoveryWorker} from '../server/wallet-recovery-worker.js'
import {recoverSignedWalletCredit,recoverSignedWalletPayout,recoverOwnWalletOperation} from '../server/wallet-recovery-routes.js'
import { accountingMode, customerAccountingSummary, modeFenceEnabled, requireLegacyAccounting } from '../server/accounting-mode.js'
import { syncAccount, syncAccounts } from '../server/credits.js'
import { databaseSecret } from '../server/providers.js'
import { createClient } from '@supabase/supabase-js'
import { signed, credit } from '../server/hepaid.js'
import { checkPayin } from '../server/payins.js'
import { dispatch, notify, payout } from '../server/dispatch.js'

function reply(status:number, data:object={}) {
  return Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}})
}

export default {
  async fetch(req:Request) {
    const { VITE_SUPABASE_URL:url, HEPAID_WEBHOOK_SECRET:signing,
      HEPAID_SECRET_KEY:key, CRON_SECRET:cron } = process.env
    const auth = req.headers.get('authorization')
    try {
      const secret=databaseSecret(process.env)
      if(!url||!secret)return reply(503)
      const db=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}})
      if (req.method==='GET') {
        if (!cron || auth!=='Bearer '+cron) return reply(401)
        if(simulationEnabled(process.env)){
          const result=await simulationRpc(db,'simulation_due_batch')
          return reply(result.status,{simulation:result.body})
        }
        if(sandboxFinancialHold())return reply(503,{code:'SANDBOX_FINANCIAL_HELD'})
        if (!key?.startsWith('hp_test_sk_')) return reply(503)
        const failed=await syncAccounts(db,key)
        await notify(db)
        const wallet=await runWalletRecoveryWorker(db)
        return reply(failed||['held','error','lease_lost'].includes(wallet.state) ? 503 : 200,{failed,wallet:wallet.state,...('counts' in wallet?{wallet_batch:{counts:wallet.counts,stop:wallet.stop,elapsed_ms:wallet.elapsed_ms}}:{})})
      }
      if (req.method!=='POST') return reply(405)
      const signature = req.headers.get('hepaid-signature')
      if (signature) {
        if (!signing || !key?.startsWith('hp_test_sk_')) return reply(503)
        const raw = new Uint8Array(await req.arrayBuffer())
        if (!signed(raw,signature,signing)) return reply(401)
        if(sandboxFinancialHold())return reply(503,{code:'SANDBOX_FINANCIAL_HELD'})
        const event = JSON.parse(new TextDecoder().decode(raw))
        if (!event.id || event.mode!=='Test') return reply(400)
        if (event.type==='virtual_account.credited') {
          const args = credit(event.id,event.data)
          if(modeFenceEnabled()){
            const owner=await db.from('onboarding').select('user_id').eq('account_id',args.account).maybeSingle()
            if(owner.error||!owner.data) return reply(503)
            await requireLegacyAccounting(db,owner.data.user_id)
          }
          const result = await db.rpc('receive_salary',args)
          if (result.error) return reply(503)
          await dispatch(db,args.payment)
        } else if(event.type==='wallet.credited') {
          await recoverSignedWalletCredit(db,event)
          return reply(200)
        } else if (['transfer.succeeded','transfer.failed','transfer.reversed'].includes(event.type)) {
          const ref = event.data?.reference
          if (typeof ref==='string' && /^admin_[a-f0-9-]{36}$/.test(ref)) {
            await checkPayin(db,ref.slice(6),key)
            return reply(200)
          }
          if (typeof ref==='string' && /^wallet_payout_[a-f0-9-]{36}$/.test(ref)) {
            await recoverSignedWalletPayout(db,ref.slice('wallet_payout_'.length))
            return reply(200)
          }
          if (typeof ref!=='string' || !/^ps_[a-f0-9-]{36}$/.test(ref)) return reply(200)
          // Reconcile against provider state, including out-of-order reversal notices.
          await payout(db,ref.slice(3),key)
        } else return reply(200)
        await notify(db)
        return reply(200)
      }
      if (!auth?.startsWith('Bearer ')) return reply(401)
      const {data:{user},error} = await db.auth.getUser(auth.slice(7))
      if (error || !user?.email_confirmed_at) return reply(401)
      const body = await req.json()
      if(['simulation-summary','simulation-review','simulation-run'].includes(body?.action)){
        const result=await simulationCustomer(db,user.id,auth.slice(7),body,process.env)
        return reply(result.status,result.body)
      }
      if(simulationEnabled(process.env)&&simulationActions.has(body?.action)&&await accountingMode(db,user.id)==='wallet'){
        const result=await simulationInterface(db,user.id,auth.slice(7),body,process.env)
        return reply(result.status,result.body)
      }
      if(!sandboxPaymentAllowed(body?.action))return reply(503,{code:'SANDBOX_FINANCIAL_HELD'})
      if(body.action==='accounting'){
        const summary=await customerAccountingSummary(db,user.id)
        return reply(200,{...summary,...(summary.mode==='wallet'&&simulationEnabled(process.env)?{simulation_enabled:true}:{})})
      }
      const mode=await accountingMode(db,user.id)
      if(body.action==='wallet-analytics'){
        if(mode!=='wallet')return reply(409,{code:'ACCOUNTING_MODE_HELD'})
        return reply(200,await ownWalletAnalytics(db,user.id))
      }
      if(body.action==='wallet-split-review'||body.action==='wallet-split-run'||body.action==='wallet-split-history'){
        if(mode!=='wallet')return reply(409,{code:'ACCOUNTING_MODE_HELD'})
        if(body.action==='wallet-split-history')return reply(200,await ownSplitHistory(db,user.id))
        if(body.action==='wallet-split-review')return reply(200,await reviewManual(db,user.id))
        const result=await runManual(db,user.id,body)
        return reply(result.state==='executed'?200:409,result)
      }
      if(body.action==='wallet-salary-account') {
        if(mode!=='wallet')return reply(409,{code:'ACCOUNTING_MODE_HELD'})
        return reply(200,await ownWalletSalaryAccount(db,user.id))
      }
      if(body.action==='wallet-beneficiaries') {
        if(mode!=='wallet')return reply(409,{code:'ACCOUNTING_MODE_HELD'})
        return reply(200,await ownWalletBeneficiaries(db,user.id))
      }
      if(body.action==='wallet-savings') {
        if(mode!=='wallet')return reply(409,{code:'ACCOUNTING_MODE_HELD'})
        return reply(200,await ownWalletSavings(db,user.id))
      }
      if(body.action==='wallet-statement') {
        if(mode!=='wallet')return reply(409,{code:'ACCOUNTING_MODE_HELD'})
        return reply(200,await ownWalletStatement(db,user.id,body.start,body.end))
      }
      if(body.action==='wallet-history') {
        if(mode!=='wallet')return reply(409,{code:'ACCOUNTING_MODE_HELD'})
        return reply(200,await ownWalletHistory(db,user.id))
      }
      if(body.action==='wallet-recover') {
        if(mode!=='wallet') return reply(409,{code:'ACCOUNTING_MODE_HELD'})
        const result=await recoverOwnWalletOperation(db,user.id,body)
        return reply(result.state==='reconciliation_required'?202:200,result)
      }
      if(mode!=='legacy') return reply(409,{code:'ACCOUNTING_MODE_HELD'})
      if (body.action==='sync') {
        if (!key?.startsWith('hp_test_sk_')) return reply(503)
        const confirmed=await syncAccount(db,key,user.id)
        await notify(db,user.id)
        return reply(200,{confirmed})
      }
      if (!['preview','manual'].includes(body.action) || typeof body.id!=='string') return reply(400)
      const result = await db.rpc('plan_credit',{ owner_id:user.id,payment:body.id,intent:body.action,
        reviewed:body.action==='manual' ? body.plan : null })
      if (result.error) return reply(409)
      if (body.action==='manual') {
        await dispatch(db,body.id)
        await notify(db)
      }
      return reply(200,{plan:result.data})
    } catch {
      return reply(503)
    }
  }
}
