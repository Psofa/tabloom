const object=v=>v!=null && Object.getPrototypeOf(v)===Object.prototype
const issue=v=>typeof v==='string' && /^[A-Z][A-Z0-9_]{0,24}-[1-9]\d{0,12}$/.test(v)
const text=v=>typeof v==='string' && !!v.trim() && v.length<=2048
const types={
  id:v=>Number.isSafeInteger(v)&&v>0, issue, text,
  issues:v=>text(v)&&v.split(',').every(x=>issue(x.trim())),
  strings:v=>Array.isArray(v)&&v.length>0&&v.length<=1000&&v.every(text),
  xlsx:v=>typeof v==='string'&&v.length<=8388608&&/^UEsDB[A-Za-z0-9+/]*={0,2}$/.test(v)
}
export function checkTemplate(r,field){
  const fail=()=>{throw Error('Invalid POST template or parameter')}
  const key=k=>field(k)&&!k.includes('.')
  if(r.method!=='POST'||r.input!==undefined||!object(r.params)||!Object.keys(r.params).length)fail()
  const used=new Set()
  for(const [k,type] of Object.entries(r.params)){
    if(!key(k)||k==='item'||typeof type!=='string'||!Object.hasOwn(types,type))fail()
    if(type==='strings'&&r.repeat!==k || type==='xlsx'&&r.upload?.param!==k)fail()
  }
  if(r.query!==undefined){
    if(!object(r.query))fail()
    for(const [k,param] of Object.entries(r.query)){
      if(!key(k)||typeof param!=='string'||r.params[param]!=='id'||new URL(r.origin+r.path).searchParams.has(k))fail()
      used.add(param)
    }
  }
  if(r.repeat!==undefined){
    if(typeof r.repeat!=='string'||r.params[r.repeat]!=='strings')fail()
    used.add(r.repeat)
  }
  function visit(v,depth){
    if(depth>6)fail()
    if(object(v)){
      for(const [k,x] of Object.entries(v)){if(!key(k))fail();visit(x,depth+1)}
    }else if(Array.isArray(v)){
      if(!v.length||v.length>8)fail()
      for(const x of v)visit(x,depth+1)
    }else if(typeof v==='string'&&v.startsWith('$')){
      const k=v.slice(1)
      if(k==='item'&&r.repeat)used.add(k)
      else if(Object.hasOwn(r.params,k)&&!['strings','xlsx'].includes(r.params[k]))used.add(k)
      else fail()
    }else if(!Number.isSafeInteger(v)&&!(typeof v==='string'&&v.length<=128))fail()
  }
  if(r.upload!==undefined){
    if(!object(r.upload)||Object.keys(r.upload).length!==2||!key(r.upload.field)||!key(r.upload.param)||
       r.params[r.upload.param]!=='xlsx'||r.body!==undefined||r.repeat)fail()
    used.add(r.upload.param)
  }else{
    if(!object(r.body))fail()
    visit(r.body,0)
  }
  if(r.repeat&&!used.has('item')||Object.keys(r.params).some(k=>!used.has(k)))fail()
  return r
}
export function render(r,input,url,opts){
  const args=JSON.parse(input)
  if(!object(args)||Object.keys(args).length!==Object.keys(r.params).length||
     Object.entries(r.params).some(([k,t])=>!Object.hasOwn(args,k)||!types[t](args[k])))throw Error('Invalid parameters')
  for(const [k,param] of Object.entries(r.query||{}))url.searchParams.set(k,args[param])
  if(r.upload){
    const bytes=Uint8Array.from(atob(args[r.upload.param]),c=>c.charCodeAt(0))
    opts.body=new FormData()
    opts.body.append(r.upload.field,new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),'data.xlsx')
    return
  }
  function fill(v,item){
    if(object(v))return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,fill(x,item)]))
    if(Array.isArray(v))return v.map(x=>fill(x,item))
    if(typeof v==='string'&&v.startsWith('$'))return v==='$item'?item:args[v.slice(1)]
    return v
  }
  opts.headers['Content-Type']='application/json'
  if(r.repeat&&JSON.stringify(fill(r.body,'')).length*args[r.repeat].length>8388608)throw Error('Too large')
  opts.body=JSON.stringify(r.repeat?args[r.repeat].map(x=>fill(r.body,x)):fill(r.body))
  if(opts.body.length>8388608)throw Error('Too large')
}
