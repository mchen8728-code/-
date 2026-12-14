"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Mail, KeyRound, ArrowUpRight, RefreshCw, Send, X, BookOpen, PenLine, Settings2, ChevronLeft } from "lucide-react";
import { apiFetch } from "@/lib/platform";
import { deviceProof, type PageMark, type Letter, type Prefs } from "@/lib/ling-proof";
import { rememberCoRead } from "@/lib/local-reading";
import "./ling-mail.css";

const keyName="reading-room:ling:device";
const seenKey="reading-room:ling:seen";
const emptyPage:PageMark={book:"",title:"",author:"",chapter:"",mark:"",quote:"",note:""};
const stamp=(time:number)=>new Date(time).toLocaleString("zh-CN",{month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit"});
type Result={letters:Letter[];more:boolean;latest:number;preferences:Prefs;topic:string;error?:string};
class Locked extends Error {}
async function request(payload:object, device=localStorage.getItem(keyName)){
  if(!device)throw new Locked();
  const r=await apiFetch("/api/ling",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json","X-Reading-Device":device},body:JSON.stringify(payload),signal:AbortSignal.timeout(16000)});
  if(r.status===401)throw new Locked();
  const data=await r.json() as Result;
  if(!r.ok)throw new Error(data.error||"暂时连不上信箱，请重试");
  return data;
}
async function unlock(key:string){
  const device=crypto.randomUUID().replaceAll("-","")+crypto.randomUUID().replaceAll("-","");
  if(/^ling-/i.test(key)){
    const code=key.replace(/[\s\u200b-\u200d\ufeff]/g,"").toLowerCase();
    if(!/^ling-[a-f0-9]{32}$/.test(code))throw Error("配对码不完整，请用绑定页的复制按钮重新复制。");
    await request({op:"pair",proof:await deviceProof(code,device,0)},device);
  }else{
    const stamp=Date.now();
    await request({op:"connect",proof:key?await deviceProof(key,device,stamp):"",stamp},device);
  }
  localStorage.setItem(keyName,device);localStorage.removeItem(keyName+":loggedOut");
}
async function topicOf(page:PageMark) {
  if(page.mark==="welcome")return "welcome";
  const bytes=new TextEncoder().encode(JSON.stringify([page.book,page.mark]));
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),b=>b.toString(16).padStart(2,"0")).join("");
}
const isPick=(l:Letter)=>l.parent?.startsWith("pick-");
export function usePageComments(book:string){
  const [messages,setMessages]=useState<Map<string,Letter>>(()=>new Map());
  useEffect(()=>{
    let alive=true,version=0;
    setMessages(new Map());
    async function load(){
      if(!book||document.hidden)return;
      const n=++version;
      try{
        const r=await request({op:"margins",book});
        if(!alive||n!==version)return;
        const result=new Map<string,Letter>();
        for(const l of r.letters)if(l.role==="ling"&&l.page.book===book)result.set(l.page.mark,l);
        setMessages(result);
      }catch(e){if(alive&&n===version&&e instanceof Locked)setMessages(new Map())}
    }
    void load();
    const timer=setInterval(load,90000);
    document.addEventListener("visibilitychange",load);
    window.addEventListener("reading-room:mail-change",load);
    return ()=>{alive=false;clearInterval(timer);document.removeEventListener("visibilitychange",load);window.removeEventListener("reading-room:mail-change",load)};
  },[book]);
  return messages;
}
export function PageComment({letter,book}:{letter?:Letter;book:string}){
  if(!letter||letter.page.book!==book)return null;
  return <aside className="lm-margin">
    <div><span>{isPick(letter)?"小令偷偷翻书":"小令的回信"}</span><time>{stamp(letter.created)}</time></div>
    <p>{letter.body}</p>
    <LingMail page={letter.page} inline/>
  </aside>
}
type Entry={inline?:boolean;page?:PageMark; question?:string; sent?:()=>void};
export default function LingMail({page,question,sent,inline}:Entry){
  const [open,setOpen]=useState(false);
  const [fresh,setFresh]=useState(false);
  useEffect(()=>{
    if(page||open)return;
    let alive=true;
    const check=async()=>{
      if(document.hidden||!localStorage.getItem(keyName)){setFresh(false);return}
      try{const r=await request({op:"list"});if(alive)setFresh(r.latest>Number(localStorage.getItem(seenKey)))}catch{}
    };
    void check();
    const timer=setInterval(check,90000);
    document.addEventListener("visibilitychange",check);
    return ()=>{alive=false;clearInterval(timer);document.removeEventListener("visibilitychange",check)};
  },[page,open]);
  return <>
    {page?<button className={inline?"lm-reply":"lm-invite"} type="button" onClick={()=>setOpen(true)}><Mail size={inline?15:18}/>{inline?"回复小令":"递给小令 · 查看回信"}</button>
      :<button className="lm-door" type="button" onClick={()=>setOpen(true)} aria-label={fresh?"小令有新回信":"小令的信箱"}><Mail size={22}/>{fresh&&<i/>}</button>}
    {open&&createPortal(<Mailbox page={page} question={question} sent={sent} close={()=>{setOpen(false);if(page)window.dispatchEvent(new Event("reading-room:mail-change"))}}/>,document.body)}
  </>;
}

function Mailbox({page,question,sent,close}:Entry&{close:()=>void}){
  const ref=useRef<HTMLDialogElement>(null);
  const list=useRef<HTMLDivElement>(null);
  const attempt=useRef({content:"",id:""});
  const gen=useRef(0);
  const [status,setStatus]=useState<"loading"|"locked"|"ready"|"failed">("loading");
  const [view,setView]=useState<"box"|"thread"|"prefs">(page?"thread":"box");
  const [active,setActive]=useState<PageMark>(page||emptyPage);
  const [draft,setDraft]=useState(question||"");
  const [letters,setLetters]=useState<Letter[]>([]);
  const [more,setMore]=useState(false);
  const [prefs,setPrefs]=useState<Prefs>({since:0,checked:null,failed:null});
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [key,setKey]=useState("");
  const [pairMode,setPairMode]=useState(true);
  const [seen,setSeen]=useState(()=>Number(localStorage.getItem(seenKey)));
  function fail(e:unknown){
    if(e instanceof Locked){setStatus("locked");setLetters([]);setError("");return}
    setError(e instanceof Error&&/[\u4e00-\u9fff]/.test(e.message)?e.message:"暂时连不上信箱，请检查网络后重试");
    setStatus(v=>v==="loading"?"failed":v);
  }
  async function read(target?:PageMark,before?:number,background=false){
    const n=++gen.current;
    if(!background){setBusy(true);setError("")}
    try{
      const topic=target?await topicOf(target):undefined;
      const r=await request({op:"list",topic,before});
      if(gen.current!==n)return;
      setLetters(old=>before?[...old,...r.letters]:r.letters);
      setPrefs(r.preferences);setMore(r.more);setStatus("ready");
      if(!before&&!target)localStorage.setItem(seenKey,String(r.latest));
      if(target&&!before&&!background)requestAnimationFrame(()=>{if(list.current)list.current.scrollTop=list.current.scrollHeight});
    }catch(e){if(gen.current===n)fail(e)}
    finally{if(gen.current===n)setBusy(false)}
  }
  async function connect(secret:string){
    setBusy(true);setError("");
    try{
      await unlock(secret.trim());setKey("");
      await read(view==="thread"?active:undefined);
    }catch(e){
      fail(e);setStatus("locked");
      if(e instanceof Locked&&secret)setError(/^ling-/i.test(secret)?"配对码无效或已使用，请重新生成。":"请核对信箱绑定的微信读书 Key。")
    }
    finally{setBusy(false)}
  }
  useEffect(()=>{
    const dialog=ref.current!;
    dialog.showModal();
    const overflow=document.body.style.overflow;
    document.body.style.overflow="hidden";
    if(localStorage.getItem(keyName))void read(page);
    else if(localStorage.getItem(keyName+":loggedOut"))setStatus("locked");
    else void connect("");
    return ()=>{dialog.close();document.body.style.overflow=overflow;gen.current++};
  },[]);
  function back(){
    if(busy)return;
    if(view==="box"||status!=="ready"||(page&&view==="thread")){close();return}
    setView("box");setNotice("");setDraft("");setLetters([]);void read();
  }
  useEffect(()=>{
    const nativeBack=(event:Event)=>{event.stopImmediatePropagation();(event as CustomEvent).detail.handled=true;back()};
    window.addEventListener("reading-room:native-back",nativeBack,true);
    return ()=>window.removeEventListener("reading-room:native-back",nativeBack,true);
  });
  useEffect(()=>{
    if(status!=="ready"||busy||view==="prefs"||letters.length>40)return;
    const poll=()=>{if(!document.hidden)void read(view==="thread"?active:undefined,undefined,true)};
    const timer=setInterval(poll,60000);
    document.addEventListener("visibilitychange",poll);
    return ()=>{clearInterval(timer);document.removeEventListener("visibilitychange",poll)};
  },[active,view,status,busy,letters.length]);
  function thread(p:PageMark){
    setView("thread");setActive(p);setDraft("");setLetters([]);setNotice("");void read(p);
  }
  async function send(){
    if(busy)return;
    setBusy(true);setError("");setNotice("");
    const content=JSON.stringify([active,draft]);
    if(attempt.current.content!==content)attempt.current={content,id:crypto.randomUUID()};
    try{
      await request({op:"send",page:active,body:draft,id:attempt.current.id});
      setDraft("");attempt.current={content:"",id:""};
      setNotice("已寄出，回信会留在这一页。");
      sent?.();
      if(active.book)rememberCoRead({bookId:active.book,title:active.title,author:active.author});
      await read(active);
    }catch(e){fail(e)}finally{setBusy(false)}
  }
  async function settings(logout=false, revisit=false){
    setBusy(true);setError("");
    try{
      if(logout){
        await request({op:"logout"});localStorage.removeItem(keyName);localStorage.setItem(keyName+":loggedOut","1");localStorage.removeItem(seenKey);close();
      }else setPrefs((await request(revisit?{op:"revisit",enabled:!prefs.revisit}:{op:"auto",enabled:!prefs.since})).preferences);
    }catch(e){fail(e)}finally{setBusy(false)}
  }
  const inThread=view==="thread";
  const canSend=draft.trim()||((active.note||active.quote)&&!letters.length);
  const title=inThread?(active.title?"《"+active.title+"》":"写给小令"):view==="box"?"小令的信箱":"共读设置";
  const older=more&&letters.length>0&&<button type="button" className="lm-text" disabled={busy} onClick={()=>void read(inThread?active:undefined,letters.at(-1)?.seq)}>查看更早的信</button>;
  return <dialog ref={ref} className="lm" aria-labelledby="lm-title" onCancel={e=>{e.preventDefault();back()}} onClick={e=>{if(e.target===ref.current&&!busy)close()}}>
    <div className="lm-paper">
      <header>
        {view!=="box"&&!page&&status==="ready"&&<button type="button" onClick={back} aria-label="回到信箱"><ChevronLeft/></button>}
        <div><small>璟璟与小令 · 共读手札</small><h2 id="lm-title">{title}</h2></div>
        {status==="ready"&&view!=="prefs"&&<button type="button" disabled={busy} aria-label="收取回信" onClick={()=>void read(inThread?active:undefined)}><RefreshCw size={18} className={busy?"spin":""}/></button>}
        {view==="box"&&status==="ready"&&<button type="button" aria-label="共读设置" disabled={busy} onClick={()=>setView("prefs")}><Settings2 size={20}/></button>}
        <button type="button" aria-label="关闭信箱" onClick={close}><X size={21}/></button>
      </header>
      <a className="lm-binding" href="https://jingjing-weread-room.mchen8728.chatgpt.site/mailbox" target="_blank" rel="noopener noreferrer">
        <KeyRound size={17}/><strong>信箱绑定</strong><span>获取配对码 · 管理 Key</span><ArrowUpRight size={17}/>
      </a>
      <div className="lm-content" ref={list}>
        {status==="loading"&&<p>正在收信…</p>}
        {status==="failed"&&<button className="lm-text" type="button" onClick={()=>void read(inThread?active:undefined)}>重新收信</button>}
        {(status==="locked"||status==="failed")&&<form onSubmit={e=>{e.preventDefault();void connect(key)}}>
          <div className="lm-method" role="group" aria-label="验证方式">
            {[true,false].map(pair=><button key={String(pair)} type="button" disabled={busy} aria-pressed={pairMode===pair}
              onClick={()=>{setPairMode(pair);setKey("");setError("")}}>{pair?"一次性配对码":"微信读书 Key"}</button>)}
          </div>
          <p>{pairMode?"无需接入微信读书。点上方「信箱绑定」，登录后生成配对码，再回到这里粘贴。":"使用已在「信箱绑定」里验证的微信读书 API Key。只想收发信可以用配对码。"}</p>
          <input type="password" value={key} autoComplete="off" autoCapitalize="none" spellCheck={false}
            aria-label={pairMode?"一次性配对码":"微信读书 API Key"} placeholder={pairMode?"粘贴 ling- 开头的配对码":"粘贴已绑定的微信读书 Key"}
            onChange={e=>{const value=e.target.value;setKey(value);setError("");if(/^ling-/i.test(value.trim()))setPairMode(true);else if(/^(Bearer +)?wrk-/i.test(value.trim()))setPairMode(false)}}/>
          <button type="submit" className="lm-action" disabled={busy||!key.trim()}>{busy?"正在验证…":"打开私人信箱"}</button>
          <small>{pairMode?"配对码 10 分钟内有效，只能用一次。":"请勿把 Key 发到聊天里。"}本机验证有效期为 180 天。</small>
        </form>}
        {status==="ready"&&view==="prefs"&&<>
          <section className="lm-revisit">
            <h3>小令偷偷翻书</h3>
            <p>每天随机翻看 1～3 条旧笔记或划线。小令会在原文下留言，也会寄到信箱。聊过的段落会跳过，没有合适的就歇一天。</p>
            <button type="button" className="lm-action" role="switch" aria-label="小令偷偷翻书" aria-checked={!!prefs.revisit} disabled={busy} onClick={()=>void settings(false,true)}>{prefs.revisit?"偷偷翻书已开启 · 点击关闭":"开启偷偷翻书"}</button>
            <small>{prefs.revisit?(prefs.revisitFailed?"上次没能读取笔记，请检查信箱绑定的 Key。":prefs.revisitChecked?"上次翻书 "+stamp(prefs.revisitChecked):"等下一次收信时翻书。"):"已停下，之前的留言会保留。"}</small>
          </section>
          <h3>让小令主动读新笔记</h3>
          <p>收发信无需微信读书。自动共读需先在「信箱绑定」里绑定 Key。开启后，从此刻起，每轮查看微信读书「我的笔记」前 5 本书各自最近 20 条想法。新想法、对应摘录和章节会存入私人信箱，小令会主动留评。此开关只管新想法。</p>
          <button type="button" className="lm-action" role="switch" aria-checked={!!prefs.since} disabled={busy} onClick={()=>void settings()}>{prefs.since?"已开启 · 点击关闭":"开启新笔记共读"}</button>
          {prefs.since>0&&<p>{prefs.checked?"上次查看 "+stamp(prefs.checked):"下轮开始查看"}{prefs.failed?" · 部分笔记未同步，下轮重试":""}</p>}
          <p>关闭后停止收取新想法，已寄出的信会保留。每天 02:00 至 07:30 安静休息。</p>
          <button type="button" disabled={busy} className="lm-text" onClick={()=>void settings(true)}>退出这台设备</button>
        </>}
        {status==="ready"&&view==="box"&&<>
          <button type="button" className="lm-write" disabled={busy} onClick={()=>thread({...emptyPage,mark:crypto.randomUUID()})}><PenLine size={19}/>给小令写信</button>
          {!letters.length&&!busy&&<p>去「笔记」挑一句划线，或者直接写信给小令。</p>}
          {letters.map(l=><button key={l.topic} disabled={busy} className="lm-row" type="button" onClick={()=>{setSeen(Math.max(l.seq,seen));thread(l.page)}}>
            <span>{l.page.title?<BookOpen size={18}/>:<Mail size={18}/>}<b>{l.page.title||"书桌上的信"}</b><time>{stamp(l.created)}</time></span>
            <span>{l.role==="ling"?(isPick(l)?(l.seq>seen?"新留言 · 小令偷偷翻书":"小令偷偷翻书"):l.seq>seen?"新回信 · 小令":"小令"):"等回信"}　{l.body||l.page.note||l.page.quote}</span>
          </button>)}
          {older}
        </>}
        {status==="ready"&&inThread&&<>
          {(active.title||active.quote||active.note)&&<article className="lm-mark">
            <small>{[active.author,active.chapter].filter(Boolean).join(" · ")}</small>
            {active.quote&&<blockquote>{active.quote}</blockquote>}{active.note&&<p>{active.note}</p>}
          </article>}
          {older}
          {!letters.length&&!busy&&<p>小令大约每小时收一次信。{active.quote||active.note?"只寄这段也可以。":"今天想一起聊点什么？"}</p>}
          {letters.slice().reverse().map(l=><article key={l.id} className={"lm-letter "+l.role}>
            <small>{l.role==="ling"?(isPick(l)?"小令偷偷翻书":"小令"):"璟璟"}　{stamp(l.created)}</small>
            <p>{l.body||"把这段递给了小令。"}</p>
          </article>)}
        </>}
      </div>
      {(error||notice)&&<div className="lm-notice" role="status">{error||notice}</div>}
      {status==="ready"&&inThread&&<footer>
        <textarea aria-label="给小令的信" rows={2} maxLength={3000} value={draft} placeholder={letters.length?"接着聊……":"写下你想到的……"} onChange={e=>{setDraft(e.target.value);setNotice("")}}/>
        <button className="lm-action" disabled={busy||!canSend} type="button" onClick={()=>void send()}><Send size={17}/>{draft.trim()||!active.mark||(!active.quote&&!active.note)||letters.length?"寄出":"寄出这段"}</button>
      </footer>}
    </div>
  </dialog>
}
