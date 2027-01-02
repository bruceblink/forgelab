import {mountProject} from "./example-tree.ts";
import {saveTerminal, TerminalTooLarge, TerminalStorageFull, terminalCountLimit} from "./storage.ts";
import {draftStorage} from "./drafts.ts";
import {catalog, workspaces, supervisor} from "../../web/src/runtime/product.mjs";
import {validateEventShape} from "../../runner/contract/validation.mjs";
import {createRunAdapter, type RunSnapshot} from "./run-adapter.ts";
import {createWorkspaceStore} from "./workspace-model.ts";
import type {Experiment} from "./model.ts";
import "./workspace.css";

const phaseLabels: Record<string, string> = {
  loading_manifest:"Loading manifest", loading_artifact:"Loading artifact", guest_starting:"Starting Guest",
  workspace_verified:"Workspace verified", compile:"Compiling", link:"Linking", test:"Testing"
};
type ResultFacts = {
  reason?:string; error_code?:string; failure_phase?:string; duration_ms?:number;
  exit_code?:number|null; toolchain_verified?:boolean; output?:string; output_truncated?:boolean;
  checks?:Array<{name:string; state:string}>;
  cleanup?:{guest_stop:string; worker_terminate:string};
  resource_measurements?:{output_bytes:number; peak_guest_memory_bytes:number|null};
};

function node<K extends keyof HTMLElementTagNameMap>(tag:K, text:string, className?:string):HTMLElementTagNameMap[K] {
  const item = document.createElement(tag);
  item.textContent = text;
  if (className) item.className = className;
  return item;
}

const runPort = {
  resolve:workspaces.resolve,
  requestFor(binding:Parameters<typeof workspaces.requestFor>[0], id:string, timeout:number, source?:string) {
    const request = workspaces.requestFor(binding, id, timeout, source);
    if (request.contract_version !== 2) throw Error("Unsupported Runner contract");
    return {...request, contract_version:2 as const};
  }
};
/** A single controller owns the live adapter and tab-local workspace state. */
class WorkspaceView {
  private root:HTMLElement|undefined;
  private digest:string|undefined;
  private mountId = 0;
  private running = false;
  private saving = false;
  private versions = new Map<string, number>();
  private draftMessages = new Map<string, string>();
  private loading = false;
  private timeouts = new Map<string, number>();
  private store = createWorkspaceStore(workspaces.resolve, async (binding, name) => {
    const editor = await catalog.readEditor(binding, name, undefined);
    if (!editor) throw Error("Editor unavailable");
    return editor;
  });
  private adapter = createRunAdapter({workspaces:runPort, supervisor, validateEventShape, onChange: s => this.paint(s)});
  constructor(private navigate:(digest:string)=>void) {}
  get busy():boolean { return this.isBusy(); }
  private isBusy():boolean { return this.saving || this.running || this.adapter.busy; }
  private get<T extends Element>(selector:string):T|undefined {
    return this.root?.querySelector<T>(selector) ?? undefined;
  }

  private controls():void {
    const editable = this.digest ? workspaces.resolve(this.digest).editable_files.length > 0 : false;
    const ready = Boolean(this.digest && (!editable || this.store.get(this.digest).source !== undefined));
    const saveRun = this.get<HTMLButtonElement>("#save-run");
    const terminal = this.digest ? this.store.get(this.digest).terminal : undefined;
    if (saveRun) saveRun.disabled = this.isBusy() || !terminal?.event || Boolean(terminal.issue);
    for (const selector of ["#save-draft", "#run", "#stop", "#source", "#solution", "#starter", "#reset", "#timeout", "#workspace-select"]) {
      const item = this.get<HTMLButtonElement|HTMLInputElement|HTMLTextAreaElement|HTMLSelectElement>(selector);
      if (!item) continue;
      if (selector === "#stop") item.disabled = !this.running || Boolean(this.adapter.snapshot?.cancelRequested);
      else if (selector === "#run") item.disabled = this.isBusy() || this.loading || !ready;
      else if (selector === "#workspace-select" || selector === "#timeout") item.disabled = this.isBusy();
      else if (selector === "#starter" || selector === "#solution") item.disabled = this.isBusy() || this.loading;
      else item.disabled = this.isBusy() || this.loading || !ready;
    }
    const source = this.get<HTMLTextAreaElement>("#source");
    if (source) source.disabled = this.isBusy() || this.loading || !ready;
  }

  private message(text:string, error = false):void {
    const status = this.get<HTMLElement>("#workspace-message");
    if (status) {
      status.textContent = text;
      status.className = error ? "workspace-error" : "muted";
    }
  }

  private paint(snapshot?:RunSnapshot):void {
    if (!this.root || !this.digest || (snapshot && snapshot.digest !== this.digest)) return;
    const state = this.get<HTMLElement>("#state");
    const phase = this.get<HTMLElement>("#phase");
    const result = this.get<HTMLElement>("#result");
    const output = this.get<HTMLElement>("#output");
    const checks = this.get<HTMLElement>("#checks");
    const summary = this.get<HTMLElement>("#run-summary");
    const diagnostics = this.get<HTMLElement>("#diagnostics");
    if (!state || !phase || !result || !output || !checks || !summary || !diagnostics) return;
    const status = snapshot?.state ?? "idle";
    state.dataset.state = status;
    state.textContent = snapshot?.cancelRequested && status === "running" ? "Stopping" : status;
    const label = snapshot?.phase ? phaseLabels[snapshot.phase] : undefined;
    phase.textContent = label ? `Last reported phase: ${label}` : status === "idle" ? "Ready to run" : "No phase reported";
    const event = snapshot?.event;
    const facts = event?.result as ResultFacts|undefined;
    result.textContent = event ? JSON.stringify(event, null, 2) : "";
    output.textContent = facts?.output || (event ? "No process output was captured." : "Output will appear after a run.");
    checks.replaceChildren();
    if (facts?.checks?.length) {
      for (const check of facts.checks) {
        const row = node("li", "", "workspace-check");
        row.dataset.state = check.state;
        row.append(node("span", check.name, "data"), node("strong", check.state));
        checks.append(row);
      }
    } else checks.append(node("li", "No check evidence reported.", "muted"));
    summary.textContent = facts
      ? `Reason: ${facts.reason ?? "unknown"} · Duration: ${facts.duration_ms ?? "unknown"} ms · Exit: ${facts.exit_code ?? "unknown"}`
      : event?.error ? `Request rejected: ${event.error.error_code}` : snapshot?.issue ? `Run unavailable: ${snapshot.issue}` : "No terminal result yet.";
    diagnostics.replaceChildren();
    if (facts) {
      const values = [
        ["Error code", facts.error_code ?? "None"], ["Failure phase", facts.failure_phase ?? "None"],
        ["Toolchain verified", facts.toolchain_verified ? "Yes" : "No"],
        ["Guest stop", facts.cleanup?.guest_stop ?? "Unknown"],
        ["Worker termination", facts.cleanup?.worker_terminate ?? "Unknown"],
        ["Output truncated", facts.output_truncated ? "Yes" : "No"],
        ["Output bytes", String(facts.resource_measurements?.output_bytes ?? "Unknown")],
        ["Peak Guest memory", facts.resource_measurements?.peak_guest_memory_bytes == null ? "Not measured" : `${facts.resource_measurements.peak_guest_memory_bytes} bytes`]
      ];
      for (const [key, value] of values) diagnostics.append(node("dt", key), node("dd", value));
    } else diagnostics.append(node("dt", "Diagnostics"), node("dd", "No terminal diagnostics reported."));
    this.controls();
    this.paintContext();
  }

  private paintContext():void {
    const context = this.get<HTMLElement>("#evidence-context");
    if (!context || !this.digest) return;
    const session = this.store.get(this.digest);
    context.textContent = this.adapter.busy ? "Run in progress. Evidence will appear when it finishes."
      : !session.terminal ? "" : session.testedVersion !== session.version
      ? "The last run used an earlier draft. Run again to verify the current source."
      : "Evidence belongs to the last run of this workspace.";
  }

  private confirmReplace(title:string, description:string):Promise<boolean> {
    const dialog = this.get<HTMLDialogElement>("#workspace-confirm");
    if (!dialog || dialog.open) return Promise.resolve(false);
    dialog.querySelector("h2")!.textContent = title;
    dialog.querySelector("p")!.textContent = description;
    dialog.returnValue = "";
    return new Promise(resolve => {
      dialog.addEventListener("close", () => {
        resolve(dialog.returnValue === "confirm");
      }, {once:true});
      dialog.showModal();
    });
  }

  private draftStatus(target:string, text:string):void {
    this.draftMessages.set(target, text);
    const status = this.get<HTMLElement>("#draft-status");
    if (status && this.digest === target) status.textContent = text;
  }

  private async restore(target:string):Promise<void> {
    const id = this.mountId;
    this.loading = true;
    this.controls();
    this.draftStatus(target, "Checking for a saved draft…");
    let failed = false;
    try {
      const draft = await draftStorage(workspaces, target).read();
      if (id !== this.mountId) return;
      if (draft && this.store.restore(target, draft.source)) {
        this.versions.set(target, draft.version);
        this.get<HTMLTextAreaElement>("#source")!.value = draft.source;
        this.draftStatus(target, "Restored from this browser.");
        return;
      }
    } catch {
      failed = true;
    } finally {
      if (id === this.mountId) { this.loading = false; this.controls(); }
    }
    if (id !== this.mountId) return;
    this.draftStatus(target, "No draft saved.");
    await this.load("starter");
    if (failed && id === this.mountId)
      this.draftStatus(target, "Could not read saved draft. Copy edits before reloading to retry.");
  }

  private async save(target:string):Promise<void> {
    const source = this.store.get(target).source;
    if (this.isBusy() || this.loading || this.digest !== target || source === undefined) return;
    this.saving = true;
    this.controls();
    this.draftStatus(target, "Saving…");
    try {
      const version = await draftStorage(workspaces, target).save(source, this.versions.get(target) ?? 0);
      this.versions.set(target, version);
      this.draftStatus(target, this.store.get(target).source === source ? "Saved in this browser." : "Unsaved changes.");
    } catch (error) {
      this.draftStatus(target, error instanceof Error && error.message === "Draft version conflict"
        ? "Saved draft changed. Copy your edits before reloading."
        : "Not saved. Retry with Save draft. Check the source and browser storage.");
    } finally {
      this.saving = false;
      this.controls();
    }
  }

  private async load(name:"starter"|"solution", confirm = false):Promise<void> {
    if (!this.digest || this.isBusy() || this.loading) return;
    const id = this.mountId, target = this.digest;
    if (confirm && !await this.confirmReplace("Replace current source?", `Load the registered ${name} source? Your current draft will be replaced.`)) return;
    if (id !== this.mountId || this.isBusy()) return;
    this.loading = true;
    this.message(`Loading ${name} source…`);
    this.controls();
    try {
      const applied = await this.store.load(target, name);
      if (id !== this.mountId) return;
      const source = this.get<HTMLTextAreaElement>("#source");
      if (source) { source.value = this.store.get(target).source ?? ""; source.removeAttribute("aria-invalid"); }
      this.paintContext();
      if (applied) this.draftStatus(target, "Not saved. Save draft to keep this source after reload.");
      this.message(applied ? `${name === "starter" ? "Starter" : "Reference"} source loaded · tab-local draft` : "A newer draft was kept.");
    } catch {
      if (id === this.mountId) this.message("Source could not be verified or loaded. Try loading the starter again.", true);
    } finally {
      if (id === this.mountId) { this.loading = false; this.controls(); }
    }
  }

  private async saveRun():Promise<void> {
    if (this.isBusy() || !this.digest) return;
    const terminal = this.store.get(this.digest).terminal;
    const status = this.get<HTMLElement>("#run-storage");
    if (!status || !terminal?.event || terminal.issue) return;
    this.saving = true;
    this.controls();
    status.textContent = "Saving run…";
    try {
      const outcome = await saveTerminal(workspaces, terminal);
      status.textContent = outcome === "saved" ? "Saved in this browser." : "Already saved in this browser.";
    } catch (error) {
      if (error instanceof TerminalStorageFull) {
        status.textContent = `Run not saved. This browser has reached the ${terminalCountLimit}-run limit. No history was deleted. The result is still visible.`;
        return;
      }
      status.textContent = error instanceof TerminalTooLarge
        ? "Run not saved. Evidence exceeds the 1 MiB limit. The result is still visible."
        : "Run not saved. The result is still visible. Check browser storage and retry.";
    } finally {
      this.saving = false;
      this.controls();
    }
  }

  private async run():Promise<void> {
    if (!this.digest || this.isBusy() || this.loading) return;
    const target = this.digest;
    const timeout = this.get<HTMLInputElement>("#timeout")!;
    if (!timeout.reportValidity()) return;
    const source = this.store.get(target).source;
    if (source !== undefined && (!source.trim() || new TextEncoder().encode(source).byteLength > 65536)) {
      const editor = this.get<HTMLTextAreaElement>("#source");
      this.get<HTMLButtonElement>("#view-code")?.click();
      editor?.setAttribute("aria-invalid", "true");
      this.message("Source must contain code and fit within 65,536 UTF-8 bytes.", true);
      editor?.focus();
      return;
    }
    this.get<HTMLElement>("#run-storage")!.textContent = "";
    this.running = true;
    this.controls();
    this.message("Run requested. Stop waits for the Runner's terminal result.");
    try {
      // The existing adapter and Supervisor own cancellation, deadlines and the terminal latch.
      const terminal = await this.adapter.start({digest:target, runId:crypto.randomUUID(), timeoutMs:timeout.valueAsNumber, source});
      this.store.record(target, terminal);
      this.paint(terminal);
      this.message(terminal.state === "unavailable" ? "Run evidence is unavailable. You can retry." : "Run finished. Inspect the reported evidence below.", terminal.state === "unavailable");
    } catch {
      this.message("The request could not be started. Check the timeout and source size, then retry.", true);
    } finally {
      this.running = false;
      this.controls();
      this.paintContext();
    }
  }

  mount(row:Experiment):HTMLElement {
    this.unmount();
    this.digest = row.digest;
    const binding = workspaces.resolve(row.digest);
    const editable = binding.editable_files.length > 0;
    this.root = document.createElement("section");
    this.root.className = "workspace";
    // This template contains static UI only. All registry, source and result values use textContent.
    this.root.innerHTML = `
      <a class="workspace-back" href="#catalog">← Experiments</a>
      <h1 tabindex="-1"></h1><p class="workspace-meta muted"></p><p class="workspace-description"></p>
      <div class="workspace-surface">
        <div class="workspace-toolbar">
          <div class="workspace-actions"><button id="run" class="btn primary" type="button" title="Compile and run (⌘/Ctrl + Enter)" aria-keyshortcuts="Control+Enter Meta+Enter">Run</button>
            <button id="stop" class="btn" type="button">Stop</button>
            <button class="btn" id="view-code" type="button">Code</button>
            <button class="btn" id="view-output" type="button">Console</button></div>
          <label class="workspace-field">Experiment <select id="workspace-select"></select></label>
          <label class="workspace-field">Timeout (ms) <input id="timeout" type="number" min="1000" step="1" required></label>
        </div>
        <div class="workspace-body">
          <details id="project-files"><summary>Project files</summary><nav id="example-file" aria-label="Project files"></nav></details>
          <section class="workspace-editor" tabindex="-1" aria-label="Source workspace"></section>
          <section class="example-reader" hidden aria-label="Example source">
            <div class="workspace-editor-heading"><h2 class="data"></h2><span class="workspace-tag">Read only</span></div>
            <pre tabindex="0" aria-label="Read-only source"><code id="example-code"></code></pre>
          </section>
        <section class="workspace-evidence" aria-label="Run evidence"><div class="workspace-status">
          <h2 tabindex="-1" id="console-title">Console</h2><span id="state" data-state="idle" role="status" aria-live="polite">idle</span>
          <p id="phase" role="status" aria-live="polite">Ready to run</p><p id="run-summary" class="muted"></p>
          <p id="evidence-context" class="muted"></p></div>
          <p id="workspace-message" role="status" aria-live="polite" class="muted"></p>
          <h3>Process output</h3><pre id="output" tabindex="0" aria-label="Process output"></pre>
          <p id="save-run-help" class="muted">Includes process output. Check for private data before saving locally.</p>
          <button class="btn" id="save-run" type="button" aria-describedby="save-run-help" disabled>Save run evidence</button>
          <p id="run-storage" role="status"></p>
          <h3>Acceptance checks</h3><ul id="checks" aria-label="Acceptance checks"></ul>
          <details><summary>Diagnostics</summary><dl id="diagnostics"></dl></details>
          <details><summary>Raw terminal event</summary><pre id="result" tabindex="0" aria-label="Raw terminal event"></pre></details>
        </section>
        </div>
        <aside class="workspace-guide"><p class="eyebrow">Experiment guide</p><h2>Source &amp; scope</h2>
            <p class="guide-description"></p><details><summary>Registered identity</summary><dl class="identity-facts"></dl></details>
            <details><summary>Run constraints</summary><p class="guide-limits"></p></details></aside>
      </div>
      <dialog id="workspace-confirm" aria-labelledby="confirm-title" aria-describedby="confirm-description">
        <form method="dialog"><h2 id="confirm-title"></h2><p id="confirm-description"></p>
          <div class="workspace-actions"><button class="btn" value="cancel" autofocus>Cancel</button>
          <button class="btn primary" value="confirm">Replace source</button></div></form>
      </dialog>`;
    const title = this.root.querySelector("h1")!;
    title.textContent = row.title;
    this.get<HTMLElement>(".workspace-meta")!.textContent = `${row.revision} · ${editable ? "Editable source" : "Fixed module · read-only"} · Local workspace`;
    this.get<HTMLElement>(".workspace-description")!.textContent = row.description;
    this.get<HTMLElement>(".guide-description")!.textContent = row.description;
    this.get<HTMLElement>(".guide-limits")!.textContent = `One Guest · ${binding.limits.cpus} vCPU · ${binding.limits.memory_mib} MiB memory budget · ${binding.limits.timeout_ms} ms maximum`;
    const facts = this.get<HTMLElement>(".identity-facts")!;
    for (const [key, value] of [["Experiment", row.experiment], ["Revision", row.revision], ["Manifest SHA-256", row.digest],
      ["Source repository", row.source.repository], ["Source commit", row.source.commit], ["Source tree", row.source.tree],
      ["Runner input path", binding.editable_files[0] ?? "None"]]) facts.append(node("dt", key), node("dd", value));
    const select = this.get<HTMLSelectElement>("#workspace-select")!;
    for (const item of catalog.registry) {
      const option = node("option", `${item.experiment} · ${item.revision}`);
      option.value = item.manifest_sha256;
      select.append(option);
    }
    select.value = row.digest;
    select.onchange = () => { if (!this.isBusy()) this.navigate(select.value); else select.value = row.digest; };
    const timeout = this.get<HTMLInputElement>("#timeout")!;
    timeout.max = String(binding.limits.timeout_ms);
    timeout.value = String(this.timeouts.get(row.digest) ?? Math.min(60000, binding.limits.timeout_ms));
    timeout.onchange = () => { if (this.digest && timeout.validity.valid) this.timeouts.set(this.digest, timeout.valueAsNumber); };
    this.get<HTMLButtonElement>("#save-run")!.onclick = () => void this.saveRun();
    this.get<HTMLButtonElement>("#run")!.onclick = () => void this.run();
    this.get<HTMLButtonElement>("#stop")!.onclick = () => { if (this.adapter.cancel()) this.message("Stop requested. Waiting for cleanup and terminal evidence."); this.controls(); };
    this.get<HTMLButtonElement>("#view-output")!.onclick = () => {
      this.get<HTMLElement>("#console-title")!.focus();
    };
    this.get<HTMLButtonElement>("#view-code")!.onclick = () => {
      const current = this.get<HTMLElement>(".workspace-editor:not([hidden]), .example-reader:not([hidden]) pre")!;
      const input = current.querySelector<HTMLTextAreaElement>("textarea:enabled");
      (input ?? current).focus();
    };
    this.root.onkeydown = event => {
      if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.isComposing &&
          !event.repeat && !this.root?.querySelector("dialog[open]") &&
          (event.target as Element).closest(".workspace-editor, .example-reader")) {
        event.preventDefault();
        this.get<HTMLButtonElement>("#run")?.click();
      }
    };
    this.mountEditor(row, editable);
    mountProject(this.root, row.digest, binding.editable_files[0]);
    this.paint(this.store.get(row.digest).terminal);
    this.controls();
    return this.root;
  }

  private mountEditor(row:Experiment, editable:boolean):void {
    const editor = this.get<HTMLElement>(".workspace-editor")!;
    if (!editable) {
      this.get<HTMLElement>(".example-reader")!.append(node("p", "This registered experiment does not authorize source edits.", "muted"));
      return;
    }
    editor.innerHTML = `
      <div class="workspace-editor-heading"><div><h2></h2><p class="data muted"></p></div><span class="workspace-tag">Run workspace</span></div>
      <div class="workspace-actions"><button class="btn" id="starter" type="button">Load starter</button>
      <button class="btn" id="solution" type="button">Load reference</button><button class="btn" id="reset" type="button">Reset code</button>
      <button class="btn" id="save-draft" type="button">Save draft</button></div>
      <p class="muted" id="draft-status" role="status"></p>
      <label for="source" class="workspace-source-label">Go source · ⌘ / Ctrl + Enter to run</label>
      <textarea id="source" rows="17" spellcheck="false" autocapitalize="off" autocorrect="off" wrap="off" aria-describedby="source-help workspace-message"></textarea>
      <p id="source-help" class="muted">Run uses this working copy. Project files stay read only. Save explicitly in this browser. Reset changes only this tab until saved.</p>`;
    editor.querySelector("h2")!.textContent = "Task cancellation";
    editor.querySelector(".data")!.textContent = "Editable working copy";
    const source = this.get<HTMLTextAreaElement>("#source")!;
    const saved = this.store.get(row.digest).source;
    source.value = saved ?? "";
    this.draftStatus(row.digest, this.draftMessages.get(row.digest) ?? "");
    this.get<HTMLButtonElement>("#save-draft")!.onclick = () => void this.save(row.digest);
    source.oninput = () => {
      source.removeAttribute("aria-invalid");
      this.store.setSource(row.digest, source.value);
      this.draftStatus(row.digest, "Unsaved changes.");
      this.message("");
      this.paintContext();
    };
    this.get<HTMLButtonElement>("#starter")!.onclick = () => void this.load("starter", this.store.get(row.digest).source !== undefined);
    this.get<HTMLButtonElement>("#solution")!.onclick = () => void this.load("solution", true);
    this.get<HTMLButtonElement>("#reset")!.onclick = () => void this.load("starter", true);
    if (saved === undefined) void this.restore(row.digest);
  }

  unmount():void {
    // Navigation is blocked while a run is active. Loads may finish after a view
    // change, so their callbacks are scoped to this mount generation.
    this.mountId++;
    const dialog = this.get<HTMLDialogElement>("#workspace-confirm");
    if (dialog?.open) dialog.close("cancel");
    this.root = undefined;
    this.digest = undefined;
    this.loading = false;
  }

}

export function createWorkspaceView(navigate:(digest:string)=>void) {
  return new WorkspaceView(navigate);
}
