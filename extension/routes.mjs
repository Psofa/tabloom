import {checkTemplate,render} from './templates.mjs'
// Rule files are data. The local caller cannot supply paths, methods, headers or code.
export function validate(rule) {
  const fail = message => { throw Error(message) }
  if (!rule || typeof rule !== 'object' || Array.isArray(rule)) fail('Expected a rule object')
  const keys = ['origin','name','path','method','body','headers','rows','fields','input','params','query','repeat','upload','authRequired']
  if (Object.keys(rule).some(k=>!keys.includes(k))) fail('Unknown rule property')
  const origin = new URL(rule.origin)
  if (origin.protocol!=='https:' || origin.origin!==rule.origin || origin.hostname.includes('*')) fail('Use an exact HTTPS origin')
  if (typeof rule.name!=='string' || !/^[a-z][a-z0-9_-]{0,39}$/.test(rule.name||'')) fail('Use a lowercase query name')
  if (typeof rule.path!=='string' || !/^\/[A-Za-z0-9_./~-]+(?:\?[A-Za-z0-9_=&.-]+)?$/.test(rule.path)
      || rule.path.includes('//') || rule.path.includes('..')) fail('Use a same-site path')
  const sensitive=/(?:password|passwd|cookie|token|secret|auth|credential|api[-_]?key|session|csrf|private[-_]?key|signout|logout)/i
  if (sensitive.test(rule.path)) fail('Account and credential endpoints are excluded')
  if (!['GET','POST'].includes(rule.method)) fail('Invalid method')
  if (rule.method==='POST' && !rule.params && !/\/list(?:\?|$)/.test(rule.path)) fail('POST is restricted to list endpoints')
  if (rule.method==='GET' && rule.body!==undefined) fail('GET cannot have a body')
  if (rule.headers!==undefined && (!rule.headers || Object.getPrototypeOf(rule.headers)!==Object.prototype || Object.entries(rule.headers).some(([k,v])=>!['Project-ID','Group-Id'].includes(k)||typeof v!=='string'||!/^\d{1,12}$/.test(v)))) fail('Only numeric group and project IDs are allowed')
  const field=k=>typeof k==='string' && /^[a-zA-Z][\w-]*(\.[a-zA-Z][\w-]*)*$/.test(k) && !sensitive.test(k) && !/(?:constructor|prototype)/i.test(k)
  if (rule.rows!=='' && !field(rule.rows)) fail('Invalid result path')
  if (!Array.isArray(rule.fields)||!rule.fields.length||rule.fields.length>16||!rule.fields.every(field)) fail('Select 1–16 non-sensitive fields')
  const auth=rule.authRequired
  if(auth!==undefined){
    if(!auth || Object.getPrototypeOf(auth)!==Object.prototype ||
       Object.keys(auth).some(k=>!['statuses','field','values','redirect','html'].includes(k)))
      fail('Invalid authRequired configuration')
    if(auth.statuses!==undefined && (!Array.isArray(auth.statuses) ||
       !auth.statuses.every(n=>Number.isInteger(n)&&n>=400&&n<=499)))
      fail('Use 4xx status codes for sign-in failures')
    for(const k of ['redirect','html']){
      if(auth[k]!==undefined && typeof auth[k]!=='boolean')fail('Expected a boolean for '+k)
    }
    if(auth.field!==undefined || auth.values!==undefined){
      if(!field(auth.field)||!Array.isArray(auth.values)||!auth.values.length||
         !auth.values.every(v=>Number.isSafeInteger(v)||typeof v==='string'&&v.length>0&&v.length<=128))
        fail('Specify a result field and exact sign-in error values')
    }
  }
  if (rule.params!==undefined)return checkTemplate(rule,field)
  if (['query','repeat','upload'].some(k=>Object.hasOwn(rule,k)))fail('Missing params')
  if (rule.input!==undefined && !['id','issue'].includes(rule.input)) fail('Invalid input type')
  if (rule.body!==undefined) {
    if (!rule.body || Object.getPrototypeOf(rule.body)!==Object.prototype) fail('Use a flat JSON object')
    for (const [key,value] of Object.entries(rule.body)) {
      if (!field(key)||!(Number.isSafeInteger(value)||value==='$input')) fail('Body supports integers and $input only')
    }
  }
  if (Boolean(rule.input)!==Object.values(rule.body||{}).includes('$input')) fail('Check input placeholder')
  return rule
}

// Chrome match patterns cover a host. Requests still use the exact origin, including port.
export function permission(rule) {
  return 'https://'+new URL(validate(rule).origin).hostname+'/*'
}

export function checkBatch(rules) {
  if(!Array.isArray(rules)||!rules.length||rules.length>50)throw Error('Select 1–50 queries')
  const names=new Set()
  for(const r of rules){
    validate(r)
    if(names.has(r.name))throw Error('Duplicate query name: '+r.name)
    names.add(r.name)
  }
  return rules
}

export async function readRows(rule,input) {
  validate(rule)
  if (rule.input==='id' && !/^[1-9]\d{0,13}$/.test(input)) return {error:'Expected a numeric ID'}
  if (rule.input==='issue' && !/^[A-Z][A-Z0-9_]{0,24}-[1-9]\d{0,12}$/.test(input)) return {error:'Expected an issue key'}
  if (!rule.params && !rule.input && input) return {error:'No input expected'}
  const auth=rule.authRequired||{}
  const domain=new URL(rule.origin).hostname
  const signIn=()=>({code:'AUTH_REQUIRED',domain,loginUrl:rule.origin,
    error:'Sign in again to '+domain+' in Chrome.'})
  const headers={Accept:'application/json',...rule.headers}
  const opts={method:rule.method,headers,credentials:'include',mode:'cors',redirect:auth.redirect?'manual':'error',cache:'no-store',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(rule.params?30000:12000)}
  const url=new URL(rule.origin+rule.path)
  if(rule.params){
    try{render(rule,input,url,opts)}catch{return {error:'Invalid parameters for '+rule.name}}
  }else if(rule.method==='POST'){
    headers['Content-Type']='application/json'
    opts.body=JSON.stringify(Object.fromEntries(Object.entries(rule.body).map(([k,v])=>[k,v==='$input'?(rule.input==='id'?Number(input):input):v])))
  }
  try {
    const res=await fetch(url.href,opts)
    if(res.status===401 || auth.statuses?.includes(res.status))return signIn()
    if(auth.redirect && (res.type==='opaqueredirect'||[301,302,303,307,308].includes(res.status)))return signIn()
    if(!res.ok) return {error:'HTTP '+res.status}
    if(auth.html && /^text\/html\b/i.test(res.headers.get('content-type')||''))return signIn()
    if(!/[/+]json\b/i.test(res.headers.get('content-type')||'')) return {error:'Expected JSON. Check sign-in.'}
    const reader=res.body.getReader(), decoder=new TextDecoder()
    let size=0,raw=''
    while(true){
      const {done,value}=await reader.read()
      if(done)break
      if((size+=value.byteLength)>4000000){await reader.cancel();return {error:'Response too large'}}
      raw+=decoder.decode(value,{stream:true})
    }
    const obj=JSON.parse(raw+decoder.decode())
    const get=(v,p)=>p?p.split('.').reduce((o,k)=>o && typeof o==='object' && Object.hasOwn(o,k)?o[k]:null,v):v
    if(auth.field && auth.values.includes(get(obj,auth.field)))return signIn()
    if(obj?.retcode!=null && obj.retcode!==0)return {error:'Query rejected by site '+(Number.isInteger(obj.retcode)?obj.retcode:'')}
    const rows=get(obj,rule.rows)
    if(!rows||typeof rows!=='object')return {error:'Check result path'}
    const limit=rule.params?1000:100
    const chars=rule.params?32767:2048
    let truncated=rows.length>limit
    const data=(Array.isArray(rows)?rows:[rows]).slice(0,limit).map(row=>Object.fromEntries(rule.fields.map(key=>{
      const v=get(row,key)
      if(typeof v==='string'&&v.length>chars)truncated=true
      return [key,typeof v==='string'?v.slice(0,chars):typeof v==='number'||typeof v==='boolean'?v:null]
    })))
    if(new TextEncoder().encode(JSON.stringify(data)).length>400000)return {error:'Narrow the field selection'}
    return {data,truncated}
  }catch{return {error:'Request failed. Check site, sign-in and JSON format.'}}
}
