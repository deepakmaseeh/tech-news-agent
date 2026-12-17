import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

const prompts=[
  'Summarize this short technology announcement in three factual bullet points. Preserve names and numbers. Text: A company released a new open-weight language model with improved tool use and a longer context window.',
  'Return JSON only with keys category, entities, importance. Classify this: A critical remote code execution vulnerability affects a widely used developer package and a patch is available.',
  'Explain the difference between model parameter count and active parameters in a mixture-of-experts language model in clear technical English.'
];
const results=[] as any[];
for(let i=0;i<prompts.length;i++) {
  const start=performance.now();
  const response=await fetch(`${config.OLLAMA_BASE_URL}/api/chat`,{method:'POST',headers:{'content-type':'application/json'},signal:AbortSignal.timeout(180000),body:JSON.stringify({model:config.OLLAMA_MODEL,stream:false,keep_alive:'10m',messages:[{role:'user',content:prompts[i]}],options:{temperature:0.1,num_ctx:8192}})});
  if(!response.ok) throw new Error(`Ollama returned HTTP ${response.status}`);
  const data=await response.json() as any;
  const elapsedMs=performance.now()-start;
  results.push({case:i+1,elapsedMs:Math.round(elapsedMs),promptTokens:data.prompt_eval_count??null,generatedTokens:data.eval_count??null,tokensPerSecond:data.eval_count&&data.eval_duration?Number((data.eval_count/(data.eval_duration/1e9)).toFixed(2)):null,answer:(data.message?.content??'').slice(0,1000)});
  console.log(`Case ${i+1}: ${Math.round(elapsedMs)} ms; ${results[i].tokensPerSecond??'n/a'} tokens/sec`);
}
fs.mkdirSync(config.LOG_DIR,{recursive:true});
const out=path.join(config.LOG_DIR,`model-benchmark-${new Date().toISOString().replace(/[:.]/g,'-')}.json`);
fs.writeFileSync(out,JSON.stringify({model:config.OLLAMA_MODEL,baseUrl:config.OLLAMA_BASE_URL,createdAt:new Date().toISOString(),results},null,2));
console.log(`Benchmark saved to ${out}`);
