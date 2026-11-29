"use client";

/* eslint-disable @next/next/no-img-element */

import { communityEnabled } from "@/lib/community";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Eye, LoaderCircle, LockKeyhole, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { signPortfolioImage } from "@/lib/portfolio-media";

type Item = { id: string; title: string; image_url: string; media_reference?: string; tags: string[]; category: string; visibility: "public" | "paid"; access_price: number };

export function PublicPortfolioGallery({ items }: { items: Item[] }) {
  const [unlocked, setUnlocked] = useState<string[]>([]);
  const [loadingId, setLoadingId] = useState("");
  const [message, setMessage] = useState("");
  const [selectedItem, setSelectedItem] = useState<Item | null>(null);
  const [pendingUnlock, setPendingUnlock] = useState<Item | null>(null);
  const [unlockedImages, setUnlockedImages] = useState<Record<string, string>>({});

  useEffect(() => {
    const supabase = createSupabaseBrowserClient();
    supabase.auth.getUser().then(async ({ data }) => {
      if (!data.user) return;
      const { data: rows } = await supabase.from("portfolio_unlocks").select("portfolio_id").eq("viewer_id", data.user.id);
      setUnlocked((rows ?? []).map((row) => row.portfolio_id));
    });
  }, []);

  async function unlock(item: Item) {
    setPendingUnlock(null);
    setLoadingId(item.id); setMessage("");
    const supabase = createSupabaseBrowserClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { window.location.href = `/login?next=${encodeURIComponent(window.location.pathname)}`; return; }
    const { error } = await supabase.rpc("unlock_portfolio", { target_portfolio_id: item.id });
    setLoadingId("");
    if (error) { setMessage(error.message.includes("insufficient") ? "点数不足，请先前往定价页面充值点数。" : error.message); return; }
    const signedImage = await signPortfolioImage(supabase, item.media_reference ?? "");
    if (signedImage) setUnlockedImages((current) => ({ ...current, [item.id]: signedImage }));
    setUnlocked((current) => [...new Set([...current, item.id])]);
    setMessage("作品已解锁，可完整查看。");
  }

  return <><div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{items.map((item) => {
    const canView = item.visibility === "public" || unlocked.includes(item.id);
    const displayImage = unlockedImages[item.id] ?? item.image_url;
    return <article key={item.id} className="overflow-hidden rounded-[24px] border border-line bg-white shadow-soft"><div className="relative aspect-[4/3] overflow-hidden bg-bg"><button type="button" disabled={!canView} onClick={() => setSelectedItem({ ...item, image_url: displayImage })} aria-label={canView ? `打开作品：${item.title}` : undefined} className="absolute inset-0 w-full cursor-zoom-in disabled:cursor-default"><div role="img" aria-label={canView ? item.title : "付费作品预览"} className={`absolute inset-0 bg-cover bg-center transition ${canView ? "" : "scale-110 blur-xl"}`} style={{ backgroundImage: `url(${displayImage})` }} /></button>{!canView ? <div className="absolute inset-0 grid place-items-center bg-ink/45 p-5 text-center text-white"><div><LockKeyhole className="mx-auto" /><p className="mt-2 text-sm font-black">付费作品</p><p className="mt-1 text-xs font-semibold text-white/75">使用 {item.access_price} 点解锁完整图片</p><Button type="button" disabled onClick={() => setPendingUnlock(item)} className="mt-3 bg-lime text-ink">{loadingId === item.id ? <LoaderCircle size={15} className="animate-spin" /> : <Eye size={15} />}解锁查看</Button></div></div> : null}</div><div className="p-4"><p className="text-xs font-black text-purple">{item.category}</p><h3 className="mt-1 font-display text-xl font-black">{item.title}</h3><p className="mt-2 text-xs font-bold text-muted">{item.tags.join(" · ")}</p>{item.visibility === "public" ? <Link href={`/artworks/${item.id}#discussion`} className="mt-2 inline-flex min-h-11 items-center rounded-pill px-3 text-sm font-bold text-purple hover:bg-bg">{communityEnabled ? "查看作品与讨论 →" : "查看作品 →"}</Link> : null}</div></article>;
  })}{!items.length ? <p className="rounded-card border border-dashed border-line bg-white p-6 text-sm font-semibold text-muted">画师尚未添加作品。</p> : null}</div>{message ? <p role="status" className="mt-4 rounded-[16px] bg-ink px-4 py-3 text-sm font-bold text-white">{message}</p> : null}{selectedItem ? <div role="dialog" aria-modal="true" aria-label={selectedItem.title} className="fixed inset-0 z-[80] grid place-items-center bg-ink/88 p-4 backdrop-blur-md" onClick={() => setSelectedItem(null)}><div className="relative max-h-[92vh] max-w-6xl" onClick={(event) => event.stopPropagation()}><button type="button" onClick={() => setSelectedItem(null)} aria-label="关闭大图" className="absolute right-3 top-3 z-10 grid size-11 place-items-center rounded-full bg-white text-ink shadow-soft"><X size={20} /></button><img src={selectedItem.image_url} alt={selectedItem.title} className="max-h-[88vh] max-w-full rounded-[24px] object-contain shadow-2xl" /></div></div> : null}{pendingUnlock ? <div role="dialog" aria-modal="true" aria-label="确认积分解锁" className="fixed inset-0 z-[90] grid place-items-center bg-ink/72 p-4 backdrop-blur-sm"><div className="w-full max-w-md rounded-[28px] bg-white p-6 text-ink shadow-2xl"><span className="grid size-12 place-items-center rounded-full bg-purple/10 text-purple"><LockKeyhole size={21} /></span><h2 className="mt-5 font-display text-2xl font-black">确认解锁这件作品？</h2><p className="mt-3 text-sm font-semibold leading-6 text-muted">解锁《{pendingUnlock.title}》将从账户扣除 <strong className="text-ink">{pendingUnlock.access_price} 点</strong>，解锁后可持续查看。</p><div className="mt-6 grid grid-cols-2 gap-3"><Button type="button" variant="secondary" onClick={() => setPendingUnlock(null)}>取消</Button><Button type="button" disabled={loadingId === pendingUnlock.id} onClick={() => unlock(pendingUnlock)}>{loadingId === pendingUnlock.id ? <LoaderCircle size={15} className="animate-spin" /> : <LockKeyhole size={15} />}确认解锁</Button></div></div></div> : null}</>;
}
