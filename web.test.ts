import { test, expect, afterAll } from "bun:test"
import { start } from "./web"
import { endpoint, providers, api } from "./docs/app/providers.js"

const {server,link}=start()
const {origin,hash}=new URL(link)
const secret=hash.slice(9)
const headers={Origin:origin,Authorization:"Bearer "+secret,"Content-Type":"application/json"}
const post=(name:string,body:object,extra={})=>fetch(origin+"/bridge/"+name,{method:"POST",headers:{...headers,...extra},body:JSON.stringify(body)})
afterAll(()=>server.stop(true))

test("only UI assets are public",async()=>{
 for (const file of ["/","/workspace.js","/style.css","/engine.js","/providers.js"]) {
  const res=await fetch(origin+file)
  expect(res.status).toBe(200)
  expect(await res.text()).not.toContain(secret)
 }
 for (const path of ["/.env","/web.ts","/bridge/list","/package.json"]) expect((await fetch(origin+path)).status).toBe(404)
})
test("only a session on the loopback origin sees executable availability",async()=>{
 expect((await post("list",{},{Origin:"https://example.com"})).status).toBe(403)
 expect((await post("list",{},{Authorization:""})).status).toBe(403)
 const r=await post("list",{})
 expect(r.status).toBe(200)
 const data=await r.json()
 expect(data.items.length).toBe(8)
 expect(data.items.every((i:any)=>typeof i.ready==="boolean"&&!i.path&&!i.key)).toBe(true)
})
test("no free-form commands, no runs without approval",async()=>{
 const messages=[{role:"user",content:"test"}]
 for (const body of [{id:"codex",messages},{id:"unknown",approved:true,messages},{id:"codex",approved:true,messages:[]}])
  expect((await post("run",body)).status).toBe(400)
})
test("free routing cannot select a paid model or another host",async()=>{
 const router=providers.find(p=>p.id==="router")
 for(const cfg of [{...router,model:"paid"},{...router,model:"openrouter/free",base:"https://example.org"}]){
  await expect(api(cfg,[],AbortSignal.timeout(1000))).rejects.toThrow("openrouter/free")
 }
})
test("compatible endpoints must use TLS or loopback",()=>{
 for(const u of ["http://example.net","https://foo:bar@example.net","https://example.net?key=bad","file:///etc"])expect(()=>endpoint(u)).toThrow()
 expect(endpoint("http://127.0.0.1:11434/v1/")).toBe("http://127.0.0.1:11434/v1")
})
