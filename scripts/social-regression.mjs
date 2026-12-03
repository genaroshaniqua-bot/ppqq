import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
let passed = 0;
async function main() {
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema storage;
    create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create function auth.role() returns text language sql stable as $$ select current_user::text $$;
    create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects(id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid, metadata jsonb);
    alter table storage.objects enable row level security;
    create function storage.foldername(text) returns text[] language sql immutable as $$ select string_to_array($1, '/') $$;
    grant usage on schema public,auth,storage to anon,authenticated,service_role;
    grant all on storage.objects to anon,authenticated;
    grant execute on function auth.uid(),auth.role(),storage.foldername(text) to anon,authenticated;
    alter default privileges in schema public grant all on tables to anon,authenticated,service_role;
    alter default privileges in schema public grant all on sequences to anon,authenticated,service_role;
    alter default privileges in schema public grant execute on functions to anon,authenticated,service_role;
  `);
  for (const file of (await readdir('supabase/migrations')).filter(x=>x.endsWith('.sql')).sort()) {
    // gen_random_uuid is built into PostgreSQL; the extension's other APIs aren't used here.
    const sql=(await readFile('supabase/migrations/'+file,'utf8')).replace(/create extension if not exists "pgcrypto";/i,'');
    try { await db.exec(sql); } catch(e) { throw new Error(`${file}: ${e.message}`); }
  }
  const buyer='11111111-1111-4111-8111-111111111111', artist='22222222-2222-4222-8222-222222222222', other='33333333-3333-4333-8333-333333333333', admin='44444444-4444-4444-8444-444444444444';
  await db.exec(`insert into auth.users(id,email) values ('${buyer}','buyer@test.invalid'),('${artist}','artist@test.invalid'),('${other}','other@test.invalid'),('${admin}','admin@test.invalid');
    update public.profiles set role='artist' where id='${artist}'; update public.profiles set role='admin' where id='${admin}';
    insert into public.artist_profiles(user_id,review_status) values ('${artist}','approved');`);
  async function as(role,uid,sql) {
    return db.transaction(async tx=>{
      await tx.exec(`set local role ${role};`);
      await tx.query("select set_config('request.jwt.claim.sub', $1, true)",[uid??'']);
      return tx.query(sql);
    });
  }
  async function deny(role,uid,sql,pattern=/permission denied|authentication required|active account required|access required|row-level security/) {
    await assert.rejects(()=>as(role,uid,sql),pattern); passed++;
  }
  const check=(actual,expected)=>{assert.deepEqual(actual,expected);passed++;};
  await db.exec("insert into public.discussion_catalog(id) values('social-art')");
  const work=(await db.query(`insert into public.portfolios(artist_id,title,image_url,visibility) values('${artist}','Original OC','${artist}/public.png','public') returning id`)).rows[0].id;
  const product=(await db.query(`insert into public.products(seller_id,title,description,kind,price) values('${artist}','OC standee','Original standee description','physical',10) returning id`)).rows[0].id;
  await deny('anon',null,`select public.set_artist_follow('${artist}',true)`);
  await deny('authenticated',buyer,`insert into public.artist_follows(follower_id,artist_id) values('${other}','${artist}')`);
  await deny('authenticated',artist,`select public.set_artist_follow('${artist}',true)`,/cannot follow yourself/);
  await deny('authenticated',buyer,`select public.set_artist_follow('${other}',true)`,/artist unavailable/);
  await as('authenticated',buyer,`select public.set_artist_follow('${artist}',true)`);
  await as('authenticated',buyer,`select public.set_artist_follow('${artist}',true)`);
  check((await as('anon',null,`select * from public.get_artist_follow_state('${artist}')`)).rows,[{follower_count:1,following:false}]);
  check((await as('authenticated',buyer,`select * from public.get_artist_follow_state('${artist}')`)).rows[0].following,true);
  check((await as('authenticated',other,`select * from public.artist_follows`)).rows.length,0);
  await deny('anon',null,`select * from public.artist_follows`);
  check((await as('authenticated',buyer,`select * from public.get_followed_artists()`)).rows[0].artist_id,artist);
  await as('authenticated',buyer,`select public.set_artist_follow('${artist}',false)`);
  check((await as('authenticated',buyer,`select * from public.get_followed_artists()`)).rows.length,0);
  const collection=(await as('authenticated',buyer,`select public.save_art_collection(null,'Private inspiration','A collection description') as id`)).rows[0].id;
  check((await as('anon',null,`select * from public.art_collections where id='${collection}'`)).rows.length,0);
  check((await as('authenticated',other,`select * from public.art_collections where id='${collection}'`)).rows.length,0);
  check((await as('authenticated',buyer,`select * from public.list_art_collections(true)`)).rows.length,1);
  await deny('authenticated',other,`select public.save_art_collection('${collection}','Stolen','',true)`,/owner access required/);
  await deny('authenticated',other,`select public.remove_art_collection('${collection}')`);
  await deny('authenticated',other,`select public.set_collection_item('${collection}','curated','social-art',true)`);
  await as('authenticated',buyer,`select public.set_collection_item('${collection}','curated','social-art',true)`);
  await as('authenticated',buyer,`select public.set_collection_item('${collection}','portfolio','${work}',true)`);
  check((await as('anon',null,`select * from public.art_collection_items where collection_id='${collection}'`)).rows.length,0);
  await as('authenticated',buyer,`select public.save_art_collection('${collection}','Public inspiration','An original collection',true)`);
  check((await as('anon',null,`select * from public.list_art_collections(false,'original')`)).rows.length,1);
  check((await as('anon',null,`select * from public.list_art_collections(false,'%')`)).rows.length,0);
  check((await as('anon',null,`select * from public.art_collection_items where collection_id='${collection}'`)).rows.length,2);
  await db.exec(`update public.portfolios set visibility='paid',access_price=10 where id='${work}'`);
  check((await as('anon',null,`select * from public.art_collection_items where collection_id='${collection}'`)).rows.length,1);
  await deny('authenticated',buyer,`select public.set_collection_item('${collection}','portfolio','${work}',true)`,/work unavailable/);
  await deny('authenticated',buyer,`select public.set_collection_item('${collection}','topic','fake',true)`,/work unavailable/);
  await db.exec(`update public.portfolios set visibility='public',access_price=0 where id='${work}'`);
  await as('authenticated',other,`select public.report_social_content('collection','${collection}','This collection needs a review')`);passed++;
  await deny('authenticated',other,`select public.report_social_content('collection','${collection}','This is the same report again')`,/already submitted/);
  await deny('authenticated',other,`select public.moderate_social_content('collection','${collection}','hide','Hide this collection')`);
  await as('authenticated',admin,`select public.moderate_social_content('collection','${collection}','hide','Hidden during review')`);
  check((await as('anon',null,`select * from public.art_collections where id='${collection}'`)).rows.length,0);
  await deny('authenticated',buyer,`select public.save_art_collection('${collection}','Try to unhide','',true)`,/unavailable/);
  await as('authenticated',admin,`select public.moderate_social_content('collection','${collection}','restore','Restored after review')`);
  await as('authenticated',buyer,`select public.save_art_collection('${collection}','Private again','',false)`);
  check((await as('anon',null,`select * from public.art_collection_items where collection_id='${collection}'`)).rows.length,0);
  await as('authenticated',buyer,`select public.remove_art_collection('${collection}')`);
  await deny('authenticated',admin,`select public.moderate_social_content('collection','${collection}','restore','Do not restore deleted content')`,/content unavailable/);
  check((await db.query(`select count(*)::int as count from public.art_collection_items where collection_id='${collection}'`)).rows[0].count,0);
  await deny('authenticated',buyer,`select public.save_oc_event(null,'Original OC event','A sufficiently detailed event introduction','Original characters, all rights retained',now(),now()+interval '7 days',true)`);
  const event=(await as('authenticated',admin,`select public.save_oc_event(null,'Original OC event','A sufficiently detailed event introduction','Original characters, all rights retained',now()-interval '1 day',now()+interval '7 days',false,'draft') as id`)).rows[0].id;
  check((await as('anon',null,`select * from public.oc_events`)).rows.length,0);
  await deny('authenticated',buyer,`select public.submit_oc_entry('${event}','OC name','A detailed original character description','human',null,true)`,/event not accepting/);
  await as('authenticated',admin,`select public.save_oc_event('${event}','Original OC event','A sufficiently detailed event introduction','Original characters, all rights retained',now()-interval '1 day',now()+interval '7 days',false,'published')`);
  check((await as('anon',null,`select * from public.oc_events`)).rows.length,1);
  await deny('authenticated',admin,`select public.save_oc_event('${event}','Changed rules','A sufficiently detailed event introduction','Changed rules after publication',now(),now()+interval '7 days',true,'published')`,/rules cannot be changed/);
  await deny('authenticated',buyer,`select public.submit_oc_entry('${event}','AI entry','A detailed original character description','ai',null,true)`,/creation kind not allowed/);
  await deny('authenticated',buyer,`select public.submit_oc_entry('${event}','OC name','A detailed original character description','human',null,false)`,/rights confirmation/);
  await deny('authenticated',buyer,`select public.submit_oc_entry('${event}','OC name','A detailed original character description','human','${work}',true)`,/own public portfolio required/);
  const entry=(await as('authenticated',artist,`select public.submit_oc_entry('${event}','Original astronomer','A detailed original astronomer character description','human','${work}',true) as id`)).rows[0].id;
  check((await as('anon',null,`select * from public.get_oc_entries('${event}')`)).rows.length,0);
  check((await as('authenticated',buyer,`select * from public.oc_event_entries where id='${entry}'`)).rows.length,0);
  await deny('authenticated',buyer,`select public.moderate_social_content('entry','${entry}','approve','Approve my friend')`);
  await as('authenticated',admin,`select public.moderate_social_content('entry','${entry}','approve','Approved original character')`);
  check((await as('anon',null,`select * from public.get_oc_entries('${event}')`)).rows[0].portfolio_id,work);
  await db.exec(`update public.portfolios set visibility='paid',access_price=10 where id='${work}'`);
  check((await as('anon',null,`select * from public.get_oc_entries('${event}')`)).rows[0].portfolio_id,null);
  await deny('authenticated',buyer,`select public.withdraw_oc_entry('${entry}')`);
  await as('authenticated',artist,`select public.withdraw_oc_entry('${entry}')`);
  check((await as('anon',null,`select * from public.get_oc_entries('${event}')`)).rows.length,0);
  await deny('authenticated',admin,`select public.moderate_social_content('entry','${entry}','approve','Cannot restore withdrawal')`,/content unavailable/);
  await as('authenticated',admin,`select public.moderate_social_content('event','${event}','close','The activity is now closed')`);
  await deny('authenticated',buyer,`select public.submit_oc_entry('${event}','Late OC','A detailed original character description','human',null,true)`,/event not accepting/);
  const order=(await db.query(`insert into public.shop_orders(buyer_id,amount,payment_status,fulfillment_status) values('${buyer}',10,'paid','completed') returning id`)).rows[0].id;
  const item=(await db.query(`insert into public.shop_order_items(order_id,product_id,quantity,unit_price) values('${order}','${product}',1,10) returning id`)).rows[0].id;
  const photo=`${buyer}/${item}/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.webp`;
  // A historical simulated paid/completed order has no eligibility or upload rights.
  check((await as('authenticated',buyer,`select * from public.get_review_eligible_items('${product}')`)).rows.length,0);
  await deny('authenticated',buyer,`insert into storage.objects(bucket_id,name) values('review-photos','${photo}')`);
  await deny('authenticated',buyer,`select public.submit_product_photo_review('${item}',5,'An actual purchase review',array['${photo}'],true)`,/verified completed purchase required/);
  await deny('authenticated',admin,`insert into public.verified_shop_payments(order_id,provider,transaction_id,amount,currency,status) values('${order}','test-provider','verified-transaction',10,'CNY','captured')`);
  await deny('authenticated',buyer,`select * from public.verified_shop_payments`);
  await deny('anon',null,`select public.has_verified_shop_purchase('${item}')`);
  // Trusted webhook fixture in this isolated database only.
  await db.exec(`insert into public.verified_shop_payments(order_id,provider,transaction_id,amount,currency,status) values('${order}','isolated-test','test-transaction',10,'CNY','captured')`);
  check((await as('authenticated',buyer,`select * from public.get_review_eligible_items('${product}')`)).rows.length,1);
  check((await as('authenticated',other,`select * from public.get_review_eligible_items('${product}')`)).rows.length,0);
  await deny('authenticated',other,`insert into storage.objects(bucket_id,name) values('review-photos','${photo}')`);
  await deny('authenticated',buyer,`insert into storage.objects(bucket_id,name) values('review-photos','${buyer}/${item}/payload.svg')`);
  await as('authenticated',buyer,`insert into storage.objects(bucket_id,name,metadata) values('review-photos','${photo}','{"size":100,"mimetype":"image/webp"}')`);
  check((await as('anon',null,`select * from storage.objects where name='${photo}'`)).rows.length,0);
  await deny('authenticated',other,`select public.submit_product_photo_review('${item}',5,'Try to review another buyer order',array['${photo}'],true)`,/verified completed purchase required/);
  await deny('authenticated',buyer,`select public.submit_product_photo_review('${item}',5,'Missing rights confirmation',array['${photo}'],false)`,/rights confirmation/);
  await deny('authenticated',buyer,`select public.submit_product_photo_review('${item}',5,'Duplicated photo paths test',array['${photo}','${photo}'],true)`,/invalid review photos/);
  const extraPhotos=[];
  for(let i=0;i<7;i++){const path=`${buyer}/${item}/bbbbbbbb-bbbb-4bbb-8bbb-${String(i).padStart(12,'0')}.webp`;extraPhotos.push(path);await as('authenticated',buyer,`insert into storage.objects(bucket_id,name,metadata) values('review-photos','${path}','{"size":100,"mimetype":"image/webp"}')`);}
  await deny('authenticated',buyer,`insert into storage.objects(bucket_id,name,metadata) values('review-photos','${buyer}/${item}/cccccccc-cccc-4ccc-8ccc-cccccccccccc.webp','{"size":100,"mimetype":"image/webp"}')`);
  for(const path of extraPhotos)await as('authenticated',buyer,`delete from storage.objects where name='${path}'`);
  const review=(await as('authenticated',buyer,`select public.submit_product_photo_review('${item}',4,'The standee printing is clear and sturdy',array['${photo}'],true) as id`)).rows[0].id;
  check((await as('anon',null,`select * from public.get_product_photo_reviews('${product}')`)).rows.length,0);
  check((await as('authenticated',buyer,`delete from storage.objects where name='${photo}' returning id`)).rows.length,0);
  check((await as('authenticated',buyer,`update storage.objects set metadata='{}' where name='${photo}' returning id`)).rows.length,0);
  await deny('authenticated',buyer,`select public.submit_product_photo_review('${item}',1,'Trying to submit a duplicate review',array['${photo}'],true)`,/already submitted/);
  await as('authenticated',admin,`select public.moderate_social_content('review','${review}','approve','Purchase and photo reviewed')`);
  check((await as('anon',null,`select * from public.get_product_photo_reviews('${product}')`)).rows[0].rating,4);
  check((await as('anon',null,`select * from storage.objects where name='${photo}'`)).rows.length,1);
  await db.exec(`update public.verified_shop_payments set status='refunded' where order_id='${order}'`);
  check((await as('anon',null,`select * from public.get_product_photo_reviews('${product}')`)).rows.length,0);
  check((await as('anon',null,`select * from storage.objects where name='${photo}'`)).rows.length,0);
  await db.exec(`update public.verified_shop_payments set status='captured',amount=1 where order_id='${order}'`);
  check((await as('anon',null,`select * from public.get_product_photo_reviews('${product}')`)).rows.length,0);
  await db.exec(`update public.verified_shop_payments set amount=10 where order_id='${order}'`);
  await deny('authenticated',other,`select public.withdraw_product_photo_review('${review}')`);
  await as('authenticated',buyer,`select public.withdraw_product_photo_review('${review}')`);
  check((await db.query(`select body,photo_paths,status from public.product_photo_reviews where id='${review}'`)).rows,[{body:'',photo_paths:[],status:'withdrawn'}]);
  check((await as('authenticated',buyer,`delete from storage.objects where name='${photo}' returning id`)).rows.length,1);
  await deny('authenticated',admin,`select public.moderate_social_content('review','${review}','approve','Do not restore a withdrawn review')`,/content unavailable/);
  check((await as('authenticated',buyer,`select * from public.get_review_eligible_items('${product}')`)).rows.length,0);
  await db.exec(`update public.profiles set account_status='suspended' where id='${buyer}'`);
  await deny('authenticated',buyer,`select public.set_artist_follow('${artist}',true)`);
  await deny('authenticated',buyer,`select public.save_art_collection(null,'Blocked collection')`);
  await deny('authenticated',buyer,`select public.get_review_eligible_items('${product}')`);
  check((await db.query(`select count(*)::int as count from public.platform_audit_logs where action like 'social_%'`)).rows[0].count,5);
  console.log(`Social security regression passed: ${passed} checks; isolated PostgreSQL only.`);
}
try { await main(); } catch(e) { console.error(e.stack); process.exitCode=1; } finally { await db.close(); }
