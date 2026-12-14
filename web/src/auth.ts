import {createAuth0Client,type Auth0Client,type User} from "@auth0/auth0-spa-js";
import {createKeystoneAuth,type Capabilities,type KeystoneStatus} from "./keystone-auth";
import {createKeystoneBridge} from "./keystone-bridge";

const CLAIM_NAMESPACE="https://forgelab.likanug.top/";
const keystoneOrigin=((import.meta.env.VITE_KEYSTONE_ORIGIN as string|undefined)||(import.meta.env.VITE_KEYSTONE_API_BASE as string|undefined))?.replace(/\/$/,"");
const auth0Domain=import.meta.env.VITE_AUTH0_DOMAIN as string|undefined;
const auth0ClientId=import.meta.env.VITE_AUTH0_CLIENT_ID as string|undefined;
const auth0Audience=import.meta.env.VITE_AUTH0_AUDIENCE as string|undefined;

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
  status?:KeystoneStatus;
};

let client:Auth0Client|undefined;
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

const authListeners=new Set<()=>void>();
function notifyAuth(){for(const listener of authListeners)listener()}
export function onAuthChange(listener:()=>void){
  authListeners.add(listener);
  return ()=>authListeners.delete(listener);
}
const keystone=keystoneOrigin?createKeystoneAuth({
  bridge:createKeystoneBridge(keystoneOrigin),
  access:token=>fetch(`${keystoneOrigin}/api/v1/forgelab/access`,{
    headers:{authorization:`Bearer ${token}`},cache:"no-store",signal:AbortSignal.timeout(10_000)
  }),
  now:()=>Date.now(),
  changed:notifyAuth,
  schedule:(callback,delay)=>{const timer=window.setTimeout(callback,delay);return ()=>window.clearTimeout(timer)}
}):undefined;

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

export async function initializeAuth(){
  if(keystone){await keystone.initialize();return getAuthSnapshot()}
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

export function getAuthSnapshot():AuthSnapshot{return keystone?{...snapshot,...keystone.snapshot(),provider:"keystone",user:undefined}:snapshot;}
export function isAuthConfigured(){return snapshot.configured;}
export function hasRole(role:string){const current=getAuthSnapshot();return current.authenticated&&(role==="admin"?current.capabilities.admin:current.roles.includes(role));}
export function hasEntitlement(entitlement:string){const current=getAuthSnapshot();return current.authenticated&&(entitlement==="pro"?current.capabilities.premium:current.entitlements.includes(entitlement));}

export async function login(){
  if(keystone)return keystone.login();
  if(!client)throw Error("Auth0 is not configured");
  await client.loginWithRedirect({authorizationParams:{redirect_uri:window.location.origin}});
}

export function logout(){
  if(keystone){void keystone.logout();return;}
  if(!client)return;
  client.logout({logoutParams:{returnTo:window.location.origin}});
}

export async function getAccessToken(){
  if(keystone)return keystone.getAccessToken();
  if(!client||!auth0Audience)throw Error("Auth0 API audience is not configured");
  return client.getTokenSilently({authorizationParams:{audience:auth0Audience}});
}
