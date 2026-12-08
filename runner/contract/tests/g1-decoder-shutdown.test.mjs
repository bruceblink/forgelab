import assert from "node:assert/strict";
import test from "node:test";
import {artifactCases,runArtifactCase,artifactCancellationChecks} from "./g1-artifact-cases.mjs";

test("native decoder shutdown never cancels the readable while output may arrive",async()=>{
  const Native=globalThis.DecompressionStream,observations=[];
  class ObservedDecoder {
    constructor(format){
      const native=new Native(format),readable=native.readable,writable=native.writable;
      const record={readable,writable,readableCancels:0,writerAcquires:0,readerReleases:0,writerReleases:0,activeWrites:0};
      observations.push(record);
      const getReader=readable.getReader.bind(readable),getWriter=writable.getWriter.bind(writable);
      readable.getReader=(...args)=>{
        const reader=getReader(...args),cancel=reader.cancel.bind(reader),release=reader.releaseLock.bind(reader);
        reader.cancel=(...a)=>{record.readableCancels++;return cancel(...a)};
        reader.releaseLock=()=>{record.readerReleases++;return release()};
        return reader;
      };
      writable.getWriter=(...args)=>{
        record.writerAcquires++;
        const writer=getWriter(...args),write=writer.write.bind(writer),release=writer.releaseLock.bind(writer);
        writer.write=async(...a)=>{
          record.activeWrites++;
          try{return await write(...a)}finally{record.activeWrites--}
        };
        writer.releaseLock=()=>{record.writerReleases++;return release()};
        return writer;
      };
      this.readable=readable;
      this.writable=writable;
    }
  }
  globalThis.DecompressionStream=ObservedDecoder;
  try{
    const result=await artifactCancellationChecks();
    assert.equal(result.rejected,68);
    assert.equal(result.outcome,"PASS");
    assert.equal(observations.length,69);
    // Check every native decoder after verifyArtifact has settled.
    for(const o of observations){
      assert.equal(o.readableCancels,0,"native readable was cancelled");
      assert.equal(o.writerAcquires,1,"explicit producer must own writer");
      assert.equal(o.activeWrites,0,"write still in flight");
      assert.equal(o.readerReleases,1);
      assert.equal(o.writerReleases,1);
      assert.equal(o.readable.locked,false);
      assert.equal(o.writable.locked,false);
    }
  }finally{globalThis.DecompressionStream=Native}
  const retry=await runArtifactCase(artifactCases[0]);
  assert.equal(retry.outcome,"PASS");
});
