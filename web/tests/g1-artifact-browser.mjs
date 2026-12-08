// Test-only loopback origin. Same validator and fixed vectors as Node;
// does not build, serve or modify the actual ForgeLab application.
import {createServer} from "node:http";
import {readFileSync} from "node:fs";
import {once} from "node:events";
import {chromium} from "playwright";

const root=new URL("../../runner/contract/",import.meta.url);
const paths=[
  "validation.mjs","schema/manifest.schema.json","schema/request.schema.json",
  "schema/event.schema.json","schema/error-map.json","tests/g1-artifact-cases.mjs",
  "vectors/g1-artifact-20261208.json","vectors/g1-cancellation-20261208.json","vectors/g1-candidate-20261207/manifest.json",
  "vectors/g1-candidate-20261207/registry.json","vectors/g1-candidate-20261207/bundle.json"
];
const resources=new Map(paths.map(p=>["/"+p,{
  type:p.endsWith(".json")?"application/json":"text/javascript",
  body:readFileSync(new URL(p,root))
}]));
const server=createServer((req,res)=>{
  if(req.method!=="GET"){res.writeHead(405).end();return}
  const item=req.url==="/"?{type:"text/html",body:Buffer.from("<!doctype html><title>G1 artifact replay</title>")}:resources.get(req.url);
  if(!item){res.writeHead(404).end();return}
  res.writeHead(200,{"Content-Type":item.type,"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}).end(item.body);
});
server.listen(0,"127.0.0.1");
await once(server,"listening");
let browser;
try{
  browser=await chromium.launch({headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
  const page=await browser.newPage();
  const pageErrors=[];
  page.on("pageerror",e=>pageErrors.push(String(e)));
  await page.goto("http://127.0.0.1:"+server.address().port+"/");
  const results=await page.evaluate(async()=>{
    if(!isSecureContext)throw Error("secure context required");
    const {artifactCases,runArtifactCase,artifactBoundaryChecks,artifactCancellationChecks}=await import("/tests/g1-artifact-cases.mjs");
    const results=[];
    for(const v of artifactCases)results.push(await runArtifactCase(v));
    results.push(await artifactBoundaryChecks());
    results.push(await artifactCancellationChecks());
    // Allow already queued browser error notifications to be delivered.
    await new Promise(resolve=>setTimeout(resolve,0));
    return results;
  });
  if(pageErrors.length)throw Error("Unhandled browser errors: "+pageErrors.join("; "));
  console.log(JSON.stringify({runtime:"Chromium",version:browser.version(),count:results.length,results}));
  console.log("BROWSER ARTIFACT REPLAY PASS",results.length);
}finally{
  try{await browser?.close()}finally{
    server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
  }
}
