"""Build the fixed experiment's compile/link recipe and offline dependency pack."""
from pathlib import Path
import gzip
import hashlib
import json
import shutil
import sys
import tarfile

tmp, experiment, output = map(Path, sys.argv[1:])
module = "github.com/bruceblink/forgelab/experiments/go-errgroup-cancellation"
package = module + "/starter"
acceptance = module + "/internal/acceptance"
checks = ["TestCancellationPropagates", "TestFirstErrorReturned", "TestAllWorkersExit", "TestParentCancellation", "TestSuccess"]
stage = tmp / "stage"
for name in ["bin", "deps"]:
    (stage / name).mkdir(parents=True, exist_ok=True)
for name in ["compile", "link"]:
    target = stage / "bin" / name
    shutil.copyfile(tmp / "go" / "pkg" / "tool" / "linux_arm64" / name, target)
    target.chmod(0o755)
text = (tmp / "deps.json").read_text()
dec = json.JSONDecoder()
at = 0
deps = {}
while at < len(text):
    while at < len(text) and text[at].isspace():
        at += 1
    if at == len(text):
        break
    p, at = dec.raw_decode(text, at)
    name = p.get("ImportPath", "")
    if not p.get("Export") or " " in name or name in {package, package+".test", module+"/solution", module+"/solution.test"}:
        continue
    if not p.get("Standard") and name not in {acceptance, "golang.org/x/sync/errgroup"}:
        raise RuntimeError("unexpected dependency: " + name)
    path = hashlib.sha256(name.encode()).hexdigest() + ".a"
    shutil.copyfile(p["Export"], stage / "deps" / path)
    deps[name] = "/tmp/lab/deps/" + path

def cfg(filename, names, starter=False):
    data = "".join(f"packagefile {name}={deps[name]}\n" for name in sorted(names))
    if starter:
        data += f"packagefile {package}=/tmp/lab/starter.a\n"
    (stage / filename).write_text(data)

# Fixed import surface, not a general Go module builder.
cfg("user.cfg", ["context", "sync", "errors", "fmt", "time", "sync/atomic", "testing", acceptance, "golang.org/x/sync/errgroup"])
cfg("testmain.cfg", ["os", "testing", "testing/internal/testdeps"], starter=True)
cfg("link.cfg", deps, starter=True)
shutil.copyfile(experiment / "starter" / "main_test.go", stage / "acceptance_test.go")
(stage / "testmain.go").write_text(
    'package main\nimport ("os"; "testing"; "testing/internal/testdeps"; _test "' + package + '")\n'
    'func main(){ testdeps.ImportPath="' + package + '"; os.Exit(testing.MainStart(testdeps.TestDeps{}, []testing.InternalTest{\n'
    + "".join('{"'+c+'", _test.'+c+'},\n' for c in checks)
    + '}, nil, nil, nil).Run()) }\n'
)
archive = tmp / "lab.tar.gz"
with archive.open("wb") as raw:
    with gzip.GzipFile(fileobj=raw, mode="wb", mtime=0, filename="") as gz:
        with tarfile.open(fileobj=gz, mode="w") as tf:
            for p in sorted(stage.rglob("*")):
                info = tf.gettarinfo(str(p), arcname=p.relative_to(stage).as_posix())
                info.uid = info.gid = 0
                info.uname = info.gname = ""
                info.mtime = 0
                if p.is_file():
                    with p.open("rb") as f:
                        tf.addfile(info, f)
                else:
                    tf.addfile(info)
if output.exists():
    shutil.rmtree(output)
output.mkdir(parents=True)
manifest = {"format":1,"experiment":"go-errgroup-cancellation","revision":"v1","go":"go1.23.2","arch":"linux/arm64","bytes":archive.stat().st_size,"sha256":hashlib.sha256(archive.read_bytes()).hexdigest(),"chunks":[]}
if not 0 < manifest["bytes"] <= 96*1024*1024:
    raise RuntimeError("compiler bundle exceeds 96 MiB")
with archive.open("rb") as f:
    i = 0
    while data := f.read(8*1024*1024):
        name = f"part-{i:02d}.bin"
        (output / name).write_bytes(data)
        manifest["chunks"].append({"name":name,"bytes":len(data),"sha256":hashlib.sha256(data).hexdigest()})
        i += 1
(output / "manifest.json").write_text(json.dumps(manifest, separators=(",",":")) + "\n")
for name in ["starter","solution"]:
    shutil.copyfile(experiment / name / "main.go", output / (name + ".go.txt"))
for name in ["LICENSE","PATENTS"]:
    shutil.copyfile(tmp / "go" / name, output / ("GO-" + name))
    shutil.copyfile(experiment / "vendor/golang.org/x/sync" / name, output / ("SYNC-" + name))
print("Go lab pack:", manifest["bytes"], "bytes,", len(deps), "precompiled packages,", len(manifest["chunks"]), "chunks")
