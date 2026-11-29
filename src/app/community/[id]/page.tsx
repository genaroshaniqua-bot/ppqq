import Link from 'next/link';
import { communityEnabled } from '@/lib/community';
import { notFound, redirect } from 'next/navigation';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { DiscussionPanel } from '@/components/community/DiscussionPanel';
import { TopicActions } from '@/components/community/TopicActions';
export default async function TopicPage({ params }: { params: Promise<{ id: string }> }) {
  if (!communityEnabled) redirect("/community");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const client = await createSupabaseServerClient();
  const { data: topic, error } = await client.from('community_topics').select('id,author_id,category,title,body,is_locked,created_at').eq('id', id).eq('status', 'visible').maybeSingle();
  if (error) return <div className="mx-auto max-w-3xl p-8"><h1 className="text-2xl font-black">话题暂时无法加载</h1><Link href="/community" className="mt-4 inline-flex min-h-11 items-center text-purple">返回社区重试</Link></div>;
  if (!topic) notFound();
  const { data: author } = await client.from('public_profiles').select('display_name').eq('id', topic.author_id).maybeSingle();
  return <div className="mx-auto max-w-3xl px-4 py-8"><Link className="inline-flex min-h-11 items-center text-sm font-bold text-purple" href="/community">← 返回社区</Link><article className="mt-4 rounded-[28px] border border-line bg-white p-5 shadow-soft sm:p-8"><span className="rounded-pill bg-purple/10 px-3 py-2 text-xs font-bold text-purple">{topic.category}</span><h1 className="mt-5 break-words text-3xl font-black leading-tight sm:text-4xl">{topic.title}</h1><p className="mt-4 text-xs text-muted">{author?.display_name || '社区用户'} · <time dateTime={topic.created_at}>{new Date(topic.created_at).toLocaleString('zh-CN')}</time></p><p className="mt-7 whitespace-pre-wrap break-words text-base leading-8 [overflow-wrap:anywhere]">{topic.body}</p><div className="mt-5 border-t border-line pt-3"><TopicActions id={id} authorId={topic.author_id} locked={topic.is_locked} /></div></article><div id="discussion"><DiscussionPanel kind="topic" subjectId={id} locked={topic.is_locked} /></div></div>;
}
