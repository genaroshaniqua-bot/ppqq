-- Follows are private; collections are private unless their owner explicitly publishes them.
create table public.artist_follows (
  follower_id uuid not null references public.profiles(id) on delete cascade,
  artist_id uuid not null references public.artist_profiles(user_id) on delete cascade,
  created_at timestamptz not null default now(), primary key(follower_id,artist_id), check(follower_id<>artist_id)
);
create index artist_follows_artist on public.artist_follows(artist_id);
create table public.art_collections (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check(char_length(title) between 1 and 60), description text not null default '' check(char_length(description)<=500),
  visibility text not null default 'private' check(visibility in ('private','public')),
  status text not null default 'visible' check(status in ('visible','hidden','deleted')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.art_collection_items (
  collection_id uuid not null references public.art_collections(id) on delete cascade,
  subject_kind text not null check(subject_kind in ('curated','portfolio','product')), subject_id text not null,
  created_at timestamptz not null default now(), primary key(collection_id,subject_kind,subject_id)
);
create table public.oc_events (
  id uuid primary key default gen_random_uuid(), creator_id uuid not null references public.profiles(id),
  title text not null check(char_length(title) between 3 and 100), brief text not null check(char_length(brief) between 20 and 5000),
  rules text not null check(char_length(rules) between 10 and 3000), starts_at timestamptz not null, ends_at timestamptz not null,
  allow_ai boolean not null default true, status text not null default 'draft' check(status in ('draft','published','closed','hidden')),
  created_at timestamptz not null default now(), check(ends_at>starts_at)
);
create table public.oc_event_entries (
  id uuid primary key default gen_random_uuid(), event_id uuid not null references public.oc_events(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade, title text not null check(char_length(title) between 2 and 100),
  body text not null check(char_length(body) between 20 and 5000 or (status='withdrawn' and body='')), creation_kind text not null check(creation_kind in ('human','ai')),
  portfolio_id uuid references public.portfolios(id) on delete set null, rights_confirmed boolean not null check(rights_confirmed),
  status text not null default 'pending' check(status in ('pending','approved','hidden','withdrawn')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(event_id,author_id)
);
create index oc_entries_event on public.oc_event_entries(event_id,status,created_at desc);
alter table public.artist_follows enable row level security;
alter table public.art_collections enable row level security;
alter table public.art_collection_items enable row level security;
alter table public.oc_events enable row level security;
alter table public.oc_event_entries enable row level security;
revoke all on public.artist_follows,public.art_collections,public.art_collection_items,public.oc_events,public.oc_event_entries from public,anon,authenticated;
grant select on public.artist_follows to authenticated;
grant select on public.art_collections,public.art_collection_items,public.oc_events,public.oc_event_entries to anon,authenticated;
create policy own_follows on public.artist_follows for select using(follower_id=auth.uid() and public.is_active_account());
-- Public visibility and active-author checks are centralized in safe read functions below.
create or replace function public.can_read_collection(target_id uuid) returns boolean language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.art_collections c join public.profiles p on p.id=c.owner_id where c.id=target_id and p.account_status='active' and (public.is_admin() or (c.owner_id=auth.uid() and public.is_active_account()) or (c.visibility='public' and c.status='visible')));
$$;
create policy readable_collections on public.art_collections for select using(public.can_read_collection(id));
create policy readable_collection_items on public.art_collection_items for select using(public.can_read_collection(collection_id) and public.can_read_discussion_subject(subject_kind,subject_id));
create policy readable_events on public.oc_events for select using(status in ('published','closed') or public.is_admin());
create policy readable_entries on public.oc_event_entries for select using(public.is_admin() or (author_id=auth.uid() and public.is_active_account()));

create or replace function public.get_artist_follow_state(target_artist uuid) returns table(follower_count bigint,following boolean) language sql stable security definer set search_path=public as $$
 select count(*),coalesce(bool_or(f.follower_id=auth.uid()),false) from public.artist_follows f join public.profiles p on p.id=f.follower_id
 where f.artist_id=target_artist and p.account_status='active' and exists(select 1 from public.artist_profiles a join public.profiles ap on ap.id=a.user_id where a.user_id=target_artist and a.review_status='approved' and ap.account_status='active');
$$;
create or replace function public.set_artist_follow(target_artist uuid,desired boolean) returns void language plpgsql security definer set search_path=public as $$
begin
 if not public.is_active_account() then raise exception 'active account required' using errcode='42501'; end if;
 if desired is null then raise exception 'invalid follow state'; end if;
 if not desired then delete from public.artist_follows where follower_id=auth.uid() and artist_id=target_artist; return; end if;
 if target_artist=auth.uid() then raise exception 'cannot follow yourself'; end if;
 if not exists(select 1 from public.artist_profiles a join public.profiles p on p.id=a.user_id where a.user_id=target_artist and a.review_status='approved' and p.account_status='active') then raise exception 'artist unavailable'; end if;
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,35));
 if (select count(*) from public.artist_follows where follower_id=auth.uid())>=1000 then raise exception 'follow limit reached'; end if;
 insert into public.artist_follows(follower_id,artist_id) values(auth.uid(),target_artist) on conflict do nothing;
end; $$;
create or replace function public.get_followed_artists(page_number integer default 0) returns table(artist_id uuid,display_name text,headline text,followed_at timestamptz,latest_work_at timestamptz) language plpgsql stable security definer set search_path=public as $$
begin
 if not public.is_active_account() then raise exception 'active account required' using errcode='42501'; end if;
 return query select a.user_id,p.display_name,a.headline,f.created_at,(select max(w.created_at) from public.portfolios w where w.artist_id=a.user_id and w.visibility='public') from public.artist_follows f join public.artist_profiles a on a.user_id=f.artist_id join public.profiles p on p.id=a.user_id where f.follower_id=auth.uid() and a.review_status='approved' and p.account_status='active' order by f.created_at desc,a.user_id limit 30 offset greatest(0,least(coalesce(page_number,0),100))*30;
end; $$;
create or replace function public.save_art_collection(target_id uuid,collection_title text,collection_description text default '',make_public boolean default false) returns uuid language plpgsql security definer set search_path=public as $$
declare result uuid;
begin
 if not public.is_active_account() then raise exception 'active account required' using errcode='42501'; end if;
 if char_length(trim(coalesce(collection_title,''))) not between 1 and 60 or char_length(coalesce(collection_description,''))>500 or make_public is null then raise exception 'invalid collection information'; end if;
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,35));
 if target_id is null then
  if (select count(*) from public.art_collections where owner_id=auth.uid() and status<>'deleted')>=50 then raise exception 'collection limit reached'; end if;
  insert into public.art_collections(owner_id,title,description,visibility) values(auth.uid(),trim(collection_title),trim(coalesce(collection_description,'')),case when make_public then 'public' else 'private' end) returning id into result;
 else
  update public.art_collections set title=trim(collection_title),description=trim(coalesce(collection_description,'')),visibility=case when make_public then 'public' else 'private' end,updated_at=now() where id=target_id and owner_id=auth.uid() and status='visible' returning id into result;
  if result is null then raise exception 'collection unavailable or owner access required'; end if;
 end if; return result;
end; $$;
create or replace function public.remove_art_collection(target_id uuid) returns void language plpgsql security definer set search_path=public as $$
begin
 if not public.is_active_account() then raise exception 'active account required' using errcode='42501'; end if;
 update public.art_collections set status='deleted',visibility='private',title='已删除收藏夹',description='',updated_at=now() where id=target_id and owner_id=auth.uid();
 if not found then raise exception 'owner access required'; end if;
 delete from public.art_collection_items where collection_id=target_id;
end; $$;
create or replace function public.set_collection_item(target_collection uuid,target_kind text,target_id text,desired boolean) returns void language plpgsql security definer set search_path=public as $$
begin
 if not public.is_active_account() then raise exception 'active account required' using errcode='42501'; end if;
 perform 1 from public.art_collections where id=target_collection and owner_id=auth.uid() and status='visible' for update;
 if not found then raise exception 'owner access required'; end if;
 if desired is null then raise exception 'invalid save state'; end if;
 if not desired then delete from public.art_collection_items where collection_id=target_collection and subject_kind=target_kind and subject_id=target_id; return; end if;
 if target_kind not in ('curated','portfolio','product') or not public.can_read_discussion_subject(target_kind,target_id) then raise exception 'work unavailable'; end if;
 if (select count(*) from public.art_collection_items where collection_id=target_collection)>=500 then raise exception 'collection item limit reached'; end if;
 insert into public.art_collection_items(collection_id,subject_kind,subject_id) values(target_collection,target_kind,target_id) on conflict do nothing;
end; $$;
create or replace function public.list_art_collections(only_mine boolean default false,search_text text default '',page_number integer default 0) returns table(id uuid,owner_id uuid,owner_name text,title text,description text,visibility text,created_at timestamptz,item_count bigint) language sql stable security definer set search_path=public as $$
 select c.id,c.owner_id,p.display_name,c.title,c.description,c.visibility,c.created_at,(select count(*) from public.art_collection_items i where i.collection_id=c.id and public.can_read_discussion_subject(i.subject_kind,i.subject_id))
 from public.art_collections c join public.profiles p on p.id=c.owner_id where p.account_status='active' and c.status='visible' and ((coalesce(only_mine,false) and c.owner_id=auth.uid() and public.is_active_account()) or (not coalesce(only_mine,false) and c.visibility='public')) and position(lower(left(coalesce(search_text,''),100)) in lower(c.title||' '||c.description))>0 order by c.created_at desc,c.id limit (case when only_mine then 50 else 24 end) offset greatest(0,least(coalesce(page_number,0),100))*(case when only_mine then 50 else 24 end);
$$;
create or replace function public.save_oc_event(target_id uuid,event_title text,event_brief text,event_rules text,start_time timestamptz,end_time timestamptz,ai_allowed boolean,event_status text default 'draft') returns uuid language plpgsql security definer set search_path=public as $$
declare result uuid;
begin
 if not public.is_admin() then raise exception 'admin access required' using errcode='42501'; end if;
 if event_status not in ('draft','published','closed') or char_length(trim(coalesce(event_title,''))) not between 3 and 100 or char_length(trim(coalesce(event_brief,''))) not between 20 and 5000 or char_length(trim(coalesce(event_rules,''))) not between 10 and 3000 or start_time is null or end_time is null or end_time<=start_time or ai_allowed is null then raise exception 'invalid event information'; end if;
 if target_id is null then insert into public.oc_events(creator_id,title,brief,rules,starts_at,ends_at,allow_ai,status) values(auth.uid(),trim(event_title),trim(event_brief),trim(event_rules),start_time,end_time,ai_allowed,event_status) returning id into result;
 else
  perform 1 from public.oc_events where id=target_id and status='draft' for update;
  if not found then raise exception 'published event rules cannot be changed'; end if;
  update public.oc_events set title=trim(event_title),brief=trim(event_brief),rules=trim(event_rules),starts_at=start_time,ends_at=end_time,allow_ai=ai_allowed,status=event_status where id=target_id returning id into result;
 end if;
 insert into public.platform_audit_logs(actor_id,action,entity_type,entity_id,details) values(auth.uid(),'save_oc_event','oc_event',result,jsonb_build_object('status',event_status));
 return result;
end; $$;
create or replace function public.submit_oc_entry(target_event uuid,entry_title text,entry_body text,entry_kind text,linked_portfolio uuid default null,confirm_rights boolean default false) returns uuid language plpgsql security definer set search_path=public as $$
declare event_row public.oc_events%rowtype; result uuid;
begin
 if not public.is_active_account() then raise exception 'active account required' using errcode='42501'; end if;
 select * into event_row from public.oc_events where id=target_event for share;
 if event_row.id is null or event_row.status<>'published' or now()<event_row.starts_at or now()>=event_row.ends_at then raise exception 'event not accepting entries'; end if;
 if entry_kind not in ('human','ai') or (entry_kind='ai' and not event_row.allow_ai) then raise exception 'creation kind not allowed'; end if;
 if confirm_rights is distinct from true then raise exception 'rights confirmation required'; end if;
 if char_length(trim(coalesce(entry_title,''))) not between 2 and 100 or char_length(trim(coalesce(entry_body,''))) not between 20 and 5000 then raise exception 'invalid entry information'; end if;
 if linked_portfolio is not null and not exists(select 1 from public.portfolios where id=linked_portfolio and artist_id=auth.uid() and public.can_read_discussion_subject('portfolio',id::text)) then raise exception 'own public portfolio required'; end if;
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,36));
 if exists(select 1 from public.oc_event_entries where event_id=target_event and author_id=auth.uid() and updated_at>now()-interval '30 seconds') then raise exception 'posting too frequently'; end if;
 if exists(select 1 from public.oc_event_entries where event_id=target_event and author_id=auth.uid() and status='hidden') then raise exception 'entry under moderation'; end if;
 insert into public.oc_event_entries(event_id,author_id,title,body,creation_kind,portfolio_id,rights_confirmed) values(target_event,auth.uid(),trim(entry_title),trim(entry_body),entry_kind,linked_portfolio,true)
 on conflict(event_id,author_id) do update set title=excluded.title,body=excluded.body,creation_kind=excluded.creation_kind,portfolio_id=excluded.portfolio_id,status='pending',updated_at=now() returning id into result;
 return result;
end; $$;
create or replace function public.get_oc_entries(target_event uuid,page_number integer default 0) returns table(id uuid,author_name text,title text,body text,creation_kind text,portfolio_id uuid,created_at timestamptz) language sql stable security definer set search_path=public as $$
 select e.id,p.display_name,e.title,e.body,e.creation_kind,case when public.can_read_discussion_subject('portfolio',e.portfolio_id::text) then e.portfolio_id else null end,e.created_at from public.oc_event_entries e join public.profiles p on p.id=e.author_id join public.oc_events v on v.id=e.event_id where e.event_id=target_event and e.status='approved' and p.account_status='active' and v.status in ('published','closed') order by e.created_at desc,e.id limit 24 offset greatest(0,least(coalesce(page_number,0),100))*24;
$$;
create or replace function public.withdraw_oc_entry(target_id uuid) returns void language plpgsql security definer set search_path=public as $$
begin
 if not public.is_active_account() then raise exception 'active account required' using errcode='42501'; end if;
 update public.oc_event_entries set status='withdrawn',body='',title='投稿已撤回',portfolio_id=null,updated_at=now() where id=target_id and author_id=auth.uid();
 if not found then raise exception 'owner access required'; end if;
end; $$;
revoke all on function public.can_read_collection(uuid),public.get_artist_follow_state(uuid),public.set_artist_follow(uuid,boolean),public.get_followed_artists(integer),public.save_art_collection(uuid,text,text,boolean),public.remove_art_collection(uuid),public.set_collection_item(uuid,text,text,boolean),public.list_art_collections(boolean,text,integer),public.save_oc_event(uuid,text,text,text,timestamptz,timestamptz,boolean,text),public.submit_oc_entry(uuid,text,text,text,uuid,boolean),public.get_oc_entries(uuid,integer),public.withdraw_oc_entry(uuid) from public,anon,authenticated;
grant execute on function public.can_read_collection(uuid),public.get_artist_follow_state(uuid),public.list_art_collections(boolean,text,integer),public.get_oc_entries(uuid,integer) to anon,authenticated;
grant execute on function public.set_artist_follow(uuid,boolean),public.get_followed_artists(integer),public.save_art_collection(uuid,text,text,boolean),public.remove_art_collection(uuid),public.set_collection_item(uuid,text,text,boolean),public.save_oc_event(uuid,text,text,text,timestamptz,timestamptz,boolean,text),public.submit_oc_entry(uuid,text,text,text,uuid,boolean),public.withdraw_oc_entry(uuid) to authenticated;
notify pgrst,'reload schema';
