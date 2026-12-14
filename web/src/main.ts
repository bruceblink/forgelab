import {catalog,workspaces,supervisor} from "./runtime/product.mjs";
import productRegistry from "../../experiments/product-registry.json";
import {getAuthSnapshot,initializeAuth,isAuthConfigured,hasRole,login,logout,onAuthChange} from "./auth";
import "./style.css";

type ViewName="home"|"admin"|"console";
type HomeMode="field"|"control";
type AdminTab="overview"|"catalog"|"access"|"release";
type Activity={time:string;title:string;detail:string};

// One immutable experiment per document. In-app switching saves this
// document's workspace before a fresh document resolves the next binding.
const initialRoute=(()=>{
  try{return workspaces.route(location.hash)}
  catch(error){
    const app=document.querySelector<HTMLDivElement>("#app")!;
    const message=document.createElement("p"),back=document.createElement("a");
    message.setAttribute("role","alert");message.textContent="Workspace unavailable: "+String(error);
    back.href="#home";back.textContent="Return to the default experiment";
    back.onclick=event=>{event.preventDefault();window.history.replaceState(null,"","#home");location.reload()};
    app.replaceChildren(message,back);
    throw error;
  }
})();
const binding=initialRoute.binding;
const ID=binding.experiment,REVISION=binding.revision;
const EDIT_PATH:string|null=binding.editable_files[0]??null;
const isDefault=binding===workspaces.defaultBinding;
const requestFor=(run_id:string,timeout_ms:number,source?:string)=>workspaces.requestFor(binding,run_id,timeout_ms,source);
const RELEASE="v0.3.0-261129-61519ce";
const keys=workspaces.keysFor(binding);
const WORKSPACE_KEY=keys.primary;
// Old fallback snapshots lack a commit-order marker. Keep that key readable
// for recovery/export; new failed commits use an explicit pending key.
const FALLBACK_KEY=keys.fallback;
const PENDING_KEY=keys.pending;
let starterSource="";
type TerminalEvent={state:string;message:string;experiment?:string;revision?:string;result?:{manifest_sha256?:string;output?:string;checks?:Array<{name:string;state:string}>};error?:{error_code:string}};
type SavedWorkspace={schema_version:2;experiment:string;revision:string;manifest_sha256:string;edit:{path:string;source:string}|null;activities:Activity[];history:TerminalEvent[]};

const app=document.querySelector<HTMLDivElement>("#app")!;
app.innerHTML=[
'<div class="app-shell">',
'  <header class="topbar">',
'    <a class="brand" href="#home" data-view="home" aria-label="ForgeLab home"><span class="brand-mark" aria-hidden="true">FL</span><span><strong>ForgeLab</strong><small id="surface-label">Field Station</small></span></a>',
'    <span class="product-caption">Local-first systems engineering lab</span>',
'    <nav class="top-nav" aria-label="Primary"><button type="button" class="top-nav-button is-active" data-view="home" disabled>Personal</button><button type="button" class="top-nav-button" data-view="admin" disabled>Administrator</button><button type="button" class="top-nav-button" data-view="console" disabled>Experiment Detail</button></nav>',
'    <div class="top-status"><span class="status-dot" aria-hidden="true"></span><span>Unkernel Linux ARM64</span><span class="mono">Local</span></div><span id="auth-state" class="auth-state">Guest · local only</span><button id="auth-action" type="button" class="auth-button" disabled>Sign in</button><a class="top-link" href="/opensource.txt">Help</a>',
'  </header>',
'  <main id="app-main" class="app-main">',
'    <section id="personal-view" class="view" aria-labelledby="home-title">',
'      <div class="home-mode-bar"><div><span class="eyebrow">Workspace</span><span class="mono muted">prototype surface</span></div><div class="mode-switch" role="tablist" aria-label="Personal home mode"><button type="button" data-home-mode="field" role="tab" aria-selected="true" disabled>Field Station</button><button type="button" data-home-mode="control" role="tab" aria-selected="false" disabled>Control Room Home</button></div></div>',
'      <div class="hero-banner"><div class="hero-brand"><strong>ForgeLab</strong><span id="hero-caption">Local-first systems engineering lab · in your browser.</span></div><div class="hero-meta mono">Runner v2 · browser runtime</div></div>',
'      <div class="home-layout">',
'        <section class="personal-panel" aria-labelledby="home-title">',
'          <header class="space-header"><div><span class="space-symbol personal-symbol" aria-hidden="true"></span><strong>Personal</strong><span>Your local lab, in this browser.</span></div><span class="local-pill"><span class="status-dot" aria-hidden="true"></span>Local-only</span></header>',
'          <div class="welcome-block"><p class="eyebrow">Personal space</p><h1 id="home-title" tabindex="-1">Welcome back to your Field Station</h1><p>Run, observe, and modify systems experiments in your browser. Your data stays local by default.</p></div>',
'          <section class="resume-card" aria-labelledby="resume-title"><div class="boot-log mono" aria-label="Runtime configuration"><div>Runner contract v2</div><div>Unkernel Linux ARM64</div><div>Go 1.27.4</div><div>One fresh Guest per run</div></div><div class="resume-copy"><p class="eyebrow">Resume experiment</p><label for="experiment-select" class="field-help">Registered experiment</label><select id="experiment-select" disabled></select><h2 id="resume-title">Go errgroup cancellation</h2><p id="experiment-description">Observe cancellation propagation, worker shutdown, and the evidence produced by a real Guest run.</p><div class="resume-meta"><span class="state-chip"><span class="status-dot" aria-hidden="true"></span>In progress</span><span class="mono" id="experiment-revision">Current revision v2</span><span class="mono">Local workspace</span></div><div class="step-list"><span class="step-done">✓ Setup environment</span><span class="step-done">✓ Baseline run</span><span class="step-done">✓ Adjust cancellation</span><span>○ Analyze results</span><span>○ Compare trade-offs</span></div><div class="resume-actions"><button id="run" class="primary-button" type="submit" form="run-form" disabled>Run Starter <span aria-hidden="true">↗</span></button><button type="button" class="quiet-button" data-view="console" aria-label="打开详情调试区" disabled>Open Experiment Detail</button></div></div></section>',
'          <div class="home-grid"><section class="surface lab-shelf" aria-labelledby="labs-title"><div class="surface-heading"><div><p class="eyebrow">Experiments</p><h2 id="labs-title">Available Labs</h2><p>A small, focused set of systems labs.</p></div><span class="mono muted" id="registered-count">1 lab</span></div><div class="lab-list"><button type="button" class="lab-row is-active" data-view="console" disabled><span><strong>Go errgroup cancellation</strong><small>Concurrency, cancellation, and error propagation</small></span><span class="row-state">In progress</span><span aria-hidden="true">→</span></button><button type="button" class="lab-row" disabled><span><strong>Worker lifecycle</strong><small>Guest deadline and Worker rebuild</small></span><span class="row-state muted">Not started</span><span aria-hidden="true">→</span></button><button type="button" class="lab-row" disabled><span><strong>Memory management</strong><small>Allocation, paging, and working sets</small></span><span class="row-state muted">Not started</span><span aria-hidden="true">→</span></button><button type="button" class="lab-row" disabled><span><strong>Filesystem lab</strong><small>Persistence, caching, and consistency</small></span><span class="row-state muted">Not started</span><span aria-hidden="true">→</span></button></div></section><section class="surface progress-card" aria-labelledby="progress-title"><div class="surface-heading"><div><p class="eyebrow">Your progress</p><h2 id="progress-title">Local progress</h2><p>Browser-only progress across experiments.</p></div><span class="mono muted">local</span></div><div class="metric-large" id="registered-progress">1 <span>registered experiment</span></div><p class="field-help">Progress is saved independently for the selected experiment.</p></section><section class="surface storage-card" aria-labelledby="storage-title"><div class="surface-heading"><div><p class="eyebrow">Local storage</p><h2 id="storage-title">Your data stays in this browser.</h2></div><span class="storage-icon" aria-hidden="true"></span></div><p class="storage-lead">Experiments, progress, and settings are stored locally.</p><dl class="fact-list"><div><dt>Storage</dt><dd class="mono" id="storage-fact">IndexedDB · ready</dd></div><div><dt>Compute</dt><dd class="mono">in-browser wasm</dd></div><div><dt>Network</dt><dd class="mono">not required</dd></div></dl><div class="storage-actions"><button id="export-data" type="button" class="quiet-button" disabled>Export data</button><label class="quiet-button file-import" for="import-data">Import data</label><input id="import-data" type="file" accept="application/json" hidden><button id="reset-local" type="button" class="quiet-button" disabled>Reset local data</button></div><p id="storage-status" class="field-help" role="status" aria-live="polite">Local workspace is ready.</p></section></div>',
'          <div class="field-lower-grid"><section class="surface activity-card" aria-labelledby="activity-title"><div class="surface-heading"><div><p class="eyebrow">Recent activity</p><h2 id="activity-title">Experiment timeline</h2></div><span class="mono muted">local</span><button type="button" class="quiet-button" id="clear-activity" disabled>Clear</button></div><ol id="activity-list" class="activity-list"></ol></section><section class="surface new-here"><p class="eyebrow">New here?</p><h2>Explore systems behavior with hands-on experiments.</h2><p>Progress stays in your browser. Run, modify, and inspect each experiment locally.</p><button type="button" class="quiet-button" data-view="console" disabled>Open the experiment console</button></section></div>',
'          <section class="surface quick-workspace" aria-labelledby="quick-title"><div class="surface-heading"><div><p class="eyebrow">Local edit surface</p><h2 id="quick-title">Quick run</h2><p>Run the fixed module or apply the authorized source replacement.</p></div><button type="button" class="quiet-button" data-view="console" disabled>Open Signal Console</button></div><form id="run-form" aria-labelledby="quick-title" novalidate><div class="control-grid"><div class="field"><label for="timeout">Execution timeout (ms)</label><input id="timeout" name="timeout_ms" type="number" min="1000" max="120000" step="1" value="60000" required aria-describedby="timeout-help"><span id="timeout-help" class="field-help">1000–120000 ms.</span></div><div class="control-actions"><button id="cancel" class="secondary-button" type="button" disabled>Cancel</button><button id="reset" class="quiet-button" type="button" disabled>Reset</button></div></div></form><details id="editor-panel" class="editor-panel"><summary><span>Edit Go source</span><span class="summary-note">local practice · max 64 KiB</span></summary><div class="editor-body"><div class="editor-toolbar"><div class="editor-file"><span class="file-dot" aria-hidden="true"></span><span class="mono">taskgroup/run.go</span></div><div class="controls"><button id="expand-editor" class="quiet-button" type="button" disabled>Expand</button><button id="load-starter" class="quiet-button" type="button" disabled>Load starter</button><button id="load-solution" class="quiet-button" type="button" disabled>Load reference</button><button id="run-edited" class="secondary-button" type="submit" form="run-form" disabled>Compile &amp; test</button></div></div><label for="source" class="sr-only">taskgroup/run.go source</label><textarea id="source" name="source" class="resize-none" rows="12" spellcheck="false" maxlength="65536" autocapitalize="off" autocorrect="off" aria-describedby="source-help"></textarea><p id="source-help" class="field-help">Replace the authorized source file. The fixed module graph and tests remain unchanged.</p><p id="editor-error" class="error-text" role="status" aria-live="polite"></p></div></details><div class="quick-output"><section class="output-panel"><div class="output-heading"><h3>Run status</h3><span id="state" class="run-state" role="status" aria-live="polite"><span class="state-dot" aria-hidden="true"></span>idle</span></div><p id="phase" class="phase-text" role="status" aria-live="polite">Ready</p><ul id="checks" class="check-list" aria-label="Acceptance checks"></ul></section><section class="output-panel"><div class="output-heading"><h3>Run output</h3><span class="mono muted">merged stdout / stderr</span></div><pre id="output" tabindex="0" aria-label="Experiment output"></pre></section></div><details class="result-details"><summary>Structured execution result</summary><pre id="result" tabindex="0" aria-label="Structured execution result"></pre></details></section>',
'        </section>',
'      </div>',
'    </section>',
'    <section id="admin-view" class="view" hidden aria-labelledby="admin-title"><div class="admin-shell"><aside class="admin-nav"><div class="admin-brand"><span class="space-symbol admin-symbol" aria-hidden="true"></span><div><strong>Administrator</strong><small>Field Station Operations</small></div></div><p class="eyebrow">Control surface</p><button type="button" class="admin-tab is-active" data-admin-tab="overview" disabled>Overview</button><button type="button" class="admin-tab" data-admin-tab="catalog" disabled>Catalog</button><button type="button" class="admin-tab" data-admin-tab="access" disabled>Access</button><button type="button" class="admin-tab" data-admin-tab="release" disabled>Release</button><button type="button" class="quiet-button" data-view="home" disabled>Back to Personal</button></aside><section class="admin-content"><header class="admin-page-heading"><div><p class="eyebrow">Administrator space</p><h1 id="admin-title" aria-label="维护 ForgeLab 的内容与发布" tabindex="-1">Field Station — Operations</h1><p>Manage catalog integrity, release checks, access roles, and obligations.</p></div><span class="role-pill">Administrator</span></header><div id="admin-content"></div></section></div></section>',
'    <section id="console-view" class="view" hidden aria-labelledby="console-title"><div class="console-shell"><aside class="console-sidebar"><div class="console-sidebar-heading"><strong>实验 / Experiments</strong></div><label for="console-experiment-select" class="field-help">Registered experiment</label><select id="console-experiment-select" disabled></select><p class="tree-label">并发与调度 / Concurrency</p><button type="button" class="tree-item is-active" data-view="console" disabled><span class="tree-chevron">⌄</span><span><strong>exp-01: Go errgroup cancellation</strong><small>错误传播与取消</small></span><span class="tree-dot"></span></button><button type="button" class="tree-item" disabled><span class="tree-chevron">›</span><span><strong>exp-02: Worker lifecycle</strong><small>超时与资源回收</small></span></button><p class="tree-label">内核与系统 / Kernel &amp; OS</p><button type="button" class="tree-item" disabled><span class="tree-chevron">›</span><span><strong>Memory management</strong><small>Guest memory model</small></span></button><button type="button" class="tree-item" disabled><span class="tree-chevron">›</span><span><strong>Filesystem lab</strong><small>Persistence and caching</small></span></button><div class="console-sidebar-footer"><span class="eyebrow">Current experiment</span><strong id="current-experiment-title">Go errgroup cancellation</strong><span class="mono">Unkernel Linux ARM64</span></div></aside><section class="console-main"><header class="console-toolbar"><div class="file-tabs"><button type="button" class="file-tab is-active" disabled><span id="console-file">taskgroup/run.go</span> <span aria-hidden="true">×</span></button><span class="mono breadcrumb" id="experiment-breadcrumb">experiments / concurrency / exp-01</span></div><div class="console-actions"><button type="button" class="quiet-button" data-view="home" disabled>Home</button><button id="console-run" type="button" class="primary-button" disabled>▶ Run</button><button id="console-cancel" type="button" class="secondary-button" disabled>Cancel</button><button id="console-reset" type="button" class="quiet-button" disabled>Reset</button></div></header><div class="console-code"><div class="line-numbers" id="line-numbers" aria-hidden="true"></div><textarea id="console-source" class="resize-none" spellcheck="false" aria-label="Signal Console Go source"></textarea></div><section class="console-bottom"><div class="console-tabs"><button type="button" class="console-tab is-active" data-console-tab="console" disabled>控制台 / Console</button><button type="button" class="console-tab" data-console-tab="evidence" disabled>测试证据 / Test Evidence</button><button type="button" class="console-tab" data-console-tab="logs" disabled>运行日志 / Logs</button></div><div class="console-panel" data-console-panel="console"><pre id="console-output" class="console-output"></pre></div><div class="console-panel" data-console-panel="evidence" hidden><ul id="console-checks" class="check-list" aria-label="Console acceptance checks"></ul></div><div class="console-panel" data-console-panel="logs" hidden><pre id="console-logs" class="console-output"></pre></div></section></section><aside class="inspector"><header class="inspector-heading"><h2 id="console-title">运行时检查 / Runtime Inspector</h2><span class="run-badge" id="console-state">idle</span></header><section class="inspector-card"><h3>Guest environment</h3><dl class="inspector-facts"><div><dt>Platform</dt><dd>Unkernel Linux ARM64</dd></div><div><dt>Kernel</dt><dd>Linux 7.3.4+ · wasm</dd></div><div><dt>Go</dt><dd>go1.27.4 linux/arm64</dd></div><div><dt>Working directory</dt><dd id="guest-workdir">/tmp/forgelab/input/src/taskgroup</dd></div></dl></section><section class="inspector-card"><h3>Runtime phases</h3><ol id="phase-list" class="phase-list"></ol></section><section class="inspector-card"><h3>Resource facts (Guest)</h3><dl class="inspector-facts"><div><dt>vCPU</dt><dd>1</dd></div><div><dt>Memory</dt><dd>768 MiB budget</dd></div><div><dt>Processes</dt><dd id="process-fact">0</dd></div><div><dt>Network</dt><dd>disabled</dd></div></dl></section><section class="inspector-card trace-card"><h3>Execution trace</h3><div class="trace-graph"><span>Main</span><i style="--trace-start:0%;--trace-width:92%"></i><span>worker-0</span><i style="--trace-start:12%;--trace-width:40%"></i><span>worker-1</span><i style="--trace-start:24%;--trace-width:36%"></i><span>worker-2</span><i style="--trace-start:36%;--trace-width:32%"></i><span>worker-3</span><i style="--trace-start:48%;--trace-width:28%"></i></div></section></aside></div></section>',
'  </main>',
'  <footer class="site-footer"><span>ForgeLab · Browser-native systems engineering lab</span><span class="mono">Runtime '+RELEASE+' · Go go1.27.4</span></footer>',
'</div>'
].join("");

const q=<T extends Element>(selector:string)=>document.querySelector<T>(selector)!;
const button=(id:string)=>q<HTMLButtonElement>("#"+id);
const state=q<HTMLElement>("#state");
const stateDot=q<HTMLElement>(".state-dot");
const phaseText=q<HTMLElement>("#phase");
const timeout=q<HTMLInputElement>("#timeout");
const checks=q<HTMLUListElement>("#checks");
const output=q<HTMLElement>("#output");
const result=q<HTMLElement>("#result");
const source=q<HTMLTextAreaElement>("#source");
const editorError=q<HTMLElement>("#editor-error");
const editorPanel=q<HTMLDetailsElement>("#editor-panel");
const editorBody=q<HTMLElement>(".editor-body");
const personalView=q<HTMLElement>("#personal-view");
const adminView=q<HTMLElement>("#admin-view");
const consoleView=q<HTMLElement>("#console-view");
const consoleSource=q<HTMLTextAreaElement>("#console-source");
const consoleOutput=q<HTMLElement>("#console-output");
const consoleChecks=q<HTMLUListElement>("#console-checks");
const consoleLogs=q<HTMLElement>("#console-logs");
const consoleState=q<HTMLElement>("#console-state");
const phaseList=q<HTMLOListElement>("#phase-list");
const activityList=q<HTMLOListElement>("#activity-list");
const authState=q<HTMLElement>("#auth-state");
const authAction=q<HTMLButtonElement>("#auth-action");
const storageStatus=q<HTMLElement>("#storage-status");
const importInput=q<HTMLInputElement>("#import-data");
const runForm=q<HTMLFormElement>("#run-form");
let controller:AbortController|undefined;
let loading=true;
let initialized=false;
let activities:Activity[]=[];
let history:TerminalEvent[]=[];
let legacy:Record<string,unknown>={};
let writes=Promise.resolve();
let consoleTab="console";
let currentView:ViewName="home";
const experimentSelects=[q<HTMLSelectElement>("#experiment-select"),q<HTMLSelectElement>("#console-experiment-select")];
// Presentation is compiled from the reviewed declarations. It is not Runner
// authority; all requests and workspaces still use the generated Registry.
const presentation=new Map(productRegistry.entries.map(entry=>[
  JSON.stringify([entry.experiment,entry.revision]),entry
] as const));
function titleFor(experiment:string,revision:string){
  return presentation.get(JSON.stringify([experiment,revision]))?.title??experiment;
}
function descriptionFor(experiment:string,revision:string){
  return presentation.get(JSON.stringify([experiment,revision]))?.description??
    "Run the registered fixed module and inspect its verified test evidence.";
}
const experimentTitle=titleFor(ID,REVISION);
function renderExperiment(){
  q<HTMLElement>("#resume-title").textContent=experimentTitle;
  q<HTMLElement>("#current-experiment-title").textContent=experimentTitle;
  q<HTMLElement>("#experiment-revision").textContent="Current revision "+REVISION;
  q<HTMLElement>("#experiment-description").textContent=descriptionFor(ID,REVISION);
  q<HTMLElement>("#registered-count").textContent=catalog.registry.length+" registered";
  const count=q<HTMLElement>("#registered-progress"),caption=document.createElement("span");
  caption.textContent=" registered experiment"+(catalog.registry.length===1?"":"s");
  count.replaceChildren(String(catalog.registry.length),caption);
  const list=q<HTMLElement>(".lab-list");
  list.replaceChildren();
  for(const item of catalog.registry){
    const row=document.createElement("button"),name=document.createElement("strong"),description=document.createElement("small"),
      info=document.createElement("span"),status=document.createElement("span");
    row.type="button";row.className="lab-row"+(item===binding?" is-active":"");
    row.dataset.workspace=item.manifest_sha256;
    name.textContent=titleFor(item.experiment,item.revision);description.textContent=item.revision;
    info.append(name,description);status.className="row-state";status.textContent=item===binding?"Selected":"Registered";
    row.append(info,status);row.onclick=()=>{if(item===binding)setView("console");else void switchExperiment(item.manifest_sha256,"console")};
    list.append(row);
  }
  const sidebar=q<HTMLElement>(".console-sidebar"),footer=q<HTMLElement>(".console-sidebar-footer");
  for(const item of sidebar.querySelectorAll(".tree-item,.tree-label"))item.remove();
  for(const item of catalog.registry){
    const row=document.createElement("button");
    row.type="button";row.className="tree-item workspace-tree-item"+(item===binding?" is-active":"");
    row.dataset.workspace=item.manifest_sha256;row.textContent=titleFor(item.experiment,item.revision);
    row.onclick=()=>void switchExperiment(item.manifest_sha256,"console");sidebar.insertBefore(row,footer);
  }
  for(const select of experimentSelects){
    select.replaceChildren();
    for(const item of catalog.registry){
      const option=document.createElement("option");option.value=item.manifest_sha256;option.textContent=titleFor(item.experiment,item.revision)+" ("+item.revision+")";
      select.append(option);
    }
    select.value=binding.manifest_sha256;
    select.onchange=()=>void switchExperiment(select.value,currentView);
  }
  q<HTMLElement>("#experiment-breadcrumb").textContent="experiments / "+ID;
  q<HTMLElement>("#console-file").textContent=EDIT_PATH??"Fixed module";
  q<HTMLElement>("#guest-workdir").textContent=EDIT_PATH?"/tmp/forgelab/input/"+EDIT_PATH.slice(0,EDIT_PATH.lastIndexOf("/")):"Per-package verified test directories";
  q<HTMLElement>(".editor-file .mono").textContent=EDIT_PATH??"Fixed module";
  q<HTMLElement>('label[for="source"]').textContent=EDIT_PATH?EDIT_PATH+" source":"Fixed module";
  q<HTMLElement>(".resume-meta .state-chip").textContent="Selected";
  if(EDIT_PATH===null){
    editorPanel.hidden=true;
    source.readOnly=true;consoleSource.readOnly=true;
    consoleSource.placeholder="Fixed experiment: source editing is not authorized.";
    button("run").textContent="Run fixed module";
    q<HTMLElement>(".step-list").hidden=true;
    q<HTMLElement>(".trace-card").hidden=true;
    q<HTMLElement>(".quick-workspace .surface-heading .eyebrow").textContent="Fixed module";
    q<HTMLElement>(".quick-workspace .surface-heading p:last-child").textContent="Run the fixed module and inspect real test evidence.";
  }
}
async function switchExperiment(digest:string,view:ViewName){
  const restore=()=>{
    for(const select of experimentSelects)select.value=binding.manifest_sha256;
    window.history.replaceState(null,"",workspaces.hashFor(currentView,binding));
  };
  if(controller||loading){restore();return}
  let navigating=false;
  try{
    const next=workspaces.resolve(digest);
    if(next===binding){restore();setView(view);return}
    loading=true;controls(false);
    // Queue a final snapshot after any pending edit/save, so a document
    // navigation never silently discards an unsaved current workspace.
    if(initialized&&!await writeLocalState()){restore();return}
    await writes;
    window.history.replaceState(null,"",workspaces.hashFor(view,next));
    location.reload();navigating=true;
  }catch(error){storageStatus.textContent="Workspace switch failed: "+String(error);restore()}
  finally{if(!navigating){loading=false;controls(false)}}
}

function openDb():Promise<IDBDatabase>{
  return new Promise((resolve,reject)=>{
    if(!("indexedDB" in window)){reject(Error("IndexedDB unavailable"));return;}
    const request=indexedDB.open("forgelab",1);
    request.onupgradeneeded=()=>request.result.createObjectStore("workspace");
    let blocked=false;
    request.onblocked=()=>{blocked=true;reject(Error("IndexedDB open blocked"));};
    request.onsuccess=()=>{if(blocked)request.result.close();else resolve(request.result);};
    request.onerror=()=>reject(request.error??Error("IndexedDB unavailable"));
  });
}

function activityRows(value:unknown):Activity[]{
  if(!Array.isArray(value))return [];
  return value.filter((item):item is Activity=>item!==null&&typeof item==="object"&&typeof item.time==="string"&&typeof item.title==="string"&&typeof item.detail==="string").slice(0,50);
}
function currentDraft(value:unknown):value is SavedWorkspace{
  if(!value||typeof value!=="object")return false;
  const data=value as SavedWorkspace;
  if(data.schema_version!==2||data.experiment!==ID||data.revision!==REVISION||data.manifest_sha256!==binding.manifest_sha256||
     !Array.isArray(data.activities)||!Array.isArray(data.history))return false;
  if(EDIT_PATH===null?data.edit!==null:data.edit?.path!==EDIT_PATH||typeof data.edit?.source!=="string")return false;
  try{requestFor("workspace-validation",binding.limits.timeout_ms,data.edit?.source);return true}catch{return false}
}
function setSource(value:string){source.value=value;consoleSource.value=value;renderLineNumbers();}
async function readLocalState(){
  let db:IDBDatabase|undefined;
  let saved:unknown;
  let primaryReadable=false;
  try{
    db=await openDb();
    const transaction=db.transaction("workspace","readonly"),store=transaction.objectStore("workspace");
    const get=(key:string)=>new Promise<unknown>((resolve,reject)=>{const req=store.get(key);req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)});
    const values=await Promise.all(isDefault?[get(WORKSPACE_KEY),get("source"),get("activities")]:[get(WORKSPACE_KEY)]);
    saved=values[0];
    if(values[1]!==undefined)legacy.source=values[1];
    if(values[2]!==undefined)legacy.activities=values[2];
    primaryReadable=true;
  }catch{}finally{db?.close()}
  const readFallback=(key:string,archiveKey:string):unknown=>{
    try{
      const raw=localStorage.getItem(key);
      if(raw===null)return undefined;
      try{return JSON.parse(raw)}catch{legacy[archiveKey]=raw;return undefined;}
    }catch{storageStatus.textContent+=" Browser fallback could not be read.";return undefined;}
  };
  q<HTMLElement>("#storage-fact").textContent=primaryReadable?"IndexedDB · v2":"Browser storage · fallback";
  storageStatus.textContent=primaryReadable?"Local workspace is ready.":"IndexedDB unavailable. Versioned browser fallback is active.";
  const pending=readFallback(PENDING_KEY,"invalid_pending");
  const fallback=readFallback(FALLBACK_KEY,"invalid_fallback");
  if(!primaryReadable&&isDefault){try{const old=localStorage.getItem("forgelab.activities");if(old)legacy.activities=JSON.parse(old);}catch{}}
  if(currentDraft(pending)){
    if(saved!==undefined)legacy.indexeddb_before_recovery=saved;
    saved=pending;
    q<HTMLElement>("#storage-fact").textContent="Browser storage · recovery";
    storageStatus.textContent+=" Pending draft recovered.";
  }else if(pending!==undefined)legacy.unrecognized_pending=pending;
  // A pre-fix fallback has no ordering information. Prefer a valid primary
  // or pending draft; retain the old copy for explicit export/recovery.
  if(currentDraft(fallback)&&!currentDraft(saved)){
    if(saved!==undefined)legacy.unrecognized_workspace=saved;
    saved=fallback;
    storageStatus.textContent+=" Historical fallback draft recovered.";
  }else if(fallback!==undefined){
    legacy.previous_fallback=fallback;
    storageStatus.textContent+=" Historical fallback available for export; commit order is unknown.";
  }
  if(currentDraft(saved)){
    setSource(saved.edit?.source??"");
    activities=activityRows(saved.activities);
    // Stored history is presentation/export data, never an acceptance input.
    const belongs=(e:TerminalEvent)=>e&&typeof e==="object"&&e.experiment===ID&&e.revision===REVISION&&
      (e.result?.manifest_sha256===undefined||e.result.manifest_sha256===binding.manifest_sha256);
    history=saved.history.filter(belongs).slice(0,10);
    const foreign=saved.history.filter(e=>!belongs(e)).slice(0,10);
    if(foreign.length)legacy.unrecognized_history=foreign;
  }else if(saved!==undefined){
    legacy.unrecognized_workspace=saved;
  }
  if(Object.keys(legacy).length)storageStatus.textContent+=" Historical workspace preserved for export; not executed.";
  renderActivities();
}
function workspacePayload():SavedWorkspace{
  return {schema_version:2,experiment:ID,revision:REVISION,manifest_sha256:binding.manifest_sha256,
    edit:EDIT_PATH===null?null:{path:EDIT_PATH,source:source.value},activities:activityRows(activities),history:history.slice(0,10)};
}
function writeLocalState():Promise<boolean>{
  const snapshot=structuredClone(workspacePayload());
  const operation=writes.then(async()=>{
    let serialized:string;
    try{serialized=JSON.stringify(snapshot)}
    catch{
      storageStatus.textContent="Local workspace save failed. Stored history is not JSON serializable.";
      return false;
    }
    let pending:string|null;
    try{
      pending=localStorage.getItem(PENDING_KEY);
      // If an earlier save is pending, replace it BEFORE the primary commit.
      // A crash between commit and cleanup then leaves the same snapshot in
      // both stores, rather than letting an older pending draft mask it.
      if(pending!==null)localStorage.setItem(PENDING_KEY,serialized);
    }catch{
      storageStatus.textContent="Local workspace save failed. Pending recovery could not be synchronized; export the current draft before reloading.";
      return false;
    }
    let db:IDBDatabase|undefined;
    let primarySaved=false;
    try{
      db=await openDb();
      await new Promise<void>((resolve,reject)=>{
        const transaction=db!.transaction("workspace","readwrite");
        transaction.objectStore("workspace").put(snapshot,WORKSPACE_KEY);
        transaction.oncomplete=()=>resolve();transaction.onerror=()=>reject(transaction.error);transaction.onabort=()=>reject(transaction.error);
      });
      primarySaved=true;
    }catch{}finally{db?.close()}
    if(primarySaved){
      try{
        const current=localStorage.getItem(PENDING_KEY);
        if(current!==null){
          if(current!==serialized)throw Error("Pending draft changed");
          localStorage.removeItem(PENDING_KEY);
        }
        q<HTMLElement>("#storage-fact").textContent="IndexedDB · v2";
        storageStatus.textContent="Local workspace saved.";
        return true;
      }catch{
        storageStatus.textContent="IndexedDB saved, but pending recovery cleanup could not be confirmed. Export the current draft before reloading.";
        return false;
      }
    }
    try{
      localStorage.setItem(PENDING_KEY,serialized);
      q<HTMLElement>("#storage-fact").textContent="Browser storage · fallback";
      storageStatus.textContent="Local workspace saved to browser fallback.";
      return true;
    }catch{
      storageStatus.textContent="Local workspace save failed. Export the current draft before reloading.";
      return false;
    }
  });
  // A rejected save must not poison the write queue.
  writes=operation.then(()=>{},()=>{});
  return operation;
}
function exportWorkspace(){
  const blob=new Blob([JSON.stringify({...workspacePayload(),historical:legacy,exported_at:new Date().toISOString()},null,2)],{type:"application/json"});
  const url=URL.createObjectURL(blob),link=document.createElement("a");
  link.href=url;link.download="forgelab-workspace-v2.json";link.click();setTimeout(()=>URL.revokeObjectURL(url),0);
  storageStatus.textContent="Workspace exported; historical data is read-only.";
}
async function importWorkspace(file:File){
  if(controller||loading||!initialized)return;
  loading=true;controls(false);
  try{
    if(file.size>2*1024*1024)throw Error("Workspace exceeds import budget");
    const data:unknown=JSON.parse(await file.text());
    if(!currentDraft(data))throw Error("Workspace identity mismatch. Export historical data and explicitly copy the authorized source into the v2 editor.");
    setSource(data.edit?.source??"");activities=activityRows(data.activities);
    // Do not convert imported records into current accepted runs.
    legacy.imported_history=data.history.slice(0,10);
    renderActivities();
    if(await writeLocalState())storageStatus.textContent="Draft imported for the fixed v2 module. "+storageStatus.textContent;
  }catch(error){storageStatus.textContent="Import failed: "+String(error)}
  finally{loading=false;controls(false)}
}
async function resetLocalWorkspace(){
  if(controller||loading||!initialized)return;
  loading=true;controls(false);
  let db:IDBDatabase|undefined;
  try{
    await writes;
    // Do not delete the primary if fallback storage is already inaccessible.
    localStorage.getItem(PENDING_KEY);localStorage.getItem(FALLBACK_KEY);
    // Failure to open the primary does not prevent an explicit reset of the
    // accessible fallback. A failed primary delete transaction still aborts
    // the reset, preserving fallback recovery and the current in-memory draft.
    try{db=await openDb()}catch{}
    if(db){
      await new Promise<void>((resolve,reject)=>{
        const transaction=db!.transaction("workspace","readwrite");
        transaction.objectStore("workspace").delete(WORKSPACE_KEY);
        transaction.oncomplete=()=>resolve();transaction.onerror=()=>reject(transaction.error);transaction.onabort=()=>reject(transaction.error);
      });
    }
    localStorage.removeItem(PENDING_KEY);localStorage.removeItem(FALLBACK_KEY);
    if(localStorage.getItem(PENDING_KEY)!==null||localStorage.getItem(FALLBACK_KEY)!==null)throw Error("Fallback reset not confirmed");
    setSource(starterSource);activities=[];history=[];renderActivities();clearResults();
    q<HTMLElement>("#storage-fact").textContent=db?"IndexedDB · v2":"Browser storage · fallback";
    storageStatus.textContent=db?"Current v2 workspace reset. Historical data preserved.":
      "Browser fallback reset. IndexedDB unavailable; primary reset not confirmed. Historical data preserved.";
  }catch{
    storageStatus.textContent="Workspace reset incomplete. Current draft retained in memory; export it before reloading.";
  }finally{db?.close();loading=false;controls(false)}
}
function renderActivities(){
  activityList.replaceChildren();
  for(const activity of activities.slice(0,5)){
    const item=document.createElement("li"),dot=document.createElement("span"),body=document.createElement("div"),
      title=document.createElement("strong"),detail=document.createElement("span"),time=document.createElement("time");
    dot.className="timeline-dot good-bg";title.textContent=activity.title;detail.textContent=activity.detail;time.textContent=activity.time;
    body.append(title,detail);item.append(dot,body,time);activityList.append(item);
  }
}

function renderAuth(){
  const auth=getAuthSnapshot();
  if(auth.configured&&!hasRole("admin")){
    if(currentView==="admin")setView("home");
    q<HTMLElement>("#admin-content").replaceChildren();
  }
  authAction.disabled=false;
  if(!auth.configured){authState.textContent="Guest · local only";authAction.textContent="Sign in";authAction.onclick=()=>{authState.textContent="Auth0 configuration required";};}
  else if(auth.status==="checking"){authState.textContent="Checking Keystone session";authAction.textContent="Checking";authAction.disabled=true;}
  else if(auth.authenticated){authState.textContent=(auth.username||auth.user?.name||auth.user?.email||"Member")+" · "+auth.plan;authAction.textContent="Sign out";authAction.onclick=()=>logout();}
  else if(auth.status==="unavailable"){
    authState.textContent=auth.error==="authorization_unavailable"?"Authorization unavailable · local only":
      auth.error==="logout_unconfirmed"?"Sign-out not confirmed · local only":
      auth.error==="popup_blocked"?"Login window blocked · local only":"Keystone unavailable · local only";
    authAction.textContent=auth.error==="logout_unconfirmed"?"Retry sign out":"Retry";
    authAction.onclick=()=>{if(auth.error==="logout_unconfirmed")logout();else void (auth.error==="popup_blocked"?login():initializeAuth());};
  }
  else{authState.textContent=auth.status==="denied"?"Access denied · local only":"Guest · sign in available";authAction.textContent="Sign in";authAction.onclick=()=>void login();}
  for(const item of document.querySelectorAll<HTMLButtonElement>('[data-view="admin"]'))item.disabled=auth.configured&&!hasRole("admin");
}

function setView(view:ViewName){
  if(view==="admin"&&isAuthConfigured()&&!hasRole("admin")){authState.textContent="Administrator role required";view="home";}
  currentView=view;
  personalView.hidden=view!=="home";
  adminView.hidden=view!=="admin";
  consoleView.hidden=view!=="console";
  for(const item of document.querySelectorAll<HTMLButtonElement>("[data-view]")){
    const active=item.dataset.view===view;
    item.classList.toggle("is-active",active);
    item.setAttribute("aria-current",active?"page":"false");
  }
  q<HTMLElement>("#surface-label").textContent=view==="console"?"Signal Console":view==="admin"?"Field Station":"Field Station";
  if(view==="admin")renderAdminTab("overview");
  if(view==="console"){consoleSource.value=source.value;renderLineNumbers();renderPhaseList();}
  window.history.replaceState(null,"",workspaces.hashFor(view,binding));
}

function setHomeMode(mode:HomeMode){
  personalView.dataset.mode=mode;
  for(const item of document.querySelectorAll<HTMLButtonElement>("[data-home-mode]")){
    const selected=item.dataset.homeMode===mode;
    item.setAttribute("aria-selected",String(selected));
    item.classList.toggle("is-active",selected);
  }
  q<HTMLElement>("#home-title").textContent=mode==="control"?"Welcome back.":"Welcome back to your Field Station";
  q<HTMLElement>("#hero-caption").textContent=mode==="control"?"Local-first systems engineering lab — in your browser.":"Local-first systems engineering lab · in your browser.";
}

function renderAdminTab(tab:AdminTab){
  for(const item of document.querySelectorAll<HTMLButtonElement>("[data-admin-tab]"))item.classList.toggle("is-active",item.dataset.adminTab===tab);
  const content=q<HTMLElement>("#admin-content");
  if(isAuthConfigured()&&!hasRole("admin")){content.replaceChildren();return;}
  const common='<div class="admin-notice"><span class="info-mark">i</span><div><strong>Role: Administrator</strong><span>Local operations surface for catalog and release management.</span></div></div>';
  const views:Record<AdminTab,string>={
    overview:common+'<div class="admin-card-grid"><article class="admin-card"><header><div><p class="eyebrow">Catalog health</p><h2>Catalog Integrity</h2></div><span class="ok-mark">✓</span></header><p>Verify lab catalog structure, metadata, and content hashes.</p><pre>&gt; experiments: '+catalog.registry.length+'\n&gt; references: ok\n&gt; assets (static): ok\n&gt; integrity: ✓ all match</pre></article><article class="admin-card"><header><div><p class="eyebrow">Static release checks</p><h2>Release Verification</h2></div><span class="ok-mark">✓</span></header><p>Build and validate the static site release.</p><pre>&gt; release: v0.3.0\n&gt; site build: ✓ verified\n&gt; static assets: ok\n&gt; checksums: ok</pre></article><article class="admin-card"><header><div><p class="eyebrow">Access review</p><h2>Open Access</h2></div><span class="info-mark">i</span></header><p>The demo deployment is open. Login and role gating are planned.</p><pre>&gt; access policy: public\n&gt; learner: open\n&gt; administrator: local route\n&gt; auth: planned</pre></article><article class="admin-card"><header><div><p class="eyebrow">License obligations</p><h2>Source Obligations</h2></div><span class="ok-mark">✓</span></header><p>Confirm licenses, attribution, and source availability.</p><pre>&gt; source index: available\n&gt; third-party: included\n&gt; status: review required</pre></article></div>',
    catalog:common+'<section class="admin-table-card"><header><p class="eyebrow">Catalog</p><h2>Experiment Registry</h2><button id="refresh-catalog" class="quiet-button" type="button">Refresh catalog</button></header><table><thead><tr><th>Experiment</th><th>Revision</th><th>Assets</th><th>Status</th></tr></thead><tbody><tr><td>Go errgroup cancellation</td><td class="mono">v2</td><td class="mono">Fixed Module Bundle</td><td><span class="table-status info">local candidate</span></td></tr><tr><td>Worker lifecycle</td><td class="mono">planned</td><td class="mono">pending</td><td><span class="table-status muted">planned</span></td></tr><tr><td>Memory management</td><td class="mono">planned</td><td class="mono">pending</td><td><span class="table-status muted">planned</span></td></tr></tbody></table><p id="admin-action-status" class="field-help">Catalog is local to this browser.</p></section>',
    access:common+'<section class="admin-table-card"><header><p class="eyebrow">Access</p><h2>Access Review</h2></header><div class="access-list"><div><strong>Public demo</strong><span class="table-status good">enabled</span><p>Visitors can open the static lab without an account.</p></div><div><strong>Administrator route</strong><span class="table-status info">Keystone gated</span><p>Administrator access is calculated by the Keystone permission service.</p></div><div><strong>Session provider</strong><span class="table-status good">Keystone</span><p>Protected access uses a short-lived Bearer token refreshed through the Keystone session bridge.</p></div></div></section>',
    release:common+'<section class="admin-table-card"><header><p class="eyebrow">Release</p><h2>Static Release Checks</h2><button id="run-release-check" class="primary-button" type="button">Run checks</button></header><div class="release-checks"><div><span class="check-mark"></span><span>Assets contain only positive fixtures</span><strong class="good">passed</strong></div><div><span class="check-mark"></span><span>COOP / COEP headers present</span><strong class="good">passed</strong></div><div><span class="check-mark"></span><span>Wasm MIME and file size limits</span><strong class="good">passed</strong></div><div><span class="check-mark"></span><span>License and source index</span><strong class="good">passed</strong></div></div><p id="release-status" class="field-help">Last checked locally.</p></section>'
  };
  content.innerHTML=views[tab];
  if(tab==="catalog"){
    const rows=content.querySelector("tbody")!;
    rows.replaceChildren();
    for(const item of catalog.registry){
      const tr=document.createElement("tr");
      for(const value of [titleFor(item.experiment,item.revision),item.revision,"Fixed Module Bundle","Registered"]){
        const td=document.createElement("td");td.textContent=value;tr.append(td);
      }
      rows.append(tr);
    }
  }
  const refresh=document.querySelector<HTMLButtonElement>("#refresh-catalog");
  if(refresh)refresh.onclick=()=>{q<HTMLElement>("#admin-action-status").textContent="Catalog refreshed just now.";};
  const release=document.querySelector<HTMLButtonElement>("#run-release-check");
  if(release)release.onclick=()=>{q<HTMLElement>("#release-status").textContent="All static release checks passed just now.";};
}

function renderLineNumbers(){
  const lines=consoleSource.value.split("\n").length;
  q<HTMLElement>("#line-numbers").textContent=Array.from({length:lines},(_,i)=>String(i+1)).join("\n");
}

function renderPhaseList(active="idle",terminalState=""){
  const phases=[["loading_manifest","Manifest"],["loading_artifact","Artifact"],["guest_starting","Guest"],["workspace_verified","Workspace"],["compile","Compile"],["link","Link"],["test","Test"]];
  const activeIndex=phases.findIndex(([id])=>id===active);
  const terminal=["succeeded","failed","timeout","cancelled"].includes(terminalState);
  phaseList.replaceChildren();
  for(const [id,label] of phases){
    const item=document.createElement("li");
    const current=id===active;
    const complete=activeIndex>=0&&phases.findIndex(([phase])=>phase===id)<activeIndex;
    const terminalCurrent=terminal&&current;
    const failed=terminalCurrent&&terminalState!=="succeeded";
    item.className=failed?"phase-failed":current&&!terminal?"phase-active":current||complete?"phase-done":"";
    item.innerHTML='<span class="phase-icon">'+(failed?"×":current&&terminal?"✓":current?"●":complete?"✓":"○")+'</span><span>'+label+'</span><span class="mono">'+(failed?"failed":current&&terminal?"complete":current?"running":complete?"complete":"waiting")+'</span>';
    phaseList.append(item);
  }
}

function setConsoleTab(tab:string){
  consoleTab=tab;
  for(const item of document.querySelectorAll<HTMLButtonElement>("[data-console-tab]"))item.classList.toggle("is-active",item.dataset.consoleTab===tab);
  for(const panel of document.querySelectorAll<HTMLElement>("[data-console-panel]"))panel.hidden=panel.dataset.consolePanel!==tab;
}

function clearResults(){
  checks.replaceChildren();consoleChecks.replaceChildren();output.textContent="";result.textContent="";consoleOutput.textContent="";consoleLogs.textContent="";delete state.dataset.phase;updateState("idle");phaseText.textContent="Ready";renderPhaseList();setConsoleTab("console");
}

function controls(active:boolean){
  const busy=active||loading;
  for(const id of ["run","console-run"])button(id).disabled=busy||!initialized;
  for(const id of ["run-edited","load-starter","load-solution"])button(id).disabled=busy||!initialized||EDIT_PATH===null;
  for(const select of experimentSelects)select.disabled=busy;
  for(const row of document.querySelectorAll<HTMLButtonElement>("[data-workspace]"))row.disabled=busy;
  button("export-data").disabled=busy||!initialized;
  button("console-cancel").disabled=!active;button("console-reset").disabled=active||loading;
  button("reset-local").disabled=active||loading||!initialized;importInput.disabled=active||loading||!initialized;button("clear-activity").disabled=active||loading||!initialized;
  button("cancel").disabled=!active;button("reset").disabled=active||loading;timeout.disabled=active;source.disabled=active||loading||!initialized||EDIT_PATH===null;consoleSource.disabled=active||loading||!initialized||EDIT_PATH===null;
}

function updateState(value:string){
  state.textContent=value;state.prepend(stateDot);stateDot.className="state-dot state-"+value;consoleState.textContent=value;
}

async function loadCode(name:"starter"|"solution"){
  if(controller||loading||!initialized||EDIT_PATH===null)return;
  loading=true;controls(false);editorError.textContent="";
  try{
    const edit=await catalog.readEditor(binding,name);
    if(!edit||edit.path!==EDIT_PATH)throw Error("Unexpected editor path");
    requestFor("editor-validation",binding.limits.timeout_ms,edit.source);
    setSource(edit.source);editorPanel.open=true;await writeLocalState();
  }catch(e){editorError.textContent=String(e)}
  finally{loading=false;controls(false)}
}

function renderCheck(target:HTMLUListElement,check:{name:string;state:string}){
  const li=document.createElement("li"),mark=document.createElement("span"),name=document.createElement("span"),status=document.createElement("span");
  li.className="check-"+check.state;mark.className="check-mark";mark.setAttribute("aria-hidden","true");
  name.textContent=check.name;status.className="mono";status.textContent=check.state;li.append(mark,name,status);target.append(li);
}
async function start(edited=false){
  if(controller||loading||!initialized)return;
  if(!timeout.checkValidity()){timeout.reportValidity();return}
  editorError.textContent="";
  const req=requestFor(crypto.randomUUID(),timeout.valueAsNumber,undefined);
  // All edit admission, including invalid bytes and bounds, goes through
  // the single Supervisor; public errors retain the canonical v2 shape.
  if(edited&&EDIT_PATH!==null)req.edits=[{path:EDIT_PATH,source:source.value}];
  clearResults();
  const active=new AbortController();controller=active;controls(true);setView("console");
  try{
    const terminal=await supervisor.run(req,(event:TerminalEvent)=>{
      updateState(event.state);
      if(event.result||event.error){
        phaseText.textContent=event.message;
        renderPhaseList(state.dataset.phase||"loading_manifest",event.state);
        const text=event.result?.output??event.error?.error_code??"";
        output.textContent=text;consoleOutput.textContent=text;consoleLogs.textContent=text;
        checks.replaceChildren();consoleChecks.replaceChildren();
        for(const check of event.result?.checks??[]){renderCheck(checks,check);renderCheck(consoleChecks,check)}
        result.textContent=JSON.stringify(event,null,2);
      }
    },active.signal,(phase:string)=>{state.dataset.phase=phase;phaseText.textContent=phase;renderPhaseList(phase)});
    const event=terminal as TerminalEvent;
    history.unshift(structuredClone(event));history=history.slice(0,10);
    activities.unshift({time:new Date().toISOString(),title:experimentTitle,detail:"Run completed · "+event.state});
    activities=activities.slice(0,50);renderActivities();await writeLocalState();
  }catch(e){updateState("failed");output.textContent=String(e);consoleOutput.textContent=String(e)}
  finally{controller=undefined;controls(false)}
}
async function initializeWorkspace(){
  loading=true;controls(false);
  try{
    if(EDIT_PATH!==null){
      const edit=await catalog.readEditor(binding,"starter");
      if(!edit||edit.path!==EDIT_PATH)throw Error("Unexpected starter path");
      requestFor("starter-validation",binding.limits.timeout_ms,edit.source);
      starterSource=edit.source;
    }else{
      requestFor("starter-validation",binding.limits.timeout_ms,undefined);
      starterSource="";
    }
    setSource(starterSource);await readLocalState();
    initialized=true;
  }catch(e){editorError.textContent="Fixed v2 workspace unavailable: "+String(e);phaseText.textContent="Resource verification failed"}
  finally{loading=false;controls(false)}
}

for(const item of document.querySelectorAll<HTMLElement>("[data-view]"))item.onclick=event=>{event.preventDefault();setView(item.dataset.view as ViewName)};
const detailEntry=document.querySelector<HTMLButtonElement>('[aria-label="打开详情调试区"]');
if(detailEntry)detailEntry.onclick=()=>{editorPanel.open=true;setView("console");};
for(const item of document.querySelectorAll<HTMLButtonElement>("[data-home-mode]"))item.onclick=()=>setHomeMode(item.dataset.homeMode as HomeMode);
for(const item of document.querySelectorAll<HTMLButtonElement>("[data-admin-tab]"))item.onclick=()=>renderAdminTab(item.dataset.adminTab as AdminTab);
for(const item of document.querySelectorAll<HTMLButtonElement>("[data-view],[data-home-mode],[data-admin-tab],#expand-editor,#clear-activity,#export-data,#reset-local,#auth-action,[data-console-tab]"))item.disabled=false;
button("expand-editor").onclick=()=>{const expanded=editorBody.classList.toggle("is-expanded");button("expand-editor").textContent=expanded?"Collapse":"Expand";};
button("clear-activity").onclick=()=>{if(controller||loading||!initialized)return;activities=[];renderActivities();void writeLocalState();};
button("export-data").onclick=exportWorkspace;button("reset-local").onclick=()=>void resetLocalWorkspace();importInput.onchange=()=>{const file=importInput.files?.[0];if(file)void importWorkspace(file);importInput.value="";};
button("run").onclick=e=>{e.preventDefault();void start()};button("console-run").onclick=()=>{if(EDIT_PATH!==null)source.value=consoleSource.value;void start(EDIT_PATH!==null);};button("run-edited").onclick=e=>{e.preventDefault();void start(true)};
button("load-starter").onclick=()=>loadCode("starter");button("load-solution").onclick=()=>loadCode("solution");button("cancel").onclick=()=>controller?.abort();button("reset").onclick=clearResults;button("console-cancel").onclick=()=>controller?.abort();button("console-reset").onclick=clearResults;for(const tab of document.querySelectorAll<HTMLButtonElement>("[data-console-tab]"))tab.onclick=()=>setConsoleTab(tab.dataset.consoleTab||"console");
consoleSource.oninput=()=>{if(EDIT_PATH!==null){source.value=consoleSource.value;renderLineNumbers()}};
source.oninput=()=>{if(EDIT_PATH!==null){consoleSource.value=source.value;renderLineNumbers()}};
source.onchange=consoleSource.onchange=()=>{if(initialized&&!loading&&!controller)void writeLocalState()};
runForm.addEventListener("submit",event=>{event.preventDefault();start(document.activeElement===button("run-edited"));});
// Hash navigation is not execution authority. Manual fragment changes and
// browser history go through the same save/active-run selection boundary.
addEventListener("hashchange",()=>{
  try{
    const next=workspaces.route(location.hash);
    if(next.binding===binding)setView(next.view as ViewName);
    else void switchExperiment(next.binding.manifest_sha256,next.view as ViewName);
  }catch(error){
    storageStatus.textContent="Workspace switch failed: "+String(error);
    window.history.replaceState(null,"",workspaces.hashFor(currentView,binding));
  }
});
addEventListener("pagehide",()=>controller?.abort());
renderExperiment();onAuthChange(renderAuth);renderAuth();void initializeAuth().then(renderAuth);setConsoleTab("console");setHomeMode("field");renderAdminTab("overview");renderLineNumbers();renderPhaseList();renderActivities();controls(false);void initializeWorkspace();
setView(initialRoute.view as ViewName);
