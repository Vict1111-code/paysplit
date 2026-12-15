import { allocate, type Rule } from './allocate.js'

export type SimulationRule = Rule & {
  destinationId: string
  destinationKind: 'wallet' | 'beneficiary'
}
export type SimulationCredit = {
  id: string
  ownerId: string
  amountKobo: bigint
  cycle: string // Lagos calendar YYYY-MM
  creditedAt: Date
}
export type SimulationPosting = {
  reference: string
  debit: string
  credit: string
  amountKobo: bigint
  mode: 'simulation'
}
const validCycle = (cycle: string) => /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(cycle)
const validId = (id: string) => /^[a-zA-Z0-9_-]{1,100}$/.test(id)

export function lagosDate(at: Date): string {
  if (!Number.isFinite(at.getTime())) throw new RangeError('Invalid time')
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(at)
  const part = (type: string) => parts.find(p => p.type === type)!.value
  return part('year') + '-' + part('month') + '-' + part('day')
}

export function simulationDueDate(cycle: string, payday: number): string {
  if (!validCycle(cycle) || !Number.isInteger(payday) || payday < 1 || payday > 31)
    throw new RangeError('Invalid cycle or payday')
  const [year, month] = cycle.split('-').map(Number)
  const end = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return cycle + '-' + String(Math.min(payday, end)).padStart(2, '0')
}

function validateCredit(credit: SimulationCredit) {
  if (!validId(credit.id) || !validId(credit.ownerId) ||
    typeof credit.amountKobo !== 'bigint' || credit.amountKobo <= 0n ||
    credit.amountKobo > 999999999999n || !validCycle(credit.cycle) ||
    lagosDate(credit.creditedAt).slice(0, 7) !== credit.cycle)
    throw new RangeError('Invalid simulated credit')
}

export function simulationDeposit(credit: SimulationCredit): SimulationPosting {
  validateCredit(credit)
  return { reference: 'sim:credit:' + credit.id, debit: 'sim:clearing',
    credit: 'sim:salary:' + credit.ownerId, amountKobo: credit.amountKobo, mode: 'simulation' }
}

// Pure planner: the persistence layer must enforce owner/cycle and posting
// reference uniqueness, validate destination ownership and commit atomically.
// Never send these postings to a real wallet, payment API or provider ledger.
export function planSimulationSplit(input: {
  credit: SimulationCredit
  payday: number
  now: Date
  rules: readonly SimulationRule[]
  alreadyExecuted: boolean
  force?: boolean // only an authenticated simulation operator may set this
}) {
  const {credit, payday, now, rules, alreadyExecuted, force} = input
  validateCredit(credit)
  const dueDate = simulationDueDate(credit.cycle, payday)
  const today = lagosDate(now)
  if (now.getTime() < credit.creditedAt.getTime()) throw new RangeError('Credit is in the future')
  if (alreadyExecuted) return {state: 'already-executed', dueDate} as const
  if (today < dueDate && force !== true) return {state: 'not-due', dueDate} as const
  const active = rules.filter(r => r.active)
  if (!active.length) return {state: 'no-rules', dueDate} as const
  for (const rule of active) {
    if (!validId(rule.id) || !validId(rule.destinationId) ||
      !['wallet', 'beneficiary'].includes(rule.destinationKind))
      throw new RangeError('Invalid simulation destination')
  }
  const result = allocate(credit.amountKobo, active)
  const postings: SimulationPosting[] = result.allocations.filter(a => a.amount > 0n).map(a => {
    const rule = active.find(r => r.id === a.id)!
    return {
      reference: 'sim:split:' + credit.id + ':' + rule.id,
      debit: 'sim:salary:' + credit.ownerId,
      credit: 'sim:' + rule.destinationKind + ':' + credit.ownerId + ':' + rule.destinationId,
      amountKobo: a.amount, mode: 'simulation',
    }
  })
  return {state: 'planned', dueDate, cycle: credit.cycle, creditId: credit.id,
    remaining: result.remaining, allocations: result.allocations, postings} as const
}
