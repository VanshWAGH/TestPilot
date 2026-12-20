const {createRequire}=require("node:module");
const {resolve}=require("node:path");
const assert=require("node:assert/strict");
const api=createRequire(resolve(__dirname,"../apps/api/package.json"));
const {chromium}=api("playwright");
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe"});
 const page=await browser.newPage();
 const failures=[];
 page.on("requestfailed",r=>failures.push("Request failed "+new URL(r.url()).pathname));
 page.on("response",r=>{if(r.status()>=400)failures.push(r.status()+" "+new URL(r.url()).pathname)});
 try {
  await page.goto("https://www.saucedemo.com/",{waitUntil:"domcontentloaded",timeout:45000});
  await page.locator("#user-name").fill("standard_user");
  await page.locator("#password").fill("secret_sauce");
  await page.locator("#login-button").click();
  await page.getByText("Products",{exact:true}).waitFor();
  await page.getByRole("button",{name:"Add to cart"}).first().click();
  await page.locator(".shopping_cart_link").click();
  assert.equal(await page.locator(".cart_item").count(),1);
  await page.getByRole("button",{name:"Checkout"}).click();
  await page.locator("#first-name").fill("Demo");
  await page.locator("#last-name").fill("Tester");
  await page.locator("#postal-code").fill("12345");
  await page.getByRole("button",{name:"Continue"}).click();
  await page.getByRole("button",{name:"Finish"}).click();
  await page.getByText("Thank you for your order!").waitFor();
  console.log(JSON.stringify({demo:"SauceDemo",checkout:"passed",failedRequests:failures},null,2));
 } catch(error) {
  console.error(JSON.stringify({demo:"SauceDemo",result:"failed",message:error.message.split("\n")[0],failedRequests:failures},null,2));
  process.exitCode=1;
 } finally {await browser.close();}
})();
