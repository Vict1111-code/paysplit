import test from 'node:test'
import assert from 'node:assert/strict'
import {frameGuidance,stableGuidance} from '../shared/camera-guidance.ts'
const b={x:.31,y:.23,width:.38,height:.54}
test('position guidance uses real boxes and mirrored directions',()=>{
 assert.equal(frameGuidance([],128),'missing')
 assert.equal(frameGuidance([b,b],128),'multiple')
 assert.equal(frameGuidance([b],20),'dark')
 assert.equal(frameGuidance([b],250),'bright')
 assert.equal(frameGuidance([{...b,height:.2}],128),'closer')
 assert.equal(frameGuidance([{...b,height:.9}],128),'farther')
 assert.equal(frameGuidance([{...b,x:.5}],128),'right')
 assert.equal(frameGuidance([{...b,x:.05}],128),'left')
 assert.equal(frameGuidance([{...b,y:.05}],128),'down')
 assert.equal(frameGuidance([{...b,y:.45}],128),'up')
 assert.equal(frameGuidance([{...b,eyeTilt:24}],128),'level')
 assert.equal(frameGuidance([b],128),'ready')
})
test('readiness needs four stable samples and resets on motion or bad quality',()=>{
 let s={count:0}
 for(let n=0;n<4;n++){s=stableGuidance(s,'ready',b);assert.equal(s.code,n===3?'ready':'steady')}
 s=stableGuidance(s,'ready',{...b,x:.36});assert.equal(s.code,'steady')
 s=stableGuidance(s,'missing');assert.equal(s.count,0)
})
