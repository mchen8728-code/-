import { useEffect, useRef, useState } from "react";
import { App } from "@capacitor/app";
import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { Download, RefreshCw, ShieldCheck, X } from "lucide-react";

type Release = {tag:string; version:string; build:number; current:number; size:number};
type Phase = "idle"|"checking"|"latest"|"offer"|"downloading"|"verifying"|"permission"|"install"|"error";
const updater=registerPlugin<{
  check():Promise<Release>;
  shortcut():Promise<{requested:boolean}>;
  download(args:{tag:string}):Promise<void>;
  cancel():Promise<void>;
  install(args:{tag:string;settings:boolean}):Promise<{permission:boolean}>;
  addListener(event:"progress"|"shortcut",fn:(data:{percent:number})=>void):Promise<PluginListenerHandle>;
}>("RoomUpdater");
const dismissKey="reading-room:dismissed-update";

export default function NativeUpdatePrompt(){
  const [phase,setPhase]=useState<Phase>("idle");
  const current=useRef<Phase>("idle");
  const pending=useRef(false);
  const manual=useRef(false);
  const settings=useRef(false);
  const cancelled=useRef(false);
  const [release,setRelease]=useState<Release|null>(null);
  const version=useRef<Release|null>(null);
  const [progress,setProgress]=useState(0);
  const [error,setError]=useState("");
  const dialog=useRef<HTMLDialogElement>(null);
  const lastCheck=useRef(0);

  function show(next:Phase){current.current=next; setPhase(next)}
  function fail(e:unknown){
    setError(e instanceof Error&&/[\u4e00-\u9fff]/.test(e.message)?e.message:"更新暂时不可用，请稍后重试。");
    show("error");
  }
  async function check(explicit:boolean){
    if(pending.current){
      if(explicit&&current.current==="idle"){manual.current=true;show("checking")}
      return;
    }
    if(!explicit&&(current.current!=="idle"||Date.now()-lastCheck.current<30*60000))return;
    if(explicit&&current.current!=="idle"&&current.current!=="error"&&current.current!=="latest")return;
    manual.current=explicit;
    pending.current=true;
    lastCheck.current=Date.now();
    if(explicit)show("checking");
    try{
      const r=await updater.check();
      setRelease(r);version.current=r;
      if(r.build<=r.current)show(manual.current?"latest":"idle");
      else if(manual.current||localStorage.getItem(dismissKey)!==r.tag)show("offer");
      else show("idle");
    }catch(e){if(manual.current)fail(e)}
    finally{pending.current=false}
  }
  async function install(openSettings=false){
    if(!version.current||pending.current)return;
    pending.current=true;
    show("verifying");
    settings.current=openSettings;
    try{
      const result=await updater.install({tag:version.current.tag,settings:openSettings});
      settings.current=openSettings&&result.permission;
      show(result.permission?"permission":"install");
    }catch(e){settings.current=false;fail(e)}
    finally{pending.current=false}
  }
  async function download(){
    if(!release||pending.current)return;
    pending.current=true;cancelled.current=false;
    setProgress(0);show("downloading");
    try{
      await updater.download({tag:release.tag});
      pending.current=false;
      if(cancelled.current){show("idle");return}
      if(document.hidden)show("install");
      else await install();
    }catch(e){pending.current=false;if(cancelled.current)show("idle");else fail(e)}
  }
  function close(){
    if(current.current==="downloading"){
      cancelled.current=true;
      void updater.cancel().catch(()=>{});
    }else if(current.current==="checking"){manual.current=false}
    else if(pending.current)return;
    settings.current=false;
    show("idle");
  }
  useEffect(()=>{
    const inspect=()=>void check(true);
    const handles=[
      updater.addListener("progress",({percent})=>{if(current.current==="downloading")setProgress(percent)}),
      updater.addListener("shortcut",inspect),
      App.addListener("resume",()=>{
        if(settings.current&&current.current==="permission"){settings.current=false;void install()}
        else void check(false);
      }),
    ];
    const back=(event:Event)=>{
      if(current.current==="idle")return;
      event.stopImmediatePropagation();
      (event as CustomEvent).detail.handled=true;
      close();
    };
    window.addEventListener("reading-room:check-update",inspect);
    window.addEventListener("reading-room:native-back",back,true);
    void updater.shortcut().then(r=>check(r.requested)).catch(()=>check(false));
    return ()=>{
      window.removeEventListener("reading-room:check-update",inspect);
      window.removeEventListener("reading-room:native-back",back,true);
      handles.forEach(h=>void h.then(v=>v.remove()));
    };
  },[]);
  useEffect(()=>{
    const el=dialog.current;
    if(phase==="idle")el?.close();
    else if(el&&!el.open)el.showModal();
  },[phase]);
  const title={idle:"小屋更新",checking:"正在检查更新",latest:"已是最新版本",offer:"小屋有新版本啦",downloading:progress===100?"正在校验安装包":"正在下载新版",verifying:"正在核对安装包",permission:"允许小屋安装更新",install:"安装包已就绪",error:"更新未完成"}[phase];
  const busy=phase==="checking"||phase==="verifying";
  return <dialog className="room-update" ref={dialog} aria-labelledby="update-title" onCancel={e=>{e.preventDefault();close()}}>
    <header>
      {busy?<RefreshCw className="spin" size={21}/>:phase==="offer"||phase==="downloading"?<Download size={21}/>:<ShieldCheck size={22}/>}
      <h2 id="update-title">{title}</h2>
      {phase!=="verifying"&&<button aria-label={phase==="downloading"?"取消下载":"关闭更新"} onClick={close}><X size={20}/></button>}
    </header>
    <div aria-live="polite">
      {release&&phase==="latest"&&<p>当前版本 {release.version} · 第 {release.current-1000} 版</p>}
      {release&&phase==="offer"&&<><p>{release.version} · 第 {release.build-1000} 版　{(release.size/1048576).toFixed(1)} MB</p><p>小屋会下载并校验新版，再请你确认安装。原有笔记和信件会保留。</p></>}
      {phase==="downloading"&&<><progress aria-label="下载进度" max={100} value={progress}/><p>{progress}%　{progress===100?"正在核对文件和签名":"请保持网络连接"}</p></>}
      {phase==="permission"&&<p>在系统设置中允许「璟璟的共读小屋」安装应用，返回后继续。安装仍需你确认。</p>}
      {phase==="install"&&<p>请在系统安装界面确认更新。如果刚才取消了，可以再点一次安装。</p>}
      {phase==="error"&&<p>{error}</p>}
    </div>
    {!busy&&<footer>
      <button onClick={close}>{phase==="downloading"?"取消下载":phase==="latest"?"知道了":"稍后"}</button>
      {phase==="offer"&&<button className="primary" onClick={()=>void download()}>下载并安装</button>}
      {phase==="permission"&&<button className="primary" onClick={()=>void install(true)}>去设置</button>}
      {phase==="install"&&<button className="primary" onClick={()=>void install()}>继续安装</button>}
      {phase==="error"&&<button className="primary" onClick={()=>void check(true)}>重新检查</button>}
    </footer>}
    {phase==="offer"&&release&&<button className="skip" onClick={()=>{localStorage.setItem(dismissKey,release.tag);close()}}>跳过此版本</button>}
  </dialog>;
}
