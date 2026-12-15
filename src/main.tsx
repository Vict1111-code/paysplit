import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { allocate, type Rule } from '../shared/allocate.ts'
import { Account } from './Account'
import './style.css'
import './product.css'

const labels = ['Emergency fund', 'Mum', 'Brother', 'Savings']
const colors = ['#38a8fa', '#173149', '#86d3ca', '#ad9cf9', '#e7edf4']
const formatter = new Intl.NumberFormat('en-NG')
function money(value: bigint) {
  const cents = value % 100n
  return '₦' + formatter.format(value / 100n) + (cents ? '.' + String(cents).padStart(2,'0') : '')
}

function preview(fields: string[]) {
  if (fields.some(value => !/^\d{1,10}(\.\d{1,2})?$/.test(value))) return
  const [salary, rate, ...fixed] = fields.map(value => {
    const [whole, fraction = ''] = value.split('.')
    return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'))
  })
  if (!salary || rate > 10000n) return
  const rules: Rule[] = labels.map((id, i) => {
    const base = { id, createdAtMs: i, priority: i + 1, active: true }
    return i === 0
      ? { ...base, active: rate > 0n, kind: 'percentage', basisPoints: Number(rate) }
      : { ...base, active: fixed[i-1] > 0n, kind: 'fixed', kobo: fixed[i-1] }
  })
  return { salary, ...allocate(salary, rules) }
}

const initial = ['600000', '10', '100000', '50000', '200000']
function App() {
  const [fields, setFields] = useState(initial)
  const result = preview(fields)
  return <>
    <Account>
    <main id="home">
      <section className="intro">
        <h1>We automate salary partitions that ignite financial clarity.</h1>
        <a className="button" href="#planner">Try a salary split ↓</a>
      </section>
      <div className="computer" aria-hidden="true">
        <div className="display">
          <div className="miniNav"><i/> PaySplit <span>Dashboard　 Transactions　 Split rules</span></div>
          <div className="miniTitle">Good Afternoon, Paul!<small>Your salary overview</small></div>
          <div className="miniMetrics">{['₦850,000','₦612,500','₦237,500'].map((v,i) =>
            <div key={v}>{['Salary received','Split allocation','Available balance'][i]}<strong>{v}</strong></div>)}</div>
          <div className="miniPlot"><section>Salary allocation<div className="bars">
            {[35,55,45,80,67,96].map(h => <span key={h} style={{height:h+'%'}}/>)}</div></section>
            <section>Salary partition<div className="ring"/></section></div>
        </div>
      </div>
    </main>
    <div className="demo">
    <section id="guide"><h2>How it works</h2>
      <p>Set aside a percentage of your salary, then choose fixed amounts for family or savings. Try the sample rules and see what stays in your account.</p>
      <p>Rules run from top to bottom. If there’s too little left for a payment, it’s skipped. Set an amount to zero to turn it off.</p>
    </section>
      <section id="planner" aria-label="Salary allocation preview">
        <div className="heading"><h2>Plan your split</h2><button onClick={() => setFields(initial)}>Reset example</button></div>
        <label className="salary">Monthly salary (₦)
          <input id="salary" inputMode="decimal" value={fields[0]} onChange={e => setFields([e.target.value, ...fields.slice(1)])}/>
        </label>
        <div className="bar" aria-hidden="true">
          {result?.allocations.map(a => <span key={a.id} style={{background: colors[labels.indexOf(a.id)], width: Number(a.amount * 10000n / result.salary)/100 + '%'}}/>)}
        </div>
        {labels.map((label, i) => {
          const item = result?.allocations.find(a => a.id === label)
          return <div className="row" key={label}>
            <label htmlFor={'rule'+i}><b style={{background: colors[i]}}/>{label} ({i ? '₦' : '%'})</label>
            <input id={'rule'+i} inputMode="decimal" value={fields[i+1]} onChange={e => setFields(fields.map((v,j) => j === i+1 ? e.target.value : v))}/>
            <output>{!result ? '—' : !item ? 'Off' : item.status === 'insufficient' ? 'Skipped' : item.status === 'below-minimum' ? 'Below 1 kobo' : money(item.amount)}</output>
          </div>
        })}
        <div aria-live="polite">
          {result ? <><div className="total">Left in salary account <strong>{money(result.remaining)}</strong></div>
            {result.allocations.some(a => a.status === 'insufficient') && <p>Skipped amounts exceed the balance at that step.</p>}</> :
            <p>Enter a positive salary, a percentage from 0 to 100 and nonnegative amounts. Use up to 10 digits and 2 decimals without commas.</p>}
        </div>
        <footer>Preview only · No money moves or details are saved.</footer>
      </section>
    </div>
    </Account>
  </>
}
createRoot(document.getElementById('root')!).render(<App/>)
