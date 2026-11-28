import {runExperiment} from "./runtime/host.mjs";
import {ID,REVISION,RELEASE,validateSource} from "./runtime/protocol.mjs";
import "./style.css";

const app=document.querySelector<HTMLDivElement>("#app")!;
app.innerHTML=`
  <div class="app-shell">
    <header class="topbar">
      <a class="brand" href="#personal" data-view="personal" aria-label="ForgeLab personal space">
        <span class="brand-mark" aria-hidden="true">FL</span>
        <span><strong>ForgeLab</strong><small>Systems engineering lab</small></span>
      </a>
      <div class="local-badge"><span class="status-dot" aria-hidden="true"></span><span>Local-first</span><span class="mono">browser</span></div>
      <nav class="space-switcher" aria-label="工作区">
        <button class="space-button is-active" type="button" data-view="personal" aria-current="page" disabled>Personal</button>
        <button class="space-button" type="button" data-view="admin" disabled>Administrator</button>
      </nav>
      <a class="top-link" href="/opensource.txt">Source &amp; licenses</a>
    </header>

    <div class="app-body">
      <aside class="side-rail" aria-label="实验导航">
        <div class="rail-heading"><span>Experiments</span><button type="button" class="icon-button" aria-label="添加实验" title="添加实验" disabled>+</button></div>
        <div class="rail-group">
          <p class="rail-label">Concurrency</p>
          <button class="experiment-link is-active" type="button" data-focus-lab disabled>
            <span class="experiment-status running" aria-hidden="true"></span>
            <span><strong>Go errgroup cancellation</strong><small>错误传播与取消</small></span>
          </button>
          <button class="experiment-link" type="button" disabled><span class="experiment-status" aria-hidden="true"></span><span><strong>Worker lifecycle</strong><small>超时与资源回收</small></span></button>
        </div>
        <div class="rail-group">
          <p class="rail-label">Coming next</p>
          <button class="experiment-link" type="button" disabled><span class="experiment-status planned" aria-hidden="true"></span><span><strong>Memory management</strong><small>Guest memory model</small></span></button>
          <button class="experiment-link" type="button" disabled><span class="experiment-status planned" aria-hidden="true"></span><span><strong>Filesystem lab</strong><small>Persistence and caching</small></span></button>
        </div>
        <div class="rail-footer">
          <span class="eyebrow">Runtime</span>
          <strong>Unkernel ${RELEASE}</strong>
          <span class="mono">linux/arm64 · wasm</span>
        </div>
      </aside>

      <main class="content" id="app-main">
        <section id="personal-view" class="view" aria-labelledby="personal-title">
          <header class="page-heading">
            <div><p class="eyebrow">Personal space</p><h1 id="personal-title" tabindex="-1">继续你的系统工程实验</h1><p>在浏览器内恢复上次实验，修改源码，并查看真实 Guest 的运行证据。</p></div>
            <button class="quiet-button" type="button" data-view="admin" disabled>进入 Administrator</button>
          </header>

          <section class="resume-panel" aria-labelledby="resume-title">
            <div class="resume-copy">
              <p class="eyebrow">Last experiment</p>
              <h2 id="resume-title">Go errgroup cancellation</h2>
              <p>观察首个错误如何传播，父级取消如何触发，以及所有工作协程如何退出。</p>
              <div class="resume-meta"><span class="state-chip"><span class="status-dot" aria-hidden="true"></span><span>Ready in browser</span></span><span class="mono">go1.27.4 · v1</span></div>
            </div>
            <div class="resume-action">
              <div class="resume-progress"><span>当前进度</span><strong>2 / 5 checks</strong><div class="progress-track"><span style="inline-size:40%"></span></div></div>
              <button id="run" class="primary-button" type="submit" form="run-form">运行参考验收<span aria-hidden="true">↗</span></button>
              <p class="helper-text">启动一个新的 Dedicated Web Worker。</p>
              <p id="state" class="run-state" role="status" aria-live="polite"><span class="state-dot" aria-hidden="true"></span>idle</p>
              <p id="phase" class="phase-text" role="status" aria-live="polite">准备运行</p>
            </div>
          </section>

          <div class="summary-grid">
            <section class="surface" aria-labelledby="labs-title">
              <div class="surface-heading"><div><p class="eyebrow">Your lab shelf</p><h2 id="labs-title">实验</h2></div><span class="mono muted">1 active · 3 planned</span></div>
              <div class="lab-list">
                <button class="lab-row is-active" type="button" data-focus-lab disabled><span><strong>Go errgroup cancellation</strong><small>并发、取消和错误传播</small></span><span class="row-state">Active</span><span aria-hidden="true">→</span></button>
                <button class="lab-row" type="button" disabled><span><strong>Worker lifecycle</strong><small>Guest deadline 与 Worker 重建</small></span><span class="row-state muted">Planned</span><span aria-hidden="true">→</span></button>
                <button class="lab-row" type="button" disabled><span><strong>Memory management</strong><small>Guest 内存与资源预算</small></span><span class="row-state muted">Planned</span><span aria-hidden="true">→</span></button>
              </div>
            </section>

            <section class="surface progress-card" aria-labelledby="progress-title">
              <div class="surface-heading"><div><p class="eyebrow">Local progress</p><h2 id="progress-title">学习记录</h2></div><span class="mono muted">browser only</span></div>
              <div class="metric-large">1 <span>/ 4 experiments</span></div>
              <div class="progress-track large"><span style="inline-size:25%"></span></div>
              <dl class="metric-list"><div><dt>进行中</dt><dd>1</dd></div><div><dt>已完成</dt><dd>0</dd></div><div><dt>待开始</dt><dd>3</dd></div></dl>
            </section>

            <section class="surface storage-card" aria-labelledby="storage-title">
              <div class="surface-heading"><div><p class="eyebrow">Local storage</p><h2 id="storage-title">本地状态</h2></div><span class="storage-icon" aria-hidden="true"></span></div>
              <p class="storage-lead">实验数据保存在此浏览器。</p>
              <dl class="fact-list"><div><dt>Storage</dt><dd class="mono">IndexedDB · planned</dd></div><div><dt>Compute</dt><dd class="mono">in-browser wasm</dd></div><div><dt>Network</dt><dd class="mono">not required</dd></div></dl>
            </section>
          </div>

          <section class="surface lab-surface" id="lab-surface" aria-labelledby="lab-title">
            <div class="surface-heading lab-heading"><div><p class="eyebrow">Experiment workspace</p><h2 id="lab-title">运行与编辑</h2><p>运行固定参考验收，或在 Guest 内编译单文件 Go 源码。</p></div><button type="button" class="quiet-button" data-focus-editor disabled>打开详情调试区</button></div>
            <form id="run-form" aria-labelledby="lab-title" novalidate>
              <div class="control-grid">
                <div class="field"><label for="timeout">执行超时（毫秒）</label><input id="timeout" name="timeout_ms" type="number" min="1000" max="120000" step="1" value="60000" required aria-describedby="timeout-help"><span id="timeout-help" class="field-help">范围 1000–120000。后台页面可能产生时间偏差。</span></div>
                <div class="control-actions"><button id="cancel" class="secondary-button" type="button" disabled>取消运行</button><button id="reset" class="quiet-button" type="button" disabled>重置结果</button></div>
              </div>
            </form>
            <details id="editor-panel" class="editor-panel">
              <summary><span>编辑 Go 源码</span><span class="summary-note">本地练习 · max 64 KiB</span></summary>
              <div class="editor-body">
                <div class="editor-toolbar"><div class="editor-file"><span class="file-dot" aria-hidden="true"></span><span class="mono">main.go</span></div><div class="controls"><button id="expand-editor" class="quiet-button" type="button" disabled>展开编辑器</button><button id="load-starter" class="quiet-button" type="button" disabled>加载初始代码</button><button id="load-solution" class="quiet-button" type="button" disabled>加载参考代码</button><button id="run-edited" class="secondary-button" type="submit" form="run-form" disabled>编译并测试</button></div></div>
                <label for="source" class="sr-only">main.go 源码</label><textarea id="source" name="source" class="resize-none" rows="14" spellcheck="false" maxlength="65536" autocapitalize="off" autocorrect="off" aria-describedby="source-help"></textarea><p id="source-help" class="field-help">只允许一个 Go 文件和固定依赖集合。源码会在 Guest 内编译。</p><p id="editor-error" class="error-text" role="status" aria-live="polite"></p>
              </div>
            </details>
            <div class="output-grid">
              <section class="output-panel" aria-labelledby="checks-title"><div class="output-heading"><h3 id="checks-title">Test evidence</h3><span class="mono muted">five registered checks</span></div><ul id="checks" class="check-list" aria-label="验收检查"></ul></section>
              <section class="output-panel" aria-labelledby="output-title"><div class="output-heading"><h3 id="output-title">Run output</h3><span class="mono muted">merged stdout / stderr</span></div><pre id="output" tabindex="0" aria-label="实验输出"></pre></section>
            </div>
            <details class="result-details"><summary>查看结构化执行结果</summary><pre id="result" tabindex="0" aria-label="结构化执行结果"></pre></details>
          </section>
        </section>

        <section id="admin-view" class="view" hidden aria-labelledby="admin-title">
          <header class="page-heading"><div><p class="eyebrow">Administrator space</p><h1 id="admin-title" tabindex="-1">维护 ForgeLab 的内容与发布</h1><p>管理实验目录、静态发布检查、访问角色和许可证记录。</p></div><button type="button" class="quiet-button" data-view="personal" disabled>返回 Personal</button></header>
          <section class="admin-banner"><div><p class="eyebrow">Role-gated route</p><h2>Administrator console</h2><p>此页面只管理静态内容和本地入口配置，不执行远程 Guest 任务。</p></div><span class="role-pill">Administrator</span></section>
          <div class="admin-grid">
            <section class="surface admin-card"><div class="admin-card-heading"><div><p class="eyebrow">Catalog</p><h2>实验目录</h2></div><span class="ok-mark" aria-label="正常">✓</span></div><p>实验标识、版本和固定资源保持一致。</p><div class="admin-facts"><span>experiments <strong>1 active</strong></span><span>registry <strong>v1</strong></span><span>integrity <strong class="good">ok</strong></span></div><button type="button" class="quiet-button" disabled>查看目录</button></section>
            <section class="surface admin-card"><div class="admin-card-heading"><div><p class="eyebrow">Release</p><h2>静态发布检查</h2></div><span class="ok-mark" aria-label="正常">✓</span></div><p>检查正向资源、摘要、响应头和大小限制。</p><div class="admin-facts"><span>release <strong>${RELEASE}</strong></span><span>site build <strong class="good">verified</strong></span><span>assets <strong class="good">ok</strong></span></div><button type="button" class="quiet-button" disabled>查看检查记录</button></section>
            <section class="surface admin-card"><div class="admin-card-heading"><div><p class="eyebrow">Access</p><h2>访问角色</h2></div><span class="info-mark" aria-label="信息">i</span></div><p>确认个人空间和管理员入口的角色边界。</p><div class="admin-facts"><span>default <strong>learner</strong></span><span>admin route <strong>/admin</strong></span><span>storage <strong>local</strong></span></div><button type="button" class="quiet-button" disabled>查看角色规则</button></section>
            <section class="surface admin-card"><div class="admin-card-heading"><div><p class="eyebrow">Licenses</p><h2>许可证与源码</h2></div><span class="ok-mark" aria-label="正常">✓</span></div><p>维护随静态资源分发的许可证、第三方声明和对应源码索引。</p><div class="admin-facts"><span>Unkernel <strong>GPL review</strong></span><span>notices <strong class="good">included</strong></span><span>source index <strong class="good">ready</strong></span></div><a class="quiet-button link-button" href="/opensource.txt">打开源码索引</a></section>
          </div>
          <section class="surface admin-timeline"><div class="surface-heading"><div><p class="eyebrow">Recent checks</p><h2>最近检查</h2></div><span class="mono muted">local record</span></div><ol><li><span class="timeline-dot good-bg" aria-hidden="true"></span><div><strong>Static asset inventory</strong><span>逐文件摘要与大小检查完成</span></div><time>刚刚</time></li><li><span class="timeline-dot good-bg" aria-hidden="true"></span><div><strong>Browser runtime matrix</strong><span>真实 Chromium 正向与负向结果已记录</span></div><time>今天</time></li><li><span class="timeline-dot info-bg" aria-hidden="true"></span><div><strong>Public source review</strong><span>许可证与对应源码审核待完成</span></div><time>待处理</time></li></ol></section>
        </section>
      </main>
    </div>
    <footer class="site-footer"><span>ForgeLab · Browser-native systems engineering lab</span><span class="mono">Runtime ${RELEASE} · Go ${"go1.27.4"}</span></footer>
  </div>`;

const button=(id:string)=>document.querySelector<HTMLButtonElement>("#"+id)!;
const state=document.querySelector<HTMLElement>("#state")!;
const stateDot=document.querySelector<HTMLElement>(".state-dot")!;
const phaseText=document.querySelector<HTMLElement>("#phase")!;
const timeout=document.querySelector<HTMLInputElement>("#timeout")!;
const checks=document.querySelector<HTMLUListElement>("#checks")!;
const output=document.querySelector<HTMLElement>("#output")!;
const result=document.querySelector<HTMLElement>("#result")!;
const source=document.querySelector<HTMLTextAreaElement>("#source")!;
const editorError=document.querySelector<HTMLElement>("#editor-error")!;
const editorPanel=document.querySelector<HTMLDetailsElement>("#editor-panel")!;
const runForm=document.querySelector<HTMLFormElement>("#run-form")!;
const editorBody=document.querySelector<HTMLElement>(".editor-body")!;
const personalView=document.querySelector<HTMLElement>("#personal-view")!;
const adminView=document.querySelector<HTMLElement>("#admin-view")!;
let controller:AbortController|undefined;
let loading=false;

function setView(view:"personal"|"admin"){
  const personal=view==="personal";
  personalView.hidden=!personal;
  adminView.hidden=personal;
  for(const item of document.querySelectorAll<HTMLButtonElement>("[data-view]")){
    const active=item.dataset.view===view;
    item.classList.toggle("is-active",active);
    if(item.matches(".space-button")){
      if(active)item.setAttribute("aria-current","page");
      else item.removeAttribute("aria-current");
    }
  }
  if(personal)document.querySelector<HTMLElement>("#personal-title")?.focus({preventScroll:true});
}

function clear(){
  checks.replaceChildren();output.textContent="";result.textContent="";state.textContent="idle";state.prepend(stateDot);phaseText.textContent="准备运行";
  stateDot.className="state-dot";
  delete state.dataset.phase;
}

function controls(active:boolean){
  for(const id of ["run","run-edited","load-starter","load-solution"])button(id).disabled=active||loading;
  button("cancel").disabled=!active;button("reset").disabled=active||loading;timeout.disabled=active;source.disabled=active||loading;
}

function updateState(value:string){
  state.textContent=value;
  state.prepend(stateDot);
  stateDot.className=`state-dot state-${value}`;
}

async function loadCode(name:"starter"|"solution"){
  if(controller||loading)return;
  loading=true;controls(false);editorError.textContent="";
  try{
    const response=await fetch(`/go-lab/${name}.go.txt`,{credentials:"same-origin",redirect:"error"});
    if(!response.ok)throw Error("当前构建不包含 Go 编译实验资源");
    const code=await response.text();validateSource(code);source.value=code;timeout.value="120000";editorPanel.open=true;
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
        updateState(event.state);
        if(event.result){
          output.textContent=event.result.output??"";
          for(const check of event.result.checks??[]){
            const li=document.createElement("li");li.className=`check-${check.state}`;li.innerHTML=`<span class="check-mark" aria-hidden="true"></span><span>${check.name}</span><span class="mono">${check.state}</span>`;checks.append(li);
          }
          result.textContent=JSON.stringify(event,null,2);
        }
      },active.signal,undefined,(phase:string)=>{state.dataset.phase=phase;phaseText.textContent=phase;},code);
  }catch(e){updateState("failed");output.textContent=String(e);}
  finally{controller=undefined;controls(false);}
}

for(const item of document.querySelectorAll<HTMLButtonElement>("[data-view]"))item.onclick=()=>setView(item.dataset.view as "personal"|"admin");
for(const item of document.querySelectorAll<HTMLButtonElement>("[data-focus-lab]"))item.onclick=()=>document.querySelector<HTMLElement>("#lab-surface")?.scrollIntoView({behavior:"smooth",block:"start"});
for(const item of document.querySelectorAll<HTMLButtonElement>("[data-focus-editor]"))item.onclick=()=>{editorPanel.open=true;editorPanel.scrollIntoView({behavior:"smooth",block:"center"});};
for(const item of document.querySelectorAll<HTMLButtonElement>("[data-view],[data-focus-lab],[data-focus-editor],#expand-editor"))item.disabled=false;
button("expand-editor").onclick=()=>{const expanded=editorBody.classList.toggle("is-expanded");button("expand-editor").textContent=expanded?"收起编辑器":"展开编辑器";};
runForm.addEventListener("submit",event=>{event.preventDefault();start(document.activeElement===button("run-edited"));});
button("load-starter").onclick=()=>loadCode("starter");button("load-solution").onclick=()=>loadCode("solution");button("cancel").onclick=()=>controller?.abort();button("reset").onclick=clear;
addEventListener("pagehide",()=>controller?.abort());
setView("personal");controls(false);
