const { createRequire } = require("node:module");
const { resolve, dirname } = require("node:path");
const { pathToFileURL } = require("node:url");
const { readFileSync } = require("node:fs");
const root = resolve(__dirname, "../..");
process.chdir(resolve(root, "apps/web"));
const web = createRequire(resolve(root, "apps/web/package.json"));
const vitePath = createRequire(web.resolve("vitest/package.json")).resolve("vite");
const postcss = web("postcss");
const tailwind = web("tailwindcss");
const project = { id:"11111111-1111-4111-8111-111111111111", name:"Storefront QA", baseUrl:"https://www.saucedemo.com/", defaultEnvironment:"staging", environments:[{id:"env-1",name:"Staging",isDefault:true}], githubTestRepo:"example/storefront-tests", githubDefectRepo:"example/storefront", testTypes:["smoke","functional"], crawlDepth:2, maxPages:30, autoHealMode:"suggest", pageCount:3, testCount:8, healthScore:88, createdAt:new Date().toISOString() };
const projects = [project];
const runs = [{id:"run-1",projectId:project.id,status:"passed",createdAt:new Date().toISOString(),totalTests:8,passedCount:8,failedCount:0}];
function json(res, data, status=200) { res.writeHead(status, {"Content-Type":"application/json"}); res.end(JSON.stringify(data)); }
(async () => {
 const vite = await import(pathToFileURL(vitePath).href);
 const raw = readFileSync(resolve(root,"apps/web/app/globals.css"),"utf8").replace(/^@import[^\n]*\n/gm,"");
 const css = (await postcss([tailwind({config:resolve(root,"apps/web/tailwind.config.ts")})]).process(raw,{from:resolve(root,"apps/web/app/globals.css")})).css;
 const server = await vite.createServer({
  configFile:false, root:__dirname, server:{host:"127.0.0.1",port:4175,strictPort:true,fs:{allow:[root]}},
  optimizeDeps:{include:["@testpilot/shared"]},
  resolve:{alias:[
   {find:"@testpilot/shared",replacement:web.resolve("@testpilot/shared")},
   {find:/^@\//,replacement:resolve(root,"apps/web")+"/"},
   {find:"next/dynamic",replacement:resolve(__dirname,"next-dynamic.tsx")},
   {find:"next/link",replacement:resolve(__dirname,"next-link.tsx")},
   {find:"next/navigation",replacement:resolve(__dirname,"next-navigation.ts")},
   {find:"socket.io-client",replacement:resolve(__dirname,"socket.ts")},
   {find:"sonner",replacement:web.resolve("sonner")},
   ...["react","react-dom"].map(name=>({find:name,replacement:dirname(web.resolve(name+"/package.json"))}))
  ]},
  oxc:{jsx:{runtime:"automatic"}},
  define:{"process.env.NODE_ENV":'"development"',"process.env.NEXT_PUBLIC_WS_URL":'""',"process.env.NEXT_PUBLIC_API_URL":'""'},
  plugins:[{name:"isolated-fixtures",configureServer(s){s.middlewares.use((req,res,next)=>{
   const url = new URL(req.url,"http://localhost");
   if(url.pathname === "/favicon.ico") {res.writeHead(204);res.end();return;}
   if(url.pathname === "/qa.css") {res.writeHead(200,{"Content-Type":"text/css"});res.end(css);return;}
   if(!url.pathname.startsWith("/api/")) return next();
   const path = url.pathname;
   if (path.endsWith("/suite-bundle")) return json(res, {
    baseUrl:"https://example.com", testFiles:[{testFilePath:"tests/sample.spec.ts",testContent:"import { test } from '@playwright/test';\\ntest('sample', async () => {});"}],
    config:{content:"export default { baseURL: 'https://example.com', projects: [{ name: 'chromium' }] };"} });
   if (path.endsWith("/setup/validate")) return json(res,{isValid:true,totalTests:1,summary:"Static validation found 1 test.",diagnostics:[]});
   if (path.endsWith("/github/setup/repositories")) return json(res,{repositories:[{fullName:"alice/tests",defaultBranch:"main",private:true}],truncated:false});
   if (path.endsWith("/github/setup/status")) return json(res,{state:"merged"});
   if (path.endsWith("/github/setup/preview") || path.endsWith("/github/setup/publish")) {
    let body="";req.on("data",c=>body+=c);req.on("end",()=>{try {
      const input=JSON.parse(body);
      if(input.repository === "bad/repo") return json(res,{message:"GitHub denied access."},403);
      if(path.endsWith("/preview")) return json(res,{baseSha:"abc",changes:input.files.map(f=>({path:f.path,state:f.path==="package.json"?"different":"new"}))});
      return json(res,{pullRequestUrl:"https://github.com/alice/tests/pull/1",number:1,repository:input.repository,linked:true});
    } catch {return json(res,{message:"Invalid request"},400);} });return;
   }
   if(path === "/api/projects/overview") return json(res,{runs,openDefects:0,days:Array.from({length:7},(_,i)=>({date:new Date(Date.now()-(6-i)*86400000).toISOString().slice(0,10),count:i===6?1:0}))});
   if(path === "/api/projects" && req.method === "GET") return json(res,{data:projects,meta:{hasNextPage:false}});
   if(path === "/api/projects" && req.method === "POST") {
    let body="";req.on("data",c=>body+=c);req.on("end",()=>{try {const item={...project,...JSON.parse(body),id:require("node:crypto").randomUUID(),pageCount:0,testCount:0};projects.push(item);json(res,item,201);}catch{json(res,{error:"Invalid input"},400);}});return;
   }
   if(/\/runs\/run-1$/.test(path)) return json(res,{...runs[0],triggerType:"manual",branch:"main",durationMs:42000,results:[{id:"result-1",testName:"Product list displays",status:"passed",durationMs:4200}]});
   if(/\/runs$/.test(path)) {const matching=path.includes(project.id)?runs:[];return json(res,{runs:matching,total:matching.length,limit:50,offset:0});}
   if(path === "/api/defects/defects") return json(res,[]);
   if(/\/scenarios\/generate$/.test(path)) return json(res,[{pageId:"page-1",scenarioCount:2}]);
   if(/\/projects\/[^/]+$/.test(path)) return json(res,projects.find(p=>path.endsWith(p.id)) || project);
   if(/\/defects\/analytics$/.test(path)) return json(res,{totalDefects:0,bySeverity:{critical:0,high:0,medium:0,low:0},byStatus:{open:0,in_progress:0,ready_for_qa:0,qa_passed:0,qa_failed:0,closed:0},avgTimeToFixHours:0,avgTimeToFixDays:0,verificationMetrics:{totalAttempts:0,passedAttempts:0,failedAttempts:0,passRate:0},severityDistribution:[],statusDistribution:[]});
   if(/status|analytics|summary|route-graph/.test(path)) return json(res,{});
   return json(res,[]);
  });}}
  ]
 });
 await server.listen(); server.printUrls();
})().catch(e=>{console.error(e);process.exitCode=1});
