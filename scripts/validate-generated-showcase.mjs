import assert from 'node:assert/strict';
import { readFile,readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const read=async path=>JSON.parse(await readFile(path,'utf8'));
const generated=await read('src/data/lobby-generated.json'), curated=await read('src/data/lobby-curated.json');
const credits=await read('public/images/lobby-generated/credits.json'), prompts=await read('public/images/lobby-generated/prompts.json'), mockups=await read('src/data/commission-mockups.json');
const all=[...generated,...curated];assert.equal(new Set(all.map(x=>x.id)).size,all.length);
assert.equal(credits.count,generated.length);assert.equal(credits.items.length,generated.length);
assert.equal((await readdir('public/images/lobby-generated')).filter(x=>x.endsWith('.webp')).length,generated.length);
for (const row of generated) {
 const record=credits.items.find(x=>x.id===row.id);assert.ok(record);
 for(const key of Object.keys(row))assert.deepEqual(record[key],row[key]);
 assert.equal(row.creation_kind,'ai');assert.equal(row.attribution.origin_type,'generated');assert.ok(row.width>=1024&&row.height>=1024);
 assert.equal(record.generation.tool,'built-in image_gen');assert.ok(prompts.some(x=>x.key===record.generation.prompt_key&&x.prompt.length>100));
 assert.equal(createHash('sha256').update(await readFile('public'+row.image_url)).digest('hex'),record.file_sha256);
 for(const key of ['techniques','traits','tones'])assert.ok(row.facets[key].length);
 assert.equal(row.facets.origin.kind,'original');assert.ok(row.facets.origin.note.includes('AI'));
}
for(const item of mockups)assert.ok(generated.some(x=>x.id===item.id&&x.image_url===item.imageUrl));
const catalog=await readFile('supabase/migrations/0034_discussion_catalog.sql','utf8');for(const row of all)assert.ok(catalog.includes("('"+row.id+"')"));
for(const category of ['头像','立绘','插画','海报','角色设定','Live2D','表情徽章','Q版','场景','漫画','服装设计','周边设计','像素画','3D模型'])assert.ok(all.some(x=>x.category===category),category);
console.log(`Verified ${generated.length} generated images, ${mockups.length} applied mockups and ${all.length} discussion catalog entries; every named art category contains work.`);
