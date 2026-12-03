/* eslint-disable @next/next/no-img-element */
import Link from 'next/link';
import {notFound} from 'next/navigation';
import {socialEnabled,type SavedKind} from '@/lib/social';
import {createSupabaseServerClient} from '@/lib/supabase/server';
import {resolvePortfolioImage,resolveProductCover} from '@/lib/portfolio-media';
import {CollectionOwnerTools,RemoveCollectionItem} from '@/components/social/Collections';
import {SocialPending,SocialReport} from '@/components/social/SocialShared';
import curated from '@/data/lobby-curated.json';
import generated from '@/data/lobby-generated.json';
export const dynamic='force-dynamic';
export default async function Page({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{page?:string}>}){
 if(!socialEnabled)return <SocialPending/>;
 const {id}=await params;const page=Math.max(0,Math.min(100,Number((await searchParams).page)||0));const client=await createSupabaseServerClient();
 const {data:collection,error}=await client.from('art_collections').select('id,owner_id,title,description,visibility,status').eq('id',id).neq('status','deleted').maybeSingle();
 if(error)return <p role="alert" className="p-8">收藏夹暂时无法加载，请稍后重试。</p>;if(!collection)notFound();
 const {data:items,error:itemError}=await client.from('art_collection_items').select('subject_kind,subject_id,created_at').eq('collection_id',id).order('created_at',{ascending:false}).order('subject_id').range(page*24,page*24+23);
 const rows=await Promise.all((items??[]).map(async item=>{const kind=item.subject_kind as SavedKind;let title='作品';let image:string|null=null;let creation='';
  if(kind==='curated'){const work=[...curated,...generated].find(w=>w.id===item.subject_id);if(!work)return null;title=work.category+'作品';image=work.image_url;creation=work.creation_kind==='ai'?'AI 生成':'非 AI 创作';}
  else if(kind==='portfolio'){const {data:w}=await client.from('portfolios').select('title,image_url').eq('id',item.subject_id).eq('visibility','public').maybeSingle();if(!w)return null;title=w.title;image=await resolvePortfolioImage(client,w.image_url);}
  else{const {data:w}=await client.from('products').select('title,cover_url').eq('id',item.subject_id).eq('is_active',true).maybeSingle();if(!w)return null;title=w.title;image=await resolveProductCover(client,w.cover_url);}
  return {kind,id:item.subject_id,title,image,creation};}));
 return <div className="mx-auto max-w-6xl px-4 py-8"><Link href="/collections" className="inline-flex min-h-11 items-center text-purple">← 公开收藏夹</Link><header className="mt-3 rounded-3xl border border-line bg-white p-6"><p className="text-sm text-purple">{collection.visibility==='public'?'公开收藏夹':'私密 · 仅自己可见'}{collection.status==='hidden'?' · 管理员已隐藏':''}</p><h1 className="mt-3 break-words text-3xl font-black">{collection.title}</h1><p className="mt-4 whitespace-pre-wrap break-words text-muted">{collection.description}</p><CollectionOwnerTools collection={collection}/>{collection.visibility==='public'&&collection.status==='visible'?<SocialReport kind="collection" id={id}/>:null}</header>{itemError?<p role="alert" className="mt-5">收藏内容暂时加载失败，请刷新重试。</p>:null}<div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{rows.filter(r=>r!==null).map(item=><article key={item.kind+item.id} className="overflow-hidden rounded-3xl border border-line bg-white"><Link href={item.kind==='product'?`/market/${item.id}`:`/artworks/${item.id}`}>{item.image?<img alt={item.title} src={item.image} className="aspect-square w-full object-cover" loading="lazy"/>:<div className="grid aspect-square place-items-center bg-bg text-muted">暂无图片</div>}<h2 className="p-4 text-lg font-bold">{item.title}</h2></Link><div className="px-4 pb-4"><span className="text-xs text-purple">{item.creation}</span><RemoveCollectionItem ownerId={collection.owner_id} collectionId={id} kind={item.kind} id={item.id}/></div></article>)}</div>{!rows.length&&!itemError?<p className="mt-5 rounded-2xl bg-white p-8 text-muted">暂时没有可展示的收藏。作品下架或转为付费后将自动隐藏。</p>:null}<nav aria-label="收藏内容分页" className="mt-5 flex gap-4">{page>0?<Link href={`/collections/${id}?page=${page-1}`} className="inline-flex min-h-11 items-center text-purple">上一页</Link>:null}{items?.length===24?<Link href={`/collections/${id}?page=${page+1}`} className="inline-flex min-h-11 items-center text-purple">下一页</Link>:null}</nav></div>;
}
