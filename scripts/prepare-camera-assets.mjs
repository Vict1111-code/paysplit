// Self-host pinned MediaPipe runtime and versioned official model. No camera data or credentials involved.
import {mkdir,cp,readFile,writeFile} from 'node:fs/promises'
const dir=new URL('../public/kyc-vision/',import.meta.url)
await mkdir(dir,{recursive:true})
await cp(new URL('../node_modules/@mediapipe/tasks-vision/wasm/',import.meta.url),new URL('wasm/',dir),{recursive:true})
const target=new URL('blaze_face_short_range.tflite',dir)
const valid=b=>b.length>10000&&b.length<1000000&&b.subarray(4,8).toString()==='TFL3'
let existing
try{existing=await readFile(target)}catch{}
if(!existing||!valid(existing)){
 const res=await fetch('https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite',{redirect:'error',signal:AbortSignal.timeout(30000)})
 if(!res.ok)throw Error('Unable to download pinned camera model: '+res.status)
 const bytes=Buffer.from(await res.arrayBuffer())
 if(!valid(bytes))throw Error('Unexpected camera model format')
 await writeFile(target,bytes)
}
