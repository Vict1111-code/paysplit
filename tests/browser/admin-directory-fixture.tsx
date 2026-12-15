import React,{useState} from 'react'
import {createRoot} from 'react-dom/client'
import {AdminCustomerDirectory,AdminCustomerIdentity} from '../../src/AdminCustomerDirectory'
import type {Customer} from '../../shared/admin'
import '../../src/style.css'
import '../../src/product.css'
import '../../src/admin.css'
const customers:Customer[]=[{id:'fixture-a',name:'Fixture Person',email:'fixture@example.invalid',state:'active',created_at:'2026-12-14T12:00:00Z',eligible:true,suffix:'0091',bank:'Fixture bank',method:'nin',phone_suffix:'0001',payday:25,expected_kobo:25000000},{id:'fixture-b',name:'Pending Person',email:'pending@example.invalid',state:'pending',created_at:'2026-12-14T12:00:00Z',eligible:false,suffix:null,bank:null,method:null,phone_suffix:null,payday:null,expected_kobo:null}]
function Fixture(){const [action,setAction]=useState('');return <div className="workspace admin admin-reference"><div className="adminBody"><AdminCustomerIdentity customer={customers[0]}/><section className="panel"><h2>All users</h2><AdminCustomerDirectory customers={customers} compact={false} busy={false} pending={()=>false} onInspect={(id,submit)=>setAction(id+':'+(submit?'review':'inspect'))}/><p>{action}</p></section></div></div>}
createRoot(document.getElementById('root')!).render(<Fixture/>)
