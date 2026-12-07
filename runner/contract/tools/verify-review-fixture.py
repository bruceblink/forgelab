#!/usr/bin/env python3
"""Independent schema/fixture review; no JS validator or live Runner."""
import base64
import copy
import hashlib
import io
import json
import re
import tarfile
import zlib
from pathlib import Path

from jsonschema import Draft202012Validator

ROOT = Path(__file__).resolve().parents[1]
FIX = ROOT / "vectors/g1-candidate-20261207"


def read(name):
    return json.loads((FIX/name).read_bytes())


def digest(data):
    return hashlib.sha256(data).hexdigest()


def canonical(data):
    return json.dumps(data, sort_keys=True, ensure_ascii=True, separators=(",", ":")).encode("ascii")


schemas = {name:json.loads((ROOT/"schema"/(name+".schema.json")).read_bytes())
           for name in ("manifest", "request", "event")}
for name, schema in schemas.items():
    Draft202012Validator.check_schema(schema)
    print("SCHEMA META PASS", name)
m, expected, registry = read("manifest.json"), read("expected.json"), read("registry.json")
Draft202012Validator(schemas["manifest"]).validate(m)
print("MANIFEST SHAPE PASS")
c = canonical(m)
assert c == (FIX/"manifest.canonical.json").read_bytes()
assert len(c) == expected["canonical_bytes"] and digest(c) == expected["manifest_sha256"]
assert registry["manifest_sha256"] == digest(c)
print("CANONICAL BYTES AND DIGEST PASS",digest(c))
rows = [{k:f[k] for k in ("path","bytes","sha256")} for f in m["files"] if f["role"] in ("source","fixture")]
def projection(rows):
    return digest(canonical({"module_path":m["module_path"],"files":rows}))
assert projection(rows) == expected["base_module_sha256"]
updated = copy.deepcopy(rows)
edit=expected["edit"]
f=next(f for f in updated if f["path"]==edit["path"])
b=edit["source"].encode()
f.update(bytes=len(b),sha256=digest(b))
assert projection(updated) == expected["effective_module_sha256"]
print("BASE AND EFFECTIVE DIGEST PASS")

# Verify the exact compressed bytes and all file payloads; this is an
# independent review of a trusted synthetic fixture, not a general extractor.
bundle=read("bundle.json")
assert bundle["format"]=="synthetic-gzip-tar/base64"
chunks=[base64.b64decode(s,validate=True) for s in bundle["chunks"]]
assert len(chunks)==len(m["artifact"]["chunks"])
for i,(b,desc) in enumerate(zip(chunks,m["artifact"]["chunks"])):
    assert desc==dict(index=i,bytes=len(b),sha256=digest(b))
compressed=b"".join(chunks)
assert len(compressed)==m["artifact"]["bytes"]
assert digest(compressed)==m["artifact"]["sha256"]==expected["artifact_sha256"]
dec=zlib.decompressobj(31)
archive=dec.decompress(compressed,1024*1024)
assert dec.eof and not dec.unused_data and not dec.unconsumed_tail
assert len(archive)<1024*1024
manifest_files={f["path"]:f for f in m["files"]}
seen=set()
with tarfile.open(fileobj=io.BytesIO(archive),mode="r:") as tar:
    for member in tar:
        assert member.isfile() and member.name not in seen and member.name in manifest_files
        assert member.uid==member.gid==member.mtime==0
        contents=tar.extractfile(member).read()
        f=manifest_files[member.name]
        assert len(contents)==f["bytes"]==member.size and digest(contents)==f["sha256"]
        seen.add(member.name)
    assert len(archive)-tar.offset>=1024 and not any(archive[tar.offset:])
assert seen==manifest_files.keys()
print("CHUNKS AND SYNTHETIC ARCHIVE FILES PASS",len(seen))

# Independently compare the machine-readable mappings with the human-readable
# authority, including rows with two distinct failure phases.
contract=(ROOT/"contract.md").read_text()
section=contract.split("## 8. 统一错误映射与优先级",1)[1].split("## 9.",1)[0]
terminal={}
for line in section.splitlines():
    if not line.startswith("|"):
        continue
    cells=[x.strip() for x in line.strip("|").split("|")]
    if len(cells)!=3:
        continue
    status=re.search(r"(failed|cancelled|timeout)\s*/\s*([a-z_]+)",cells[1])
    if not status:
        continue
    state,reason=status.groups()
    tail=cells[2]
    phases=list(re.finditer(r"([a-z_]+)\s*/\s*",tail))
    for i,phase in enumerate(phases):
        part=tail[phase.end():phases[i+1].start() if i+1<len(phases) else len(tail)]
        for code in re.findall(r"\b[A-Z][A-Z_]+\b",part):
            value=dict(state=state,reason=reason,failure_phase=phase.group(1),error_code=code)
            assert code not in terminal or terminal[code]==value, (code,terminal.get(code),value)
            terminal[code]=value
request_text=section.split("稳定 request error_code：",1)[1].split("（",1)[0]
request={code:dict(state="failed",reason="request_error",error_code=code)
         for code in re.findall(r"\b[A-Z][A-Z_]+\b",request_text)}
mapping=json.loads((ROOT/"schema/error-map.json").read_bytes())
assert mapping==dict(terminal=terminal,request=request,success=dict(state="succeeded",reason="accepted")), (
    sorted(set(mapping["terminal"])-set(terminal)),sorted(set(terminal)-set(mapping["terminal"])))
print("ERROR MAP MATCHES CONTRACT",len(request),"request",len(terminal),"terminal")

r=dict(contract_version=2,run_id="中文😀",experiment=m["experiment"],revision=m["revision"],timeout_ms=1000,edits=[])
Draft202012Validator(schemas["request"]).validate(r)
ev=dict(contract_version=2,run_id="r",experiment=m["experiment"],revision=m["revision"],state="queued",message="")
Draft202012Validator(schemas["event"]).validate(ev)
for schema,name,instance,field in [
    (schemas["request"],"request",r,"edits"),
    (schemas["manifest"],"manifest",m,"schema_version"),
    (schemas["event"],"event",ev,"state")]:
    validator=Draft202012Validator(schema)
    x=copy.deepcopy(instance)
    del x[field]
    assert not validator.is_valid(x)
    x=copy.deepcopy(instance)
    x["legacy_profile"]="legacy"
    assert not validator.is_valid(x)
    print("SCHEMA MISSING/UNKNOWN FIELD REJECT",name)

# No generation of expected bytes inside tests.
print("INDEPENDENT REVIEW PASS; not a production Runner acceptance")
