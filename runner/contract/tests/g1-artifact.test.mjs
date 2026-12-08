import test from "node:test";
import {artifactCases,runArtifactCase,artifactBoundaryChecks} from "./g1-artifact-cases.mjs";
for(const v of artifactCases)test(v.id+" "+v.name,()=>runArtifactCase(v));
test("artifact trust boundary, snapshot and read-only copies",artifactBoundaryChecks);
