import React,{useState} from 'react'
import {createRoot} from 'react-dom/client'
import {ProfileSettingsLayout,ProfileDetailsFields,type ProfileIdentity} from '../../src/ProfileSettingsLayout'
import '../../src/style.css'
import '../../src/product.css'
const identity:ProfileIdentity={id:'af000000-0000-4000-8000-000000000001',first:'Fixture',last:'Person',email:'fixture@example.invalid',createdAt:'2026-01-01T00:00:00Z',verifiedEmail:true}
function Fixture(){
 const [phone,setPhone]=useState('08000000000'),[salary,setSalary]=useState('850000'),[payday,setPayday]=useState('28'),[summaries,setSummaries]=useState(true),[open,setOpen]=useState(true),[saved,setSaved]=useState('')
 return <div className="workspace">{open?<section className="account-settings-dialog"><h2>Profile &amp; Settings</h2><form onSubmit={e=>{e.preventDefault();setSaved([phone,salary,payday,String(summaries)].join('|'))}}><ProfileSettingsLayout identity={identity} onClose={()=>setOpen(false)}><ProfileDetailsFields identity={identity} phone={phone} setPhone={setPhone} salary={salary} setSalary={setSalary} payday={payday} setPayday={setPayday} summaries={summaries} setSummaries={setSummaries} exists={true}/></ProfileSettingsLayout><button>Save fixture settings</button></form><p>{saved}</p></section>:<p>Returned to dashboard fixture</p>}</div>
}
createRoot(document.getElementById('root')!).render(<Fixture/>)
