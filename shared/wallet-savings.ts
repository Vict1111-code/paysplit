import {validateWalletPostings,type HistoryEntry} from './wallet-history.js'
export const DESTINATION_LIMIT=100
export const CONTRIBUTION_LIMIT=500
export type SavingsDestination={id:string,name:string,category:string,note:string,targetKobo:string|null,balanceKobo:string,progressBasisPoints:number|null,contributionCount:number,recent:HistoryEntry[],archived?:boolean}
export type SavingsView={totalKobo:string,destinations:SavingsDestination[]}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const categories=['Savings','Emergency','Rent','Bills','Education','Travel','Investment','Other']
const integer=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0&&v<=999999999999
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)
export function savingsView(owner:string,destinations:unknown,destinationCount:unknown,postings:unknown,postingCount:unknown,expectedTotal:unknown):SavingsView{
 if(!uuid.test(owner)||!Array.isArray(destinations)||destinations.length>DESTINATION_LIMIT||destinationCount!==destinations.length||
 !Array.isArray(postings)||postings.length>CONTRIBUTION_LIMIT||postingCount!==postings.length||
 typeof expectedTotal!=='string'||!/^\d+$/.test(expectedTotal))throw Error('Incomplete savings data')
 const map=new Map<string,SavingsDestination>()
 for(const d of destinations){
  if(!object(d)||d.user_id!==owner||d.kind!=='wallet'||typeof d.id!=='string'||!uuid.test(d.id)||map.has(d.id)||
   typeof d.name!=='string'||!d.name.trim()||d.name.length>64||typeof d.category!=='string'||!categories.includes(d.category)||
   typeof d.note!=='string'||d.note.length>160||(d.target_kobo!==null&&!integer(d.target_kobo)))throw Error('Invalid savings destination')
  map.set(d.id,{id:d.id,name:d.name,category:d.category,note:d.note,targetKobo:d.target_kobo===null?null:String(d.target_kobo),
   balanceKobo:'0',progressBasisPoints:null,contributionCount:0,recent:[]})
 }
 const entries=validateWalletPostings(postings,owner,CONTRIBUTION_LIMIT)
 let total=0n
 for(let i=0;i<entries.length;i++){
  const e=entries[i],p=postings[i]
  const destination=map.get(p.wallet_id)
  if(!destination||e.kind!=='saving'||e.direction!=='debit'||e.reference.split(':')[2]!==p.wallet_id)
   throw Error('Unsupported savings posting')
  const amount=BigInt(e.amountKobo)
  total+=amount
  destination.balanceKobo=(BigInt(destination.balanceKobo)+amount).toString()
  destination.contributionCount++
  if(destination.recent.length<25)destination.recent.push(e)
 }
 if(total!==BigInt(expectedTotal))throw Error('Savings total mismatch')
 for(const d of map.values()){
  if(d.targetKobo!==null){
   const progress=BigInt(d.balanceKobo)*10000n/BigInt(d.targetKobo)
   d.progressBasisPoints=Number(progress>10000n?10000n:progress)
  }
 }
 return {totalKobo:total.toString(),destinations:[...map.values()]}
}
