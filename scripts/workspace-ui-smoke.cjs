const { createRequire }=require("node:module");
const {resolve}=require("node:path");
const {mkdirSync,writeFileSync}=require("node:fs");
const assert=require("node:assert/strict");
const api=createRequire(resolve(__dirname,"../apps/api/package.json"));
const {chromium}=api("playwright");
const out=process.env.QA_OUTPUT_DIR || resolve(__dirname,"../docs/qa-preview");
mkdirSync(out,{recursive:true});
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe"});
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 const results=[]; let errors=[];
 page.on("pageerror",e=>errors.push(e.message));
 page.on("console",m=>{if(m.type()==="error")errors.push("Console: "+m.text().slice(0,180))});
 page.on("requestfailed",r=>{const reason=r.failure()?.errorText;if(reason && !reason.includes("ERR_ABORTED"))errors.push(reason+" "+new URL(r.url()).pathname)});
 page.on("response",r=>{if(r.status()>=400)errors.push(r.status()+" "+new URL(r.url()).pathname)});
 try {
  for(const path of ["/","/projects","/projects/new","/crawler","/scenarios","/runs","/defects","/healing","/schedules","/settings"]){
   errors=[];
   await page.goto("http://127.0.0.1:4175"+path,{waitUntil:"networkidle",timeout:60000});
   await page.locator("main h1").first().waitFor({timeout:15000});
   const heading=await page.locator("main h1").first().innerText();
   const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);
   await page.screenshot({path:resolve(out,(path==="/"?"overview":path.slice(1).replaceAll("/","-"))+".png"),fullPage:true});
   results.push({path,viewport:1440,heading,overflow,errors:[...errors]});
  }
  await page.setViewportSize({width:390,height:844});
  for(const path of ["/","/projects","/projects/new","/crawler","/scenarios","/runs","/defects","/healing","/schedules","/settings"]){
   errors=[];
   await page.goto("http://127.0.0.1:4175"+path,{waitUntil:"networkidle"});
   await page.locator("main h1").first().waitFor({timeout:15000});
   results.push({path,viewport:390,overflow:await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),errors:[...errors]});
  }
  for(const width of [1440,390]){
   await page.setViewportSize({width,height:900});
   errors=[];
   await page.goto("http://127.0.0.1:4175/runs/run-1?projectId=11111111-1111-4111-8111-111111111111",{waitUntil:"networkidle"});
   await page.getByText("Product list displays").waitFor();
   results.push({path:"/runs/run-1",viewport:width,overflow:await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),errors:[...errors]});
   if(width===1440) await page.screenshot({path:resolve(out,"run-detail.png"),fullPage:true});
  }
  await page.goto("http://127.0.0.1:4175/runs/run-1",{waitUntil:"networkidle"});
  await page.getByText("Open this run from the runs page to select its project.").waitFor();
  results.push({flow:"missing run project feedback",passed:true});
  await page.setViewportSize({width:1440,height:900});
  await page.goto("http://127.0.0.1:4175/settings",{waitUntil:"networkidle"});
  await page.getByRole("tab",{name:"API Keys & LLM"}).click();
  await page.getByRole("heading",{name:"AI providers",exact:true}).waitFor();
  assert(new URL(page.url()).searchParams.get("section")==="llm");
  await page.setViewportSize({width:390,height:844});
  await page.locator(".settings-mobile-select select").selectOption("notifications");
  await page.getByRole("heading",{name:"Notifications",exact:true}).first().waitFor();
  assert(new URL(page.url()).searchParams.get("section")==="notifications");
  await page.goto("http://127.0.0.1:4175/settings?section=llm",{waitUntil:"networkidle"});
  await page.getByRole("heading",{name:"AI providers",exact:true}).waitFor();
  results.push({flow:"desktop and mobile settings navigation and deep link",passed:true});
  await page.setViewportSize({width:1440,height:900});
  await page.goto("http://127.0.0.1:4175/scenarios",{waitUntil:"networkidle"});
  await page.getByRole("button",{name:"Generate Scenarios",exact:true}).first().click();
  await page.getByRole("dialog").getByRole("button",{name:"Generate Scenarios",exact:true}).click();
  await page.getByText(/Generated 2 test scenarios successfully/i).first().waitFor({timeout:10000});
  results.push({flow:"scenario generation dialog with simulated API",passed:true});
  await page.goto("http://127.0.0.1:4175/projects/new",{waitUntil:"networkidle"});
  await page.getByRole("button",{name:"Continue"}).click();
  assert(await page.getByText("Project name must be at least 2 characters").isVisible());
  await page.getByLabel("Project name").fill("Sample Store");
  await page.getByLabel("Application URL").fill("https://example.com");
  await page.getByRole("button",{name:"Continue"}).click();
  await page.getByLabel("Playwright test repository").fill("https://github.com/example/store-tests");
  await page.getByRole("button",{name:"Continue"}).click();
  await page.getByRole("button",{name:"Continue"}).click();
  await page.getByRole("button",{name:"Create project"}).click();
  await page.getByText("Sample Store is ready to explore").waitFor();
  results.push({flow:"project creation with simulated API",passed:true});
  await page.goto("http://127.0.0.1:4175/projects",{waitUntil:"networkidle"});
  await page.keyboard.press("/");
  assert(await page.locator("#projects-search").evaluate(el=>el===document.activeElement));
  const searchResponse=page.waitForResponse(r=>new URL(r.url()).searchParams.get("search")==="Storefront");
  await page.locator("#projects-search").fill("Storefront");
  assert((await searchResponse).ok());
  await page.getByText("Storefront QA").first().waitFor();
  results.push({flow:"project keyboard search and server filtering",passed:true});
 } finally {await browser.close();}
 writeFileSync(resolve(out,"workspace-results.json"),JSON.stringify(results,null,2));
 console.log(JSON.stringify(results,null,2));
 assert(!results.some(r=>r.overflow || r.errors?.length),"Browser checks found layout or request failures");
})().catch(e=>{console.error(e.message);process.exitCode=1});
