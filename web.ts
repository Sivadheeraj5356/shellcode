import { CLI_HARNESSES, which, opencodeZeroPricedModels } from './packages/core/src/harness/cli'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFile } from 'node:child_process'

const pages = new Set(['index.html','workspace.js','engine.js','providers.js','style.css','icon.svg'])
const security = {
 'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff',
 'Referrer-Policy':'no-referrer','X-Frame-Options':'DENY',
 'Content-Security-Policy':"default-src 'self'; script-src 'self' https://cdn.jsdelivr.net 'wasm-unsafe-eval'; connect-src 'self' https: http://localhost:* http://127.0.0.1:*; worker-src 'self' blob:; frame-ancestors 'none'; form-action 'none'; base-uri 'none'"
}
const fail=(error:string,status=400)=>Response.json({error},{status,headers:security})

export function start() {
 const secret=crypto.randomUUID()+crypto.randomUUID()
 let running=false
 const server=Bun.serve({
  hostname:'127.0.0.1',port:0,idleTimeout:125,maxRequestBodySize:64000,
  async fetch(req,listener){
   const host='127.0.0.1:'+listener.port
   if(req.headers.get('host')!==host)return fail('Invalid host',403)
   const path=new URL(req.url).pathname
   if(req.method==='GET'){
    const file=path==='/'?'index.html':path.slice(1)
    if(!pages.has(file))return fail('Not found',404)
    return new Response(Bun.file(join(import.meta.dir,'docs/app',file)),{headers:security})
   }
   if(req.method!=='POST'||req.headers.get('origin')!=='http://'+host||
      req.headers.get('authorization')!=='Bearer '+secret||
      req.headers.get('content-type')!=='application/json')return fail('Open the private terminal link again.',403)
   if(path==='/bridge/list'){
    const items=await Promise.all(CLI_HARNESSES.map(async ({id,bin,name,auth,docs})=>({
     id,name,auth,docs,ready:Boolean(await which(bin))
    })))
    return Response.json({items},{headers:security})
   }
   if(path==='/bridge/free'){
    const bin=await which('opencode')
    const models=bin?await opencodeZeroPricedModels(bin):[]
    return Response.json({models},{headers:security})
   }
   if(path!=='/bridge/run')return fail('Not found',404)
   const input=await req.json().catch(()=>null)
   const spec=CLI_HARNESSES.find(item=>item.id===input?.id)
   const messages=input?.messages
   if(!spec||input.approved!==true||!Array.isArray(messages)||messages.length%2!==1||
     messages.some((m,i)=>m?.role!==(i%2?'assistant':'user')||typeof m.content!=='string'||!m.content.trim()||m.content.includes('\0')))
     return fail('Choose a supported CLI, confirm the run and include a message.')
   const prompt=messages.map(m=>m.role+': '+m.content).join('\n\n')
   if(prompt.length>14000)return fail('Start a shorter thread.')
   if(running)return fail('Another run is in progress.',409)
   running=true
   let cwd
   try {
    const bin=await which(spec.bin)
    if(!bin)return fail('CLI not found on PATH.',404)
    cwd=await mkdtemp(join(tmpdir(),'shellcode-'))
    if(input.model!==undefined){
     if(spec.id!=='opencode'||typeof input.model!=='string'||!input.model.startsWith('opencode/')||
       !(await opencodeZeroPricedModels(bin)).includes(input.model))
       return fail('Free price could not be verified. Choose a different model.',409)
    }
    const args=spec.args(prompt,{cwd,model:input.model})
    if(spec.id==='codex')args.splice(1,0,'--skip-git-repo-check','--sandbox','read-only')
    if(spec.id==='aider')args.splice(args.indexOf('--yes-always'),1,'--no-git','--dry-run')
    const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>
      /^(PATH|HOME|USERPROFILE|SYSTEMROOT|WINDIR|APPDATA|LOCALAPPDATA|TMPDIR|TEMP|TMP|LANG|XDG_CONFIG_HOME|CODEX_HOME|TERM|USER|SHELL)$/i.test(k)))
    const text=await new Promise<string>((resolve,reject)=>{
     execFile(bin,args,{cwd,env,shell:false,windowsHide:true,timeout:110000,maxBuffer:1024*1024,signal:req.signal},
      (error,stdout)=>error?reject(error):resolve(stdout.trim())).stdin?.end()
    })
    if(!text)return fail('CLI returned no output. Check its login in a terminal.',502)
    return Response.json({text},{headers:security})
   }catch{return fail('Run failed or timed out. Check the CLI installation and sign-in in your terminal.',502)}
   finally{
    running=false
    if(cwd)await rm(cwd,{recursive:true,force:true}).catch(()=>console.warn('Temporary folder cleanup failed.'))
   }
  }
 })
 return {server,link:'http://127.0.0.1:'+server.port+'/#session='+secret}
}
if(import.meta.main)console.log('Open locally. Keep this session URL private.\n'+start().link)
