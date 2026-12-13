export type Rule = {
  id: string
  priority: number
  createdAtMs: number
  active: boolean
} & ({ kind: 'fixed', kobo: bigint } | { kind: 'percentage', basisPoints: number })

// Preview only. The caller supplies the original salary, never a wallet balance.
export function allocate(salary: bigint, rules: readonly Rule[]) {
  if (salary <= 0n) throw new RangeError('Salary must be positive')
  const ids = new Set<string>()
  let remaining = salary
  const allocations = rules.filter(rule => rule.active)
    .sort((a, b) => a.priority - b.priority || a.createdAtMs - b.createdAtMs ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map(rule => {
      if (!rule.id.trim() || ids.has(rule.id)) throw new Error('Invalid or duplicate rule')
      if (!Number.isSafeInteger(rule.priority) || rule.priority < 1 || rule.priority > 10)
        throw new Error('Use priorities from 1 to 10')
      if (!Number.isSafeInteger(rule.createdAtMs) || rule.createdAtMs < 0)
        throw new Error('Invalid creation time')
      ids.add(rule.id)

      let requested: bigint
      if (rule.kind === 'percentage') {
        const rate = rule.basisPoints
        if (!Number.isInteger(rate) || rate <= 0 || rate > 10000)
          throw new RangeError('Percentage must be between 0.01 and 100')
        // Round down to kobo. Fractional residue stays in the salary account.
        requested = salary * BigInt(rate) / 10000n
      } else {
        if (rule.kobo <= 0n) throw new RangeError('Amount must be positive')
        requested = rule.kobo
      }
      const available = remaining
      const status = requested === 0n ? 'below-minimum' :
        requested > available ? 'insufficient' : 'planned'
      const amount = status === 'planned' ? requested : 0n
      remaining -= amount
      return { id: rule.id, available, requested, amount, status }
    })
  return { allocations, remaining }
}
