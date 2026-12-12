// Product wiring: exactly one compiled Registry, one Supervisor and one Worker
// entry. Never fetch a Registry or a legacy executable from the network.
import entries from "./catalog.generated.mjs";
import {createAssetCatalog} from "./asset-catalog.mjs";
import {createSupervisor} from "./supervisor.mjs";
import {createWorkspaceSelection} from "./workspace-selection.mjs";

export const catalog=createAssetCatalog(entries);
export const workspaces=createWorkspaceSelection(catalog.registry);
export const supervisor=createSupervisor({
  registry:catalog.registry,
  readManifest:catalog.readManifest,
  readChunks:catalog.readChunks,
  createWorker:()=>new Worker(new URL("./worker-v2.mjs",import.meta.url),{type:"module"})
});
