import assert from 'node:assert/strict'
import {readRows,validate,checkBatch,permission} from '../extension/routes.mjs'
const rule={origin:'https://example.org',name:'items',path:'/items',method:'GET',rows:'items',fields:['id','info.title']}
assert.equal(permission(rule),'https://example.org/*')
assert.throws(()=>checkBatch([rule,rule]))
assert.throws(()=>validate({...rule,origin:'https://*'}))
for(const changes of [{origin:'http://localhost'},{path:'//other.org'},{path:'/../accounts'},{headers:{Authorization:'x'}},{fields:['secret']},{method:'POST'},{path:'/token'},{body:{}}])assert.throws(()=>validate({...rule,...changes}))
global.fetch=async(url,options)=>{
 assert.equal(url,'https://example.org/items');assert.equal(options.redirect,'error')
 return Response.json({items:[{id:42,info:{title:'Demo',extra:'hidden'},ignored:5}]})
}
assert.deepEqual((await readRows(validate(rule),'')).data,[{id:42,'info.title':'Demo'}])
assert.ok((await readRows(rule,'unexpected')).error)
console.log('Route validation and field selection passed')
const edit={...rule,method:'POST',params:{id:'id',title:'text'},body:{id:'$id',info:{title:'$title'}}}
for(const bad of [{body:{id:'$unknown'}},{input:'id'},{query:{id:'title'}},{repeat:'id'},{params:{id:'script'}},{params:{id:'id',title:'text',unused:'text'}}]){
  assert.throws(()=>validate({...edit,...bad}))
}
let sent=0
global.fetch=async(url,opts)=>{
  sent++
  assert.equal(url,'https://example.org/items')
  assert.deepEqual(JSON.parse(opts.body),{id:42,info:{title:'$id'}})
  return Response.json({items:[{id:42,info:{title:'$id'}}]})
}
for(const args of [{id:'42',title:'ok'},{id:42,title:''},{id:42,title:'ok',path:'/other'},{}]){
  assert.ok((await readRows(edit,JSON.stringify(args))).error)
}
assert.equal(sent,0)
assert.equal((await readRows(edit,JSON.stringify({id:42,title:'$id'}))).data[0].id,42)
assert.equal(sent,1)
console.log('Typed POST, fixed destination, validation and literal input passed')

const signIn={code:'AUTH_REQUIRED',domain:'example.org',loginUrl:'https://example.org',error:'Sign in again to example.org in Chrome.'}
const configured={...rule,authRequired:{statuses:[419],field:'meta.code',values:[88,'LOGIN_REQUIRED'],html:true,redirect:true}}
for(const authRequired of [{statuses:[200]},{field:'meta.code'},{field:'token',values:[1]},{html:'yes'},{loginUrl:'https://other.example.org'}]){
  assert.throws(()=>validate({...rule,authRequired}))
}
for(const status of [401,403,419,500]){
  global.fetch=async()=>new Response('hidden',{status})
  assert.deepEqual(await readRows(rule,''),status===401?signIn:{error:'HTTP '+status})
  if(status===419)assert.deepEqual(await readRows(configured,''),signIn)
}
global.fetch=async()=>new Response('login',{headers:{'content-type':'text/html; charset=utf-8'}})
assert.deepEqual(await readRows(configured,''),signIn)
assert.equal((await readRows(rule,'')).code,undefined)
global.fetch=async(url,opts)=>{assert.equal(opts.redirect,'manual');return Response.redirect('https://other.example.org/')}
assert.deepEqual(await readRows(configured,''),signIn)
for(const code of [88,'LOGIN_REQUIRED','88']){
  global.fetch=async()=>Response.json({meta:{code},retcode:1})
  const result=await readRows(configured,'')
  if(code==='88')assert.equal(result.code,undefined)
  else assert.deepEqual(result,signIn)
}
global.fetch=async()=>{throw Error('offline')}
assert.equal((await readRows(configured,'')).code,undefined)
console.log('Sign-in signals, domain, opt-in rules and false positives passed')
