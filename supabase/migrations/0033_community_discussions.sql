-- Shared discussions. Writes go through bounded, active-account RPCs only.
create table public.discussion_catalog (
  id text primary key, is_visible boolean not null default true
);
create table public.community_topics (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles(id) on delete cascade,
  category text not null check (category in ('OC交流','绘画技巧','约稿经验','周边制作','站务建议')),
  title text not null check (char_length(title) between 3 and 100),
  body text not null check (char_length(body) <= 5000),
  status text not null default 'visible' check (status in ('visible','hidden','deleted')),
  is_locked boolean not null default false,
  created_at timestamptz not null default now()
);
create table public.discussion_comments (
  id uuid primary key default gen_random_uuid(),
  subject_kind text not null check (subject_kind in ('curated','portfolio','product','topic')),
  subject_id text not null,
  author_id uuid not null references public.profiles(id) on delete cascade,
  reply_to uuid references public.discussion_comments(id) on delete set null,
  body text not null check (char_length(body) <= 2000),
  status text not null default 'visible' check (status in ('visible','hidden','deleted')),
  created_at timestamptz not null default now()
);
create index discussion_subject_created_idx on public.discussion_comments(subject_kind,subject_id,created_at,id);
create index discussion_author_created_idx on public.discussion_comments(author_id,created_at);
create index community_created_idx on public.community_topics(created_at desc,id);
create index community_author_created_idx on public.community_topics(author_id,created_at);
alter table public.discussion_catalog enable row level security;
alter table public.community_topics enable row level security;
alter table public.discussion_comments enable row level security;
revoke all on public.discussion_catalog,public.community_topics,public.discussion_comments from public,anon,authenticated;
grant select on public.discussion_catalog,public.community_topics,public.discussion_comments to anon,authenticated;
create policy "visible curated entries" on public.discussion_catalog for select using(is_visible);

create function public.can_read_discussion_subject(subject_kind text, subject_id text)
returns boolean language sql stable security definer set search_path=public as $$
  select case
    when subject_kind='curated' then exists(select 1 from public.discussion_catalog where id=subject_id and is_visible)
    when subject_kind='portfolio' then exists(select 1 from public.portfolios p
      join public.artist_profiles a on a.user_id=p.artist_id join public.profiles u on u.id=p.artist_id
      where p.id::text=subject_id and p.visibility='public' and a.review_status='approved' and u.account_status='active')
    when subject_kind='product' then exists(select 1 from public.products p join public.profiles u on u.id=p.seller_id
      where p.id::text=subject_id and p.is_active and u.account_status='active')
    when subject_kind='topic' then exists(select 1 from public.community_topics t join public.profiles u on u.id=t.author_id
      where t.id::text=subject_id and t.status='visible' and u.account_status='active')
    else false end;
$$;
create policy "read public topics" on public.community_topics for select
  using(public.can_read_discussion_subject('topic',id::text) or public.is_admin());
create policy "read public discussion" on public.discussion_comments for select
  using(public.is_admin());

create function public.get_discussion_comments(target_kind text,target_id text,after_id uuid default null)
returns table(id uuid,author_id uuid,author_name text,body text,status text,reply_to uuid,reply_name text,created_at timestamptz)
language plpgsql stable security definer set search_path=public as $$
begin
  if not public.can_read_discussion_subject(target_kind,target_id) then return; end if;
  return query select c.id,c.author_id,coalesce(p.display_name,'社区用户'),
    case when c.status='visible' and p.account_status='active' then c.body else '' end,
    case when p.account_status='active' then c.status else 'deleted' end,
    c.reply_to,case when parent.status='visible' and rp.account_status='active' then rp.display_name else '已删除的发言' end,c.created_at
    from public.discussion_comments c join public.profiles p on p.id=c.author_id
    left join public.discussion_comments parent on parent.id=c.reply_to
    left join public.profiles rp on rp.id=parent.author_id
    where c.subject_kind=target_kind and c.subject_id=target_id and c.status in ('visible','deleted')
      and (after_id is null or (c.created_at,c.id) < (select a.created_at,a.id from public.discussion_comments a
        where a.id=after_id and a.subject_kind=target_kind and a.subject_id=target_id))
    order by c.created_at desc,c.id desc limit 30;
end; $$;

create function public.get_community_topics(target_category text default '',search_text text default '',before_id uuid default null)
returns table(id uuid,author_id uuid,author_name text,category text,title text,body text,is_locked boolean,created_at timestamptz,reply_count bigint)
language sql stable security definer set search_path=public as $$
  select t.id,t.author_id,p.display_name,t.category,t.title,left(t.body,180),t.is_locked,t.created_at,
    (select count(*) from public.discussion_comments c join public.profiles cp on cp.id=c.author_id
      where c.subject_kind='topic' and c.subject_id=t.id::text and c.status='visible' and cp.account_status='active')
  from public.community_topics t join public.profiles p on p.id=t.author_id
  where t.status='visible' and p.account_status='active'
    and (target_category='' or t.category=target_category)
    and (search_text='' or position(lower(left(search_text,100)) in lower(t.title||' '||t.body)) > 0)
    and (before_id is null or (t.created_at,t.id) < (select a.created_at,a.id from public.community_topics a where a.id=before_id))
  order by t.created_at desc,t.id desc limit 20;
$$;

create function public.create_community_topic(topic_category text,topic_title text,topic_body text)
returns uuid language plpgsql security definer set search_path=public as $$
declare new_id uuid;
begin
  if not public.is_active_account() then raise exception 'active account required' using errcode='42501'; end if;
  if char_length(trim(coalesce(topic_title,''))) not between 3 and 100
    or char_length(trim(coalesce(topic_body,''))) not between 10 and 5000 then raise exception 'invalid topic length'; end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,33));
  if (select count(*) from public.community_topics where author_id=auth.uid() and created_at>now()-interval '1 minute')>=2
    or (select count(*) from public.community_topics where author_id=auth.uid() and created_at>now()-interval '1 hour')>=10
    then raise exception 'posting too frequently'; end if;
  insert into public.community_topics(author_id,category,title,body)
    values(auth.uid(),topic_category,trim(topic_title),trim(topic_body)) returning id into new_id;
  return new_id;
end; $$;

create function public.post_discussion_comment(target_kind text,target_id text,comment_body text,parent_id uuid default null)
returns uuid language plpgsql security definer set search_path=public as $$
declare new_id uuid;
begin
  if not public.is_active_account() then raise exception 'active account required' using errcode='42501'; end if;
  if not public.can_read_discussion_subject(target_kind,target_id) then raise exception 'discussion unavailable'; end if;
  if char_length(trim(coalesce(comment_body,''))) not between 1 and 2000 then raise exception 'invalid comment length'; end if;
  if target_kind='topic' then
    perform 1 from public.community_topics where id::text=target_id and status='visible' and not is_locked for share;
    if not found then raise exception 'discussion locked'; end if;
  end if;
  if parent_id is not null then
    perform 1 from public.discussion_comments where id=parent_id and subject_kind=target_kind and subject_id=target_id and status='visible' for share;
    if not found then raise exception 'invalid reply target'; end if;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,33));
  if (select count(*) from public.discussion_comments where author_id=auth.uid() and created_at>now()-interval '1 minute')>=5
    or (select count(*) from public.discussion_comments where author_id=auth.uid() and created_at>now()-interval '1 hour')>=30
    then raise exception 'posting too frequently'; end if;
  insert into public.discussion_comments(subject_kind,subject_id,author_id,reply_to,body)
    values(target_kind,target_id,auth.uid(),parent_id,trim(comment_body)) returning id into new_id;
  return new_id;
end; $$;

create function public.manage_community_content(content_kind text,content_id uuid,operation text,reason text default '')
returns void language plpgsql security definer set search_path=public as $$
declare owner_id uuid;
begin
  if not public.is_active_account() then raise exception 'active account required' using errcode='42501'; end if;
  if content_kind='topic' then select author_id into owner_id from public.community_topics where id=content_id for update;
  elsif content_kind='comment' then select author_id into owner_id from public.discussion_comments where id=content_id for update;
  else raise exception 'invalid content kind'; end if;
  if owner_id is null then raise exception 'content not found'; end if;
  if operation='delete' then
    if owner_id<>auth.uid() then raise exception 'owner access required' using errcode='42501'; end if;
  elsif operation in ('hide','restore','lock','unlock') then
    if not public.is_admin() then raise exception 'admin access required' using errcode='42501'; end if;
    if char_length(trim(coalesce(reason,''))) not between 5 and 1000 then raise exception 'moderation reason required'; end if;
    if operation in ('lock','unlock') and content_kind<>'topic' then raise exception 'only topics can be locked'; end if;
  else raise exception 'invalid operation'; end if;
  if content_kind='topic' then
    update public.community_topics set
      status=case operation when 'delete' then 'deleted' when 'hide' then 'hidden' when 'restore' then 'visible' else status end,
      body=case when operation='delete' then '' else body end,
      title=case when operation='delete' then '已删除的话题' else title end,
      is_locked=case operation when 'lock' then true when 'unlock' then false else is_locked end
    where id=content_id and status<>'deleted';
  else
    update public.discussion_comments set
      status=case operation when 'delete' then 'deleted' when 'hide' then 'hidden' when 'restore' then 'visible' else status end,
      body=case when operation='delete' then '' else body end where id=content_id and status<>'deleted';
  end if;
  if not found then raise exception 'content already deleted'; end if;
  insert into public.platform_audit_logs(actor_id,action,entity_type,entity_id,details)
    values(auth.uid(),'community_'||operation,content_kind,content_id::text,jsonb_build_object('reason',left(trim(reason),1000)));
end; $$;

create function public.report_community_content(content_kind text,content_id uuid,report_reason text)
returns uuid language plpgsql security definer set search_path=public as $$
declare new_id uuid; target_key text;
begin
  if not public.is_active_account() then raise exception 'active account required' using errcode='42501'; end if;
  if char_length(trim(coalesce(report_reason,''))) not between 10 and 1000 then raise exception 'invalid report length'; end if;
  if content_kind='topic' then
    if not public.can_read_discussion_subject('topic',content_id::text) then raise exception 'content not found'; end if;
  elsif content_kind='comment' then
    if not exists(select 1 from public.discussion_comments where id=content_id and status='visible'
      and public.can_read_discussion_subject(subject_kind,subject_id)) then raise exception 'content not found'; end if;
  else raise exception 'invalid content kind'; end if;
  target_key='community_'||content_kind||':'||content_id::text;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,34));
  if exists(select 1 from public.trust_cases where reporter_id=auth.uid() and target_id=target_key and status in ('submitted','triaged','in_review','awaiting_user'))
    then raise exception 'report already submitted'; end if;
  if (select count(*) from public.trust_cases where reporter_id=auth.uid() and created_at>now()-interval '1 hour')>=10
    then raise exception 'posting too frequently'; end if;
  insert into public.trust_cases(reporter_id,case_type,target_type,target_id,reason_code,description)
    values(auth.uid(),'content_report','other',target_key,'community',trim(report_reason)) returning id into new_id;
  return new_id;
end; $$;

revoke all on function public.can_read_discussion_subject(text,text),public.get_discussion_comments(text,text,uuid),public.get_community_topics(text,text,uuid),public.create_community_topic(text,text,text),public.post_discussion_comment(text,text,text,uuid),public.manage_community_content(text,uuid,text,text),public.report_community_content(text,uuid,text) from public,anon,authenticated;
grant execute on function public.can_read_discussion_subject(text,text),public.get_discussion_comments(text,text,uuid),public.get_community_topics(text,text,uuid) to anon,authenticated;
grant execute on function public.create_community_topic(text,text,text),public.post_discussion_comment(text,text,text,uuid),public.manage_community_content(text,uuid,text,text),public.report_community_content(text,uuid,text) to authenticated;
