// Research planning only. No execution backend, host networking, or Guest validation.
const runtime = {
  "engine": "unkernel",
  "release": "v0.3.0-261129-61519ce",
  "kernel_sha256": "041e9575851adc93bd7f3b99a7e5fb00cc94db88326bff521371262de22270e9",
  "distribution_sha256": "bc59260593b515412e072c9184256b758416d46c17f18609c5090019e2349f5c",
  "go": "go1.27.4",
  "target": "linux/arm64",
  "goarm64": "v8.0",
  "cgo_enabled": false,
  "cpus": 1,
  "external_network": false
};

function assert(condition,message){if(!condition)throw new Error(message);}

function makeRandom(seed){
  let x=seed>>>0;
  return function randomBelow(n){
    const limit=Math.floor(0x100000000/n)*n;
    do{x^=x<<13;x^=x>>>17;x^=x<<5;x>>>=0;}while(x>=limit);
    return x%n;
  };
}

function canonical(value){
  if(value===null||typeof value==="string"||typeof value==="boolean")return JSON.stringify(value);
  if(typeof value==="number"){assert(Number.isSafeInteger(value),"expected safe integer");return JSON.stringify(value);}
  if(Array.isArray(value))return "["+value.map(canonical).join(",")+"]";
  assert(value!==null&&typeof value==="object"&&(Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null),"expected JSON object");
  return "{"+Object.keys(value).sort().map(k=>JSON.stringify(k)+":"+canonical(value[k])).join(",")+"}";
}

function createPlan({seed=20261204,repetitions=20}={}){
  assert(Number.isInteger(seed)&&seed>0&&seed<=0xffffffff,"seed must be a nonzero uint32");
  assert(repetitions===1||repetitions===20,"repetitions must be 1 (smoke) or 20 (formal)");
  const random=makeRandom(seed);
  const used=new Set(), trials=[];
  for(const scenario of ["baseline","jitter","loss","combined","outage"]){
    for(const idle of [0,3,10]){
      for(let rep=1;rep<=repetitions;rep++){
        let pairSeed;
        do{pairSeed=2*random(499999999)+1;}while(used.has(pairSeed));
        used.add(pairSeed);
        for(const protocol of ["tcp","quic"]){
          trials.push({id:`${protocol}-${scenario}-${idle}s-${String(rep).padStart(3,"0")}`,protocol,scenario,idle_seconds:idle,rep,
            direction_seeds:[pairSeed,pairSeed+1]});
        }
      }
    }
  }
  for(let i=trials.length-1;i>0;i--){const j=random(i+1);[trials[i],trials[j]]=[trials[j],trials[i]];}
  return {schema:"forgelab.network-recovery.guest-plan/v1",algorithm:"xorshift32-rejection-fisher-yates/v1",purpose:repetitions===20?"formal-candidate":"smoke-candidate",
    runtime:{...runtime},execution_state:"BLOCKED",blocker:"UNVERIFIED_GUEST_NETWORK_AND_MODULE_RUNNER",
    seed,repetitions,workload:{overall_seconds:45,chunk_bytes:4096,count:120,gap_ms:25,outage_after_work_seconds:2,outage_seconds:4},
    profiles:{baseline:{delay_ms:40,jitter_ms:0,loss_percent:0},jitter:{delay_ms:40,jitter_ms:30,distribution:"uniform",loss_percent:0},loss:{delay_ms:40,jitter_ms:0,loss_percent:2},combined:{delay_ms:40,jitter_ms:30,distribution:"uniform",loss_percent:2},outage:{delay_ms:40,jitter_ms:0,loss_percent:0,blackhole_percent:100}},
    trials:trials.map((t,i)=>({...t,order:i+1}))};
}

function verifyPlan(plan){
  assert(plan&&typeof plan==="object"&&!Array.isArray(plan),"invalid plan");
  const expected=createPlan({seed:plan.seed,repetitions:plan.repetitions});
  assert(canonical(expected)===canonical(plan),"plan differs from canonical blocked Guest plan");
  return true;
}

export {createPlan,verifyPlan,canonical};
