import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import ts from 'typescript'
const source=readFileSync(new URL('../src/Dashboard.tsx',import.meta.url),'utf8')
const file=ts.createSourceFile('Dashboard.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX)
test('legacy verification status checks only originate from explicit click handlers',()=>{
 const calls=[]
 function visit(node){
  if(ts.isCallExpression(node)&&ts.isIdentifier(node.expression)&&node.expression.text==='act'&&ts.isStringLiteral(node.arguments[0])&&node.arguments[0].text==='check'){
   calls.push(node)
   let parent=node.parent
   while(parent&&!ts.isJsxAttribute(parent))parent=parent.parent
   assert.ok(parent,'status check must originate in JSX interaction')
   assert.equal(parent.name.getText(file),'onClick')
  }
  ts.forEachChild(node,visit)
 }
 visit(file)
 assert.equal(calls.length,1)
 assert.ok(!source.includes('autoCheckedAt'))
})
test('provider status is scoped to onboarding, not the global dashboard message',()=>{
 assert.match(source,/const report=action==='payday'\?setMessage:setVerificationMessage/)
 assert.match(source,/report\(result\.message/)
 assert.match(source,/verificationMessage&&<p className="kyc-status-message" role="status">\{verificationMessage\}/)
 assert.match(source,/close=\{\(\)=>\{setVerificationMessage\(''\);setCanRestart\(false\);setHomeDialog\(undefined\)\}\}/)
})
