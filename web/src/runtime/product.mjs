// Product wiring: exactly one compiled Registry, one Supervisor and one Worker
// entry. Never fetch a Registry or a legacy executable from the network.
import entries from "./catalog.generated.mjs";
import {createAssetCatalog} from "./asset-catalog.mjs";
import {createSupervisor} from "./supervisor.mjs";
import {validateRequest} from "../../../runner/contract/validation.mjs";

export const catalog=createAssetCatalog(entries);
export const binding=catalog.registry[0];
if(catalog.registry.length!==1||binding.experiment!=="go-errgroup-cancellation"||
   binding.revision!=="v2"||binding.editable_files.length!==1)
  throw Error("unexpected current product catalog");
export const EDIT_PATH=binding.editable_files[0];
export const supervisor=createSupervisor({
  registry:catalog.registry,
  readManifest:catalog.readManifest,
  readChunks:catalog.readChunks,
  createWorker:()=>new Worker(new URL("./worker-v2.mjs",import.meta.url),{type:"module"})
});
export function requestFor(run_id,timeout_ms,source){
  const request={contract_version:2,run_id,experiment:binding.experiment,revision:binding.revision,
    timeout_ms,edits:source===undefined?[]:[{path:EDIT_PATH,source}]};
  // Use the canonical request gate; the Supervisor always repeats it at
  // admission. A malformed editor/import draft cannot alter execution.
  validateRequest(request,catalog.registry);
  return request;
}
