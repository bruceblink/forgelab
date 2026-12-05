// Offline plan generation/verification only; never launches a process or a Guest.
import {readFileSync,writeFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {createPlan,verifyPlan,canonical} from "./guest-plan.mjs";
const [command,path,seed="20261204",repetitions="20",...extra]=process.argv.slice(2);
try {
  if(!path||extra.length||!["plan","verify"].includes(command))throw new Error("usage: node guest-plan-cli.mjs plan PLAN.json [SEED] [1|20] | verify PLAN.json");
  if(command==="plan"){
    if(!/^\d+$/.test(seed)||!/^\d+$/.test(repetitions))throw new Error("invalid decimal arguments");
    const plan=createPlan({seed:Number(seed),repetitions:Number(repetitions)});
    writeFileSync(path,canonical(plan)+"\n",{flag:"wx"});
  } else if(process.argv.length!==4)throw new Error("verify takes only a plan path");
  const plan=JSON.parse(readFileSync(path,"utf8"));
  verifyPlan(plan);
  console.log(JSON.stringify({execution_state:plan.execution_state,trial_count:plan.trials.length,plan_sha256:createHash("sha256").update(canonical(plan),"utf8").digest("hex")}));
} catch(e){console.error(e.message);process.exitCode=1;}
