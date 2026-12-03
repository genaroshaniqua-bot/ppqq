-- Populated only by a future verified payment webhook, never by browser clients or simulated orders.
create table public.verified_shop_payments (
 order_id uuid primary key references public.shop_orders(id), provider text not null check(char_length(provider) between 2 and 100),
 transaction_id text not null check(char_length(transaction_id) between 3 and 200), amount numeric(12,2) not null check(amount>0),
 currency text not null check(currency='CNY'), status text not null check(status in ('captured','refunded','chargeback')),
 verified_at timestamptz not null default now(), unique(provider,transaction_id)
);
alter table public.verified_shop_payments enable row level security;
revoke all on public.verified_shop_payments from public,anon,authenticated;
grant select,insert,update on public.verified_shop_payments to service_role;
create table public.product_photo_reviews (
 id uuid primary key default gen_random_uuid(), order_item_id uuid not null unique references public.shop_order_items(id),
 buyer_id uuid not null references public.profiles(id), product_id uuid not null references public.products(id),
 rating integer not null check(rating between 1 and 5), body text not null check(char_length(body) between 10 and 2000),
 photo_paths text[] not null check(cardinality(photo_paths) between 1 and 4), rights_confirmed boolean not null check(rights_confirmed),
 status text not null default 'pending' check(status in ('pending','approved','hidden','withdrawn')),
 created_at timestamptz not null default now()
);
-- Withdrawal removes the content but retains an immutable purchase-use marker.
alter table public.product_photo_reviews drop constraint product_photo_reviews_body_check;
alter table public.product_photo_reviews drop constraint product_photo_reviews_photo_paths_check;
alter table public.product_photo_reviews add constraint review_content_length check((status='withdrawn' and body='' and cardinality(photo_paths)=0) or (char_length(body) between 10 and 2000 and cardinality(photo_paths) between 1 and 4));
create index photo_reviews_product on public.product_photo_reviews(product_id,status,created_at desc);
alter table public.product_photo_reviews enable row level security;
revoke all on public.product_photo_reviews from public,anon,authenticated;
grant select on public.product_photo_reviews to authenticated;
create policy own_or_admin_photo_reviews on public.product_photo_reviews for select using(public.is_admin() or (buyer_id=auth.uid() and public.is_active_account()));
create or replace function public.has_verified_shop_purchase(target_item uuid) returns boolean language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.shop_order_items i join public.shop_orders o on o.id=i.order_id join public.verified_shop_payments v on v.order_id=o.id join public.products p on p.id=i.product_id where i.id=target_item and o.payment_status='paid' and o.fulfillment_status='completed' and v.status='captured' and v.amount=o.amount and v.currency='CNY' and p.kind='physical' and p.seller_id<>o.buyer_id);
$$;
-- Deliberately authenticated-only: this helper must not expose order existence to anonymous callers.
create or replace function public.can_upload_review_photo(object_name text) returns boolean language sql stable security definer set search_path=public as $$
 select public.is_active_account() and split_part(object_name,'/',1)=auth.uid()::text and object_name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.webp$'
 and exists(select 1 from public.shop_order_items i join public.shop_orders o on o.id=i.order_id where i.id::text=split_part(object_name,'/',2) and o.buyer_id=auth.uid() and public.has_verified_shop_purchase(i.id) and not exists(select 1 from public.product_photo_reviews r where r.order_item_id=i.id));
$$;
create or replace function public.can_read_review_photo(object_name text) returns boolean language sql stable security definer set search_path=public as $$
 select public.is_admin() or (public.is_active_account() and split_part(object_name,'/',1)=auth.uid()::text) or exists(select 1 from public.product_photo_reviews r join public.profiles p on p.id=r.buyer_id where object_name=any(r.photo_paths) and r.status='approved' and p.account_status='active' and public.has_verified_shop_purchase(r.order_item_id) and public.can_read_discussion_subject('product',r.product_id::text));
$$;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('review-photos','review-photos',false,5242880,array['image/webp']) on conflict(id) do nothing;
create or replace function public.reserve_review_photo_upload(object_name text) returns boolean language plpgsql security definer set search_path=public as $$
begin
 if not public.can_upload_review_photo(object_name) then return false; end if;
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,37));
 return (select count(*) from storage.objects where bucket_id='review-photos' and split_part(name,'/',1)=auth.uid()::text and not exists(select 1 from public.product_photo_reviews r where name=any(r.photo_paths)))<8;
end; $$;
revoke all on function public.reserve_review_photo_upload(text) from public,anon,authenticated;
grant execute on function public.reserve_review_photo_upload(text) to authenticated;
create policy upload_owned_review_photos on storage.objects for insert to authenticated with check(bucket_id='review-photos' and public.reserve_review_photo_upload(name));
create policy read_review_photos on storage.objects for select to anon,authenticated using(bucket_id='review-photos' and public.can_read_review_photo(name));
create policy remove_unused_review_photos on storage.objects for delete to authenticated using(bucket_id='review-photos' and public.is_active_account() and split_part(name,'/',1)=auth.uid()::text and not exists(select 1 from public.product_photo_reviews r where name=any(r.photo_paths)));
create or replace function public.get_review_eligible_items(target_product uuid) returns table(item_id uuid,order_id uuid,product_title text,purchased_at timestamptz) language plpgsql stable security definer set search_path=public as $$
begin
 if not public.is_active_account() then raise exception 'active account required' using errcode='42501'; end if;
 return query select i.id,o.id,p.title,o.created_at from public.shop_order_items i join public.shop_orders o on o.id=i.order_id join public.products p on p.id=i.product_id where i.product_id=target_product and o.buyer_id=auth.uid() and public.has_verified_shop_purchase(i.id) and not exists(select 1 from public.product_photo_reviews r where r.order_item_id=i.id) order by o.created_at desc limit 50;
end; $$;
create or replace function public.submit_product_photo_review(target_item uuid,rating_value integer,review_body text,photos text[],confirm_rights boolean default false) returns uuid language plpgsql security definer set search_path=public as $$
declare item public.shop_order_items%rowtype; new_id uuid; photo text;
begin
 if not public.is_active_account() then raise exception 'active account required' using errcode='42501'; end if;
 select i.* into item from public.shop_order_items i join public.shop_orders o on o.id=i.order_id where i.id=target_item and o.buyer_id=auth.uid() for update of i;
 if item.id is null or not public.has_verified_shop_purchase(item.id) then raise exception 'verified completed purchase required'; end if;
 if confirm_rights is distinct from true then raise exception 'rights confirmation required'; end if;
 if rating_value is null or rating_value not between 1 and 5 or char_length(trim(coalesce(review_body,''))) not between 10 and 2000 or coalesce(cardinality(photos),0) not between 1 and 4 then raise exception 'invalid review information'; end if;
 if exists(select 1 from public.product_photo_reviews where order_item_id=target_item) then raise exception 'review already submitted'; end if;
 if (select count(distinct x) from unnest(photos) x)<>cardinality(photos) then raise exception 'invalid review photos'; end if;
 foreach photo in array photos loop
  if photo is null or split_part(photo,'/',2)<>target_item::text or not public.can_upload_review_photo(photo) or not exists(select 1 from storage.objects where bucket_id='review-photos' and name=photo and (metadata->>'size')::bigint between 1 and 5242880 and metadata->>'mimetype'='image/webp') then raise exception 'invalid review photos'; end if;
 end loop;
 insert into public.product_photo_reviews(order_item_id,buyer_id,product_id,rating,body,photo_paths,rights_confirmed) values(item.id,auth.uid(),item.product_id,rating_value,trim(review_body),photos,true) returning id into new_id;
 return new_id;
end; $$;
create or replace function public.get_product_photo_reviews(target_product uuid,page_number integer default 0) returns table(id uuid,buyer_name text,rating integer,body text,photo_paths text[],created_at timestamptz) language sql stable security definer set search_path=public as $$
 select r.id,p.display_name,r.rating,r.body,r.photo_paths,r.created_at from public.product_photo_reviews r join public.profiles p on p.id=r.buyer_id where r.product_id=target_product and r.status='approved' and p.account_status='active' and public.has_verified_shop_purchase(r.order_item_id) and public.can_read_discussion_subject('product',r.product_id::text) order by r.created_at desc,r.id limit 12 offset greatest(0,least(coalesce(page_number,0),100))*12;
$$;
create or replace function public.withdraw_product_photo_review(target_id uuid) returns void language plpgsql security definer set search_path=public as $$
begin
 if not public.is_active_account() then raise exception 'active account required' using errcode='42501'; end if;
 update public.product_photo_reviews set status='withdrawn',body='',photo_paths='{}' where id=target_id and buyer_id=auth.uid();
 if not found then raise exception 'owner access required'; end if;
end; $$;
create or replace function public.moderate_social_content(content_kind text,target_id uuid,operation text,reason text) returns void language plpgsql security definer set search_path=public as $$
begin
 if not public.is_admin() then raise exception 'admin access required' using errcode='42501'; end if;
 if char_length(trim(coalesce(reason,''))) not between 5 and 1000 then raise exception 'moderation reason required'; end if;
 if content_kind='collection' and operation in ('hide','restore') then update public.art_collections set status=case when operation='hide' then 'hidden' else 'visible' end where id=target_id and status<>'deleted';
 elsif content_kind='entry' and operation in ('hide','approve') then update public.oc_event_entries set status=case when operation='hide' then 'hidden' else 'approved' end where id=target_id and status<>'withdrawn';
 elsif content_kind='review' and operation in ('hide','approve') then update public.product_photo_reviews set status=case when operation='hide' then 'hidden' else 'approved' end where id=target_id and status<>'withdrawn' and (operation='hide' or public.has_verified_shop_purchase(order_item_id));
 elsif content_kind='event' and operation in ('hide','close','restore') then update public.oc_events set status=case when operation='hide' then 'hidden' else 'closed' end where id=target_id and status<>'draft';
 else raise exception 'invalid moderation action'; end if;
 if not found then raise exception 'content unavailable'; end if;
 insert into public.platform_audit_logs(actor_id,action,entity_type,entity_id,details) values(auth.uid(),'social_'||operation,content_kind,target_id,jsonb_build_object('reason',trim(reason)));
end; $$;
create or replace function public.report_social_content(content_kind text,target_id uuid,report_reason text) returns uuid language plpgsql security definer set search_path=public as $$
declare valid boolean:=false; new_id uuid; target_key text;
begin
 if not public.is_active_account() then raise exception 'active account required' using errcode='42501'; end if;
 if char_length(trim(coalesce(report_reason,''))) not between 10 and 1000 then raise exception 'invalid report length'; end if;
 if content_kind='collection' then select exists(select 1 from public.art_collections where id=target_id and visibility='public' and status='visible' and public.can_read_collection(id)) into valid;
 elsif content_kind='entry' then select exists(select 1 from public.oc_event_entries e join public.oc_events v on v.id=e.event_id where e.id=target_id and e.status='approved' and v.status in ('published','closed')) into valid;
 elsif content_kind='review' then select exists(select 1 from public.product_photo_reviews r where r.id=target_id and r.status='approved' and public.has_verified_shop_purchase(r.order_item_id) and public.can_read_discussion_subject('product',r.product_id::text)) into valid;
 elsif content_kind='event' then select exists(select 1 from public.oc_events where id=target_id and status in ('published','closed')) into valid;
 end if;
 if not valid then raise exception 'content unavailable'; end if;
 target_key='social_'||content_kind||':'||target_id::text;
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,34));
 if exists(select 1 from public.trust_cases c where c.reporter_id=auth.uid() and c.target_id=target_key and status in ('submitted','triaged','in_review','awaiting_user')) then raise exception 'report already submitted'; end if;
 if (select count(*) from public.trust_cases where reporter_id=auth.uid() and created_at>now()-interval '1 hour')>=10 then raise exception 'posting too frequently'; end if;
 insert into public.trust_cases(reporter_id,case_type,target_type,target_id,reason_code,description) values(auth.uid(),'content_report','other',target_key,'social',trim(report_reason)) returning id into new_id;
 return new_id;
end; $$;
revoke all on function public.has_verified_shop_purchase(uuid),public.can_upload_review_photo(text),public.can_read_review_photo(text),public.get_review_eligible_items(uuid),public.submit_product_photo_review(uuid,integer,text,text[],boolean),public.get_product_photo_reviews(uuid,integer),public.withdraw_product_photo_review(uuid),public.moderate_social_content(text,uuid,text,text),public.report_social_content(text,uuid,text) from public,anon,authenticated;
grant execute on function public.can_upload_review_photo(text),public.get_review_eligible_items(uuid),public.submit_product_photo_review(uuid,integer,text,text[],boolean),public.withdraw_product_photo_review(uuid),public.moderate_social_content(text,uuid,text,text),public.report_social_content(text,uuid,text) to authenticated;
grant execute on function public.can_read_review_photo(text),public.get_product_photo_reviews(uuid,integer) to anon,authenticated;
notify pgrst,'reload schema';
