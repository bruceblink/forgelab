// Independent codec/parser check only; not the production Manifest validator.
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
function fail(code){throw Error(code)}
function parse(b){
 if(b.length>262144)fail("MANIFEST_SIZE");
 if(b.length>=3&&b[0]===239&&b[1]===187&&b[2]===191)fail("MANIFEST_ENCODING");
 let s;try{s=new TextDecoder("utf-8",{fatal:true}).decode(b)}catch{fail("MANIFEST_ENCODING")}
 let i=0;
 const ws=()=>{while(i<s.length&&" \r\n\t".includes(s[i]))i++};
 function str(){
   const start=i++;
   while(i<s.length){
     const c=s[i++];
     if(c==="\\"){i++;continue}
     if(c==='"'){
       let x;try{x=JSON.parse(s.slice(start,i))}catch{fail("JSON_SYNTAX")}
       if(/[^\x20-\x7e]/.test(x))fail("SCHEMA");return x;
     }
   }fail("JSON_SYNTAX");
 }
 function value(d){
   if(d>24)fail("LIMIT");ws();const c=s[i];
   if(c==="{"){
     const o=Object.create(null);i++;ws();if(s[i]==="}"){i++;return o}
     while(true){ws();if(s[i]!=='"')fail("JSON_SYNTAX");const k=str();
       if(Object.hasOwn(o,k))fail("DUPLICATE_KEY");
       ws();if(s[i++]!==":")fail("JSON_SYNTAX");o[k]=value(d+1);ws();
       const end=s[i++];if(end==="}")return o;if(end!==",")fail("JSON_SYNTAX");
     }
   }
   if(c==="["){
     const a=[];i++;ws();if(s[i]==="]"){i++;return a}
     while(true){a.push(value(d+1));ws();const end=s[i++];if(end==="]")return a;if(end!==",")fail("JSON_SYNTAX")}
   }
   if(c==='"')return str();
   for(const [token,v] of [["true",true],["false",false],["null",null]]){
     if(s.startsWith(token,i)){i+=token.length;if(v===null)fail("SCHEMA");return v}
   }
   if(c!==undefined&&/[0-9-]/.test(c)){
     const start=i;while(i<s.length&&!/[ \r\n\t,\]}]/.test(s[i]))i++;
     const n=s.slice(start,i);
     if(!/^(0|[1-9][0-9]*)$/.test(n)||BigInt(n)>9007199254740991n)fail("INVALID_NUMBER");
     return Number(n);
   }fail("JSON_SYNTAX");
 }
 const o=value(0);ws();if(i!==s.length)fail("JSON_SYNTAX");
 if(o===null||typeof o!=="object"||Array.isArray(o))fail("SCHEMA");
 return o;
}
function canonical(v){
 if(Array.isArray(v))return "["+v.map(canonical).join(",")+"]";
 if(v!==null&&typeof v==="object")return "{"+Object.keys(v).sort().map(k=>JSON.stringify(k)+":"+canonical(v[k])).join(",")+"}";
 return JSON.stringify(v);
}
const vectors=JSON.parse(readFileSync("canonical-vectors.json","utf8"));
const raw=t=>Buffer.from(t.raw_hex??t.raw_json,t.raw_hex===undefined?"utf8":"hex");
for(const t of vectors.canonical_codec){
 const c=canonical(parse(raw(t)));
 assert.equal(c,t.expected_canonical_utf8,t.id);
 assert.equal(createHash("sha256").update(c).digest("hex"),t.expected_sha256,t.id);
 console.log("PASS",t.id);
}
for(const t of vectors.negative_manifests){
 assert.throws(()=>parse(raw(t)),e=>e.message===t.expected.error_code,t.id);
 console.log("PASS",t.id);
}
console.log("JavaScript reference: 20/20");
