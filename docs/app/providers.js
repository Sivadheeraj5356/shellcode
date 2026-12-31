export const providers = [
 ['cloud','Shellcode Cloud Free','', 'Online · zero download · auto-routed'],
 ['router','OpenRouter Free','https://openrouter.ai/api/v1','Free models only','https://openrouter.ai/keys'],
 ['ollama','Ollama','http://127.0.0.1:11434/v1','Local endpoint'],
 ['studio','LM Studio','http://127.0.0.1:1234/v1','Local endpoint'],
 ['gemini','Google Gemini','https://generativelanguage.googleapis.com/v1beta/openai','Check model quota','https://aistudio.google.com/apikey'],
 ['groq','Groq','https://api.groq.com/openai/v1','Check account quota','https://console.groq.com/keys'],
 ['cerebras','Cerebras','https://api.cerebras.ai/v1','Check account quota','https://cloud.cerebras.ai/'],
 ['mistral','Mistral','https://api.mistral.ai/v1','Check account quota','https://console.mistral.ai/'],
 ['hf','Hugging Face','https://router.huggingface.co/v1','Check inference credits','https://huggingface.co/settings/tokens'],
 ['github','GitHub Models','https://models.github.ai/inference','Check account quota','https://github.com/marketplace/models'],
 ['fireworks','Fireworks','https://api.fireworks.ai/inference/v1','Usage may be billed','https://fireworks.ai/'],
 ['openai','OpenAI','https://api.openai.com/v1','Usage may be billed','https://platform.openai.com/api-keys'],
 ['anthropic','Anthropic','https://api.anthropic.com/v1','Usage may be billed','https://console.anthropic.com/'],
 ['custom','Compatible API','','User-supplied endpoint'],
 ['browser','Qwen Coder (Offline)','', 'On device · WebAssembly download']
].map(([id,name,base,label,url])=>({id,name,base,label,url}))

export function endpoint(input) {
 const u=new URL(input)
 if(u.username||u.password||u.search||u.hash||!(u.protocol==='https:'||u.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(u.hostname)))
   throw Error('Use HTTPS or a loopback address, without credentials, queries or fragments.')
 return u.href.replace(/\/+$/,'')
}

export async function api(config, messages, signal, opts = {}) {
 const {id,base,key,model}=config
 const routerBase = providers.find(p=>p.id==='router').base
 if(id==='router' && messages && (model!=='openrouter/free'||base!==routerBase))throw Error('Only openrouter/free is allowed here.')
 const headers={Accept:'application/json'}
 if(key)headers.Authorization='Bearer '+key
 if(id==='anthropic'){
   delete headers.Authorization
   Object.assign(headers,{'anthropic-version':'2023-06-01','x-api-key':key,'anthropic-dangerous-direct-browser-access':'true'})
 }
 const route=messages?(id==='anthropic'?'/messages':'/chat/completions'):'/models'
 const targetUrl=endpoint(base)+route
 const payload=messages?{model,messages,max_tokens:2048}:undefined
 if(messages)headers['Content-Type']='application/json'

 if (id==='anthropic' && messages && messages[0]?.role==='system') {
  payload.system=messages[0].content
  payload.messages=messages.slice(1)
 }
 const viaProxy=opts.useProxy && config.proxy===true && targetUrl.startsWith('https://')
 const r=viaProxy
   ? await fetch('/api/proxy',{method:'POST',headers:{'Content-Type':'application/json'},signal,
      redirect:'error',credentials:'omit',body:JSON.stringify({url:targetUrl,method:messages?'POST':'GET',headers,body:payload})})
   : await fetch(targetUrl,{headers,signal,redirect:'error',credentials:'omit',
      method:messages?'POST':'GET',body:payload?JSON.stringify(payload):undefined})
 if(!r.ok)throw Error('Provider returned '+r.status+'. Check the key, model, and remaining quota.')
 const j=await r.json()
 if(!messages)return (j.data||[]).map(m=>m.id).filter(m=>typeof m==='string'&&m).sort()
 const answer=id==='anthropic'?j.content?.find(b=>b.type==='text')?.text:j.choices?.[0]?.message?.content
 if(typeof answer!=='string'||!answer.trim())throw Error('No text returned. Check whether the model supports chat.')
 return answer
}
