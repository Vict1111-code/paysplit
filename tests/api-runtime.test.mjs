import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readdirSync,readFileSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {join,relative} from 'node:path'
import {fileURLToPath} from 'node:url'
import ts from 'typescript'
const root=fileURLToPath(new URL('../',import.meta.url))
function files(dir){return readdirSync(join(root,dir),{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(dir+'/'+e.name):e.name.endsWith('.ts')?[dir+'/'+e.name]:[])}
test('all deployed API dependencies use emitted JS specifiers',()=>{
 const visited=new Set()
 function visit(path){
  if(visited.has(path))return
  visited.add(path)
  const source=ts.createSourceFile(path,readFileSync(join(root,path),'utf8'),ts.ScriptTarget.Latest,true)
  function walk(n){
   const spec=(ts.isImportDeclaration(n)||ts.isExportDeclaration(n))?n.moduleSpecifier:ts.isCallExpression(n)&&n.expression.kind===ts.SyntaxKind.ImportKeyword?n.arguments[0]:undefined
   if(spec&&ts.isStringLiteral(spec)&&spec.text.startsWith('.')){
    assert.ok(spec.text.endsWith('.js'),path+': non-emitted specifier '+spec.text)
    const target=new URL(spec.text,new URL(path,new URL('../',import.meta.url)))
    visit(relative(root,fileURLToPath(target)).replace(/\.js$/,'.ts'))
   }
   ts.forEachChild(n,walk)
  }
  walk(source)
 }
 for(const p of files('api'))visit(p)
})
test('every API cold-starts as emitted JS without a source loader',()=>{
 const out=mkdtempSync(join(root,'.api-runtime-'))
 try{
  const paths=files('api')
  execFileSync(process.execPath,[join(root,'node_modules/typescript/bin/tsc'),'--target','ES2022','--module','ESNext','--moduleResolution','Bundler','--strict','--skipLibCheck','--rootDir',root,'--outDir',out,...paths],{cwd:root,stdio:'inherit'})
  const smoke=join(out,'smoke.mjs')
  writeFileSync(smoke,`import assert from 'node:assert/strict';
globalThis.fetch=async()=>{throw Error('Network forbidden in cold-start smoke test')};
delete process.env.VITE_SUPABASE_URL;delete process.env.SUPABASE_SECRET_KEY;
for(const path of ${JSON.stringify(paths.map(p=>'./'+p.replace(/\.ts$/,'.js')))}){
 const api=await import(path);
 assert.equal(typeof api.default?.fetch,'function',path);
 const response=await api.default.fetch(new Request('https://example.invalid/'+path,{method:'OPTIONS'}));
 assert.ok([401,405,503].includes(response.status),path+': '+response.status);
}
const payments=(await import('./api/payments.js')).default;
const r=await payments.fetch(new Request('https://example.invalid/api/payments',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'accounting'})}));
assert.equal(r.status,503);
assert.ok(r.headers.get('content-type')?.includes('application/json'));
`)
  const env={...process.env};delete env.NODE_OPTIONS
  execFileSync(process.execPath,[smoke],{cwd:out,env,stdio:'inherit'})
 }finally{rmSync(out,{recursive:true,force:true})}
})
