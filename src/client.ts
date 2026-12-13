import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

export const client = url && key?.startsWith('sb_publishable_')
  ? createClient(url, key, { auth: { detectSessionInUrl: false,
      ...(location.pathname.replace(/\/$/,'')==='/admin' ? { storageKey:'paysplit-admin-session' } : {}) } })
  : null
