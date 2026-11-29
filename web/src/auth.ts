import {createAuth0Client,type Auth0Client,type User} from "@auth0/auth0-spa-js";

const CLAIM_NAMESPACE="https://forgelab.likanug.top/";
const keystoneOrigin=((import.meta.env.VITE_KEYSTONE_ORIGIN as string|undefined)||(import.meta.env.VITE_KEYSTONE_API_BASE as string|undefined))?.replace(/\/$/,"");
const auth0Domain=import.meta.env.VITE_AUTH0_DOMAIN as string|undefined;
const auth0ClientId=import.meta.env.VITE_AUTH0_CLIENT_ID as string|undefined;
const auth0Audience=import.meta.env.VITE_AUTH0_AUDIENCE as string|undefined;

type Capabilities={read:boolean;run:boolean;premium:boolean;admin:boolean};
type KeystoneAccess={authenticated:boolean;provider:string;userId:string;username:string;roles:string[];plan:string;entitlements:string[];capabilities:Capabilities};

export type AuthSnapshot={
  configured:boolean;
  authenticated:boolean;
  provider:"keystone"|"auth0"|"guest";
  user:User|undefined;
  username:string|undefined;
  roles:string[];
  entitlements:string[];
  plan:string;
  capabilities:Capabilities;
  error:string|undefined;
};

let client:Auth0Client|undefined;
let accessToken:string|undefined;
let accessTokenExpiresAt=0;
let bridgeListenerInstalled=false;
const emptyCapabilities:Capabilities={read:false,run:false,premium:false,admin:false};
let snapshot:AuthSnapshot={
  configured:Boolean(keystoneOrigin||auth0Domain&&auth0ClientId),
  authenticated:false,
  provider:keystoneOrigin?"keystone":auth0Domain&&auth0ClientId?"auth0":"guest",
  user:undefined,
  username:undefined,
  roles:[],
  entitlements:[],
  plan:"guest",
  capabilities:emptyCapabilities,
  error:undefined
};

function sameOrigin(candidate:string, expected:string){
  try{
    const candidateUrl=new URL(candidate);
    const expectedUrl=new URL(expected);
    return candidateUrl.protocol==="https:"&&candidateUrl.origin===expectedUrl.origin;
  }catch{return false;}
}

function claimList(user:User|undefined,name:string){
  const value=user?.[CLAIM_NAMESPACE+name] as unknown;
  return Array.isArray(value)?value.filter((item):item is string=>typeof item==="string"):[];
}

function updateAuth0Snapshot(user:User|undefined){
  const roles=claimList(user,"roles");
  const entitlements=claimList(user,"entitlements");
  const plan=typeof user?.[CLAIM_NAMESPACE+"plan"]==="string"?String(user[CLAIM_NAMESPACE+"plan"]):entitlements.includes("pro")?"pro":"free";
  snapshot={...snapshot,authenticated:Boolean(user),provider:"auth0",user,username:user?.name||user?.email,roles,entitlements,plan,error:undefined};
}

function applyKeystoneAccess(access:KeystoneAccess){
  snapshot={
    ...snapshot,
    authenticated:access.authenticated,
    provider:"keystone",
    user:undefined,
    username:access.username,
    roles:Array.isArray(access.roles)?access.roles:[],
    entitlements:Array.isArray(access.entitlements)?access.entitlements:[],
    plan:access.plan||"free",
    capabilities:{...emptyCapabilities,...access.capabilities},
    error:undefined
  };
}

function setKeystoneToken(token:string|undefined){
  accessToken=token;
  accessTokenExpiresAt=0;

  if(!token)return;

  try{
    const payload=JSON.parse(atob(token.split(".")[1].replace(/-/g,"+").replace(/_/g,"/"))) as {exp?:number};
    accessTokenExpiresAt=typeof payload.exp==="number"?payload.exp*1000:0;
  }catch{
    accessTokenExpiresAt=0;
  }
}

type BridgeMessage={type:string;authenticated?:boolean;status?:string;accessToken?:string;access?:KeystoneAccess;targetOrigin?:string};
const bridgeWaiters:Array<(message:BridgeMessage)=>void>=[];

function installBridgeListener(){
  if(bridgeListenerInstalled||!keystoneOrigin)return;
  bridgeListenerInstalled=true;
  window.addEventListener("message",event=>{
    if(!sameOrigin(event.origin,keystoneOrigin!))return;
    const message=event.data as BridgeMessage;
    if(!message||message.type!=="keystone-forgelab-session"||message.targetOrigin!==window.location.origin)return;
    const waiter=bridgeWaiters.shift();
    waiter?.(message);
  });
}

function requestBridge(action="session"){
  if(!keystoneOrigin)return Promise.resolve<BridgeMessage>({type:"keystone-forgelab-session",authenticated:false,status:"unconfigured"});
  installBridgeListener();
  return new Promise<BridgeMessage>(resolve=>{
    let settled=false;
    const settle=(message:BridgeMessage)=>{if(settled)return;settled=true;resolve(message);};
    bridgeWaiters.push(settle);
    const frame=document.createElement("iframe");
    frame.hidden=true;
    frame.title="Keystone session bridge";
    frame.src=`${keystoneOrigin}/forgelab/session?${new URLSearchParams({target_origin:window.location.origin,...(action==="logout"?{action}: {})})}`;
    document.body.append(frame);
    const timer=window.setTimeout(()=>{const index=bridgeWaiters.indexOf(settle);if(index>=0)bridgeWaiters.splice(index,1);settle({type:"keystone-forgelab-session",authenticated:false,status:"timeout"});frame.remove();},5000);
    bridgeWaiters[bridgeWaiters.length-1]=(message)=>{window.clearTimeout(timer);settle(message);frame.remove();};
  });
}

async function loadKeystoneAccess(){
  if(!keystoneOrigin||!accessToken)return;
  const response=await fetch(`${keystoneOrigin}/api/v1/forgelab/access`,{headers:{authorization:`Bearer ${accessToken}`},cache:"no-store"});
  if(!response.ok)throw new Error(`Keystone access request failed (${response.status})`);
  const body=await response.json() as {data:KeystoneAccess};
  applyKeystoneAccess(body.data);
}

async function initializeKeystone(){
  const message=await requestBridge();
  setKeystoneToken(message.accessToken);
  if(message.authenticated&&message.access){
    applyKeystoneAccess(message.access);
    try{await loadKeystoneAccess();}catch(error){snapshot={...snapshot,error:String(error)};}
  }else{
    snapshot={...snapshot,authenticated:false,provider:"keystone",username:undefined,roles:[],entitlements:[],plan:"guest",capabilities:emptyCapabilities,error:undefined};
  }
  return snapshot;
}

export async function initializeAuth(){
  if(keystoneOrigin)return initializeKeystone();
  if(!auth0Domain||!auth0ClientId)return snapshot;
  try{
    client=await createAuth0Client({
      domain:auth0Domain,
      clientId:auth0ClientId,
      cacheLocation:"memory",
      useRefreshTokens:true,
      authorizationParams:{redirect_uri:window.location.origin,scope:"openid profile email offline_access",...(auth0Audience?{audience:auth0Audience}: {})}
    });
    const params=new URLSearchParams(window.location.search);
    if(params.has("code")&&params.has("state")){
      await client.handleRedirectCallback();
      window.history.replaceState({},document.title,window.location.pathname+window.location.hash);
    }
    updateAuth0Snapshot(await client.getUser());
  }catch(error){snapshot={...snapshot,error:String(error)};}
  return snapshot;
}

export function getAuthSnapshot(){return snapshot;}
export function isAuthConfigured(){return snapshot.configured;}
export function hasRole(role:string){return role==="admin"?snapshot.capabilities.admin:snapshot.roles.includes(role);}
export function hasEntitlement(entitlement:string){return entitlement==="pro"?snapshot.capabilities.premium:snapshot.entitlements.includes(entitlement);}

export async function login(){
  if(keystoneOrigin){
    installBridgeListener();
    const popup=window.open(`${keystoneOrigin}/login?${new URLSearchParams({forgelab_origin:window.location.origin})}`,"keystone-forgelab-login","popup,width=520,height=760");
    if(!popup)throw new Error("The browser blocked the Keystone login window");
    const message=await new Promise<BridgeMessage>(resolve=>bridgeWaiters.push(resolve));
    setKeystoneToken(message.accessToken);
    if(message.authenticated&&message.access){applyKeystoneAccess(message.access);await loadKeystoneAccess();}
    return;
  }
  if(!client)throw Error("Auth0 is not configured");
  await client.loginWithRedirect({authorizationParams:{redirect_uri:window.location.origin}});
}

export function logout(){
  if(keystoneOrigin){
    void requestBridge("logout").finally(()=>{setKeystoneToken(undefined);snapshot={...snapshot,authenticated:false,username:undefined,roles:[],entitlements:[],plan:"guest",capabilities:emptyCapabilities,error:undefined};});
    return;
  }
  if(!client)return;
  client.logout({logoutParams:{returnTo:window.location.origin}});
}

export async function getAccessToken(){
  if(keystoneOrigin){
    if(!accessToken||accessTokenExpiresAt>0&&accessTokenExpiresAt-Date.now()<30_000){
      const message=await requestBridge();
      setKeystoneToken(message.accessToken);
      if(message.authenticated&&message.access){applyKeystoneAccess(message.access);await loadKeystoneAccess();}
    }
    if(!accessToken)throw Error("Keystone session is not authenticated");
    return accessToken;
  }
  if(!client||!auth0Audience)throw Error("Auth0 API audience is not configured");
  return client.getTokenSilently({authorizationParams:{audience:auth0Audience}});
}
