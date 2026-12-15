import { allocate, type Rule } from './allocate.js'

export type Destination = {
  id: string
  kind: 'wallet' | 'beneficiary'
  category: string
  name: string
  note: string
  target_kobo: number | null
  bank: string | null
  account_name: string | null
  account_number: string | null
}

export type PlanRule = {
  destination_id: string
  priority: number
  kind: 'fixed' | 'percentage'
  name: string
  amount: number
  status: 'active' | 'paused' | 'draft'
  created_at: string
}

// Decimal input represents either naira or percentage points.
export function hundredths(value: string) {
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(value)) throw Error('Use up to 10 digits and two decimals without commas.')
  const [whole, fraction = ''] = value.split('.')
  const amount = Number(whole + fraction.padEnd(2,'0'))
  if (!amount) throw Error('Enter a positive amount.')
  return amount
}

export function money(value: number | bigint) {
  const kobo = BigInt(value)
  return '₦' + (kobo / 100n).toLocaleString('en-NG') + '.' + String(kobo % 100n).padStart(2,'0')
}

export function plan(salary: number, rows: PlanRule[]) {
  // Database timestamps can differ by microseconds within one millisecond.
  const ordered = [...rows].sort((a,b) => a.created_at.localeCompare(b.created_at) ||
    a.destination_id.localeCompare(b.destination_id))
  const rules = ordered.map((r,index): Rule => {
    const base = { id:r.destination_id, active:r.status==='active', priority:r.priority, createdAtMs:index }
    return r.kind === 'percentage' ? { ...base, kind:r.kind, basisPoints:r.amount }
      : { ...base, kind:r.kind, kobo:BigInt(r.amount) }
  })
  return allocate(BigInt(salary),rules)
}

/** The preview and DB constraint must reject aggregate rates even when rounding hides over-allocation. */
export function reviewPlan(salary: number, rows: PlanRule[]) {
  const result = plan(salary, rows)
  const activeRate = rows.filter(r => r.status === 'active' && r.kind === 'percentage')
    .reduce((total,r) => total + r.amount, 0)
  return { ...result, valid: activeRate <= 10000 && result.allocations.every(a => a.status === 'planned') }
}

export type BeneficiaryMovement = {
  id: string, created_at: string, requested: number | string,
  state: 'skipped' | 'queued' | 'pending' | 'succeeded' | 'failed' | 'reversed'
}
