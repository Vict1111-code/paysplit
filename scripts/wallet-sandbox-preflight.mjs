// Explicit opt-in, local operator only. No network in ordinary CI.
import {sandboxPreflight} from '../server/wallet-sandbox-preflight.ts'
import {verifyWalletProduct,readWallet,listWalletMovements} from '../server/hepaid-wallet.ts'
// Defense in depth: this process can only send GETs to the known Test API.
const originalFetch=globalThis.fetch
globalThis.fetch=async(input,init)=>{
 const url=new URL(typeof input==='string'||input instanceof URL?input:input.url)
 const method=(init?.method??(input instanceof Request?input.method:'GET')).toUpperCase()
 if(method!=='GET'||url.origin!=='https://hepaid-be-dev-14573850302.europe-west1.run.app'||!url.pathname.startsWith('/v1/')||init?.body!=null)
  throw Error('Read-only sandbox guard')
 return originalFetch(input,{...init,redirect:'error'})
}
try{
 const result=await sandboxPreflight(process.env,{verify:verifyWalletProduct,balance:readWallet,movements:listWalletMovements})
 console.log(JSON.stringify(result))
 if(result.state!=='read_only_pass')process.exitCode=1
}catch{
 console.log(JSON.stringify({state:'held',reason:'preflight_unavailable'}))
 process.exitCode=1
}finally{globalThis.fetch=originalFetch}
