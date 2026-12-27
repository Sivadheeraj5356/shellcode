import { test, expect } from "bun:test";
import { boundedFetch, customEndpoint, loginCommand, poolModels } from "../src/accounts";
import { DEFAULT_CONFIG } from "../src/config";
import { runNative } from "../src/harness/native";

test("vendor sign-in only accepts known CLI adapters", () => {
  expect(loginCommand("codex").args).toEqual(["login"]);
  expect(loginCommand("claude-code").args).toEqual(["auth","login"]);
  expect(() => loginCommand("malicious")).toThrow();
});

test("compatible endpoints never shadow builtins or persist supplied credentials", () => {
  expect(customEndpoint("my-api","https://example.com/v1/").keyEnv).toBe("SHELLCODE_MY_API_KEY");
  for (const url of ["http://example.org", "https://example.org?key=abc","https://user:pw@host"]) {
    expect(() => customEndpoint("my-api",url)).toThrow();
  }
  expect(() => customEndpoint("openai","https://example.com")).toThrow();
});

test("free pool excludes account tiers by default and fails closed on ambiguous pricing", async () => {
  const env = {OPENROUTER_API_KEY:"dummy", GROQ_API_KEY:"dummy"};
  const f = (async () => Response.json({data:[
    {id:"one",pricing:{prompt:"0",completion:"0"}},
    {id:"two",pricing:{prompt:null,completion:0}},
    {id:"three",pricing:{prompt:"0",completion:"0",request:"1"}},
  ]})) as any;
  const models = await poolModels(DEFAULT_CONFIG,"openrouter,groq",[],env,f);
  expect(models.map(m=>m.id)).toEqual(["one"]);
  expect((await poolModels(DEFAULT_CONFIG,"groq",["groq"],env,f)).length).toBe(3);
  expect((await poolModels(DEFAULT_CONFIG,"openai",["openai"],{OPENAI_API_KEY:"k"},f))).toEqual([]);
});

test("pool survives rate limit without exceeding the shared request cap", async () => {
  const cfg = {...DEFAULT_CONFIG, providers:[
    customEndpoint("first","http://localhost:3001/v1"),
    customEndpoint("second","http://localhost:3002/v1")]};
  let requests = 0;
  const f = (async (url:string,init:RequestInit) => {
    if (url.endsWith("/models")) return Response.json({data:[{id:"tester"}]});
    requests++;
    expect(JSON.parse(String(init.body)).max_tokens).toBe(48);
    if (url.includes("3001")) return new Response("busy",{status:429});
    return Response.json({choices:[{message:{role:"assistant",content:"completed"}}]});
  }) as any;
  const chain=await poolModels(cfg,"first,second",[],{},f);
  const send=boundedFetch(2,48,f);
  const events=[];
  for await (const e of runNative({prompt:"test",chain,policy:"free",recordOutcome:false,
      extraProviders:cfg.providers,fetchImpl:send,tool:{cwd:process.cwd(),yolo:false}})) events.push(e);
  expect(events.some(e=>e.type==="fallback")).toBe(true);
  expect(events.some(e=>e.type==="done")).toBe(true);
  expect((await send("http://localhost",{method:"POST",body:"{}"})).status).toBe(400);
  expect(requests).toBe(2);
});
