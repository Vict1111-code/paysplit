import test from 'node:test'
import assert from 'node:assert/strict'
import {parseCustomKyc,verifyDirectLiveness,verifyDirectIdentity,verifyCustomIdentity} from '../server/custom-kyc.ts'
const env={PAYSPLIT_CUSTOM_KYC:'true',PAYSPLIT_WALLET_ONBOARDING:'true',DOJAH_BASE_URL:'https://sandbox.dojah.io',DOJAH_APP_ID:'fixture',DOJAH_SECRET_KEY:'fixture'}
const input=parseCustomKyc({consent:true,method:'bvn',number:'22222222222',image:'/9j/ABCDEFGHIJKLMNOP'})
const live={entity:{face:{face_detected:true,multiface_detected:false},liveness:{liveness_check:true,liveness_probability:98}}}
const match={entity:{bvn:'2*****22222',first_name:'Test',last_name:'Person',selfie_verification:{match:true,confidence_value:99}}}
test('direct verification uses same capture for two independent sandbox checks',async()=>{
 const calls=[]
 const r=await verifyCustomIdentity(input,env,async(url,init)=>{calls.push({url,body:JSON.parse(init.body)});return Response.json(calls.length===1?live:match)})
 assert.equal(r.name,'Test Person');assert.equal(calls.length,2);assert.equal(calls[0].body.image,calls[1].body.selfie_image)
 assert.ok(calls.every(c=>c.url.startsWith('https://sandbox.dojah.io/')))
})
test('weak, missing, multiface evidence and unmatched identity fail closed',()=>{
 assert.equal(verifyDirectLiveness({entity:{face:{face_detected:true,multiface_detected:true},liveness:live.entity.liveness}}),false)
 assert.equal(verifyDirectLiveness({entity:{face:live.entity.face,liveness:{liveness_check:true}}}),false)
 assert.throws(()=>verifyDirectIdentity({...match,entity:{...match.entity,bvn:'3*****22222'}},'bvn',input.number))
 assert.throws(()=>parseCustomKyc({...input,consent:false}))
 assert.throws(()=>verifyDirectIdentity({...match,entity:{...match.entity,selfie_verification:{match:true,confidence_value:89}}},'bvn',input.number))
})
test('disabled or live host cannot call provider; failed liveness blocks identity call',async()=>{
 let calls=0;const fetcher=async()=>{calls++;return Response.json({})}
 await assert.rejects(verifyCustomIdentity(input,{},fetcher))
 await assert.rejects(verifyCustomIdentity(input,{...env,DOJAH_BASE_URL:'https://api.dojah.io'},fetcher))
 assert.equal(calls,0)
 await assert.rejects(verifyCustomIdentity(input,env,fetcher));assert.equal(calls,1)
})
