import React from 'react'
import type {Analytics} from '../shared/wallet-analytics.ts'
import type {SavingsView} from '../shared/wallet-savings.ts'
import type {WalletHistory} from '../shared/wallet-history.ts'
import type {BeneficiaryReport} from '../shared/wallet-beneficiaries.ts'
import type {SplitHistoryRow} from '../shared/wallet-manual.ts'
import {historyLabels} from '../shared/wallet-history.ts'
import {money} from '../shared/plan.ts'
export type FinancialInspection={mode:'legacy'|'frozen'}|{mode:'wallet',analytics:Analytics,savings:SavingsView,history:WalletHistory,beneficiaries:BeneficiaryReport,splits:{rows:SplitHistoryRow[]}}
const cash=(v:string)=>money(BigInt(v))
export function AdminWalletRecords({data,tab}:{data:Extract<FinancialInspection,{mode:'wallet'}>,tab:string}){
 const {analytics,savings,history,beneficiaries,splits}=data
 return <section className="panel admin-wallet-records"><h2>Wallet financial records</h2><p>Posted ledger and recorded reservations. Sandbox only; these are not live bank balances.</p>
 <section className="metrics">{[['Spendable salary',analytics.balances.spendable_kobo],['Posted savings',analytics.balances.savings_kobo],['Reserved funds',analytics.balances.reserved_kobo],['Settled beneficiary principal',beneficiaries.settledKobo]].map(([label,v])=><article key={label}>{label}<strong>{cash(v)}</strong></article>)}</section>
 {tab==='Transactions'&&<><h3>Recent posted movements</h3>{history.truncated&&<p>Latest 100 entries only.</p>}{!history.rows.length&&<p>No posted movements.</p>}{history.rows.map(r=><details key={r.reference}><summary>{historyLabels[r.kind]} · {cash(r.amountKobo)} · Posted</summary><p>{r.reference} · {new Date(r.postedAt).toLocaleString('en-NG',{timeZone:'Africa/Lagos'})}</p></details>)}<h3>Recent salary split runs</h3>{!splits.rows.length&&<p>No recorded split runs.</p>}{splits.rows.map(r=><details key={r.payment}><summary>{r.cycle} · {r.intent} · {money(r.net)}</summary><p>Payment {r.payment} · Planned remainder {money(r.plannedRemainder)}</p>{r.lines.map((l,i)=><p key={i}>#{l.priority} {l.destination} · {money(l.requested)} · {l.state}{l.reason?' · '+l.reason:''}{l.available!=null?' · Available before rule: '+money(l.available):' · Historical availability not recorded'}{l.feeReserved!=null&&l.feeReserved>0?' · Planned fee reserve: '+money(l.feeReserved):''}</p>)}</details>)}</>}
 {tab==='Wallets'&&<>{!savings.destinations.length&&<p>No savings wallets.</p>}{savings.destinations.map(d=><article key={d.id}><h3>{d.name} · {d.category}</h3><p>{cash(d.balanceKobo)}{d.targetKobo?' of '+cash(d.targetKobo):''} · {d.contributionCount} contributions</p></article>)}</>}
 {tab==='Beneficiaries'&&<>{!beneficiaries.beneficiaries.length&&<p>No beneficiaries.</p>}{beneficiaries.beneficiaries.map(d=><article key={d.id}><h3>{d.name} · {d.bank} · ••••{d.accountSuffix}</h3><p>Settled {cash(d.settledKobo)} · Reserved {cash(d.reservedKobo)} · Fees {cash(d.postedFeeKobo)}</p></article>)}</>}
 </section>
}
