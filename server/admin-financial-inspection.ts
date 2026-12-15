import type {SupabaseClient} from '@supabase/supabase-js'
import {accountingMode,modeFenceEnabled} from './accounting-mode.js'
import {ownWalletAnalytics} from './wallet-analytics.js'
import {ownWalletSavings} from './wallet-savings.js'
import {ownWalletHistory} from './wallet-history.js'
import {ownWalletBeneficiaries} from './wallet-beneficiaries.js'
import {ownSplitHistory} from './wallet-manual.js'
// Called only after admin_console authorizes the current actor/session and
// records the customer inspection. Never a standalone customer-facing RPC.
export async function adminFinancialInspection(db:SupabaseClient,owner:string,env:Record<string,string|undefined>){
 const enabled=modeFenceEnabled(env.PAYSPLIT_ACCOUNTING_FENCE??'false')
 const mode=await accountingMode(db,owner,enabled)
 if(mode!=='wallet')return {mode} as const
 const [analytics,savings,history,beneficiaries,splits]=await Promise.all([
  ownWalletAnalytics(db,owner),ownWalletSavings(db,owner),ownWalletHistory(db,owner),ownWalletBeneficiaries(db,owner),ownSplitHistory(db,owner)
 ])
 if(savings.totalKobo!==analytics.balances.savings_kobo||beneficiaries.reservedKobo!==analytics.balances.reserved_kobo||await accountingMode(db,owner,enabled)!=='wallet')throw Error('Financial records changed')
 return {mode,analytics,savings,history,beneficiaries,splits} as const
}
