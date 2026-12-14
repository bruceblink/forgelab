// Browser-side state only. The Keystone API remains the authorization authority.
export type Capabilities={read:boolean;run:boolean;premium:boolean;admin:boolean};
export type KeystoneAccess={authenticated:true;provider:"keystone";userId:string;username:string;roles:string[];plan:"free"|"pro";entitlements:string[];capabilities:Capabilities};
export type KeystoneStatus="signed_out"|"checking"|"authenticated"|"unavailable"|"denied";
export type KeystoneState={status:KeystoneStatus;authenticated:boolean;username:string|undefined;roles:string[];entitlements:string[];plan:string;capabilities:Capabilities;error:string|undefined};
export type BridgeAction="session"|"login"|"logout";
export type BridgeMessage={type:string;authenticated?:boolean;status?:string;errorCode?:string;accessToken?:string;access?:unknown;targetOrigin?:string};
type Transport={
  bridge(action:BridgeAction):Promise<BridgeMessage>;
  access(token:string):Promise<Response>;
  now():number;
  changed():void;
  schedule?(callback:()=>void,delay:number):()=>void;
};
const empty=():Capabilities=>({read:false,run:false,premium:false,admin:false});
const blank=(status:KeystoneStatus="signed_out",error?:string):KeystoneState=>
  ({status,authenticated:false,username:undefined,roles:[],entitlements:[],plan:"guest",capabilities:empty(),error});
const record=(value:unknown):value is Record<string,unknown>=>typeof value==="object"&&value!==null&&!Array.isArray(value);
const strings=(value:unknown):value is string[]=>Array.isArray(value)&&value.every(item=>typeof item==="string");

function parseAccess(value:unknown):KeystoneAccess|undefined{
  if(!record(value)||value.authenticated!==true||value.provider!=="keystone"||
    typeof value.userId!=="string"||!value.userId||typeof value.username!=="string"||
    !strings(value.roles)||!strings(value.entitlements)||
    (value.plan!=="free"&&value.plan!=="pro")||!record(value.capabilities))return;
  const {read,run,premium,admin}=value.capabilities;
  if(typeof read!=="boolean"||typeof run!=="boolean"||typeof premium!=="boolean"||typeof admin!=="boolean")return;
  return {authenticated:true,provider:"keystone",userId:value.userId,username:value.username,
    roles:[...value.roles],entitlements:[...value.entitlements],plan:value.plan,
    capabilities:{read,run,premium,admin}};
}

// Expiry is only a local hint; signature and session are verified by Keystone.
function expiry(token:string){
  try{
    const parts=token.split(".");
    if(parts.length!==3)return 0;
    const value:unknown=JSON.parse(atob(parts[1].replace(/-/g,"+").replace(/_/g,"/")));
    return record(value)&&typeof value.exp==="number"&&Number.isFinite(value.exp)?value.exp*1000:0;
  }catch{return 0}
}
function bridgeFailure(message:BridgeMessage):KeystoneState{
  if(message.status==="signed_out"||message.status==="logged_out")return blank();
  if(message.status==="denied")return blank("denied","permission_denied");
  if(message.status==="unavailable")return blank("unavailable",
    message.errorCode==="authorization_unavailable"?"authorization_unavailable":"service_unavailable");
  if(message.status==="popup_blocked")return blank("unavailable","popup_blocked");
  if(message.status==="timeout")return blank("unavailable","bridge_timeout");
  return blank("unavailable","bridge_invalid");
}
async function accessFailure(response:Response):Promise<KeystoneState>{
  if(response.status===401)return blank();
  if(response.status===403)return blank("denied","permission_denied");
  let code:unknown;
  try{const body:unknown=await response.json();if(record(body)&&record(body.error))code=body.error.code}
  catch{/* Malformed failures never grant access. */}
  return blank("unavailable",response.status===503&&code==="authorization_unavailable"?
    "authorization_unavailable":"service_unavailable");
}

export function createKeystoneAuth(transport:Transport){
  let state=blank(),token:string|undefined,expiresAt=0,generation=0;
  let pending:Promise<void>|undefined,pendingAction:BridgeAction|undefined;
  let locallySignedOut=false,cancelExpiry:(()=>void)|undefined;

  function publish(next:KeystoneState,nextToken?:string,nextExpiry=0){
    cancelExpiry?.();cancelExpiry=undefined;
    state=next;token=nextToken;expiresAt=nextExpiry;
    if(nextToken&&transport.schedule){
      const id=generation;
      cancelExpiry=transport.schedule(()=>{
        if(id===generation&&token===nextToken)publish(blank("unavailable","session_expired"));
      },Math.max(0,Math.min(2_147_483_647,nextExpiry-transport.now())));
    }
    transport.changed();
  }

  // Only the current operation may publish state; late replies cannot restore privileges.
  function exchange(action:BridgeAction):Promise<void>{
    if(action==="session"&&locallySignedOut)return Promise.resolve();
    if(action==="session"&&pending)return pending;
    if(action==="login"&&pendingAction==="logout"&&pending)return pending;
    if(action==="logout")locallySignedOut=true;
    if(action==="login")locallySignedOut=false;
    const id=++generation;
    publish(blank("checking"));
    const run=async()=>{
      try{
        const message=await transport.bridge(action);
        if(id!==generation)return;
        if(action==="logout"){
          publish(message.status==="logged_out"&&message.authenticated===false?
            blank():blank("unavailable","logout_unconfirmed"));return;
        }
        if(message.authenticated!==true||message.status!=="authenticated"){
          publish(bridgeFailure(message));return;
        }
        const candidate=message.accessToken,bridgeAccess=parseAccess(message.access);
        if(typeof candidate!=="string"||!candidate||!bridgeAccess){
          publish(blank("unavailable","bridge_invalid"));return;
        }
        const deadline=expiry(candidate);
        if(deadline<=transport.now()){publish(blank("unavailable","bridge_invalid"));return}
        // Never publish bridge privileges before the live REST check succeeds.
        const response=await transport.access(candidate);
        if(id!==generation)return;
        if(!response.ok){
          const failure=await accessFailure(response);
          if(id===generation)publish(failure);
          return;
        }
        const body:unknown=await response.json();
        if(id!==generation)return;
        const access=record(body)&&body.success===true?parseAccess(body.data):undefined;
        if(!access||access.userId!==bridgeAccess.userId||deadline<=transport.now()){
          publish(blank("unavailable","access_invalid"));return;
        }
        publish({status:"authenticated",authenticated:true,username:access.username,roles:access.roles,
          entitlements:access.entitlements,plan:access.plan,capabilities:access.capabilities,error:undefined},candidate,deadline);
      }catch{
        if(id===generation)publish(blank("unavailable",action==="logout"?"logout_unconfirmed":"service_unavailable"));
      }
    };
    const task=run().finally(()=>{
      if(id===generation){pending=undefined;pendingAction=undefined}
    });
    pending=task;pendingAction=action;
    return task;
  }
  return {
    snapshot:()=>{
      if(token&&expiresAt<=transport.now())return blank("unavailable","session_expired");
      return {...state,roles:[...state.roles],entitlements:[...state.entitlements],capabilities:{...state.capabilities}};
    },
    initialize:()=>exchange("session"),
    login:()=>exchange("login"),
    logout:()=>exchange("logout"),
    async getAccessToken(){
      if(locallySignedOut)throw Error("Keystone session is not authenticated");
      if(!token||expiresAt-transport.now()<30_000){
        const wait=pending??exchange("session"),id=generation;
        await wait;
        if(id!==generation)throw Error("Keystone session operation superseded");
      }
      if(!token||!state.authenticated||expiresAt<=transport.now())
        throw Error(state.error??"Keystone session is not authenticated");
      return token;
    }
  };
}
