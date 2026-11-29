'use client';
/* eslint-disable @next/next/no-img-element */
import { communityEnabled } from '@/lib/community';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { ArrowUpRight, BadgeCheck, LockKeyhole, MessageCircle } from 'lucide-react';
export type CommissionArtwork = { id: string; artistId: string; artistName: string; title: string; imageUrl: string; tags: string[]; category: string; visibility: 'public' | 'paid'; accessPrice: number; serviceCount: number; startingPrice: number; availability: string; description?: string };
const preferredCategories = ['全部', '头像', '立绘', '海报', '设定', 'Live2D', '徽章', '周边', '3D模型'];
function normalizeCategory(item: CommissionArtwork) {
  const text = `${item.category} ${item.tags.join(' ')}`.toLowerCase();
  if (text.includes('live2d')) return 'Live2D';
  for (const category of preferredCategories.slice(1)) if (text.includes(category.toLowerCase())) return category;
  return item.category || '其他';
}
export function ArtistWorkCommissionBrowser({ items }: { items: CommissionArtwork[] }) {
  const [category, setCategory] = useState('全部');
  const categorized = useMemo(() => items.map(item => ({ ...item, normalizedCategory: normalizeCategory(item) })), [items]);
  const categories = useMemo(() => { const available = new Set(categorized.map(item => item.normalizedCategory)); return [...preferredCategories.filter(item => item === '全部' || available.has(item)), ...[...available].filter(item => !preferredCategories.includes(item))]; }, [categorized]);
  const shown = categorized.filter(item => category === '全部' || item.normalizedCategory === category);
  return <section id="artist-work-browser" aria-label="约稿效果与画师作品" className="mt-8">
    <div className="rounded-[24px] border border-line bg-white p-4 sm:p-5"><div aria-label="作品分类" className="flex flex-wrap gap-2">{categories.map(item => <button key={item} type="button" aria-pressed={category === item} onClick={() => setCategory(item)} className={`min-h-11 rounded-pill px-5 text-sm font-bold transition ${category === item ? 'bg-ink text-white' : 'bg-bg text-muted hover:bg-purple/10 hover:text-purple'}`}>{item}</button>)}</div><p className="mt-3 text-xs leading-6 text-muted">AI 效果图用于说明应用方向；真实画师作品会显示作者与服务信息。效果图中的实物和模型均为概念示意。</p></div>
    <div className="mt-6 grid gap-5 sm:grid-cols-2 xl:grid-cols-3">{shown.map(item => {
      const curated = item.availability === 'inspiration'; const href = curated ? `/create?service=${encodeURIComponent(item.normalizedCategory)}` : `/artists/${item.artistId}`;
      return <article key={item.id} className="overflow-hidden rounded-[28px] border border-line bg-white shadow-soft transition hover:border-purple/30">
        <Link href={curated ? `/artworks/${item.id}` : href} aria-label={curated ? `查看${item.title}效果详情` : `查看${item.artistName}的作品`} className="group relative block aspect-square overflow-hidden bg-bg"><img src={item.imageUrl} alt={item.title} loading="lazy" decoding="async" width={1254} height={1254} className={`h-full w-full object-cover transition duration-500 group-hover:scale-[1.025] ${item.visibility === 'paid' ? 'blur-xl' : ''}`} /><span className="absolute left-4 top-4 rounded-pill bg-white/95 px-3 py-2 text-xs font-black shadow-soft">{item.normalizedCategory}</span>{curated ? <span className="absolute right-4 top-4 rounded-pill bg-ink px-3 py-2 text-xs font-bold text-white">AI 效果示意</span> : item.visibility === 'paid' ? <span className="absolute right-4 top-4 inline-flex items-center gap-1 rounded-pill bg-ink px-3 py-2 text-xs text-white"><LockKeyhole size={12} />付费预览</span> : null}</Link>
        <div className="p-5"><h3 className="text-xl font-black">{item.title}</h3>{curated ? <p className="mt-2 text-sm leading-6 text-muted">{item.normalizedCategory === 'Live2D' || item.normalizedCategory === '3D模型' ? '展示形象与外观，模型制作需与画师另行确认。' : '把画面放进真实使用场景，帮助你说明想要的成品效果。'}</p> : <><p className="mt-2 inline-flex items-center gap-1 text-sm font-bold text-purple"><BadgeCheck size={14} />{item.artistName}</p><p className="mt-2 text-sm text-muted">¥{item.startingPrice} 起 · {item.serviceCount} 项服务</p></>}
          <div className="mt-5 flex flex-wrap items-center gap-2"><Link href={href} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-pill bg-ink px-4 text-sm font-bold text-white">{curated ? '以此效果发起需求' : '查看画师服务'}<ArrowUpRight size={15} /></Link>{curated && communityEnabled ? <Link href={`/artworks/${item.id}#discussion`} className="inline-flex min-h-11 items-center gap-2 rounded-pill px-3 text-sm font-bold text-purple"><MessageCircle size={16} />讨论</Link> : null}</div>
        </div>
      </article>;
    })}</div>
    {!shown.length ? <p className="mt-5 rounded-2xl bg-white p-8 text-center text-muted">这个分类暂时没有作品。</p> : null}
  </section>;
}
