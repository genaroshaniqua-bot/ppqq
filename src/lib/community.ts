// Enable only after migrations 0033–0034 and live account verification.
export const communityEnabled = process.env.NEXT_PUBLIC_COMMUNITY_ENABLED === 'true';
export const communityCategories = ['OC交流', '绘画技巧', '约稿经验', '周边制作', '站务建议'] as const;
export type DiscussionKind = 'curated' | 'portfolio' | 'product' | 'topic';
export type CommunityTopic = { id: string; author_id: string; author_name: string; category: string; title: string; body: string; is_locked: boolean; created_at: string; reply_count: number };
export function communityError(error: { message?: string; code?: string } | null) {
  const message = error?.message ?? '';
  if (message.includes('too frequently')) return '发布太频繁，请稍后再试。';
  if (message.includes('already submitted')) return '你已经举报过这条内容，可在信任中心查看进度。';
  if (message.includes('locked')) return '话题已暂停回复。';
  if (message.includes('invalid reply')) return '回复对象已不可用，请刷新讨论。';
  if (message.includes('active account') || error?.code === '42501') return '请使用正常状态的账号登录后再操作。';
  if (message.includes('unavailable') || message.includes('not found')) return '内容已下架或不可公开讨论。';
  return '讨论服务暂时不可用，请稍后重试。你的输入仍保留。';
}
