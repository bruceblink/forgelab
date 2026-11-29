import {createAuth0Client,type Auth0Client,type User} from "@auth0/auth0-spa-js";

const CLAIM_NAMESPACE="https://forgelab.likanug.top/";
const domain=import.meta.env.VITE_AUTH0_DOMAIN as string|undefined;
const clientId=import.meta.env.VITE_AUTH0_CLIENT_ID as string|undefined;
const audience=import.meta.env.VITE_AUTH0_AUDIENCE as string|undefined;

export type AuthSnapshot={
  configured:boolean;
  authenticated:boolean;
  user:User|undefined;
  roles:string[];
  entitlements:string[];
  plan:string;
  error:string|undefined;
};

let client:Auth0Client|undefined;
let snapshot:AuthSnapshot={configured:Boolean(domain&&clientId),authenticated:false,user:undefined,roles:[],entitlements:[],plan:"guest",error:undefined};

function claimList(user:User|undefined,name:string){
  const value=user?.[CLAIM_NAMESPACE+name] as unknown;
  return Array.isArray(value)?value.filter((item):item is string=>typeof item==="string"):[];
}

function updateSnapshot(user:User|undefined){
  const roles=claimList(user,"roles");
  const entitlements=claimList(user,"entitlements");
  const plan=typeof user?.[CLAIM_NAMESPACE+"plan"]==="string"?String(user[CLAIM_NAMESPACE+"plan"]):entitlements.includes("pro")?"pro":"free";
  snapshot={...snapshot,authenticated:Boolean(user),user,roles,entitlements,plan,error:undefined};
}

export async function initializeAuth(){
  if(!snapshot.configured)return snapshot;
  try{
    client=await createAuth0Client({
      domain:domain!,
      clientId:clientId!,
      cacheLocation:"memory",
      useRefreshTokens:true,
      authorizationParams:{redirect_uri:window.location.origin,scope:"openid profile email offline_access",...(audience?{audience}: {})}
    });
    const params=new URLSearchParams(window.location.search);
    if(params.has("code")&&params.has("state")){
      await client.handleRedirectCallback();
      window.history.replaceState({},document.title,window.location.pathname+window.location.hash);
    }
    updateSnapshot(await client.getUser());
  }catch(error){snapshot={...snapshot,error:String(error)};}
  return snapshot;
}

export function getAuthSnapshot(){return snapshot;}
export function isAuthConfigured(){return snapshot.configured;}
export function hasRole(role:string){return !snapshot.configured||snapshot.roles.includes(role);}
export function hasEntitlement(entitlement:string){return !snapshot.configured||snapshot.entitlements.includes(entitlement);}
export async function login(){
  if(!client)throw Error("Auth0 is not configured");
  await client.loginWithRedirect({authorizationParams:{redirect_uri:window.location.origin}});
}
export function logout(){
  if(!client) return;
  client.logout({logoutParams:{returnTo:window.location.origin}});
}
export async function getAccessToken(){
  if(!client||!audience)throw Error("Auth0 API audience is not configured");
  return client.getTokenSilently({authorizationParams:{audience}});
}
