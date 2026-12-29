// A dedicated worker keeps the inference runtime separate from provider credentials.
let generator
self.onmessage=async ({data:messages})=>{
 try{
  const {pipeline,env,TextStreamer}=await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/transformers.min.js')
  env.allowLocalModels=false
  env.backends.onnx.wasm.numThreads=1
  if(!generator)generator=await pipeline('text-generation','onnx-community/Qwen2.5-Coder-0.5B-Instruct',{
    device:'wasm',dtype:'q4',progress_callback:e=>{
     if(e.status==='progress')postMessage({status:'Downloading '+e.file+' · '+Math.floor(e.progress)+'%'})
    }
  })
  postMessage({status:'Generating on this device…'})
  const streamer=new TextStreamer(generator.tokenizer,{skip_prompt:true,skip_special_tokens:true,callback_function:chunk=>postMessage({chunk})})
  const result=await generator(messages,{max_new_tokens:384,do_sample:false,streamer})
  postMessage({answer:result[0].generated_text.at(-1).content})
 }catch(e){postMessage({error:'Browser inference failed. Check available memory and access to Hugging Face. '+String(e.message).slice(0,120)})}
}
