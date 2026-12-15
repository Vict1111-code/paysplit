import {useEffect,useRef,useState,type RefObject} from 'react'
import {frameGuidance,stableGuidance,type FaceBox,type GuidanceCode} from '../shared/camera-guidance.ts'
export type CameraDetector={detect:(video:HTMLVideoElement)=>FaceBox[],close:()=>void}
export type CameraDetectorFactory=()=>Promise<CameraDetector>
export const createCameraDetector:CameraDetectorFactory=async()=>{
 const {FaceDetector,FilesetResolver}=await import('@mediapipe/tasks-vision')
 const files=await FilesetResolver.forVisionTasks('/kyc-vision/wasm')
 const model=await FaceDetector.createFromOptions(files,{baseOptions:{modelAssetPath:'/kyc-vision/blaze_face_short_range.tflite',delegate:'CPU'},runningMode:'VIDEO',minDetectionConfidence:.5})
 return {detect(video){
  const w=video.videoWidth,h=video.videoHeight
  return model.detectForVideo(video,performance.now()).detections.flatMap(d=>{
   const b=d.boundingBox;if(!b)return []
   const a=d.keypoints?.[0],c=d.keypoints?.[1]
   const eyeTilt=a&&c?Math.atan2(Math.abs((a.y-c.y)*h),Math.abs((a.x-c.x)*w))*180/Math.PI:undefined
   return [{x:b.originX/w,y:b.originY/h,width:b.width/w,height:b.height/h,eyeTilt}]
  })
 },close:()=>model.close()}
}
// Scene illumination, not skin-color classification. Frames stay in browser memory.
function lightLevel(video:HTMLVideoElement,canvas:HTMLCanvasElement){
 const ctx=canvas.getContext('2d',{willReadFrequently:true})
 if(!ctx)return 128
 ctx.drawImage(video,0,0,32,24)
 const data=ctx.getImageData(0,0,32,24).data
 let total=0
 for(let i=0;i<data.length;i+=4)total+=.2126*data[i]+.7152*data[i+1]+.0722*data[i+2]
 return total/(data.length/4)
}
export function useCameraGuidance(camera:boolean,video:RefObject<HTMLVideoElement|null>,factory:CameraDetectorFactory=createCameraDetector){
 const [code,setCode]=useState<GuidanceCode>('loading'),fresh=useRef(0),latest=useRef<GuidanceCode>('loading'),readySince=useRef<number|null>(null)
 useEffect(()=>{
  latest.current='loading';readySince.current=null;setCode('loading');fresh.current=0
  if(!camera)return
  let active=true,detector:CameraDetector|undefined,timer:ReturnType<typeof setTimeout>|undefined,last=-1,previous:{count:number,box?:FaceBox}={count:0}
  const canvas=document.createElement('canvas');canvas.width=32;canvas.height=24
  function publish(next:GuidanceCode){
   if(next==='ready'){if(latest.current!=='ready'||readySince.current===null)readySince.current=performance.now()}else readySince.current=null
   latest.current=next;setCode(next)
  }
  function unavailable(){if(active){fresh.current=0;publish('unavailable')}}
  function visibility(){if(document.hidden){previous={count:0};fresh.current=0;readySince.current=null;if(detector)publish('loading')}}
  document.addEventListener('visibilitychange',visibility)
  const deadline=setTimeout(()=>{unavailable()},20000)
  function tick(){
   if(!active||!detector)return
   const v=video.current
   try{
    if(!document.hidden&&v&&v.readyState>=2&&v.videoWidth&&v.currentTime!==last){
     last=v.currentTime
     const faces=detector.detect(v),light=lightLevel(v,canvas)
     const result=stableGuidance(previous,frameGuidance(faces,light),faces[0])
     previous=result;fresh.current=performance.now();publish(result.code)
    }else if(fresh.current&&performance.now()-fresh.current>1000){previous={count:0};fresh.current=0;publish('loading')}
    timer=setTimeout(tick,200)
   }catch{detector.close();detector=undefined;unavailable()}
  }
  void factory().then(d=>{clearTimeout(deadline);if(!active){d.close();return}detector=d;tick()}).catch(()=>{clearTimeout(deadline);unavailable()})
  return()=>{active=false;document.removeEventListener('visibilitychange',visibility);clearTimeout(deadline);clearTimeout(timer);detector?.close();fresh.current=0;readySince.current=null;latest.current='loading';canvas.width=0;canvas.height=0}
 },[camera,video,factory])
 const freshReady=()=>!document.hidden&&latest.current==='ready'&&readySince.current!==null&&performance.now()-fresh.current<750
 return {code,canCapture:()=>!document.hidden&&(latest.current==='unavailable'||freshReady()),automaticReadySince:()=>freshReady()?readySince.current:null}
}
