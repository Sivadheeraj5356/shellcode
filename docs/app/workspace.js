import {providers,endpoint,api} from './providers.js'
const $=id=>document.getElementById(id)
const el=(tag,text='',cls='')=>Object.assign(document.createElement(tag),{textContent:text,className:cls})
function button(text,action,cls=''){
 const b=el('button',text,cls);b.onclick=action;return b
}
const local=location.hostname==='127.0.0.1'&&location.hash.startsWith('#session=')
const token=local?location.hash.slice(9):''
if(local)history.replaceState(null,'',location.pathname)
const tools=['Claude Code','Codex','Cursor','Antigravity','Gemini CLI','OpenCode','Aider','Goose']
const profiles=new Map()
let active=providers[0], threads=[], current, busy=false, worker, downloaded=false, abort, whichTab=0
const note=s=>$('notice').textContent=s
const mobile=()=>matchMedia('(max-width:740px)').matches
$('rail').hidden=mobile()
$('menu').onclick=()=>$('rail').hidden=!$('rail').hidden
$('close').onclick=()=>$('rail').hidden=true
function refresh(){
 $('provider').textContent=active.name+(active.model?' / '+active.model:'')+'  ⌄'
 $('state').textContent='●  '+active.label
 $('title').textContent=current.title
 $('home').hidden=current.messages.length>0
 $('export').disabled=!current.messages.length||busy
 $('threads').replaceChildren(...threads.map(t=>button(t.title,()=>select(t),current===t?'active':'')))
}
function copy(text){return button('Copy',async e=>{
 const b=e.currentTarget
 try{await navigator.clipboard.writeText(text);b.textContent='Copied'}catch{b.textContent='Select text to copy'}
})}
function bubble(m){
 const a=el('article','',m.role), user=m.role==='user'
 a.append(copy(m.content),el('b',user?'You':m.author))
 m.content.split('```').forEach((s,i)=>{
  if(i%2){const pre=el('pre');const code=s.replace(/^[\w.+-]*\n/,'');pre.append(copy(code),el('code',code));a.append(pre)}
  else a.append(document.createTextNode(s))
 })
 $('log').append(a)
 $('log').scrollTop=$('log').scrollHeight
}
function select(t){
 if(busy)return
 if(current)current.draft=$('ask').value
 current=t;$('ask').value=t.draft||'';$('log').replaceChildren();t.messages.forEach(bubble);note('');refresh()
 if(mobile())$('rail').hidden=true
 $('ask').focus()
}
function newThread(){
 if(busy)return
 const t={title:'New thread',messages:[]}
 threads.unshift(t);select(t)
}
$('new').onclick=newThread
$('delete').onclick=()=>{
 if(busy||current.messages.length&&!confirm('Delete this thread from memory?'))return
 threads=threads.filter(t=>t!==current);if(threads.length)select(threads[0]);else newThread()
}
$('export').onclick=()=>{
 const a=el('a');a.download='shellcode.md'
 a.href=URL.createObjectURL(new Blob([current.messages.map(m=>'## '+(m.author||'You')+'\n\n'+m.content).join('\n\n')],{type:'text/markdown'}))
 a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}
document.onkeydown=e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'&&!$('settings').open){e.preventDefault();newThread()}}
for(const b of document.querySelectorAll('[data-prompt]'))b.onclick=()=>{$('ask').value=b.dataset.prompt;$('ask').focus()}
$('attach').onclick=()=>$('file').click()
$('file').onchange=async()=>{
 const file=$('file').files[0];$('file').value=''
 if(!file)return
 if(file.size>30000||/^\.env|\.(pem|pfx|key)$/i.test(file.name))return note('Select a text file under 30 KB without credentials.')
 const txt=await file.text(), body=$('ask').value+'\n'+file.name+'\n```\n'+txt+'\n```'
 if(txt.includes('\0')||body.length>32000)return note('Choose a smaller text file.')
 $('ask').value=body;note('Review the pasted contents for secrets before sending.')
}
async function bridge(path,data,signal){
 const r=await fetch('/bridge/'+path,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(data),signal,redirect:'error'})
 const j=await r.json();if(!r.ok)throw Error(j.error||'Restart the local workspace.');return j
}
function use(p){
 active=p;refresh();$('settings').close();note('');$('ask').focus()
}
function field(box,title,value,type='text'){
 const l=el('label',title),input=el('input');input.type=type;input.value=value||'';input.autocomplete='off';input.spellcheck=false
 l.append(input);box.append(l);return input
}
function showModels(p=active.cli?providers[0]:active){
 whichTab++;$('models').className='active';$('clis').className=''
 $('list').replaceChildren(...providers.map(q=>button((profiles.has(q.id)?'●  ':'')+q.name,()=>showModels(q),p.id===q.id?'active':'')))
 const box=$('config'), saved=profiles.get(p.id)
 box.replaceChildren(el('h2',p.name),el('p',p.label))
 if(p.id==='browser'){
  box.append(el('p','Qwen2.5 Coder 0.5B runs on your CPU. First use downloads several hundred MB from Hugging Face. Best for small snippets. No account required.'),button('Use browser model',()=>use(providers[0]),'primary'));return
 }
 const custom=p.id==='custom', router=p.id==='router'
 const base=custom?field(box,'API base URL including /v1',saved?.base,'url'):null
 if(base)base.placeholder='https://your-endpoint.example/v1'
 if(p.url){const a=el('a','Provider dashboard ↗');a.href=p.url;a.target='_blank';a.rel='noopener noreferrer';box.append(a,el('br'))}
 const key=(p.url||custom)?field(box,custom?'API key (optional)':'API key · memory only',saved?.key,'password'):null
 const model=field(box,'Model ID',router?'openrouter/free':saved?.model)
 if(base)base.oninput=()=>{key.value='';model.value=''}
 model.readOnly=router
 const out=el('output'),options=el('select');options.hidden=true;options.setAttribute('aria-label','Available models')
 options.onchange=()=>model.value=options.value
 function config(){
  if(p.url&&!key.value.trim())throw Error('Paste a provider API key.')
  return {...p,base:endpoint(base?base.value:p.base),key:key?.value.trim()||'',model:model.value.trim()}
 }
 if(!router)box.append(options,button('List models',async()=>{
  try{
   const cfg=config()
   if(custom&&cfg.key&&!confirm('Send this key directly to '+cfg.base+' to list models?'))return
   out.textContent='Checking provider…'
   const ids=await api(cfg,null,AbortSignal.timeout(20000))
   options.replaceChildren(new Option('Choose a model',''),...ids.map(id=>new Option(id,id)))
   options.hidden=!ids.length;out.textContent=ids.length+' models returned.'
  }catch(e){out.textContent=e instanceof TypeError?'Cannot list models. Check browser access or enter an ID manually.':e.message}
 }))
 box.append(button('Use provider',()=>{
  try{
   const cfg=config();if(!cfg.model)throw Error('Choose or enter a model ID.')
   profiles.set(p.id,cfg);use(cfg)
  }catch(e){out.textContent=e.message}
 },'primary'))
 if(saved)box.append(button('Forget key',()=>{
  profiles.delete(p.id);if(active.id===p.id)active=providers[0];refresh();showModels(p)
 }))
 box.append(out,el('p','Requests go directly to this endpoint. Your browser and provider must allow access. Reload to clear keys and threads.'))
}
async function showCLIs(){
 const turn=++whichTab;$('models').className='';$('clis').className='active'
 const box=$('config'),list=$('list')
 box.replaceChildren(el('h2','Local workspace'),el('p','Start the local app with Bun, then open the private address printed in your terminal. Your installed CLIs use their own logins.'))
 list.replaceChildren(...tools.map(name=>el('div',name,'cli')))
 if(!local){
  const cmd='git clone https://github.com/Sivadheeraj5356/shellcode.git\ncd shellcode\nbun run web'
  const pre=el('pre');pre.append(copy(cmd),document.createTextNode(cmd));box.append(pre,el('p','Keep the session link private. The hosted site has no access to your terminal.'));return
 }
 try{
  const {items}=await bridge('list',{})
  if(turn!==whichTab)return
  function choose(item){
   list.replaceChildren(...items.map(i=>button((i.ready?'●  ':'○  ')+i.name,()=>choose(i),i.id===item.id?'active':'')))
   const a=el('a','Installation and sign-in ↗');a.href=item.docs;a.target='_blank';a.rel='noopener noreferrer'
   box.replaceChildren(el('h2',item.name),el('p',item.ready?'Executable detected. Authentication is checked by the CLI when you run it.':'Install this CLI and restart the local workspace.'),a,el('p',item.auth),el('p','Runs in a temporary folder. CLI permissions and charges apply. Use trusted prompts only.'))
   if(item.ready&&item.id==='opencode'){
    const area=el('section')
    box.append(button('Discover free models',async()=>{
     area.textContent='Checking the OpenCode price catalog…'
     try{
      const {models}=await bridge('free',{})
      area.replaceChildren(...models.map(model=>button(model,()=>use({...item,model,cli:true,label:'OpenCode · zero price checked before each run'}))))
      if(!models.length)area.textContent='No zero-priced models could be verified. Try the browser model.'
     }catch{area.textContent='Catalog unavailable. No model selected.'}
    },'primary'),area)
   }
   if(item.ready)box.append(button('Use '+item.name+' default',()=>use({...item,cli:true,label:'Local CLI · vendor billing'})))
  }
  choose(items.find(i=>i.ready)||items[0])
 }catch(e){box.append(el('p',e.message))}
}
function openSettings(cli=false){
 if(busy)return
 $('settings').showModal()
 if(cli)showCLIs();else showModels()
}
$('settings').onclose=()=>{whichTab++;$('config').replaceChildren()}
$('provider').onclick=()=>openSettings(active.cli)
$('connect').onclick=()=>openSettings()
$('local').onclick=()=>openSettings(true)
$('done').onclick=()=>$('settings').close()
$('models').onclick=()=>showModels()
$('clis').onclick=showCLIs
function onDevice(messages,signal){
 return new Promise((resolve,reject)=>{
  worker??=new Worker('./engine.js',{type:'module'})
  const fail=msg=>{worker?.terminate();worker=null;downloaded=false;reject(Error(msg))}
  signal.onabort=()=>fail('Stopped.')
  worker.onerror=()=>fail('Cannot start inference. Try a local server or an API.')
  let preview=''
  worker.onmessage=({data:d})=>{
   if(d.error)return fail(d.error)
   if(d.status)note(d.status)
   if(d.chunk){preview+=d.chunk;note(preview.slice(-140))}
   if(d.answer!==undefined){downloaded=true;resolve(d.answer)}
  }
  worker.postMessage(messages)
 })
}
function lock(value){
 busy=value;for(const id of ['ask','attach','new','connect','local','delete','provider'])$(id).disabled=value
 $('send').textContent=value?'■':'↑';$('send').setAttribute('aria-label',value?'Stop generation':'Send message');refresh()
}
async function send(){
 if(busy){abort.abort();return}
 const text=$('ask').value.trim()
 if(!text)return $('ask').focus()
 const p=active
 if(p.id==='browser'&&!downloaded&&!confirm('Download Qwen2.5 Coder (several hundred MB) and run it on your CPU? Cancel to choose a provider instead.'))return openSettings()
 const first=current.messages.length===0
 const messages=[...current.messages.map(({role,content})=>({role,content})),{role:'user',content:text}]
 const contextSize=messages.reduce((n,m)=>n+m.content.length,0)
 if(contextSize>(p.id==='browser'?6000:p.cli?12000:32000))return note('Context is too long. Start a new thread or shorten the prompt.')
 if(p.cli&&!confirm('Send this conversation to '+p.name+'? The CLI may use tools, change files or incur charges under its own permissions. A temporary folder is not a sandbox.'))return
 if(p.base&&!confirm('Send this entire thread to '+p.base+' using '+p.model+'? '+(p.id==='router'?'Free route only.':'Your account may incur charges.')))return
 abort=new AbortController()
 const timer=setTimeout(()=>abort.abort(),p.id==='browser'?600000:120000)
 $('ask').value='';if(first)current.title=text.slice(0,52)
 bubble(messages.at(-1));lock(true);note('Waiting for '+p.name+'…')
 try{
  const answer=p.cli?(await bridge('run',{id:p.id,model:p.model,messages,approved:true},abort.signal)).text:
   p.id==='browser'?await onDevice(messages,abort.signal):await api(p,messages,abort.signal)
  if(!answer?.trim())throw Error('Empty response. Try a smaller prompt.')
  const reply={role:'assistant',content:answer,author:p.name+(p.model?' · '+p.model:'')}
  current.messages.push(messages.at(-1),reply);bubble(reply);note('')
 }catch(e){
  $('log').lastElementChild?.remove();if(first)current.title='New thread';$('ask').value=text
  note(abort.signal.aborted?'Request stopped.':e instanceof TypeError?'Connection failed. Check endpoint, network and browser CORS settings. No fallback was attempted.':e.message)
 }finally{clearTimeout(timer);lock(false);$('ask').focus()}
}
$('ask').onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();send()}}
$('send').onclick=send
newThread()
