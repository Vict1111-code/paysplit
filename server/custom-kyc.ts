// Direct sandbox verification. No request bodies or provider evidence are logged.
import {ProviderError,type Config,type Method} from './providers.js'
const host='https://sandbox.dojah.io'
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)
const score=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)&&v>=90&&v<=100
export function customKycEnabled(env:Config){
 const f=env.PAYSPLIT_CUSTOM_KYC
 if(f===undefined||f==='false')return false
 if(f!=='true'||env.PAYSPLIT_WALLET_ONBOARDING!=='true'||env.DOJAH_BASE_URL!==host||!env.DOJAH_APP_ID||!env.DOJAH_SECRET_KEY)throw new ProviderError('CUSTOM_KYC_CONFIG')
 return true
}
export function parseCustomKyc(value:unknown){
 if(!object(value)||value.consent!==true||!['bvn','nin'].includes(String(value.method))||typeof value.number!=='string'||!/^\d{11}$/.test(value.number)||typeof value.image!=='string'||value.image.length<16||value.image.length>900000||!/^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(value.image))throw new ProviderError('CUSTOM_KYC_INPUT')
 return {method:value.method as Method,number:value.number,image:value.image}
}
export function verifyDirectLiveness(value:unknown){
 if(!object(value)||!object(value.entity)||!object(value.entity.face)||!object(value.entity.liveness))return false
 return value.entity.face.face_detected===true&&value.entity.face.multiface_detected===false&&value.entity.liveness.liveness_check===true&&score(value.entity.liveness.liveness_probability)
}
export function verifyDirectIdentity(value:unknown,method:Method,number:string){
 if(!object(value)||!object(value.entity)||!object(value.entity.selfie_verification))throw new ProviderError('CUSTOM_KYC_EVIDENCE')
 const e=value.entity,match=e.selfie_verification as Record<string,unknown>
 const id=e[method],first=method==='bvn'?e.first_name:e.firstname,last=method==='bvn'?e.last_name:e.surname
 // Provider docs permit masked identifiers. Accept only matching visible digits
 // with exactly 11 characters and at least four visible digits at the end.
 if(typeof id!=='string'||!(id===number||(/^[0-9]+\*+[0-9]{4,}$/.test(id)&&id.length===11&&[...id].every((c,i)=>c==='*'||c===number[i])))||
 match.match!==true||!score(match.confidence_value)||typeof first!=='string'||typeof last!=='string'||!first.trim()||!last.trim()||(first.trim()+' '+last.trim()).length>200)throw new ProviderError('CUSTOM_KYC_EVIDENCE')
 return {number,name:first.trim()+' '+last.trim()}
}
export async function verifyCustomIdentity(input:ReturnType<typeof parseCustomKyc>,env:Config,request:typeof fetch=fetch){
 if(!customKycEnabled(env))throw new ProviderError('CUSTOM_KYC_CONFIG')
 async function post(path:string,body:object){
  try{
   const r=await request(host+path,{method:'POST',headers:{Authorization:env.DOJAH_SECRET_KEY!,AppId:env.DOJAH_APP_ID!,'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000)})
   if(!r.ok)throw new ProviderError('CUSTOM_KYC_PROVIDER',r.status)
   return await r.json()
  }catch(e){if(e instanceof ProviderError)throw e;throw new ProviderError('CUSTOM_KYC_PROVIDER')}
 }
 if(!verifyDirectLiveness(await post('/api/v1/ml/liveness',{image:input.image})))throw new ProviderError('CUSTOM_KYC_LIVENESS')
 const identity=verifyDirectIdentity(await post('/api/v1/kyc/'+input.method+'/verify',{[input.method]:input.number,selfie_image:input.image,threshold:90}),input.method,input.number)
 return {method:input.method,...identity}
}
