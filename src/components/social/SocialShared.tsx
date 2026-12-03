'use client';
import Link from 'next/link';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import { socialError, socialField } from '@/lib/social';
import { Button } from '@/components/ui/Button';
export function useSocialSession() {
 const [userId,setUserId]=useState<string|null>(null);const [ready,setReady]=useState(false);
 useEffect(()=>{let live=true;const client=createSupabaseBrowserClient();client.auth.getUser().then(({data})=>{if(live){setUserId(data.user?.id??null);setReady(true);}}).catch(()=>{if(live)setReady(true);});const {data:{subscription}}=client.auth.onAuthStateChange((_e,session)=>{if(live){setUserId(session?.user.id??null);setReady(true);}});return()=>{live=false;subscription.unsubscribe();};},[]);
 return {userId,ready};
}
export function useSocialQuery<T>(name:string,args:Record<string,unknown>,enabled=true) {
 const key=JSON.stringify(args);const [data,setData]=useState<T[]>([]);const [loading,setLoading]=useState(enabled);const [error,setError]=useState('');const [revision,setRevision]=useState(0);const request=useRef(0);const invalidate=useCallback(()=>{request.current++;},[]);
 const reload=useCallback(()=>setRevision(n=>n+1),[]);
 useEffect(()=>{const client=createSupabaseBrowserClient();const {data:{subscription}}=client.auth.onAuthStateChange(e=>{if(e!=='INITIAL_SESSION')reload();});return()=>subscription.unsubscribe();},[reload]);
 useEffect(()=>{const current=++request.current;if(!enabled){setData([]);setLoading(false);return;}setLoading(true);setError('');setData([]);createSupabaseBrowserClient().rpc(name,JSON.parse(key)).then(({data,error})=>{if(current!==request.current)return;if(error)setError(socialError(error));else setData((data??[]) as T[]);setLoading(false);},()=>{if(current===request.current){setError('网络连接失败，请重试。');setLoading(false);}});return invalidate;},[name,key,enabled,revision,invalidate]);
 return {data,loading,error,reload};
}
export function SocialPending(){return <div className="mx-auto max-w-3xl px-4 py-12"><h1 className="text-3xl font-black">互动功能正在准备中</h1><p className="mt-4 text-muted">关注、收藏夹、共创活动和实拍评价将陆续开放。</p><Link href="/lobby" className="mt-6 inline-flex min-h-11 items-center font-bold text-purple">返回作品大厅 →</Link></div>;}
export function QueryState({loading,error,empty=false,retry}:{loading:boolean;error:string;empty?:boolean;retry:()=>void}){return loading?<p role="status" className="py-6 text-muted">正在加载…</p>:error?<div role="alert" className="my-4 rounded-2xl border border-line bg-white p-4"><p>{error}</p><Button variant="secondary" className="mt-3" onClick={retry}>重试</Button></div>:empty?<p className="my-5 rounded-2xl border border-dashed border-line bg-white p-7 text-muted">这里还没有内容。</p>:null;}
export function SocialReport({kind,id}:{kind:'collection'|'entry'|'event'|'review';id:string}){
 const reportId=useId();const {userId}=useSocialSession();const [open,setOpen]=useState(false);const [busy,setBusy]=useState(false);const [message,setMessage]=useState('');
 if(!userId)return null;
 async function submit(e:React.FormEvent<HTMLFormElement>){e.preventDefault();const form=e.currentTarget;setBusy(true);try{const {error}=await createSupabaseBrowserClient().rpc('report_social_content',{content_kind:kind,target_id:id,report_reason:new FormData(form).get('reason')});if(error){setMessage(socialError(error));return;}setMessage('举报已提交至信任中心。');setOpen(false);}catch{setMessage(socialError(null));}finally{setBusy(false);}}
 return <div><button type="button" className="min-h-11 text-xs text-muted" onClick={()=>setOpen(!open)}>举报内容</button>{open?<form onSubmit={submit} className="space-y-3 rounded-2xl border border-line p-4"><label htmlFor={reportId} className="block text-sm">举报理由</label><textarea id={reportId} name="reason" required minLength={10} maxLength={1000} className={socialField} rows={3}/><Button type="submit" disabled={busy}>{busy?'提交中…':'提交举报'}</Button></form>:null}{message?<p role="status" className="text-sm text-muted">{message}</p>:null}</div>;
}
