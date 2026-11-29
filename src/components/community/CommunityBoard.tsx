'use client';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { MessageCircle, Plus, Search, LockKeyhole } from 'lucide-react';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import { communityCategories, communityEnabled, communityError, type CommunityTopic } from '@/lib/community';
import { Button } from '@/components/ui/Button';

function ActiveCommunityBoard() {
  const [category, setCategory] = useState('');
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState<CommunityTopic[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [more, setMore] = useState(false);
  const [compose, setCompose] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const request = useRef(0);
  const invalidate = useCallback(() => { request.current++; }, []);
  const load = useCallback(async (beforeId: string | null = null) => {
    const current = ++request.current; setLoading(true); setError('');
    try {
      const { data, error: readError } = await createSupabaseBrowserClient().rpc('get_community_topics', { target_category: category, search_text: search, before_id: beforeId });
      if (current !== request.current) return;
      if (readError) { setError('社区暂时无法加载，请稍后重试。'); return; }
      const next = (data ?? []) as CommunityTopic[];
      setRows(old => beforeId ? [...old, ...next.filter(row => !old.some(item => item.id === row.id))] : next); setMore(next.length === 20);
    } catch { if (current === request.current) setError('网络连接失败，请重试。'); }
    finally { if (current === request.current) setLoading(false); }
  }, [category, search]);
  useEffect(() => { setRows([]); void load(); return invalidate; }, [load, invalidate]);
  useEffect(() => { const timer = setTimeout(() => setSearch(query.trim()), 300); return () => clearTimeout(timer); }, [query]);
  useEffect(() => {
    let active = true; const client = createSupabaseBrowserClient();
    client.auth.getUser().then(({ data }) => { if (active) setUserId(data.user?.id ?? null); }).catch(() => {});
    const { data: { subscription } } = client.auth.onAuthStateChange((_event, session) => { if (active) setUserId(session?.user.id ?? null); });
    return () => { active = false; subscription.unsubscribe(); };
  }, []);
  async function post(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = new FormData(event.currentTarget); setBusy(true); setMessage('');
    try {
      const { data, error: writeError } = await createSupabaseBrowserClient().rpc('create_community_topic', { topic_category: String(form.get('category')), topic_title: String(form.get('title')).trim(), topic_body: String(form.get('body')).trim() });
      if (writeError) { setMessage(communityError(writeError)); return; }
      window.location.assign(`/community/${data}`);
    } catch { setMessage(communityError(null)); } finally { setBusy(false); }
  }
  return <>
    <header className="rounded-[32px] border border-line bg-white p-6 shadow-soft sm:p-9">
      <p className="text-xs font-black uppercase tracking-[0.18em] text-purple">WEIMING Community</p>
      <div className="mt-3 flex flex-wrap items-end justify-between gap-5"><div><h1 className="font-display text-4xl font-black sm:text-5xl">让灵感有来有往</h1><p className="mt-4 max-w-xl text-sm leading-7 text-muted">聊聊你的 OC，交流创作过程，分享约稿与周边制作的经验。也可以在大厅作品和商品下方发起讨论。</p></div>{userId ? <Button onClick={() => setCompose(value => !value)}><Plus size={17} />{compose ? '收起编辑' : '发起话题'}</Button> : <Link href="/login?next=%2Fcommunity" className="inline-flex min-h-11 items-center rounded-pill bg-ink px-5 text-sm font-bold text-white">登录参与</Link>}</div>
    </header>
    {compose && userId ? <form onSubmit={post} className="mt-5 space-y-4 rounded-[26px] border border-purple/25 bg-white p-5 sm:p-7">
      <h2 className="text-xl font-black">发起一个话题</h2>
      <div><label htmlFor="topic-category" className="block text-sm font-bold">选择板块</label><select id="topic-category" name="category" required className="mt-2 block w-full rounded-xl border border-line bg-bg p-3">{communityCategories.map(name => <option key={name}>{name}</option>)}</select></div>
      <div><label htmlFor="topic-title" className="block text-sm font-bold">话题标题</label><input id="topic-title" name="title" required minLength={3} maxLength={100} className="mt-2 block w-full rounded-xl border border-line bg-bg p-3" placeholder="用一句话说清楚你想讨论的事" /></div>
      <div><label htmlFor="topic-body" className="block text-sm font-bold">正文</label><textarea id="topic-body" name="body" required minLength={10} maxLength={5000} rows={6} className="mt-2 block w-full rounded-xl border border-line bg-bg p-3 font-normal leading-7" placeholder="可以介绍背景、创作思路和希望得到的建议…" /></div>
      <p className="text-xs leading-6 text-muted">请遵守<Link className="text-purple underline" href="/legal/content-rules">社区规范</Link>，不要发布他人的私人资料或未经授权的素材。</p>
      {message ? <p role="alert" className="text-sm text-purple">{message}</p> : null}<Button type="submit" disabled={busy || !!error}>{busy ? '发布中…' : '发布话题'}</Button>
    </form> : null}
    <div className="mt-6 grid gap-5 lg:grid-cols-[minmax(0,1fr)_260px]">
      <div className="min-w-0">
        <div className="rounded-[24px] border border-line bg-white p-4"><label className="flex items-center gap-3 rounded-pill bg-bg px-4"><Search size={18} className="shrink-0 text-muted" /><span className="sr-only">搜索话题</span><input value={query} maxLength={100} onChange={e => setQuery(e.target.value)} className="h-12 min-w-0 w-full bg-transparent text-sm outline-none" placeholder="搜索话题或讨论内容" /></label><div aria-label="社区板块" className="mt-3 flex flex-wrap gap-2">{['', ...communityCategories].map(name => <button key={name} type="button" aria-pressed={category === name} onClick={() => setCategory(name)} className={`min-h-11 rounded-pill px-4 text-sm font-bold ${category === name ? 'bg-ink text-white' : 'bg-bg text-muted'}`}>{name || '全部话题'}</button>)}</div></div>
        {error ? <div role="alert" className="mt-4 rounded-2xl border border-line bg-white p-5"><p className="text-sm">{error}</p><Button variant="secondary" onClick={() => void load()} className="mt-3">重新加载</Button></div> : null}
        <div className="mt-4 space-y-3">{rows.map(row => <article key={row.id} className="rounded-[24px] border border-line bg-white p-5 shadow-soft"><div className="flex flex-wrap items-center gap-2 text-xs"><span className="rounded-pill bg-purple/10 px-3 py-1.5 font-bold text-purple">{row.category}</span>{row.is_locked ? <span className="inline-flex items-center gap-1 text-muted"><LockKeyhole size={12} />已暂停回复</span> : null}</div><h2 className="mt-3 break-words text-xl font-black"><Link className="hover:text-purple" href={`/community/${row.id}`}>{row.title}</Link></h2><p className="mt-2 line-clamp-2 whitespace-pre-wrap break-words text-sm leading-7 text-muted">{row.body}</p><div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted"><span>{row.author_name || '社区用户'}</span><time dateTime={row.created_at}>{new Date(row.created_at).toLocaleDateString('zh-CN')}</time><Link href={`/community/${row.id}#discussion`} className="ml-auto inline-flex min-h-11 items-center gap-2 font-bold text-purple"><MessageCircle size={15} />{row.reply_count} 条讨论</Link></div></article>)}</div>
        {!loading && !error && !rows.length ? <div className="mt-4 rounded-[24px] border border-dashed border-line bg-white p-10 text-center"><MessageCircle className="mx-auto text-purple" /><p className="mt-4 font-bold">{query || category ? '还没有匹配的话题' : '第一个话题，等你开场'}</p><p className="mt-2 text-sm text-muted">分享一段创作过程，或提出一个具体的问题。</p></div> : null}
        {loading ? <p role="status" className="py-5 text-center text-sm text-muted">正在加载话题…</p> : null}{more && !error ? <Button className="mt-4" variant="secondary" disabled={loading} onClick={() => void load(rows.at(-1)?.id ?? null)}>加载更多话题</Button> : null}
      </div>
      <aside className="space-y-4"><section className="rounded-[24px] border border-line bg-white p-5"><h2 className="font-black">从一件作品开始聊</h2><p className="mt-3 text-sm leading-7 text-muted">色彩、构图、角色设定，或一个让你心动的细节，都值得展开。</p><Link href="/lobby" className="mt-3 inline-flex min-h-11 items-center text-sm font-bold text-purple">去大厅发现作品 →</Link></section><section className="rounded-[24px] bg-purple/10 p-5"><h2 className="font-black">一起维护友好的交流</h2><p className="mt-3 text-sm leading-7 text-muted">讨论作品，尊重作者。分享素材时注明来源与授权，有问题可以举报。</p><Link href="/trust" className="mt-3 inline-flex min-h-11 items-center text-sm font-bold text-purple">信任与安全中心 →</Link></section></aside>
    </div>
  </>;
}

export function CommunityBoard() {
  if (communityEnabled) return <ActiveCommunityBoard />;
  return <section className="rounded-[28px] border border-line bg-white p-7 shadow-soft"><p className="text-xs font-bold text-purple">WEIMING Community</p><h1 className="mt-3 text-3xl font-black">社区正在准备中</h1><p className="mt-4 text-sm leading-7 text-muted">作品讨论和论坛正在准备上线。开放后，你可以交流 OC 设定、绘画技巧、约稿经验和周边制作。</p><Link href="/lobby" className="mt-5 inline-flex min-h-11 items-center rounded-pill bg-ink px-5 text-sm font-bold text-white">先去大厅逛逛</Link></section>;
}
