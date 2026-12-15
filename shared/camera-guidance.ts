// Advisory capture quality only. This is not identity or liveness verification.
export type FaceBox={x:number,y:number,width:number,height:number,eyeTilt?:number}
export type GuidanceCode='loading'|'unavailable'|'dark'|'bright'|'missing'|'multiple'|'closer'|'farther'|'left'|'right'|'up'|'down'|'level'|'steady'|'ready'
export const guidanceMessages:Record<GuidanceCode,string>={
 loading:'Starting live positioning guide…',unavailable:'Live face guidance unavailable. Align manually inside the oval in even lighting.',
 dark:'Move toward a light source or turn on a light.',bright:'Reduce bright light or glare facing the camera.',
 missing:'Move your face inside the oval and look at the camera.',multiple:'Only one person should be visible.',
 closer:'Move closer to the camera.',farther:'Move a little farther away.',
 left:'Move your face left on the preview.',right:'Move your face right on the preview.',
 up:'Move your face slightly up.',down:'Move your face slightly down.',level:'Keep your head upright and face the camera.',
 steady:'Good position — hold still.',ready:'Perfect position — ready to capture.'
}
export function frameGuidance(faces:FaceBox[],light:number):GuidanceCode{
 if(faces.length>1)return 'multiple'
 if(light<42)return 'dark'
 if(light>232)return 'bright'
 if(faces.length!==1)return 'missing'
 const b=faces[0],x=1-(b.x+b.width/2),y=b.y+b.height/2 // preview is mirrored, source is not
 if(![b.x,b.y,b.width,b.height].every(Number.isFinite)||b.width<=0||b.height<=0)return 'missing'
 if(b.height<.36)return 'closer'
 if(b.height>.79||b.width>.76)return 'farther'
 if(x<.38)return 'right'
 if(x>.62)return 'left'
 if(y<.38)return 'down'
 if(y>.62)return 'up'
 if(b.x<.025||b.y<.025||b.x+b.width>.975||b.y+b.height>.975)return 'farther'
 if(typeof b.eyeTilt==='number'&&Math.abs(b.eyeTilt)>14)return 'level'
 return 'ready'
}
export function stableGuidance(previous:{count:number,box?:FaceBox},code:GuidanceCode,box?:FaceBox){
 if(code!=='ready'||!box)return {code,count:0,box:undefined}
 const p=previous.box
 const stable=p&&Math.abs(p.x-box.x)<.035&&Math.abs(p.y-box.y)<.035&&Math.abs(p.width-box.width)<.05&&Math.abs(p.height-box.height)<.05
 const count=stable?previous.count+1:1
 return {code:(count>=4?'ready':'steady') as GuidanceCode,count,box}
}
