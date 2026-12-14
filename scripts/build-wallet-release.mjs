// Generates a review-only candidate from pinned Git blobs. No database or network.
import {readFileSync,readdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
const root=fileURLToPath(new URL('../',import.meta.url))
const manifest=JSON.parse(readFileSync(resolve(root,'supabase/release/wallet-release.json'),'utf8'))
const gitBlob=bytes=>createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex')
function validate(dir,items,atomicCandidate=false){
 const files=readdirSync(resolve(root,dir)).filter(f=>f.endsWith('.sql')).map(f=>dir+'/'+f).sort()
 const expected=items.map(x=>x.path).sort()
 if(JSON.stringify(files)!==JSON.stringify(expected)||new Set(expected).size!==expected.length)throw Error('Release file set mismatch: '+dir)
 return items.map(x=>{
  const bytes=readFileSync(resolve(root,x.path))
  if(gitBlob(bytes)!==x.blob)throw Error('Release blob mismatch: '+x.path)
  const sql=bytes.toString('utf8')
  if(atomicCandidate&&/^\s*(begin|commit|rollback)\s*;\s*$/im.test(sql))throw Error('Explicit transaction boundary in '+x.path)
  return '-- Source: '+x.path+' ('+x.blob+')\n'+sql.trimEnd()+'\n'
 })
}
// Baseline is verified but NOT emitted; existing versioned migrations apply separately.
validate('supabase/migrations',manifest.baseline)
const sources=validate('supabase/staging',manifest.sources,true)
if(manifest.sources.at(-1)?.path!=='supabase/staging/wallet_submission_release.sql')throw Error('Mandatory final claim fence missing')
const audit=readFileSync(resolve(root,manifest.finalAudit),'utf8')
process.stdout.write('-- REVIEW ONLY: '+manifest.filename+'\n-- Apply atomically only to an explicitly authorized isolated target.\n'+sources.join('\n')+'\n'+audit)
