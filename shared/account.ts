export function phoneNG(input: string) {
  const digits = input.replace(/[ ()-]/g, '').replace(/^0/, '+234')
  return /^\+234[789]\d{9}$/.test(digits) ? digits : null
}

export function passwordIssue(password: string, confirmation: string) {
  if (password.length < 12 || password.length > 72 || !password.trim())
    return 'Use 12 to 72 characters.'
  if (password !== confirmation) return 'Passwords must match.'
  return ''
}
