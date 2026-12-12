// Selection is UI routing only. A compiled binding, not a URL, is authority.
import {validateRequest} from "../../../runner/contract/validation.mjs";

export function createWorkspaceSelection(registry){
  const byDigest=new Map();
  const defaultBinding=registry.find(b=>b.experiment==="go-errgroup-cancellation"&&b.revision==="v2");
  if(!defaultBinding)throw Error("Default workspace is not registered");
  for(const binding of registry){
    if(!/^[a-f0-9]{64}$/.test(binding.manifest_sha256)||byDigest.has(binding.manifest_sha256)||
       !Array.isArray(binding.editable_files)||binding.editable_files.length>1)
      throw Error("Unsupported or duplicate workspace identity");
    byDigest.set(binding.manifest_sha256,binding);
  }
  const resolve=digest=>{
    const binding=byDigest.get(digest);
    if(!binding)throw Error("Workspace identity is not registered");
    return binding;
  };
  const route=(hash="")=>{
    const m=/^#?(home|console|admin)(?:\/([a-f0-9]{64}))?$/.exec(hash);
    if(hash===""||hash==="#")return {view:"home",binding:defaultBinding};
    if(!m)throw Error("Invalid workspace route");
    return {view:m[1],binding:m[2]?resolve(m[2]):defaultBinding};
  };
  const hashFor=(view,binding)=>{
    if(!["home","console","admin"].includes(view))throw Error("Invalid workspace view");
    const trusted=resolve(binding.manifest_sha256);
    if(trusted!==binding)throw Error("Untrusted workspace binding");
    return "#"+view+(binding===defaultBinding?"":"/"+binding.manifest_sha256);
  };
  const keysFor=binding=>{
    if(resolve(binding.manifest_sha256)!==binding)throw Error("Untrusted workspace binding");
    const primary="workspace-v2:"+binding.manifest_sha256;
    return {primary,fallback:"forgelab."+primary,pending:"forgelab.pending."+primary};
  };
  const requestFor=(binding,run_id,timeout_ms,source)=>{
    if(resolve(binding.manifest_sha256)!==binding)throw Error("Untrusted workspace binding");
    const path=binding.editable_files[0];
    if(path===undefined&&source!==undefined)throw Error("Fixed workspace does not allow source edits");
    const request={contract_version:2,run_id,experiment:binding.experiment,revision:binding.revision,
      timeout_ms,edits:source===undefined?[]:[{path,source}]};
    validateRequest(request,registry);
    return request;
  };
  return Object.freeze({defaultBinding,resolve,route,hashFor,keysFor,requestFor});
}
