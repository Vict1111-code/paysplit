import React from 'react'
import type {Analytics} from '../shared/wallet-analytics.ts'
import type {SavingsView} from '../shared/wallet-savings.ts'
import type {WalletHistory} from '../shared/wallet-history.ts'
import type {BeneficiaryReport} from '../shared/wallet-beneficiaries.ts'
import type {SplitHistoryRow} from '../shared/wallet-manual.ts'
import {historyLabels} from '../shared/wallet-history.ts'
import {money} from '../shared/plan.ts'
import {AdminFinancialTable,FinancialState} from './AdminFinancialTable'
export type FinancialInspection={mode:'legacy'|'frozen'}|{mode:'wallet',analytics:Analytics,savings:SavingsView,history:WalletHistory,beneficiaries:BeneficiaryReport,splits:{rows:SplitHistoryRow[]}}
const cash=(v:string)=>money(BigInt(v))
const date=(v:string|null)=>v?new Date(v).toLocaleString('en-NG',{timeZone:'Africa/Lagos'}):'Not claimed'
export function AdminWalletRecords({data,tab,simulation=false}:{data:Extract<FinancialInspection,{mode:'wallet'}>,tab:string,simulation?:boolean}){
 const {analytics,savings,history,beneficiaries,splits}=data
 return <section className="panel admin-wallet-records"><h2>Wallet financial records</h2><p>{simulation?'Assessment mode · Simulated funds and allocations. No real bank transfers.':'Posted ledger and recorded reservations. Sandbox only; these are not live bank balances.'}</p>
 <section className="metrics">{[['Spendable salary',analytics.balances.spendable_kobo],['Posted savings',analytics.balances.savings_kobo],['Reserved funds',analytics.balances.reserved_kobo],['Settled beneficiary principal',beneficiaries.settledKobo]].map(([label,v])=><article key={label}>{label}<strong>{cash(v)}</strong></article>)}</section>
 {tab==='Transactions'&&<>{history.truncated&&<p>Latest 100 entries only.</p>}
 <AdminFinancialTable title="Recent posted movements" columns={['Reference','Movement','Posted (WAT)','Status','Salary ledger amount']} rows={history.rows.map(r=>({key:r.reference,search:[r.reference,historyLabels[r.kind],r.postedAt,r.direction,'Posted'].join(' '),cells:[r.reference,historyLabels[r.kind]+(r.destination?' · '+r.destination:''),date(r.postedAt),<FinancialState state={simulation?"Simulated":"Posted"}/>,<span className="admin-financial-amount" data-direction={r.direction}>{r.direction==='credit'?'+':'−'}{cash(r.amountKobo)}</span>]}))}/>
 <AdminFinancialTable title="Recent salary split runs" columns={['Salary cohort','Intent / source','Net salary','Planned remainder','Rule evidence']} rows={splits.rows.map(r=>({key:r.payment,search:[r.payment,r.cycle,r.intent,r.source,...r.lines.map(l=>l.destination+' '+l.state)].join(' '),cells:[r.cycle,r.intent+' / '+r.source,money(r.net),money(r.plannedRemainder),<details><summary>Inspect {r.lines.length} rule(s)</summary><p>Payment {r.payment} · Recorded {date(r.createdAt)} · Gross {money(r.gross)}</p>{r.lines.map((l,i)=><div className="admin-rule-evidence" key={i}><strong>#{l.priority} {l.destination}</strong><FinancialState state={l.state}/><p>Requested: {money(l.requested)}</p><p>{l.available!=null?'Available before rule: '+money(l.available):'Historical availability not recorded'}</p>{l.feeReserved!=null&&<p>Planned fee reserve: {money(l.feeReserved)}</p>}{l.reason&&<p>Reason: {l.reason}</p>}</div>)}</details>]}))}/>
 </>}
 {tab==='Wallets'&&<>{!savings.destinations.length&&<p>No savings wallets.</p>}<div className="admin-savings-cards">{savings.destinations.map(d=><article key={d.id}><h3>{d.name} · {d.category}</h3><small>Posted balance</small><strong>{cash(d.balanceKobo)}</strong>{d.targetKobo&&d.progressBasisPoints!==null?<><progress value={d.progressBasisPoints} max={10000} aria-label={'Savings progress for '+d.name}/><p>{(d.progressBasisPoints/100).toFixed(2)}% · Target {cash(d.targetKobo)}</p></>:<p>No savings target</p>}<p>{d.contributionCount} recorded contributions</p></article>)}</div>
 <p>Latest 25 posted contributions per wallet, not a complete statement.</p>
 <AdminFinancialTable title="Wallet activity" columns={['Reference','Wallet','Category','Posted (WAT)','Contribution']} rows={savings.destinations.flatMap(d=>d.recent.map(e=>({key:e.reference,search:[e.reference,d.name,d.category,e.postedAt].join(' '),cells:[e.reference,d.name,d.category,date(e.postedAt),<span className="admin-financial-amount" data-direction="credit">+{cash(e.amountKobo)}</span>]})))}/>
 </>}
 {tab==='Beneficiaries'&&<>{!beneficiaries.beneficiaries.length&&<p>No beneficiaries.</p>}{beneficiaries.beneficiaries.map(d=><section className="admin-beneficiary-record" key={d.id}><h3>{d.name} · {d.bank} · ••••{d.accountSuffix}</h3><p>Settled {cash(d.settledKobo)} · Reserved {cash(d.reservedKobo)} · Fees {cash(d.postedFeeKobo)}</p></section>)}
 <p>Latest 25 operations per beneficiary. Requested principal is not necessarily settled.</p>
 <AdminFinancialTable title="Beneficiary payout operations" columns={['Operation','Recipient','Claimed (WAT)','Requested principal','Status','Posted fee']} rows={beneficiaries.beneficiaries.flatMap(d=>d.recent.map(e=>({key:e.id,search:[e.id,d.name,d.bank,d.accountSuffix,e.state,e.claimedAt??''].join(' '),cells:[e.id,d.name,date(e.claimedAt),cash(e.principalKobo),<FinancialState state={simulation?"Simulated "+e.state:e.state}/>,cash(e.postedFeeKobo)]})))}/>
 </>}
 </section>
}
