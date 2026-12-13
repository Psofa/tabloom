import {checkBatch,permission} from './routes.mjs'
const $=id=>document.getElementById(id)
const el=(tag,t)=>{const x=document.createElement(tag);x.textContent=t;return x}
let imported=null, entries=[], snapshot='', bridgeError=''
$('install').textContent='./tabloom install '+chrome.runtime.id
function info(r){
  if(r.params||r.authRequired)return JSON.stringify(r,null,2)
  return r.method+' '+r.path+'\n'+(r.body?JSON.stringify(r.body)+'\n':'')+
    (r.headers?JSON.stringify(r.headers)+'\n':'')+(r.rows||'Root')+' → '+r.fields.join(', ')
}
function announce(text='',error=false){
  $('notice').textContent=error?'':text
  $('error').textContent=error?text:''
}
function action(fn){
  return async()=>{try{announce();await fn()}catch(e){announce(e.message,true)}}
}
async function request(msg){
  const s=await chrome.runtime.sendMessage(msg)
  if(s.failure)throw Error(s.failure)
  render(s)
}
async function authorize(rules){
  const origins=[...new Set(rules.map(permission))]
  if(!await chrome.permissions.request({origins}))throw Error('Access declined. No rules changed.')
}
function render(s){
  const enabled=s.entries.filter(e=>e.enabled).length
  $('status').textContent=s.ready?'Connected · '+enabled+' enabled':s.error?'Disconnected':enabled?'Connecting…':'Offline'
  $('status').className=s.ready?'on':''
  $('retry').hidden=!s.error
  $('pause').hidden=!enabled
  $('status').title=s.error||''
  const message=s.error ? (/forbidden/i.test(s.error)
    ? 'Chrome denied access to the companion. Register the extension ID shown under Desktop companion setup, then click Retry. If access is still blocked, check your browser policy.'
    : s.error+' Check desktop companion setup.') : ''
  if(message!==bridgeError){
    if(!$('error').textContent || $('error').textContent===bridgeError)$('error').textContent=message
    if(message)$('setup').open=true
    bridgeError=message
  }
  $('empty').hidden=s.entries.length>0||!$('editor').hidden
  const json=JSON.stringify(s.entries)
  if(json===snapshot)return
  snapshot=json
  entries=s.entries
  $('saved').replaceChildren()
  const groups=new Map()
  for(const entry of entries){
    const host=new URL(entry.rule.origin).hostname
    if(!groups.has(host))groups.set(host,[])
    groups.get(host).push(entry)
  }
  for(const key of Object.keys(localStorage)){
    if(key.startsWith('fold:')&&!groups.has(key.slice(5)))localStorage.removeItem(key)
  }
  for(const [host,items] of groups){
    const group=el('details',''),summary=el('summary','')
    const count=items.filter(item=>item.enabled).length
    const key='fold:'+host
    group.className='domain'
    summary.append(el('strong',host),el('span',count+' / '+items.length+' enabled'))
    group.append(summary)
    group.open=localStorage.getItem(key)==='0'
    group.ontoggle=()=>{
      if(!group.isConnected)return
      localStorage.setItem(key,group.open?'0':'1')
    }
    $('saved').append(group)
    for(const {rule:r,enabled:on} of items){
      const origin=r.origin
      const card=el('article',''),line=el('div',''),state=el('small',on?'Enabled':'Paused')
      line.className='line'
      state.className=on?'enabled':''
      const toggle=el('button',on?'Pause':'Enable'),remove=el('button','Delete')
      remove.className='remove'
      toggle.onclick=action(async()=>{
        if(!on)await authorize([r])
        await request({op:'toggle',name:r.name,enabled:!on})
      })
      remove.onclick=action(async()=>{
        if(confirm('Delete '+r.name+' from '+origin+'?'))await request({op:'delete',name:r.name})
      })
      line.append(el('b',r.name),state,toggle,remove)
      const details=el('details','')
      details.append(el('summary','Query details'),el('pre',origin+'\n'+info(r)))
      card.append(line,el('code',r.params?'tabloom call '+r.name+' < input.json':'tabloom query '+r.name+(r.input?' <'+r.input+'>':'')),details)
      group.append(card)
    }
  }
}
function edit(rules){
  imported=rules
  $('editor').hidden=false
  $('empty').hidden=true
  $('title').textContent=rules?'Review '+rules.length+' imported queries':'New query'
  $('builder').hidden=!!rules
  $('review').replaceChildren()
  for(const r of rules||[]){
    const exists=entries.find(e=>e.rule.name===r.name)
    $('review').append(el('pre',r.name+(exists?' · replaces existing query':'')+' · '+r.origin+'\n'+info(r)))
  }
}
$('import').onclick=()=>{$('file').value='';$('file').click()}
$('file').onchange=action(async()=>{
  const f=$('file').files[0]
  if(!f)return
  $('editor').hidden=true
  imported=null
  if(f.size>64000)throw Error('Select a JSON file smaller than 64 KB')
  const data=JSON.parse(await f.text())
  edit(checkBatch(Array.isArray(data)?data:[data]))
})
$('add').onclick=action(()=>edit(null))
$('reset').onclick=action(()=>{imported=null;$('editor').hidden=true;$('empty').hidden=!!entries.length})
$('connect').onclick=action(async()=>{
  const rules=imported||checkBatch([{name:$('name').value.trim(),origin:$('origin').value.trim(),method:'GET',
    path:$('path').value.trim(),rows:$('rows').value.trim(),fields:$('fields').value.split(',').map(x=>x.trim())}])
  for(const r of rules){
    const old=entries.find(e=>e.rule.name===r.name)
    if(old&&old.rule.origin!==r.origin)throw Error('Name already used on another site: '+r.name)
    if(old&&!imported&&!confirm('Replace '+r.name+'?'))return
  }
  await authorize(rules)
  await request({op:'save',rules})
  $('editor').hidden=true
  imported=null
  announce('Saved and enabled: '+rules.map(r=>r.name).join(', '))
})
$('pause').onclick=action(()=>request({op:'pauseAll'}))
$('retry').onclick=action(()=>request({op:'retry'}))
const refresh=()=>request({op:'status'}).catch(e=>announce(e.message,true))
refresh()
setInterval(refresh,1600)
