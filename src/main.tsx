import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { allocate, type Rule } from '../shared/allocate.ts'
import { Account } from './Account'
import './style.css'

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
    <header><a className="logo" href="#home"><i/>PaySplit</a>
      <a href="#guide">How it works</a><Account/>
    </header>
    <main id="home">
      <section className="intro">
        <small>PAYDAY PLANNER</small>
        <h1>We automate salary partitions that ignite <em>financial clarity.</em></h1>
        <p>Plan what goes to savings, what goes to family and what stays in your salary account.</p>
        <a className="button" href="#salary">Try a salary split ↓</a>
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
    </main>
    <section id="guide"><h2>How it works</h2>
      <p>Enter your salary, then adjust the example rules. The percentage uses the original salary. Each rule runs in order from top to bottom. If a payment won’t fit, it’s skipped and the next rule gets a turn. Set a rule to zero to turn it off.</p>
    </section>
  </>
}
createRoot(document.getElementById('root')!).render(<App/>)
