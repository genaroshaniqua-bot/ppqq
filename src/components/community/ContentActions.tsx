'use client';
import { useId, useState } from 'react';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import { communityError } from '@/lib/community';
import { Button } from '@/components/ui/Button';

export function ContentActions({ kind, id, mine, admin = false, locked = false, status = 'visible', onChange }: { kind: 'topic' | 'comment'; id: string; mine: boolean; admin?: boolean; locked?: boolean; status?: string; onChange: () => void }) {
  const reasonId = useId();
  const [action, setAction] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function submit() {
    setBusy(true); setMessage('');
    try {
      const client = createSupabaseBrowserClient();
      const { error } = action === 'report'
        ? await client.rpc('report_community_content', { content_kind: kind, content_id: id, report_reason: reason })
        : await client.rpc('manage_community_content', { content_kind: kind, content_id: id, operation: action, reason });
      if (error) { setMessage(communityError(error)); return; }
      setAction(''); setReason(''); setMessage(action === 'report' ? '举报已提交，管理员会进行审核。' : '已更新。'); onChange();
    } catch { setMessage(communityError(null)); } finally { setBusy(false); }
  }
  return <div className="text-xs">
    <div className="flex flex-wrap gap-1">
      {mine && status !== 'deleted' ? <button type="button" onClick={() => setAction('delete')} className="min-h-11 rounded-pill px-3 text-muted hover:bg-bg">删除</button> : null}
      {status === 'visible' ? <button type="button" onClick={() => setAction('report')} className="min-h-11 rounded-pill px-3 text-muted hover:bg-bg">举报</button> : null}
      {admin && status !== 'deleted' ? <><button type="button" onClick={() => setAction(status === 'hidden' ? 'restore' : 'hide')} className="min-h-11 rounded-pill px-3 text-purple">{status === 'hidden' ? '恢复展示' : '隐藏内容'}</button>{kind === 'topic' ? <button type="button" onClick={() => setAction(locked ? 'unlock' : 'lock')} className="min-h-11 rounded-pill px-3 text-purple">{locked ? '开放回复' : '暂停回复'}</button> : null}</> : null}
    </div>
    {action ? <div className="my-2 space-y-3 rounded-2xl border border-line bg-bg p-4">
      <p className="text-sm font-bold">{action === 'delete' ? '删除后无法恢复，确定删除这条内容？' : action === 'report' ? '描述需要管理员核查的问题' : '请填写本次管理操作的原因'}</p>
      {action !== 'delete' ? <div><label htmlFor={reasonId} className="block">{action === 'report' ? '举报理由（10–1000 字）' : '操作原因（5–1000 字）'}</label><textarea id={reasonId} value={reason} onChange={e => setReason(e.target.value)} minLength={action === 'report' ? 10 : 5} maxLength={1000} rows={3} className="mt-2 w-full rounded-xl border border-line bg-white p-3 text-sm" /></div> : null}
      <div className="flex gap-2"><Button type="button" disabled={busy || (action !== 'delete' && reason.trim().length < (action === 'report' ? 10 : 5))} onClick={submit}>{busy ? '提交中…' : '确认'}</Button><Button type="button" variant="secondary" disabled={busy} onClick={() => { setAction(''); setReason(''); }}>取消</Button></div>
    </div> : null}
    {message ? <p role="status" className="py-2 text-sm text-muted">{message}</p> : null}
  </div>;
}
