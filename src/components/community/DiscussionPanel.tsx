'use client';
import Link from 'next/link';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { MessageCircle, Reply, RefreshCw } from 'lucide-react';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/Button';
import { ContentActions } from '@/components/community/ContentActions';
import { communityEnabled, communityError, type DiscussionKind } from '@/lib/community';

type Comment = { id: string; author_id: string; author_name: string; body: string; status: string; reply_to: string | null; reply_name: string | null; created_at: string };
function ActiveDiscussionPanel({ kind, subjectId, locked = false }: { kind: DiscussionKind; subjectId: string; locked?: boolean }) {
  const [rows, setRows] = useState<Comment[]>([]);
  const [userId, setUserId] = useState<string | null>(null);
  const [admin, setAdmin] = useState(false);
  const [body, setBody] = useState('');
  const [reply, setReply] = useState<Comment | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [more, setMore] = useState(false);
  const fieldId = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const generation = useRef(0);
  const invalidate = useCallback(() => { generation.current++; }, []);
  const load = useCallback(async (afterId: string | null = null) => {
    const request = ++generation.current;
    setLoading(true); setError('');
    try {
      const client = createSupabaseBrowserClient();
      const { data, error: readError } = await client.rpc('get_discussion_comments', { target_kind: kind, target_id: subjectId, after_id: afterId });
      if (request !== generation.current) return;
      if (readError) { setError('讨论暂时无法加载，请稍后重试。'); return; }
      const next = (data ?? []) as Comment[];
      setRows(old => afterId ? [...old, ...next.filter(row => !old.some(item => item.id === row.id))] : next);
      setMore(next.length === 30);
    } catch { if (request === generation.current) setError('网络连接失败，请重试。'); }
    finally { if (request === generation.current) setLoading(false); }
  }, [kind, subjectId]);
  useEffect(() => { setRows([]); setBody(''); setReply(null); setMessage(''); void load(); return invalidate; }, [load, invalidate]);
  useEffect(() => {
    let mounted = true;
    const client = createSupabaseBrowserClient();
    async function identity() {
      const { data } = await client.auth.getUser();
      if (!mounted) return;
      setUserId(data.user?.id ?? null); setAdmin(false);
      if (data.user) {
        const { data: isAdmin } = await client.rpc('is_admin');
        if (mounted) setAdmin(isAdmin === true);
      }
    }
    void identity().catch(() => {});
    const { data: { subscription } } = client.auth.onAuthStateChange(() => { setTimeout(() => { if (mounted) void identity().catch(() => {}); }, 0); });
    return () => { mounted = false; subscription.unsubscribe(); };
  }, []);
  async function post(event: React.FormEvent) {
    event.preventDefault(); if (!body.trim() || busy) return;
    setBusy(true); setMessage('');
    try {
      const { error: writeError } = await createSupabaseBrowserClient().rpc('post_discussion_comment', { target_kind: kind, target_id: subjectId, comment_body: body.trim(), parent_id: reply?.id ?? null });
      if (writeError) { setMessage(communityError(writeError)); return; }
      setBody(''); setReply(null); setMessage('已发布。'); await load();
    } catch { setMessage(communityError(null)); } finally { setBusy(false); }
  }
  return <section aria-label="作品讨论" className="mt-6 rounded-[24px] border border-line bg-white p-4 sm:p-6">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="flex items-center gap-2 text-xl font-black"><MessageCircle size={21} className="text-purple" />一起聊聊</h2><button type="button" onClick={() => void load()} disabled={loading} className="inline-flex min-h-11 items-center gap-2 rounded-pill px-3 text-sm text-muted"><RefreshCw size={15} />刷新</button></div>
    <p className="mt-1 text-sm leading-6 text-muted">交流画面、创作想法或使用体验。请尊重作者，勿公开私人信息。</p>
    {userId ? <form onSubmit={post} className="mt-4 space-y-3">
      {reply ? <div className="flex items-center justify-between gap-3 rounded-xl bg-bg px-3 text-sm"><span>回复 {reply.author_name}</span><button type="button" className="min-h-11 px-2" onClick={() => setReply(null)}>取消回复</button></div> : null}
      <label htmlFor={fieldId} className="block text-sm font-bold">{locked ? '该话题已暂停回复' : '你的想法'}</label><textarea id={fieldId} ref={field} value={body} onChange={e => setBody(e.target.value)} disabled={locked || busy} maxLength={2000} rows={3} placeholder="分享具体感受，也可以向作者提问…" className="mt-2 w-full rounded-2xl border border-line bg-bg p-3 text-sm leading-6 focus:border-purple focus:outline-none focus:ring-2 focus:ring-purple/20" />
      <div className="flex items-center justify-between"><span className="text-xs text-muted">{body.length} / 2000</span><Button disabled={locked || busy || !body.trim() || !!error} type="submit">{busy ? '发布中…' : '发布讨论'}</Button></div>
    </form> : <Link href={`/login?next=${encodeURIComponent(typeof window === 'undefined' ? '/lobby' : window.location.pathname + window.location.search)}`} className="mt-4 inline-flex min-h-11 items-center rounded-pill bg-ink px-5 text-sm font-bold text-white">登录后参与讨论</Link>}
    {message ? <p role="status" className="mt-3 text-sm text-purple">{message}</p> : null}
    {error ? <p role="alert" className="mt-5 rounded-xl bg-bg p-4 text-sm">{error}</p> : null}
    <div className="mt-5 divide-y divide-line">{rows.map(row => <article key={row.id} id={`comment-${row.id}`} className="py-4">
      <div className="flex items-center gap-3"><span className="grid size-9 shrink-0 place-items-center rounded-full bg-purple/10 font-bold text-purple" aria-hidden="true">{row.author_name?.slice(0, 1) || '友'}</span><div><p className="text-sm font-bold">{row.author_name || '社区用户'}</p><time dateTime={row.created_at} className="text-xs text-muted">{new Date(row.created_at).toLocaleString('zh-CN')}</time></div></div>
      {row.reply_to ? <p className="mt-3 border-l-2 border-purple/30 pl-3 text-xs text-muted">回复 {row.reply_name || '社区用户'}</p> : null}
      <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-7 [overflow-wrap:anywhere]">{row.status === 'visible' ? row.body : '这条发言已删除。'}</p>
      {userId && row.status === 'visible' ? <div className="mt-1 flex flex-wrap items-start"><button type="button" disabled={locked} onClick={() => { setReply(row); field.current?.focus(); }} className="inline-flex min-h-11 items-center gap-1 rounded-pill px-3 text-xs text-purple disabled:opacity-40"><Reply size={14} />回复</button><ContentActions kind="comment" id={row.id} mine={row.author_id === userId} admin={admin} onChange={() => void load()} /></div> : null}
    </article>)}</div>
    {!loading && !error && !rows.length ? <p className="py-8 text-center text-sm text-muted">还没有讨论，来分享第一个想法吧。</p> : null}
    {loading ? <p role="status" className="py-4 text-sm text-muted">正在加载讨论…</p> : null}
    {more && !error ? <Button type="button" variant="secondary" disabled={loading} onClick={() => void load(rows.at(-1)?.id ?? null)}>加载更多讨论</Button> : null}
  </section>;
}

export function DiscussionPanel(props: Parameters<typeof ActiveDiscussionPanel>[0]) {
  return communityEnabled ? <ActiveDiscussionPanel {...props} /> : null;
}
