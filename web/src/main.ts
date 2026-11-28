import {runExperiment} from "./runtime/host.mjs";
import {ID,REVISION,RELEASE} from "./runtime/protocol.mjs";
import "./style.css";
const app=document.querySelector<HTMLDivElement>("#app")!;
app.innerHTML = '<main><header><span>FORGELAB / SYSTEMS ENGINEERING LAB</span><h1>浏览器内的 Linux 实验室</h1><p>Unkernel · ARM64 Linux · 本地执行 · 无服务端 Runner</p></header><section class="panel"><div class="eyebrow">CONCURRENCY / 001</div><h2>Go errgroup 取消传播</h2><p>观察首个错误、父级取消与所有工作协程退出。当前仅执行固定参考实现；可编辑编译尚未实现。</p><label for="timeout">执行超时（毫秒）</label> <input id="timeout" type="number" min="1000" max="120000" step="1" value="60000" required><div class="controls"><button id="run">运行验收</button><button id="cancel" disabled>取消</button><button id="reset" disabled>重置</button></div><p id="state" role="status">idle</p><ul id="checks"></ul><pre id="output" aria-label="实验输出"></pre><details><summary>结构化执行结果</summary><pre id="result"></pre></details></section><footer>结果仅用于本地学习，不是可信服务端证明。<span id="version"></span> · <a href="/opensource.txt">开源许可与源码索引</a></footer></main>';
const button=(id:string)=>document.querySelector<HTMLButtonElement>("#"+id)!;
const state=document.querySelector<HTMLElement>("#state")!;
const timeout=document.querySelector<HTMLInputElement>("#timeout")!;
const checks=document.querySelector<HTMLUListElement>("#checks")!;
const output=document.querySelector<HTMLElement>("#output")!;
const result=document.querySelector<HTMLElement>("#result")!;
document.querySelector("#version")!.textContent=" Runtime: "+RELEASE;
let controller:AbortController|undefined;
function clear(){checks.replaceChildren();output.textContent="";result.textContent="";state.textContent="idle";delete state.dataset.phase;}
button("run").onclick=async()=>{
  if(controller)return;
  if(!timeout.checkValidity()){timeout.reportValidity();return;}
  clear();
  const active=new AbortController();controller=active;
  button("run").disabled=true;button("cancel").disabled=false;button("reset").disabled=true;timeout.disabled=true;
  try{
    await runExperiment({run_id:crypto.randomUUID(),experiment:ID,revision:REVISION,timeout_ms:timeout.valueAsNumber},
      (event: {state:string;result?:{output?:string;checks?:Array<{name:string;state:string}>}})=>{
        state.textContent=event.state;
        if(event.result){
          output.textContent=event.result.output??"";
          for(const check of event.result.checks??[]){
            const li=document.createElement("li");li.textContent=check.name+" · "+check.state;checks.append(li);
          }
          result.textContent=JSON.stringify(event,null,2);
        }
      },active.signal,undefined,(phase:string)=>{state.dataset.phase=phase;});
  }catch(e){state.textContent="failed";output.textContent=String(e);}
  finally{controller=undefined;button("run").disabled=false;button("cancel").disabled=true;button("reset").disabled=false;timeout.disabled=false;}
};
button("cancel").onclick=()=>controller?.abort();
button("reset").onclick=clear;
addEventListener("pagehide",()=>controller?.abort());
