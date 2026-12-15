// Monthly planning only. A date never authorizes a payment.
export function nextPayday(day: number, now = new Date()) {
  if (!Number.isInteger(day) || day < 1 || day > 31) throw new RangeError('Invalid payday')
  const lagos = new Date(now.getTime() + 3600000)
  const y = lagos.getUTCFullYear()
  const m = lagos.getUTCMonth()
  const date = (month: number) => new Date(Date.UTC(y, month,
    Math.min(day, new Date(Date.UTC(y, month + 1, 0)).getUTCDate())))
  return date(m).getUTCDate() < lagos.getUTCDate() ? date(m + 1) : date(m)
}
