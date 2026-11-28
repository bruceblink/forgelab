import {runExperiment} from "./runtime/host.mjs";
import {ID,REVISION,RELEASE,validateSource} from "./runtime/protocol.mjs";
import "./style.css";
const app=document.querySelector<HTMLDivElement>("#app")!;
app.innerHTML='<main><header><span>FORGELAB / SYSTEMS ENGINEERING LAB</span><h1>浏览器内的 Linux 实验室</h1><p>Unkernel · ARM64 Linux · 本地执行 · 无服务端 Runner</p></header><section class="panel"><div class="eyebrow">CONCURRENCY / 001</div><h2>Go errgroup 取消传播</h2><p>观察首个错误、父级取消与所有工作协程退出。参考验收无需编译；编辑模式在 Guest 内编译和链接固定实验。</p><label for="timeout">执行超时（毫秒）</label> <input id="timeout" type="number" min="1000" max="120000" step="1" value="60000" required><div class="controls"><button id="run">运行参考验收</button><button id="cancel" disabled>取消</button><button id="reset" disabled>重置</button></div><details id="editor-panel"><summary>编辑 Go 源码（本地练习）</summary><p>使用固定依赖集合、单个 Go 文件和预编译验收依赖。编译工具链按需下载，Guest 内执行。建议超时 120000 毫秒。结果不是可信成绩。</p><div class="controls"><button id="load-starter">加载初始代码</button><button id="load-solution">加载参考代码</button><button id="run-edited">编译并测试</button></div><label for="source">main.go</label><textarea id="source" rows="15" spellcheck="false" maxlength="65536"></textarea><p id="editor-error" role="status"></p></details><p id="state" role="status">idle</p><p id="phase"></p><ul id="checks"></ul><pre id="output" aria-label="实验输出"></pre><details><summary>结构化执行结果</summary><pre id="result"></pre></details></section><footer>结果仅用于本地学习，不是可信服务端证明。<span id="version"></span> · <a href="/opensource.txt">开源许可与源码索引</a></footer></main>';
const button=(id:string)=>document.querySelector<HTMLButtonElement>("#"+id)!;
const state=document.querySelector<HTMLElement>("#state")!;
const phaseText=document.querySelector<HTMLElement>("#phase")!;
const timeout=document.querySelector<HTMLInputElement>("#timeout")!;
const checks=document.querySelector<HTMLUListElement>("#checks")!;
const output=document.querySelector<HTMLElement>("#output")!;
const result=document.querySelector<HTMLElement>("#result")!;
const source=document.querySelector<HTMLTextAreaElement>("#source")!;
const editorError=document.querySelector<HTMLElement>("#editor-error")!;
document.querySelector("#version")!.textContent=" Runtime: "+RELEASE;
let controller:AbortController|undefined;
let loading=false;
function clear(){checks.replaceChildren();output.textContent="";result.textContent="";state.textContent="idle";phaseText.textContent="";delete state.dataset.phase;}
function controls(active:boolean){
  for(const id of ["run","run-edited","load-starter","load-solution"])button(id).disabled=active||loading;
  button("cancel").disabled=!active;button("reset").disabled=active||loading;
  timeout.disabled=active;source.disabled=active||loading;
}
async function loadCode(name:"starter"|"solution"){
  if(controller||loading)return;
  loading=true;controls(false);editorError.textContent="";
  try{
    const response=await fetch("/go-lab/"+name+".go.txt",{credentials:"same-origin",redirect:"error"});
    if(!response.ok)throw Error("当前构建不包含 Go 编译实验资源");
    const code=await response.text();validateSource(code);
    source.value=code;timeout.value="120000";
  }catch(e){editorError.textContent=String(e);}
  finally{loading=false;controls(false);}
}
async function start(edited=false){
  if(controller||loading)return;
  if(!timeout.checkValidity()){timeout.reportValidity();return;}
  let code:string|undefined;
  editorError.textContent="";
  if(edited){try{code=validateSource(source.value);}catch(e){editorError.textContent=String(e);return;}}
  clear();
  const active=new AbortController();controller=active;controls(true);
  try{
    await runExperiment({run_id:crypto.randomUUID(),experiment:ID,revision:REVISION,timeout_ms:timeout.valueAsNumber},
      (event:{state:string;result?:{output?:string;checks?:Array<{name:string;state:string}>}})=>{
        state.textContent=event.state;
        if(event.result){
          output.textContent=event.result.output??"";
          for(const check of event.result.checks??[]){
            const li=document.createElement("li");li.textContent=check.name+" · "+check.state;checks.append(li);
          }
          result.textContent=JSON.stringify(event,null,2);
        }
      },active.signal,undefined,(phase:string)=>{state.dataset.phase=phase;phaseText.textContent=phase;},code);
  }catch(e){state.textContent="failed";output.textContent=String(e);}
  finally{controller=undefined;controls(false);}
}
button("run").onclick=()=>start();
button("run-edited").onclick=()=>start(true);
button("load-starter").onclick=()=>loadCode("starter");
button("load-solution").onclick=()=>loadCode("solution");
button("cancel").onclick=()=>controller?.abort();
button("reset").onclick=clear;
addEventListener("pagehide",()=>controller?.abort());
