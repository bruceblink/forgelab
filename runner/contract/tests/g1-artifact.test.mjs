import test from "node:test";
import {artifactCases,runArtifactCase,artifactBoundaryChecks,artifactCancellationChecks} from "./g1-artifact-cases.mjs";
for(const v of artifactCases)test(v.id+" "+v.name,()=>runArtifactCase(v));
test("artifact trust boundary, snapshot and read-only copies",artifactBoundaryChecks);
test("gzip cancellation settles before a subsequent valid artifact",artifactCancellationChecks);
