import type {Destination,PlanRule} from './plan.ts'
export type DirectoryFilter={kind:Destination['kind'],query:string,category:string,ruleStatus:'all'|'active'|'paused'|'draft'|'unconfigured'}
export function filterDestinations(rows:Destination[],rules:PlanRule[],filter:DirectoryFilter){
 const byId=new Map(rules.map(r=>[r.destination_id,r]))
 const q=filter.query.trim().toLowerCase()
 return rows.filter(d=>{
  if(d.kind!==filter.kind||filter.category!=='all'&&d.category!==filter.category)return false
  const status=byId.get(d.id)?.status??'unconfigured'
  if(filter.ruleStatus!=='all'&&status!==filter.ruleStatus)return false
  return [d.name,d.category,d.bank??'',d.account_name??'',d.account_number?.slice(-4)??''].join(' ').toLowerCase().includes(q)
 })
}
export function savingsProgress(balance:bigint,target:number|null){
 if(balance<0n||target!==null&&(!Number.isSafeInteger(target)||target<=0))throw Error('Invalid savings balance or target')
 if(target===null)return null
 const t=BigInt(target),points=balance*10000n/t
 return {basisPoints:Number(points>10000n?10000n:points),remaining:balance>=t?0n:t-balance,met:balance>=t}
}
export function pageWindow<T>(rows:T[],requested:number,size=10){
 if(!Number.isInteger(size)||size<1)throw Error('Invalid page size')
 const pages=Math.max(1,Math.ceil(rows.length/size)),page=Math.max(1,Math.min(pages,Number.isInteger(requested)?requested:1))
 return {rows:rows.slice((page-1)*size,page*size),page,pages,total:rows.length}
}
