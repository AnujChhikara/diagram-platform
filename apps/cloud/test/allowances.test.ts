import { createRequire } from 'node:module';
import { readFileSync, readdirSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDiagram, createDiagrams, renameDiagram, findByName, thumbnail, thumbKey, readCurrent, saveDiagram as persistDiagram, sourceRevision, access } from '../src/diagrams.ts';
import { workspaceStamp } from '../src/render-cache.ts';
import { copyShared } from '../src/share.ts';
import { accountSummary, usageDay } from '../src/accounts.ts';
import type { Env, User } from '../src/env.ts';
const require = createRequire(realpathSync(resolve(__dirname, '../node_modules/wrangler/package.json')));
const { Miniflare } = require('miniflare');
const user: User = { id: 'alice', email: 'alice@example.test', name: 'Alice', avatarUrl: null };
async function saveDiagram(env: Env, actor: User, id: string, source: string, version: unknown, checkpoint = false, revision?: unknown) {
 return persistDiagram(env, actor, id, source, version, checkpoint, revision ?? sourceRevision(await access(env, actor, id, 'write')));
}
let mf: any;
let env: Env;
beforeAll(async () => {
 mf = new Miniflare({ workers: [{ config: { name: 'allowances', compatibilityDate: '2026-10-01', env: { DB: { type: 'd1', id: 'test' }, BUCKET: { type: 'r2', name: 'sources' } }, manifest: { mainModule: 'index.js', modules: { 'index.js': { type: 'esm', contents: 'export default {fetch(){return new Response("ok")}}' } } } } }] });
 const DB = await mf.getD1Database('DB'); const BUCKET = await mf.getR2Bucket('BUCKET');
 for (const file of readdirSync(resolve(__dirname, '../migrations')).filter(f => f.endsWith('.sql')).sort()) {
  const sql = readFileSync(resolve(__dirname, '../migrations', file), 'utf8');
  // D1 exec splits trigger bodies incorrectly; prepare each complete SQL statement.
  const statements = sql.replace(/^--.*$/gm, '').match(/\s*CREATE TRIGGER[\s\S]*?^END;|(?:[^;]+;)/gm) ?? [];
  for (const statement of statements) await DB.prepare(statement).run();
 }
 await DB.prepare("INSERT INTO users VALUES ('alice','alice','alice@example.test','Alice',NULL,0,0)").run();
 env = { DB, BUCKET, JOBS: { send: async () => {}, sendBatch: async () => {} } } as unknown as Env;
});
afterAll(async () => mf?.dispose());
beforeEach(async () => {
 const objects=(await env.BUCKET.list()).objects;
 if(objects.length) await env.BUCKET.delete(objects.map(object=>object.key));
 await env.DB.batch([env.DB.prepare('DELETE FROM diagrams'),env.DB.prepare('DELETE FROM account_daily_usage'),env.DB.prepare('DELETE FROM account_plan_assignments'),env.DB.prepare("UPDATE account_plans SET daily_new_diagrams=20,daily_saved_edits=1000 WHERE id='free'")]);
});
describe('real D1 allowance transactions', () => {
 it('allows only twenty concurrent new diagrams', async () => {
  const results = await Promise.allSettled(Array.from({length: 24}, (_, i) => createDiagram(env, user, 'u:alice', `d${i}.dg`, 'flow')));
  expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(20);
  expect(results.filter(r => r.status === 'rejected').every(r => r.status === 'rejected' && r.reason.status === 429)).toBe(true);
 });
 it('does not charge unchanged saves and prevents concurrent coalesced saves corrupting the winner', async () => {
  const row = await createDiagram(env,user,'u:alice','source.dg','flow');
  const first = await saveDiagram(env,user,row.id,'flow "first"',1);
  const second = await saveDiagram(env,user,row.id,'flow "second"',first.version,false,first.revision);
  const results = await Promise.allSettled(['flow "winner a"','flow "winner b"'].map(text => saveDiagram(env,user,row.id,text,second.version,false,second.revision)));
  expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1);
  const current = await access(env,user,row.id,'read');
  const text = await readCurrent(env,current);
  const winner = results.findIndex(r=>r.status==='fulfilled');
  expect(text).toBe(['flow "winner a"','flow "winner b"'][winner]);
  await saveDiagram(env,user,row.id,text,current.version,false,current.source_key);
  const usage = await env.DB.prepare('SELECT saved_edits FROM account_daily_usage WHERE user_id = ?').bind(user.id).first<{saved_edits:number}>();
  expect(usage?.saved_edits).toBe(3);
 });
});

describe('failure, calendar and graph accounting', () => {
 it('rolls back every file and its usage if a copied graph exceeds the remaining credit', async () => {
  await env.DB.prepare("UPDATE account_plans SET daily_new_diagrams=1 WHERE id='free'").run();
  await expect(createDiagrams(env,user,'u:alice',[['a.dg','flow'],['b.dg','model']])).rejects.toMatchObject({status:429});
  expect((await accountSummary(env,user)).usage.newDiagrams.used).toBe(0);
  expect((await accountSummary(env,user)).storage.diagrams).toBe(0);
  expect((await env.BUCKET.list()).objects).toHaveLength(0);
 });
 it('rolls back accounting if a later history statement fails', async () => {
  await env.DB.prepare("CREATE TRIGGER fail_history BEFORE INSERT ON diagram_versions BEGIN SELECT RAISE(ABORT, 'history_unavailable'); END;").run();
  try {
   await expect(createDiagram(env,user,'u:alice','failure.dg','flow')).rejects.toThrow(/history_unavailable/);
   expect((await accountSummary(env,user)).usage.newDiagrams.used).toBe(0);
   expect((await accountSummary(env,user)).storage.diagrams).toBe(0);
  } finally { await env.DB.prepare('DROP TRIGGER fail_history').run(); }
 });
 it('storage failures never reach accounting and preserve existing text/history', async () => {
  const row = await createDiagram(env,user,'u:alice','source.dg','flow');
  const failure = { ...env, BUCKET: { get: env.BUCKET.get.bind(env.BUCKET), put: async () => { throw new Error('storage unavailable'); }, delete: env.BUCKET.delete.bind(env.BUCKET) } } as unknown as Env;
  await expect(saveDiagram(failure,user,row.id,'changed',1)).rejects.toThrow('storage unavailable');
  await expect(createDiagram(failure,user,'u:alice','failed.dg','flow')).rejects.toThrow('storage unavailable');
  const snapshot = await accountSummary(env,user);
  expect(snapshot.usage.newDiagrams.used).toBe(1);
  expect(snapshot.usage.savedEdits.used).toBe(0);
  expect(await readCurrent(env,await access(env,user,row.id,'read'))).toBe('flow');
 });
 it('serializes concurrent last-edit credit on different diagrams at the 1000 boundary', async () => {
  const rows = await createDiagrams(env,user,'u:alice',[['one.dg','flow'],['two.dg','flow']]);
  await env.DB.prepare('UPDATE account_daily_usage SET saved_edits=999 WHERE user_id=? AND day=?').bind(user.id,usageDay().day).run();
  const results=await Promise.allSettled(rows.map(row=>saveDiagram(env,user,row.id,'flow "changed"',1)));
  expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1);
  expect(results.find(r=>r.status==='rejected')).toMatchObject({reason:{status:429}});
  expect((await accountSummary(env,user)).usage.savedEdits).toEqual({used:1000,limit:1000,remaining:0});
 });
 it('does not consume edit credit when an edit history transaction fails', async () => {
  const row = await createDiagram(env,user,'u:alice','source.dg','flow');
  await env.DB.prepare("CREATE TRIGGER fail_history BEFORE INSERT ON diagram_versions BEGIN SELECT RAISE(ABORT, 'history_unavailable'); END;").run();
  try { await expect(saveDiagram(env,user,row.id,'flow "changed"',1)).rejects.toThrow(/history_unavailable/); }
  finally { await env.DB.prepare('DROP TRIGGER fail_history').run(); }
  expect((await accountSummary(env,user)).usage.savedEdits.used).toBe(0);
  expect(await readCurrent(env,await access(env,user,row.id,'read'))).toBe('flow');
 });
 it('resets at UTC midnight without refunding deletes or charging existing diagrams retroactively', async () => {
  const now=Date.parse('2026-10-23T23:59:59.000Z');
  const clock=vi.spyOn(Date,'now').mockReturnValue(now);
  try {
   await env.DB.prepare("UPDATE account_plans SET daily_new_diagrams=1 WHERE id='free'").run();
   const row=await createDiagram(env,user,'u:alice','yesterday.dg','flow');
   await env.DB.prepare('DELETE FROM diagrams WHERE id=?').bind(row.id).run();
   await expect(createDiagram(env,user,'u:alice','same-day.dg','flow')).rejects.toMatchObject({status:429,retryAfter:1});
   clock.mockReturnValue(now+1000);
   const snapshot=await accountSummary(env,user);
   expect(snapshot.usage.day).toBe('2026-10-24');
   expect(snapshot.usage.resetAt).toBe(Date.parse('2026-10-25T00:00:00Z'));
   expect(snapshot.usage.newDiagrams.used).toBe(0);
   await createDiagram(env,user,'u:alice','tomorrow.dg','flow');
   expect((await accountSummary(env,user)).usage.newDiagrams.used).toBe(1);
  } finally { clock.mockRestore(); }
 });
 it('charges the acting editor across personal/team workspaces and enforces viewer roles', async () => {
  await env.DB.prepare("INSERT OR IGNORE INTO users VALUES ('bob','bob','bob@example.test','Bob',NULL,0,0)").run();
  await env.DB.prepare("INSERT OR REPLACE INTO account_plan_assignments(user_id,plan_id) VALUES ('alice','contact'),('bob','contact')").run();
  await env.DB.prepare("INSERT OR IGNORE INTO teams VALUES ('team','Team','alice',0)").run();
  await env.DB.prepare("INSERT OR REPLACE INTO team_members VALUES ('team','alice','owner',0),('team','bob','editor',0)").run();
  const bob={...user,id:'bob',email:'bob@example.test'};
  const row=await createDiagram(env,user,'t:team','team.dg','flow');
  await saveDiagram(env,bob,row.id,'flow "editor"',1);
  await createDiagram(env,bob,'u:bob','personal.dg','flow');
  expect((await accountSummary(env,bob)).usage.savedEdits.used).toBe(1);
  expect((await accountSummary(env,bob)).usage.newDiagrams.used).toBe(1);
  expect((await accountSummary(env,user)).usage.savedEdits.used).toBe(0);
  expect((await accountSummary(env,user)).storage.diagrams).toBe(0);
  await env.DB.prepare("UPDATE team_members SET role='viewer' WHERE user_id='bob'").run();
  await expect(saveDiagram(env,bob,row.id,'forbidden',2)).rejects.toMatchObject({status:403});
  await expect(createDiagram(env,bob,'t:team','forbidden.dg','flow')).rejects.toMatchObject({status:403});
 });
 it('uses a real assigned plan and adjustable free defaults', async () => {
  await env.DB.prepare("INSERT INTO account_plans (id,name,daily_new_diagrams,daily_saved_edits) VALUES ('future','Future',2,3)").run();
  await env.DB.prepare("INSERT INTO account_plan_assignments VALUES ('alice','future')").run();
  const snapshot=await accountSummary(env,user);
  expect(snapshot.user).toEqual(user);
  expect(snapshot.plan).toEqual({id:'future',name:'Future',teamWorkspaces:false});
  expect(snapshot.usage.newDiagrams.limit).toBe(2);
  expect(snapshot.usage.savedEdits.limit).toBe(3);
  await createDiagrams(env,user,'u:alice',[['one.dg','flow'],['two.dg','flow']]);
  await expect(createDiagram(env,user,'u:alice','three.dg','flow')).rejects.toMatchObject({status:429});
 });
});

it('copies the shared dependency graph atomically through the public copy entrypoint', async () => {
 const bob={...user,id:'bob',email:'bob@example.test'};
 await env.DB.prepare("INSERT OR IGNORE INTO users VALUES ('bob','bob','bob@example.test','Bob',NULL,0,0)").run();
 const sources = ['system.dg','place-order.dg'].map(name=>[name,readFileSync(resolve(__dirname,'../../../examples',name),'utf8')] as [string,string]);
 const rows=await createDiagrams(env,user,'u:alice',sources);
 const entry=rows.find(row=>row.name==='place-order.dg')!;
 await env.DB.prepare("UPDATE diagrams SET share_token='shared-copy' WHERE id=?").bind(entry.id).run();
 await env.DB.prepare("UPDATE account_plans SET daily_new_diagrams=1 WHERE id='free'").run();
 await expect(copyShared(env,'shared-copy',bob)).rejects.toMatchObject({status:429});
 expect((await accountSummary(env,bob)).storage.diagrams).toBe(0);
 expect((await accountSummary(env,bob)).usage.newDiagrams.used).toBe(0);
 await env.DB.prepare("UPDATE account_plans SET daily_new_diagrams=2 WHERE id='free'").run();
 expect(await copyShared(env,'shared-copy',bob)).toEqual({name:'place-order.dg'});
 expect((await accountSummary(env,bob)).storage.diagrams).toBe(2);
 expect((await accountSummary(env,bob)).usage.newDiagrams.used).toBe(2);
});
it('enforces workspace capacity inside concurrent transactions', async () => {
 await env.DB.prepare("UPDATE account_plans SET daily_new_diagrams=1000 WHERE id='free'").run();
 await env.DB.prepare(`WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM n WHERE x<499)
  INSERT INTO diagrams(id,user_id,space,name,kind,version,size,created_at,updated_at,write_actor,write_day)
  SELECT 'seed-'||x,'alice','u:alice','seed-'||x||'.dg','flow',1,4,0,0,'alice',? FROM n`).bind(usageDay().day).run();
 const result=await Promise.allSettled(['last-a.dg','last-b.dg'].map(name=>createDiagram(env,user,'u:alice',name,'flow')));
 expect(result.filter(r=>r.status==='fulfilled')).toHaveLength(1);
 expect(result.find(r=>r.status==='rejected')).toMatchObject({reason:{status:409}});
 expect((await accountSummary(env,user)).storage.diagrams).toBe(500);
 expect((await accountSummary(env,user)).usage.newDiagrams.used).toBe(500);
});
it('reads legacy source/history objects and charges only subsequent changed saves', async () => {
 const row=await createDiagram(env,user,'u:alice','legacy.dg','flow');
 const stored=await access(env,user,row.id,'read');
 await env.BUCKET.put(`users/alice/diagrams/${row.id}/v1.dg`,'flow');
 await env.DB.prepare('UPDATE diagrams SET source_key=NULL WHERE id=?').bind(row.id).run();
 await env.DB.prepare('UPDATE diagram_versions SET source_key=NULL WHERE diagram_id=?').bind(row.id).run();
 await env.DB.prepare('DELETE FROM account_daily_usage').run();
 const {readVersion}=await import('../src/diagrams.ts');
 expect(await readCurrent(env,{...stored,source_key:null})).toBe('flow');
 expect(await readVersion(env,user,row.id,1)).toBe('flow');
 expect((await accountSummary(env,user)).usage.newDiagrams.used).toBe(0);
 await saveDiagram(env,user,row.id,'flow "changed"',1);
 expect((await accountSummary(env,user)).usage.savedEdits.used).toBe(1);
 expect(await readVersion(env,user,row.id,1)).toBe('flow');
 expect(await readVersion(env,user,row.id,2)).toBe('flow "changed"');
});

it('rejects a stale revision even when a prior save coalesced into the same version', async () => {
 const row=await createDiagram(env,user,'u:alice','source.dg','flow');
 const first=await saveDiagram(env,user,row.id,'flow "first"',1);
 const next=await saveDiagram(env,user,row.id,'flow "second"',first.version,false,first.revision);
 expect(next.version).toBe(first.version);
 await expect(saveDiagram(env,user,row.id,'flow "stale"',first.version,false,first.revision)).rejects.toMatchObject({status:409});
 expect(await readCurrent(env,await access(env,user,row.id,'read'))).toBe('flow "second"');
 expect((await accountSummary(env,user)).usage.savedEdits.used).toBe(2);
});
it('requires revision tokens once a source revision exists', async () => {
 const row=await createDiagram(env,user,'u:alice','source.dg','flow');
 await expect(persistDiagram(env,user,row.id,'flow "revisionless"',1)).rejects.toMatchObject({status:409});
 const first=await saveDiagram(env,user,row.id,'flow "first"',1,false,row.revision);
 await expect(persistDiagram(env,user,row.id,'flow "revisionless"',first.version)).rejects.toMatchObject({status:409});
});
it('enforces aggregate workspace source bytes atomically for creates and edits', async () => {
 await env.DB.prepare("UPDATE account_plans SET daily_new_diagrams=1000 WHERE id='free'").run();
 const source='flow';
 const row=await createDiagram(env,user,'u:alice','source.dg',source);
 await env.DB.prepare(`WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM n WHERE x<63)
  INSERT INTO diagrams(id,user_id,space,name,kind,version,size,created_at,updated_at,write_actor,write_day)
  SELECT 'seed-'||x,'alice','u:alice','seed-'||x||'.dg','flow',1,262144,0,0,'alice',? FROM n`).bind(usageDay().day).run();
 // 63 full sources plus one nearly full source leaves exactly four bytes free.
 await env.DB.prepare("INSERT INTO diagrams(id,user_id,space,name,kind,version,size,created_at,updated_at,write_actor,write_day) VALUES ('near-cap','alice','u:alice','near-cap.dg','flow',1,262136,0,0,'alice',?)").bind(usageDay().day).run();
 const result=await Promise.allSettled(['last-a.dg','last-b.dg'].map(name=>createDiagram(env,user,'u:alice',name,'flow')));
 expect(result.filter(r=>r.status==='fulfilled')).toHaveLength(1);
 expect(result.find(r=>r.status==='rejected')).toMatchObject({reason:{status:413}});
 await expect(saveDiagram(env,user,row.id,'flow "too large"',1)).rejects.toMatchObject({status:413});
 expect((await accountSummary(env,user)).usage.savedEdits.used).toBe(0);
 expect(await readCurrent(env,await access(env,user,row.id,'read'))).toBe(source);
});

it('never deletes committed source candidates when a D1 commit response is lost', async () => {
 const interrupted={...env,DB:{prepare:env.DB.prepare.bind(env.DB),batch:async (statements: D1PreparedStatement[])=>{await env.DB.batch(statements);throw new Error('D1 response lost');}}} as unknown as Env;
 await expect(createDiagram(interrupted,user,'u:alice','source.dg','flow')).rejects.toThrow('D1 response lost');
 const row=await env.DB.prepare('SELECT * FROM diagrams WHERE name=?').bind('source.dg').first<any>();
 expect(await readCurrent(env,row)).toBe('flow');
 await expect(saveDiagram(interrupted,user,row.id,'flow "saved"',1)).rejects.toThrow('D1 response lost');
 expect(await readCurrent(env,await access(env,user,row.id,'read'))).toBe('flow "saved"');
});
it('reports committed saves as successful when only render enqueueing fails', async () => {
 const logs=vi.spyOn(console,'error').mockImplementation(()=>{});
 const delayed={...env,JOBS:{send:async()=>{throw new Error('queue unavailable');}}} as unknown as Env;
 try {
  const row=await createDiagram(delayed,user,'u:alice','source.dg','flow');
  const saved=await saveDiagram(delayed,user,row.id,'flow "saved"',1);
  expect(saved.version).toBe(2);
  expect(await readCurrent(env,await access(env,user,row.id,'read'))).toBe('flow "saved"');
  expect((await accountSummary(env,user)).usage.savedEdits.used).toBe(1);
 } finally { logs.mockRestore(); }
});

describe('transactional dependency renames', () => {
 async function graph() { return createDiagrams(env,user,'u:alice',[['model.dg','model shop'],['one.dg','sequence\nuse ./model.dg\na -> b: hi'],['two.dg','sequence\nuse ./model.dg\na -> b: hi']]); }
 it('leaves the complete original graph when dependent edits exceed available credits', async () => {
  const rows=await graph();
  await env.DB.prepare("UPDATE account_plans SET daily_saved_edits=1 WHERE id='free'").run();
  await expect(renameDiagram(env,user,rows[0]!.id,'renamed.dg')).rejects.toMatchObject({status:429});
  expect(await findByName(env,'u:alice','renamed.dg')).toBeUndefined();
  expect(await findByName(env,'u:alice','model.dg')).toBeDefined();
  for(const row of rows.slice(1)) expect(await readCurrent(env,await access(env,user,row.id,'read'))).toContain('use ./model.dg');
  expect((await accountSummary(env,user)).usage.savedEdits.used).toBe(0);
 });
 it('rolls back the rename when a dependency changes while sources are staged', async () => {
  const rows=await graph(); let triggered=false;
  const racing={...env,BUCKET:{get:env.BUCKET.get.bind(env.BUCKET),delete:env.BUCKET.delete.bind(env.BUCKET),put:async(...args:Parameters<R2Bucket['put']>)=>{
   if(!triggered){triggered=true;await saveDiagram(env,user,rows[1]!.id,'sequence "external"',1);}
   return env.BUCKET.put(...args);
  }}} as unknown as Env;
  await expect(renameDiagram(racing,user,rows[0]!.id,'renamed.dg')).rejects.toMatchObject({status:409});
  expect(await findByName(env,'u:alice','model.dg')).toBeDefined();
  expect(await readCurrent(env,await access(env,user,rows[1]!.id,'read'))).toBe('sequence "external"');
  expect(await readCurrent(env,await access(env,user,rows[2]!.id,'read'))).toContain('use ./model.dg');
  expect((await accountSummary(env,user)).usage.savedEdits.used).toBe(1);
 });
 it('commits renamed source references together and charges only changed text', async () => {
  const rows=await graph();
  const result=await renameDiagram(env,user,rows[0]!.id,'renamed.dg');
  expect(result.name).toBe('renamed.dg');
  expect(result.updated).toEqual(['one.dg','two.dg']);
  for(const row of rows.slice(1)) expect(await readCurrent(env,await access(env,user,row.id,'read'))).toContain('use ./renamed.dg');
  expect((await accountSummary(env,user)).usage.savedEdits.used).toBe(2);
  await renameDiagram(env,user,rows[0]!.id,'model.dg');
  const simple=await createDiagram(env,user,'u:alice','simple.dg','flow');
  await renameDiagram(env,user,simple.id,'simple-renamed.dg');
  expect((await accountSummary(env,user)).usage.savedEdits.used).toBe(4);
 });
});

it('preserves original names and dependency sources if rename staging fails in R2', async () => {
 const rows=await createDiagrams(env,user,'u:alice',[['model.dg','model shop'],['one.dg','sequence\nuse ./model.dg'],['two.dg','sequence\nuse ./model.dg']]);
 let puts=0;
 const failing={...env,BUCKET:{get:env.BUCKET.get.bind(env.BUCKET),delete:env.BUCKET.delete.bind(env.BUCKET),put:async(...args:Parameters<R2Bucket['put']>)=>{
  if(++puts===2) throw new Error('storage unavailable');
  return env.BUCKET.put(...args);
 }}} as unknown as Env;
 await expect(renameDiagram(failing,user,rows[0]!.id,'renamed.dg')).rejects.toThrow('storage unavailable');
 expect(await findByName(env,'u:alice','model.dg')).toBeDefined();
 expect(await findByName(env,'u:alice','renamed.dg')).toBeUndefined();
 for(const row of rows.slice(1)) expect(await readCurrent(env,await access(env,user,row.id,'read'))).toContain('use ./model.dg');
 expect((await accountSummary(env,user)).usage.savedEdits.used).toBe(0);
 expect((await env.BUCKET.list()).objects).toHaveLength(3);
});
it('rejects stale thumbnails after workspace dependency changes', async () => {
 const rows=await createDiagrams(env,user,'u:alice',[['model.dg','model shop'],['diagram.dg','sequence\nuse ./model.dg']]);
 const stamp=await workspaceStamp(env,'u:alice');
 await env.BUCKET.put(thumbKey(rows[1]!.id),'image',{customMetadata:{stamp}});
 expect(await (await thumbnail(env,user,rows[1]!.id)).text()).toBe('image');
 await saveDiagram(env,user,rows[0]!.id,'model updated',1);
 await expect(thumbnail(env,user,rows[1]!.id)).rejects.toMatchObject({status:404});
});
it('returns the exact committed source revision if another writer saves before the response', async () => {
 const row=await createDiagram(env,user,'u:alice','source.dg','flow');
 let triggered=false;
 const laterWriter={...env,JOBS:{send:async()=>{
  if(!triggered){triggered=true;await saveDiagram(env,user,row.id,'flow "later writer"',2,true);}
 }}} as unknown as Env;
 const result=await saveDiagram(laterWriter,user,row.id,'flow "my save"',1);
 expect(result.version).toBe(2);
 const current=await access(env,user,row.id,'read');
 expect(current.version).toBe(3);
 expect(result.revision).not.toBe(current.source_key);
 await expect(saveDiagram(env,user,row.id,'flow "local edit"',result.version,false,result.revision)).rejects.toMatchObject({status:409});
});
it('rejects a revisionless stale writer after a revision-aware client coalesces', async () => {
 const row=await createDiagram(env,user,'u:alice','source.dg','flow');
 const first=await saveDiagram(env,user,row.id,'flow "first"',1,false,row.revision);
 const coalesced=await saveDiagram(env,user,row.id,'flow "new client"',first.version,false,first.revision);
 expect(coalesced.version).toBe(first.version);
 await expect(persistDiagram(env,user,row.id,'flow "old client"',first.version)).rejects.toMatchObject({status:409});
 expect(await readCurrent(env,await access(env,user,row.id,'read'))).toBe('flow "new client"');
});
