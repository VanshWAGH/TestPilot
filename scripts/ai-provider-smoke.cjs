const {createRequire}=require("node:module");
const {resolve}=require("node:path");
const api=createRequire(resolve(__dirname,"../apps/api/package.json"));
api("dotenv").config({path:resolve(__dirname,"../.env"),quiet:true});
api("dotenv").config({path:resolve(__dirname,"../apps/api/.env"),quiet:true});
const {LlmService,TASK_MODEL_REGISTRY}=api("./dist/llm/llm.service.js");
const ts=api("typescript");
(async()=>{
 const service=new LlmService();
 const requested=process.argv.slice(2);
 const models=[...new Set(requested.length?requested:[process.env.LLM_MODEL,...Object.values(TASK_MODEL_REGISTRY).flat()].filter(Boolean))];
 const results=[];
 for(const model of models){
  if(!model.endsWith(":free") && model!=="openrouter/free"){results.push({model,result:"skipped paid model"});continue;}
  try{
   const body=await service.callStructured({models:[model],task:"code_generation",maxRetriesPerModel:0,timeoutMs:20000,maxTokens:1024,expectJson:true,bypassCache:true,
    systemPrompt:"Return a JSON object with a scenario string and a code string. The code must be a short Playwright TypeScript test for a public storefront displaying a product list.",
    userPrompt:"Generate one smoke scenario and its Playwright test using https://example.com/store. Return JSON only."});
   if(typeof body.scenario!=="string" || typeof body.code!=="string") throw Error("Missing scenario or code");
   const parsed=ts.transpileModule(body.code,{compilerOptions:{target:ts.ScriptTarget.ES2022},reportDiagnostics:true});
   const errors=(parsed.diagnostics||[]).filter(d=>d.category===ts.DiagnosticCategory.Error);
   results.push({model,result:errors.length?"TypeScript syntax errors":"generated",syntaxErrors:errors.length});
  }catch(error){results.push({model,result:"failed",message:String(error.message).slice(0,180)});}
 }
 console.log(JSON.stringify(results,null,2));
 if(results.some(r=>r.result!=="generated"))process.exitCode=1;
})();
