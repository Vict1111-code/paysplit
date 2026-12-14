import {createAdminHandler} from '../server/admin-http.js'
import {syncAccount} from '../server/credits.js'
import {createClient} from '@supabase/supabase-js'
import {submitStagedWalletFunding} from '../server/wallet-funding-integration.js'
import {checkPayin} from '../server/payins.js'

export default createAdminHandler({
 env:()=>process.env,
 client:(url,secret)=>createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}}),
 checkPayin,syncAccount,submitFunding:submitStagedWalletFunding
})
