// Local source test/CLI resolution only; never used by deployed functions.
import {registerHooks} from 'node:module'
import {existsSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
const root=new URL('../',import.meta.url)
const sourceRoots=['api/','server/','shared/'].map(p=>new URL(p,root).href)
registerHooks({resolve(specifier,context,nextResolve){
 if(context.parentURL&&specifier.startsWith('.')&&specifier.endsWith('.js')&&sourceRoots.some(r=>context.parentURL.startsWith(r))){
  const url=new URL(specifier,context.parentURL)
  if(sourceRoots.some(r=>url.href.startsWith(r))&&!existsSync(fileURLToPath(url))){
   const ts=new URL(url.href.slice(0,-3)+'.ts')
   if(existsSync(fileURLToPath(ts)))return nextResolve(ts.href,context)
  }
 }
 return nextResolve(specifier,context)
}})
