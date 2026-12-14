// A proof binds one device to this room without transferring the WeRead key.
export async function deviceProof(key: string, device: string, stamp: number) {
  const encoder = new TextEncoder();
  const secret = await crypto.subtle.importKey("raw", encoder.encode(key.trim().replace(/^Bearer\s+/i, "")), { name:"HMAC", hash:"SHA-256" },false,["sign"]);
  const signed = await crypto.subtle.sign("HMAC",secret,encoder.encode("reading-room:ling:v1/"+device+"/"+stamp));
  return Array.from(new Uint8Array(signed), b=>b.toString(16).padStart(2,"0")).join("");
}
export type PageMark = { book:string; title:string; author:string; chapter:string; mark:string; quote:string; note:string };
export type Letter = {seq:number; id:string; topic:string; role:"jing"|"ling"; body:string; page:PageMark; parent:string|null; created:number};
export type Prefs = {revisit?:boolean; revisitChecked?:number; revisitFailed?:boolean; since:number; checked:number|null; failed:number|null};
