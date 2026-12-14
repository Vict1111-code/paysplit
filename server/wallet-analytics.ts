import type {SupabaseClient} from '@supabase/supabase-js'
import {parseAnalytics} from '../shared/wallet-analytics.js'
export async function ownWalletAnalytics(db:SupabaseClient,owner:string){
 const r=await db.rpc('wallet_dashboard_analytics',{owner_id:owner})
 if(r.error)throw Error('Analytics unavailable')
 return parseAnalytics(r.data)
}
