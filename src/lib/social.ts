export const socialEnabled = process.env.NEXT_PUBLIC_SOCIAL_ENABLED === 'true';
export type SavedKind = 'curated' | 'portfolio' | 'product';
export type Collection = { id: string; owner_id: string; owner_name?: string; title: string; description: string; visibility: 'private' | 'public'; item_count?: number };
export type OCEvent = { id: string; title: string; brief: string; rules: string; starts_at: string; ends_at: string; allow_ai: boolean; status: string };
export const socialField = 'mt-2 block w-full rounded-xl border border-line bg-white p-3 text-sm text-ink';
export function socialError(error: { message?: string; code?: string } | null) {
 const m = error?.message ?? '';
 if(m.includes('active account') || error?.code === '42501') return '请使用正常状态的账号登录后操作。';
 if(m.includes('verified completed')) return '仅真实付款并确认收货的订单可发表实拍评价。';
 if(m.includes('event not accepting')) return '活动尚未开始、已经结束或已暂停投稿。';
 if(m.includes('creation kind')) return '本次活动不接受这种创作方式，请查看活动规则。';
 if(m.includes('too frequently')) return '操作过于频繁，请稍后重试。';
 if(m.includes('already submitted') || error?.code==='23505') return '这项内容已经提交，请刷新查看。';
 if(m.includes('limit reached')) return '已达到数量上限，请先整理已有内容。';
 if(m.includes('own public portfolio')) return '只能关联你本人已公开的画师作品。';
 if(m.includes('invalid review photos')) return '照片校验未通过，请重新上传实拍图片。';
 if(m.includes('cannot follow yourself')) return '不能关注自己。';
 if(m.includes('rights confirmation')) return '请先确认你有权分享这些内容。';
 if(m.includes('unavailable') || m.includes('access required')) return '内容不可用，或你没有修改权限。';
 if(m.includes('under moderation')) return '这份投稿正在管理处理中，暂不能重新提交。';
 return '暂时无法完成操作，请重试。输入内容会保留。';
}
