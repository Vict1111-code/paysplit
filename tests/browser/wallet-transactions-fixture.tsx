import React from 'react'
import {createRoot} from 'react-dom/client'
import {WalletHistoryView} from '../../src/WalletHistoryView'
import '../../src/style.css'
import '../../src/product.css'
import '../../src/finance.css'
async function transport(body:object){const r=await fetch('/api/payments',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});if(!r.ok)throw Error('Request unavailable.');return r.json()}
createRoot(document.getElementById('root')!).render(<div className="workspace"><WalletHistoryView userId="af000000-0000-4000-8000-000000000001" transport={transport} showStatement={false}/></div>)
