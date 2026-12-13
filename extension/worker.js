import {checkBatch,permission,readRows} from './routes.mjs'

const host='local.tabloom.bridge'
const retry='retry-bridge'
let entries=[],port=null,ready=false,error='',revision=0
let queue=Promise.resolve()
function serial(fn){
  const next=queue.then(fn)
  queue=next.catch(()=>{})
  return next
}
function badge(){
  chrome.action.setBadgeBackgroundColor({color:ready?'#126957':'#ae591a'})
  chrome.action.setBadgeText({text:ready?'ON':error?'!':''})
}
function permitted(rule){
  return chrome.permissions.contains({origins:[permission(rule)]})
}
function retryLater(reason){
  ready=false
  error=reason
  badge()
  chrome.alarms.create(retry,{delayInMinutes:1})
}
function connect(){
  if(!entries.some(e=>e.enabled)){
    const old=port
    port=null
    ready=false
    error=''
    old?.disconnect()
    chrome.alarms.clear(retry)
    badge()
    return
  }
  if(port)return
  error=''
  let current
  try{current=chrome.runtime.connectNative(host)}
  catch(e){retryLater(e.message);return}
  port=current
  current.onDisconnect.addListener(()=>{
    const reason=chrome.runtime.lastError?.message
    if(current!==port)return
    port=null
    retryLater(reason||'Companion stopped. Retrying in one minute.')
  })
  current.onMessage.addListener(async msg=>{
    if(current!==port)return
    if(msg.ready){ready=true;error='';chrome.alarms.clear(retry);badge();return}
    const start=revision
    const entry=entries.find(e=>e.enabled&&e.rule.name===msg.name)
    let result={error:'Unknown or paused query'}
    try{
      if(entry&&typeof msg.input==='string'&&await permitted(entry.rule)&&start===revision){
        result=await readRows(entry.rule,msg.input)
      }
    }catch{result={error:'Check query and site access'}}
    if(current===port)current.postMessage({id:msg.id,...(start===revision?result:{error:'Rules changed'})})
  })
}
async function persist(next){
  await chrome.storage.local.set({entries:next})
  entries=next
  revision++
  connect()
}
async function restore(){
  const saved=(await chrome.storage.local.get('entries')).entries||[]
  let changed=false
  for(const e of saved){
    if(e.enabled && !await permitted(e.rule)){e.enabled=false;changed=true}
  }
  if(changed)await persist(saved)
  else {entries=saved;connect()}
}
async function edit(m){
  const next=structuredClone(entries)
  if(m.op==='save'){
    checkBatch(m.rules)
    for(const rule of m.rules){
      const item=next.find(x=>x.rule.name===rule.name)
      if(item && item.rule.origin!==rule.origin)throw Error('Name already used on another site: '+rule.name)
      if(!await permitted(rule))throw Error('Site access not granted')
      if(item)Object.assign(item,{rule,enabled:true})
      else next.push({rule,enabled:true})
    }
  }else if(m.op==='pauseAll'){
    next.forEach(e=>{e.enabled=false})
  }else{
    const i=next.findIndex(e=>e.rule.name===m.name)
    if(i<0)throw Error('Query no longer exists')
    if(m.op==='delete')next.splice(i,1)
    else if(m.op==='toggle'){
      if(m.enabled && !await permitted(next[i].rule))throw Error('Site access required')
      next[i].enabled=m.enabled===true
    }else throw Error('Invalid action')
  }
  const removed=entries.map(e=>permission(e.rule)).filter(p=>!next.some(e=>permission(e.rule)===p))
  await persist(next)
  if(removed.length)await chrome.permissions.remove({origins:[...new Set(removed)]})
}
chrome.action.onClicked.addListener(()=>chrome.runtime.openOptionsPage())
chrome.runtime.onStartup.addListener(()=>serial(restore))
chrome.runtime.onInstalled.addListener(()=>serial(restore))
chrome.permissions.onRemoved.addListener(()=>serial(restore))
chrome.alarms.onAlarm.addListener(a=>{if(a.name===retry)serial(restore)})
chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
  if(sender.url!==chrome.runtime.getURL('panel.html'))return
  serial(async()=>{
    if(msg.op==='retry')connect()
    else if(msg.op!=='status')await edit(msg)
    return {entries,ready,error}
  }).then(reply,e=>reply({failure:e.message}))
  return true
})
serial(async()=>{
  await chrome.storage.local.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'})
  await restore()
})
