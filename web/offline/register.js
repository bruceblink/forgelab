// This file is copied only by the explicit offline artifact builder.
(async()=>{
  const status=document.querySelector("#offline-status"),app=document.querySelector("#app");
  const set=(text)=>{status.textContent=text;};
  const fail=(e)=>{set("Offline preparation failed. Reload online to retry. "+String(e?.message??e));document.documentElement.dataset.offlineState="error";};
  if(!navigator.serviceWorker||!navigator.locks){fail("Service Worker or Web Locks unavailable");return;}
  try{
    let reg=await navigator.serviceWorker.getRegistration("/");
    if(!reg||(!reg.active&&!reg.installing&&!reg.waiting))reg=await navigator.serviceWorker.register("/offline-sw.js",{scope:"/",updateViaCache:"none"});
    const waiting=()=>{if(reg.waiting)set("Update verified. Close all ForgeLab tabs and reopen to activate.");};
    reg.addEventListener("updatefound",()=>{
      const w=reg.installing;
      if(!w)return;
      if(navigator.serviceWorker.controller)set("Downloading and verifying update…");
      w.addEventListener("statechange",()=>{
        if(w.state==="installed")waiting();
        if(w.state==="redundant"&&navigator.serviceWorker.controller)set("Update rejected. Current verified version retained.");
      });
    });
    const controller=navigator.serviceWorker.controller;
    if(!controller){
      set("Downloading and verifying resources. First use requires a network connection.");
      const ready=await new Promise((resolve,reject)=>{
        let timer;
        const failed=()=>{clearTimeout(timer);reject(Error("Installation rejected"));};
        const watch=(w)=>{if(!w)return;if(w.state==="redundant"){failed();return;}w.addEventListener("statechange",()=>{if(w.state==="redundant")failed();});};
        timer=setTimeout(()=>reject(Error("Installation not ready")),180000);
        watch(reg.installing);
        reg.addEventListener("updatefound",()=>watch(reg.installing));
        if(!reg.active&&!reg.waiting&&!reg.installing){failed();return;}
        navigator.serviceWorker.ready.then(value=>{clearTimeout(timer);resolve(value);},failed);
      });
      if(!ready.active)throw Error("No active offline worker");
      set("Verified resources ready. Reopening lab…");
      if(sessionStorage.getItem("forgelab-offline-reloading")==="1"){
        sessionStorage.removeItem("forgelab-offline-reloading");throw Error("Verified worker did not control the next document");
      }
      sessionStorage.setItem("forgelab-offline-reloading","1");location.reload();return;
    }
    sessionStorage.removeItem("forgelab-offline-reloading");
    if(new URL(controller.scriptURL).pathname!=="/offline-sw.js")throw Error("Unexpected service worker");
    const info=await new Promise((resolve,reject)=>{
      const channel=new MessageChannel();
      const timer=setTimeout(()=>{channel.port1.close();reject(Error("Offline controller status unavailable"));},60000);
      channel.port1.onmessage=({data})=>{clearTimeout(timer);channel.port1.close();resolve(data);};
      controller.postMessage({type:"forgelab-offline-status"},[channel.port2]);
    });
    if(info?.ready!==true||info.contract_version!==2||!(/^[a-f0-9]{64}$/.test(info.id)))throw Error("Runner v2 version cache missing or incomplete");
    const entry=app.dataset.offlineEntry;
    if(!/^\/assets\/[A-Za-z0-9_.-]+\.js$/.test(entry??""))throw Error("Invalid entry");
    document.documentElement.dataset.offlineState="ready";
    document.documentElement.dataset.offlineVersion=info.id;
    set("Verified offline version "+info.id.slice(0,12)+".");
    waiting();
    const script=document.createElement("script");script.type="module";script.crossOrigin="anonymous";script.src=entry;
    script.addEventListener("error",()=>fail("Verified application resource unavailable"));
    document.head.append(script);
    // This is only a check, never a forced activation.
    if(navigator.onLine)void reg.update().catch(()=>{});
  }catch(e){fail(e);}
})();
