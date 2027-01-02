import {workspaces} from "../../web/src/runtime/product.mjs";
import {readTerminalPage} from "./storage.ts";
import {workspaceHref, type Experiment} from "./model.ts";

type Load = () => ReturnType<typeof readTerminalPage>;

export function runList(experiments: readonly Experiment[], selected?: Experiment): HTMLElement {
  const section = document.createElement("section");
  section.className = "info-panel run-list";
  const label = document.createElement("label");
  label.textContent = "Experiment revision";
  label.htmlFor = "run-revision";
  const picker = document.createElement("select");
  picker.id = label.htmlFor;
  picker.add(new Option("Choose a lab", ""));
  for (const row of experiments) picker.add(new Option(row.title + " · " + row.revision, row.digest));
  picker.value = selected?.digest ?? "";
  const statusLabel = document.createElement("label");
  statusLabel.textContent = "Run status";
  statusLabel.htmlFor = "run-status-filter";
  const outcome = document.createElement("select");
  outcome.id = statusLabel.htmlFor;
  outcome.add(new Option("All statuses", ""));
  for (const [value, title] of Object.entries({
    succeeded: "Succeeded", failed: "Failed", cancelled: "Cancelled", timeout: "Timed out"
  })) outcome.add(new Option(title, value));
  const description = document.createElement("p");
  description.textContent = "Saved in this browser · Run ID order, not time. These summaries are not new verification results.";
  const status = document.createElement("p");
  status.id = "run-list-status";
  status.setAttribute("role", "status");
  const list = document.createElement("ul");
  list.id = "saved-runs";
  list.className = "workspace-list";
  const refresh = document.createElement("button");
  const next = document.createElement("button");
  const open = document.createElement("a");
  refresh.className = next.className = open.className = "btn";
  refresh.textContent = "Refresh history";
  next.textContent = "Next page";
  open.textContent = "Open lab";
  section.append(label, picker, statusLabel, outcome, description, status, list, refresh, next, open);

  let generation = 0;
  async function show(load: Load, number: number): Promise<void> {
    const request = ++generation;
    const lab = experiments.find(row => row.digest === picker.value);
    if (!lab) return;
    const restore = document.activeElement === next ? next : document.activeElement === refresh ? refresh : null;
    list.replaceChildren();
    next.disabled = refresh.disabled = true;
    status.textContent = "Reading saved runs…";
    try {
      const result = await load();
      if (request !== generation || !section.isConnected) return;
      for (const entry of result.rows) {
        if (outcome.value && entry.state !== outcome.value) continue;
        const item = document.createElement("li");
        const duration = entry.durationMs === null ? "Duration unknown" : entry.durationMs + " ms";
        const exit = entry.exitCode === null ? "Exit unknown" : "Exit " + entry.exitCode;
        const details = document.createElement("details");
        details.style.overflowWrap = "anywhere";
        const summary = document.createElement("summary");
        summary.textContent = [entry.runId, entry.state, duration, exit].join(" · ");
        const identity = document.createElement("p");
        identity.textContent = "Experiment: " + lab.experiment + " · Revision: " + lab.revision +
          " · Manifest: " + lab.digest + " · Local record, not verified.";
        details.append(summary, identity);
        item.append(details);
        list.append(item);
      }
      const count = list.childElementCount;
      const summary = !result.scanned && number === 1 ? "No saved runs in this browser"
        : !count ? "No matching runs on this page" : count === 1 ? "1 run" : count + " runs";
      const more = result.next;
      next.textContent = "Next page";
      status.textContent = "Page " + number + " · " + summary + (more ? "" : " · Last page");
      next.disabled = !more;
      next.onclick = more ? () => void show(more, number + 1) : null;
    } catch {
      if (request !== generation || !section.isConnected) return;
      status.textContent = "Could not read page " + number + ". Retry or refresh from the beginning.";
      next.textContent = "Retry page";
      next.disabled = false;
      next.onclick = () => void show(load, number);
    } finally {
      if (request === generation) {
        refresh.disabled = false;
        if (restore && document.activeElement === document.body && section.isConnected) {
          (restore.disabled ? refresh : restore).focus();
        }
      }
    }
  }
  function reset(): void {
    ++generation;
    const lab = experiments.find(row => row.digest === picker.value);
    list.replaceChildren();
    next.disabled = true;
    next.onclick = null;
    next.textContent = "Next page";
    outcome.disabled = refresh.disabled = !lab;
    open.hidden = !lab;
    if (!lab) {
      status.textContent = "Choose an experiment to see its saved runs.";
      return;
    }
    open.href = workspaceHref(lab);
    void show(() => readTerminalPage(workspaces, lab.digest), 1);
  }
  picker.onchange = outcome.onchange = refresh.onclick = reset;
  reset();
  return section;
}
