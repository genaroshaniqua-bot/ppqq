import { SaveToCollection } from "@/components/social/Collections";
/* eslint-disable @next/next/no-img-element */
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { resolvePortfolioImage } from '@/lib/portfolio-media';
import { DiscussionPanel } from '@/components/community/DiscussionPanel';
import curated from '@/data/lobby-curated.json';
import generated from '@/data/lobby-generated.json';
export default async function ArtworkPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const entry = [...generated, ...curated].find(item => item.id === id);
  const client = await createSupabaseServerClient();
  const { data: portfolio } = !entry && /^[0-9a-f-]{36}$/i.test(id) ? await client.from('portfolios').select('id,artist_id,title,image_url,tags,category,visibility').eq('id', id).eq('visibility', 'public').maybeSingle() : { data: null };
  if (!entry && !portfolio) notFound();
  if (portfolio) { const { data: artist } = await client.from('artist_profiles').select('review_status').eq('user_id', portfolio.artist_id).eq('review_status', 'approved').maybeSingle(); if (!artist) notFound(); }
  const image = entry?.image_url ?? await resolvePortfolioImage(client, portfolio!.image_url);
  const category = entry?.category ?? portfolio!.category;
  const label = entry ? `${category}作品` : portfolio!.title;
  return <div className="mx-auto max-w-4xl px-4 py-8"><Link href="/lobby" className="inline-flex min-h-11 items-center text-sm font-bold text-purple">← 返回大厅</Link><article className="mt-4 overflow-hidden rounded-[28px] border border-line bg-white shadow-soft"><h1 className="sr-only">{label}</h1><img src={image} alt={entry?.title ?? portfolio!.title} className="mx-auto max-h-[75vh] w-auto max-w-full" /><div className="p-5 sm:p-7"><div className="flex flex-wrap items-center gap-2"><span className="rounded-pill bg-bg px-3 py-2 text-xs font-bold">{category}</span>{entry ? <span className="rounded-pill bg-purple/10 px-3 py-2 text-xs font-bold text-purple">{entry.creation_kind === 'ai' ? 'AI 生成' : '非 AI 创作'}</span> : <h2 className="text-xl font-black">{portfolio!.title}</h2>}</div>{entry ? <><p className="mt-3 text-sm font-bold text-purple">{entry.artist_name}</p><details className="mt-4 rounded-2xl bg-bg p-4 text-sm"><summary className="cursor-pointer font-bold">分类与来源</summary><dl className="mt-4 space-y-2">{[['绘画技法 / 效果', entry.facets.techniques.join(' · ')], ['人物特征', entry.facets.traits.join(' · ')], ['整体色调', entry.facets.tones.join(' · ')], ['角色来源', entry.facets.origin.name]].map(([k,v]) => <div key={k}><dt className="text-xs text-muted">{k}</dt><dd className="mt-1">{v}</dd></div>)}</dl><p className="mt-3 text-xs leading-6 text-muted">{entry.facets.origin.note}</p><div className="mt-4 flex flex-wrap gap-4"><a className="font-bold text-purple underline" href={entry.attribution.source_url} rel="noopener noreferrer" target="_blank">查看来源</a><a className="font-bold text-purple underline" href={entry.attribution.license_url} rel="noopener noreferrer" target="_blank">{entry.attribution.license}</a></div><p className="mt-3 text-xs leading-6 text-muted">{entry.attribution.changes}</p></details></> : <Link href={`/artists/${portfolio!.artist_id}`} className="mt-3 inline-flex min-h-11 items-center text-sm font-bold text-purple">查看画师主页 →</Link>}</div></article><SaveToCollection kind={entry ? "curated" : "portfolio"} id={id} /><div id="discussion"><DiscussionPanel kind={entry ? 'curated' : 'portfolio'} subjectId={id} /></div></div>;
}
