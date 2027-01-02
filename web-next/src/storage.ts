// Legacy v2 workspaces stay read-only. Explicit writes target only the separate candidate journal.
export type WorkspaceBinding = Readonly<{
  experiment: string;
  revision: string;
  manifest_sha256: string;
  editable_files: readonly string[];
  limits: Readonly<{timeout_ms: number}>;
}>;

export type WorkspaceSelection = Readonly<{
  defaultBinding: WorkspaceBinding;
  resolve(digest: string): WorkspaceBinding;
  keysFor(binding: WorkspaceBinding): Readonly<{primary: string; pending: string; fallback: string}>;
  requestFor(binding: WorkspaceBinding, runId: string, timeoutMs: number, source?: string): unknown;
}>;

export type WorkspaceSource = Readonly<{
  // Missing IndexedDB keys return undefined. Failures reject or throw.
  readPrimary(key: string): unknown | Promise<unknown>;
  // Return the raw localStorage value or null for a missing key.
  readLocal(key: string): string | null | Promise<string | null>;
}>;

export type ReadState = "not-read" | "unavailable" | "missing" | "present" | "invalid";
export type Activity = Readonly<{time: string; title: string; detail: string}>;
export type StoredRun = Readonly<Record<string, unknown> & {
  contract_version: 2; run_id: string; experiment: string; revision: string;
  state: "succeeded" | "failed" | "timeout" | "cancelled"; message: string;
}>;
export type DraftIdentity = Readonly<{
  schema_version: 2; experiment: string; revision: string; manifest_sha256: string;
  edit: Readonly<{path: string; source: string}> | null;
}>;
type HistoricalOrigin = "legacy-source" | "legacy-activities" | "invalid-pending" | "invalid-fallback"
  | "unrecognized-pending" | "unrecognized-fallback" | "unrecognized-workspace" | "primary-before-recovery"
  | "previous-fallback" | "unrecognized-history";
export type HistoricalRecord = Readonly<{origin: HistoricalOrigin; value: unknown}>;
export type WorkspaceRead = Readonly<{
  origin: "primary" | "pending" | "fallback" | null;
  storage: "primary" | "fallback" | "unavailable";
  reads: Readonly<{
    primary: ReadState; pending: ReadState; fallback: ReadState;
    legacySource: ReadState; legacyActivities: ReadState; legacyLocalActivities: ReadState;
  }>;
  draft: DraftIdentity | null;
  activities: readonly Activity[];
  history: readonly StoredRun[];
  // Even identity-matched stored results are only display data, never new evidence.
  historyTrust: "display-only";
  historical: readonly HistoricalRecord[];
}>;

type RecordValue = Record<string, unknown>;
type Draft = DraftIdentity & {activities: unknown[]; history: unknown[]};
type ReadValue = {state: ReadState; value?: unknown};
const record = (value: unknown): value is RecordValue =>
  value !== null && typeof value === "object" && !Array.isArray(value);

// The product selection validates the source against its actual edit scope and
// byte budget. A stored path never grants permission to edit another file.
function currentDraft(value: unknown, binding: WorkspaceBinding, selection: WorkspaceSelection): Draft | null {
  if (!record(value) || value.schema_version !== 2 || value.experiment !== binding.experiment ||
      value.revision !== binding.revision || value.manifest_sha256 !== binding.manifest_sha256 ||
      !Array.isArray(value.activities) || !Array.isArray(value.history)) return null;
  const path = binding.editable_files[0], edit = value.edit;
  if (path === undefined ? edit !== null : !record(edit) || edit.path !== path || typeof edit.source !== "string") return null;
  const source = record(edit) ? edit.source as string : undefined;
  try { selection.requestFor(binding, "workspace-validation", binding.limits.timeout_ms, source); }
  catch { return null; }
  return value as Draft;
}

function activity(value: unknown): value is Activity {
  return record(value) && typeof value.time === "string" && typeof value.title === "string" && typeof value.detail === "string";
}

function storedRun(value: unknown, binding: WorkspaceBinding): value is StoredRun {
  if (!record(value) || value.contract_version !== 2 || typeof value.run_id !== "string" || !value.run_id.trim() ||
      value.experiment !== binding.experiment || value.revision !== binding.revision ||
      typeof value.message !== "string" || typeof value.state !== "string" ||
      !["succeeded", "failed", "timeout", "cancelled"].includes(value.state)) return false;
  // A request rejected before execution can have an error and no result.
  // Success needs a matching manifest and a visible result summary. This is
  // a display sanity check, not validation of the recorded evidence.
  if (value.result === undefined) return value.state === "failed" && record(value.error);
  if (value.state === "succeeded") return record(value.result) && value.result.manifest_sha256 === binding.manifest_sha256 &&
    value.result.reason === "accepted" && Array.isArray(value.result.checks) && value.result.checks.length > 0;
  return record(value.result) && (value.result.manifest_sha256 === undefined || value.result.manifest_sha256 === binding.manifest_sha256);
}

function collectActivities(values: unknown[]): Activity[] {
  const rows: Activity[] = [];
  for (const value of values) {
    if (activity(value)) rows.push(value);
    if (rows.length === 50) break;
  }
  return rows;
}

// Keep bounded samples of both recognized and unrecognized history in one pass.
function collectHistory(values: unknown[], binding: WorkspaceBinding): {history: StoredRun[]; foreign: unknown[]} {
  const history: StoredRun[] = [], foreign: unknown[] = [];
  for (const value of values) {
    if (storedRun(value, binding)) {
      if (history.length < 10) history.push(value);
    } else if (foreign.length < 10) foreign.push(value);
    if (history.length === 10 && foreign.length === 10) break;
  }
  return {history, foreign};
}

async function primaryValue(source: WorkspaceSource, key: string): Promise<ReadValue> {
  try {
    const value = await source.readPrimary(key);
    return value === undefined ? {state: "missing"} : {state: "present", value};
  } catch { return {state: "unavailable"}; }
}

async function localValue(source: WorkspaceSource, key: string): Promise<ReadValue> {
  try {
    const raw = await source.readLocal(key);
    if (raw === null) return {state: "missing"};
    try { return {state: "present", value: JSON.parse(raw) as unknown}; }
    catch { return {state: "invalid", value: raw}; }
  } catch { return {state: "unavailable"}; }
}

/** Read only keys belonging to the resolved workspace. Pending takes priority,
 * then primary, then the old unordered fallback. Legacy values are retained
 * separately for display/export and never become executable requests. */
export async function readWorkspace(digest: string, selection: WorkspaceSelection, source: WorkspaceSource): Promise<WorkspaceRead> {
  const binding = selection.resolve(digest);
  const keys = selection.keysFor(binding);
  const primary = await primaryValue(source, keys.primary);
  let legacySource: ReadValue = {state: "not-read"}, legacyActivities: ReadValue = {state: "not-read"};
  let legacyLocalActivities: ReadValue = {state: "not-read"};
  if (binding === selection.defaultBinding) {
    if (primary.state !== "unavailable") {
      legacySource = await primaryValue(source, "source");
      legacyActivities = await primaryValue(source, "activities");
    } else {
      legacyLocalActivities = await localValue(source, "forgelab.activities");
    }
  }
  const pending = await localValue(source, keys.pending), fallback = await localValue(source, keys.fallback);
  const historical: HistoricalRecord[] = [];
  const archive = (origin: HistoricalOrigin, value: unknown) => { historical.push({origin, value}); };
  if (legacySource.state === "present") archive("legacy-source", legacySource.value);
  if (legacyActivities.state === "present") archive("legacy-activities", legacyActivities.value);
  if (legacyLocalActivities.state === "present" || legacyLocalActivities.state === "invalid") archive("legacy-activities", legacyLocalActivities.value);
  if (pending.state === "invalid") archive("invalid-pending", pending.value);
  if (fallback.state === "invalid") archive("invalid-fallback", fallback.value);

  const current = currentDraft(primary.value, binding, selection);
  const recovery = currentDraft(pending.value, binding, selection);
  const previous = currentDraft(fallback.value, binding, selection);
  if (pending.state === "present" && !recovery) archive("unrecognized-pending", pending.value);
  let chosen: Draft | null = null;
  let origin: WorkspaceRead["origin"] = null;
  if (recovery) {
    chosen = recovery; origin = "pending";
    if (primary.state === "present") archive("primary-before-recovery", primary.value);
  } else if (current) {
    chosen = current; origin = "primary";
  } else if (previous) {
    chosen = previous; origin = "fallback";
    if (primary.state === "present") archive("unrecognized-workspace", primary.value);
  } else if (primary.state === "present") {
    archive("unrecognized-workspace", primary.value);
  }
  if (fallback.state === "present" && origin !== "fallback") archive(previous ? "previous-fallback" : "unrecognized-fallback", fallback.value);

  const {history, foreign} = collectHistory(chosen?.history ?? [], binding);
  if (foreign.length) archive("unrecognized-history", foreign);
  const edit = chosen?.edit;
  const draft: DraftIdentity | null = chosen ? {schema_version: 2, experiment: binding.experiment,
    revision: binding.revision, manifest_sha256: binding.manifest_sha256,
    edit: edit ? {path: edit.path, source: edit.source} : null} : null;
  return {origin, storage: primary.state !== "unavailable" ? "primary" :
    pending.state !== "unavailable" || fallback.state !== "unavailable" ? "fallback" : "unavailable",
    reads: {primary: primary.state, pending: pending.state, fallback: fallback.state,
      legacySource: legacySource.state, legacyActivities: legacyActivities.state, legacyLocalActivities: legacyLocalActivities.state},
    draft, activities: collectActivities(chosen?.activities ?? []), history,
    historyTrust: "display-only", historical};
}

// Open the original product only at its known schema. An absent database
// would be created by open(), so abort that upgrade before it can commit.
function readKey(key: string, journal = false): Promise<unknown> {
  return readOnly(journal, store => store.get(key));
}

function readOnly<T>(journal: boolean, requestFor: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(journal ? "forgelab-web-next-runs" : "forgelab", 1);
    let missing = false, blocked = false;
    open.onupgradeneeded = event => {
      missing = event.oldVersion === 0;
      open.transaction!.abort();
    };
    open.onerror = () => {
      if (missing && open.error?.name === "AbortError") resolve(undefined);
      else reject(open.error);
    };
    open.onblocked = () => {
      blocked = true;
      reject(Error("Workspace unavailable"));
    };
    open.onsuccess = () => {
      const db = open.result;
      try {
        if (blocked) return;
        const name = journal ? "terminals" : "workspace";
        const tx = db.transaction(name, "readonly");
        const request = requestFor(tx.objectStore(name));
        tx.oncomplete = () => resolve(request.result);
        tx.onabort = () => reject(tx.error ?? Error("Workspace read aborted"));
      } catch (error) {
        reject(error);
      } finally {
        db.close();
      }
    };
  });
}

export function readBrowserWorkspace(digest: string, selection: WorkspaceSelection): Promise<WorkspaceRead> {
  return readWorkspace(digest, selection, {
    readPrimary: key => readKey(key),
    readLocal: key => localStorage.getItem(key),
  });
}

// Count the serialized UTF-8 record, including digest and JSON escaping.
const terminalByteLimit = 1024 * 1024;
export const terminalCountLimit = 100;
export class TerminalStorageFull extends Error {}
export class TerminalTooLarge extends RangeError {}

function fitsTerminal(payload: string): boolean {
  return payload.length <= terminalByteLimit && new TextEncoder().encode(payload).length <= terminalByteLimit;
}

// Candidate-only journal. Accept only the live adapter's terminal event,
// never a legacy workspace or a cancellation request without a final result.
export async function saveTerminal(selection: WorkspaceSelection,
  snapshot: import("./run-adapter.ts").RunSnapshot): Promise<"saved" | "duplicate"> {
  const {digest, runId, state, event} = snapshot;
  const binding = selection.resolve(digest);
  if (!event || !runId.trim() || new TextEncoder().encode(runId).length > 128 ||
      event.run_id !== runId || event.state !== state || event.contract_version !== 2 ||
      event.experiment !== binding.experiment || event.revision !== binding.revision ||
      !["succeeded","cancelled","failed","timeout"].includes(state) ||
      typeof event.message !== "string" || snapshot.issue !== undefined ||
      (event.result?.manifest_sha256 !== undefined && event.result.manifest_sha256 !== digest) ||
      (state === "succeeded" && !storedRun(event, binding))) {
    throw Error("Terminal identity mismatch");
  }
  // Match the run adapter's byte-for-byte JSON comparison. Snapshot before
  // yielding so a caller cannot change the payload while the database opens.
  const payload = JSON.stringify({digest, event});
  if (!fitsTerminal(payload)) throw new TerminalTooLarge("Run evidence exceeds 1 MiB");
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("forgelab-web-next-runs", 1);
    let blocked = false;
    open.onblocked = () => { blocked = true; reject(Error("Run storage blocked")); };
    open.onupgradeneeded = () => open.result.createObjectStore("terminals");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      try {
        if (blocked) return;
        // Serialize the read and insert across concurrent tabs. A conflicting
        // replay cannot overwrite the first observed terminal.
        const tx = db.transaction("terminals", "readwrite");
        const store = tx.objectStore("terminals");
        const existing = store.get(runId);
        let duplicate = false;
        tx.onabort = () => reject(tx.error ?? Error("Terminal transaction aborted"));
        tx.oncomplete = () => resolve(duplicate ? "duplicate" : "saved");
        existing.onsuccess = () => {
          if (existing.result === undefined) {
            const count = store.count();
            count.onsuccess = () => {
              if (count.result < terminalCountLimit) store.add(payload, runId);
              else {
                reject(new TerminalStorageFull("Run history is full"));
                tx.abort();
              }
            };
          } else if (existing.result === payload) duplicate = true;
          else {
            tx.abort();
            reject(Error("Conflicting terminal for run ID"));
          }
        };
      } catch (error) {
        reject(error);
      } finally {
        db.close();
      }
    };
  });
}

// Read just one candidate key. Bound parsing, not the browser's initial clone.
// Never return stored messages, logs or executable data. Missing or unusable
// records have no summary; storage failures propagate separately.
export async function readTerminalSummary(selection: WorkspaceSelection, digest: string, runId: string) {
  const binding = selection.resolve(digest);
  const encoder = new TextEncoder();
  if (!runId.trim() || runId.length > 128 || encoder.encode(runId).length > 128) return null;
  const payload = await readKey(runId, true);
  if (typeof payload !== "string" || !fitsTerminal(payload)) return null;
  let row: unknown;
  try { row = JSON.parse(payload); } catch { return null; }
  if (!record(row) || row.digest !== digest || !record(row.event)) return null;
  const event = row.event;
  if (event.contract_version !== 2 || event.run_id !== runId || event.experiment !== binding.experiment ||
      event.revision !== binding.revision || typeof event.message !== "string" ||
      (event.state !== "succeeded" && event.state !== "cancelled" && event.state !== "failed" && event.state !== "timeout") ||
      (event.result !== undefined && (!record(event.result) ||
        (event.result.manifest_sha256 !== undefined && event.result.manifest_sha256 !== digest))) ||
      (event.state === "succeeded" && !storedRun(event, binding))) return null;
  const result = record(event.result) ? event.result : {};
  const duration = result.duration_ms;
  const exit = result.exit_code;
  const durationMs = typeof duration === "number" && Number.isSafeInteger(duration) && duration >= 0 ? duration : null;
  const exitCode = typeof exit === "number" && Number.isSafeInteger(exit) && exit >= -1 ? exit : null;
  return {runId, state: event.state, trust: "display-only", durationMs, exitCode} as const;
}

type TerminalPage = {
  scanned: number;
  rows: NonNullable<Awaited<ReturnType<typeof readTerminalSummary>>>[];
  next?: () => Promise<TerminalPage>;
};

// Browse by key, not by time. Keep the continuation bound to the original
// experiment. Even an empty page can have a successor after rejected rows.
export function readTerminalPage(selection: WorkspaceSelection, digest: string): Promise<TerminalPage> {
  selection.resolve(digest);
  async function page(after?: IDBValidKey): Promise<TerminalPage> {
    const range = after === undefined ? undefined : IDBKeyRange.lowerBound(after, true);
    const keys = await readOnly(true, store => store.getAllKeys(range, 11)) ?? [];
    const rows: TerminalPage["rows"] = [];
    // Read sequentially so large cloned values need not coexist. Each read
    // validates identity again; this is not a cross-tab snapshot.
    for (const key of keys.slice(0, 10)) {
      if (typeof key !== "string") continue;
      const summary = await readTerminalSummary(selection, digest, key);
      if (summary) rows.push(summary);
    }
    return {rows, scanned: Math.min(keys.length, 10), next: keys.length > 10 ? () => page(keys[9]) : undefined};
  }
  return page();
}
