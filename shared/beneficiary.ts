export type Bank = { code: string, name: string }
export function parseBanks(value: unknown): Bank[] {
  if (!Array.isArray(value) || !value.length) throw Error('Invalid bank list')
  const codes = new Set<string>()
  return value.map(b => {
    if (!b || typeof b.code !== 'string' || !b.code.trim() || typeof b.name !== 'string' || !b.name.trim() || codes.has(b.code))
      throw Error('Invalid bank entry')
    codes.add(b.code)
    return {code:b.code,name:b.name}
  })
}
export function resolvedAccount(value: unknown, bank: Bank, number: string) {
  if (!value || typeof value !== 'object') throw Error('Invalid account')
  const a = value as Record<string,unknown>
  if (a.bankCode !== bank.code || a.accountNumber !== number || typeof a.accountName !== 'string' || !a.accountName.trim())
    throw Error('Unmatched account')
  return a.accountName
}
const categories = ['Family','Personal','Rent','Utilities','Education','Bills','Other']
export function beneficiaryFields(input: Record<string,unknown>) {
  if (typeof input.name !== 'string' || !input.name.trim() || input.name.trim().length>64 ||
      typeof input.category !== 'string' || !categories.includes(input.category) ||
      (input.note != null && (typeof input.note !== 'string' || input.note.trim().length>160)))
    throw Error('Invalid beneficiary details')
  return {name:input.name.trim(),category:input.category,note:typeof input.note==='string'?input.note.trim():''}
}
