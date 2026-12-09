// Developer-only adapter around the existing G1 contract verifier.
// No execution, runtime import, network access, or registration.
import {readFile, readdir, lstat} from "node:fs/promises";
import {resolve, join} from "node:path";
import {verifyBinding, verifyArtifact} from "../contract/validation.mjs";

function require(ok, detail) {
  if (!ok) throw new Error(detail);
}
async function regular(dir, name, cap) {
  const path = join(dir, name);
  const st = await lstat(path);
  require(st.isFile() && st.size <= cap, "invalid candidate file: " + name);
  const raw = await readFile(path);
  require(raw.length === st.size, "candidate file size changed: " + name);
  return raw;
}
export async function verifyDirectory(directory) {
  const root = resolve(directory);
  require((await lstat(root)).isDirectory(), "not a candidate directory");
  const manifest = await regular(root, "manifest.json", 262144);
  const registry = JSON.parse(await regular(root, "registry.json", 262144));
  const candidate = await verifyBinding(manifest, registry);
  require(manifest.equals(Buffer.from(candidate.canonicalBytes)), "noncanonical manifest");
  const expected = new Set(["manifest.json", "registry.json", "verification.json"]);
  const chunks = [];
  for (const c of candidate.manifest.artifact.chunks) {
    const name = "part-" + String(c.index).padStart(2, "0") + ".bin";
    expected.add(name);
    chunks.push({index: c.index, data: await regular(root, name, 8388608)});
  }
  require((await readdir(root)).every(name => expected.has(name)), "unexpected candidate file");
  const verified = await verifyArtifact(candidate, chunks);
  return {
    manifest_sha256: verified.manifestSha256,
    artifact_sha256: verified.artifactSha256,
    base_module_sha256: verified.baseModuleSha256,
    expanded_bytes: verified.expandedBytes,
    tar_bytes: verified.tarBytes,
    files: verified.files.length,
    order: verified.order
  };
}
if (process.argv.length !== 3) {
  console.error("usage: node runner/builder/verify_bundle.mjs CANDIDATE_DIRECTORY");
  process.exitCode = 2;
} else {
  try {
    console.log(JSON.stringify(await verifyDirectory(process.argv[2])));
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  }
}
