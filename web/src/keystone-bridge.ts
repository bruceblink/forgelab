import type {BridgeAction,BridgeMessage} from "./keystone-auth";

const TYPE="keystone-forgelab-session";
const failure=(status:string):BridgeMessage=>({type:TYPE,authenticated:false,status});

// One exchange owns its source window, listener and timeout.
export function createKeystoneBridge(origin:string){
  let expected:URL;
  try{expected=new URL(origin)}catch{return (_action:BridgeAction)=>Promise.resolve(failure("unavailable"))}
  if(expected.protocol!=="https:"||expected.username||expected.password||
    expected.pathname!=="/"||expected.search||expected.hash)
    return (_action:BridgeAction)=>Promise.resolve(failure("unavailable"));
  let cancel:(()=>void)|undefined;
  return function request(action:BridgeAction):Promise<BridgeMessage>{
    cancel?.();
    return new Promise(resolve=>{
      let frame:HTMLIFrameElement|undefined,popup:Window|null|undefined,timer:number|undefined;
      let settled=false;
      function settle(message:BridgeMessage){
        if(settled)return;
        settled=true;
        window.removeEventListener("message",receive);
        if(timer!==undefined)window.clearTimeout(timer);
        frame?.remove();
        if(popup&&message.status!=="authenticated"){try{popup.close()}catch{/* best effort */}}
        if(cancel===abort)cancel=undefined;
        resolve(message);
      }
      function abort(){settle(failure("superseded"))}
      function receive(event:MessageEvent){
        const source=popup??frame?.contentWindow;
        if(event.origin!==expected.origin||!source||event.source!==source)return;
        const message=event.data as BridgeMessage;
        if(!message||message.type!==TYPE||message.targetOrigin!==window.location.origin)return;
        settle(message);
      }
      cancel=abort;
      window.addEventListener("message",receive);
      try{
        if(action==="login"){
          popup=window.open(`${expected.origin}/login?${new URLSearchParams({forgelab_origin:window.location.origin})}`,
            "_blank","popup,width=520,height=760");
          if(!popup){settle(failure("popup_blocked"));return}
        }else{
          frame=document.createElement("iframe");
          frame.hidden=true;frame.title="Keystone session bridge";
          frame.src=`${expected.origin}/forgelab/session?${new URLSearchParams({target_origin:window.location.origin,...(action==="logout"?{action}:{})})}`;
          document.body.append(frame);
        }
        timer=window.setTimeout(()=>settle(failure("timeout")),action==="login"?300_000:5_000);
      }catch{settle(failure("unavailable"))}
    });
  };
}
