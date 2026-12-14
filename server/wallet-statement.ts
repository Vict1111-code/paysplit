import type {SupabaseClient} from '@supabase/supabase-js'
import {accountingMode} from './accounting-mode.js'
import {walletStatementRange,buildWalletStatement,STATEMENT_LIMIT} from '../shared/wallet-statement.js'
export async function ownWalletStatement(db:SupabaseClient,owner:string,start:unknown,end:unknown){
 if(await accountingMode(db,owner)!=='wallet')throw Error('Wallet statement unavailable')
 const range=walletStatementRange(start,end)
 // One bounded response with exact count. Do not export a truncated report.
 const r=await db.from('wallet_candidate_journal').select('user_id,reference,posted_at,debit,credit,amount_kobo',{count:'exact'})
  .eq('user_id',owner).lt('posted_at',range.cutoff).order('posted_at').order('reference').limit(STATEMENT_LIMIT+1)
 if(r.error)throw Error('Wallet statement unavailable')
 return buildWalletStatement(owner,range.start,range.end,r.data,r.count)
}
