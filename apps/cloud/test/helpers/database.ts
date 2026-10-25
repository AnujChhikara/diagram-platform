import { createRequire } from 'node:module';
import { readFileSync, readdirSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Env, User } from '../../src/env.ts';
const require = createRequire(realpathSync(resolve(import.meta.dirname, '../../node_modules/wrangler/package.json')));
const { Miniflare } = require('miniflare');
export const alice: User = { id: 'alice', email: 'alice@example.test', name: 'Alice', avatarUrl: null };
export const bob: User = { id: 'bob', email: 'bob@example.test', name: 'Bob', avatarUrl: null };
export async function database(options: { teamAccess?: boolean } = {}) {
  const mf = new Miniflare({ workers: [{ config: {
    name: 'v1-foundation', compatibilityDate: '2026-10-01',
    env: { DB: { type: 'd1', id: 'test' }, BUCKET: { type: 'r2', name: 'sources' } },
    manifest: { mainModule: 'index.js', modules: { 'index.js': { type: 'esm', contents: 'export default {fetch(){return new Response("ok")}}' } } },
  } }] });
  const DB = await mf.getD1Database('DB');
  for (const file of readdirSync(resolve(import.meta.dirname, '../../migrations')).filter((f) => f.endsWith('.sql')).sort()) {
    const sql = readFileSync(resolve(import.meta.dirname, '../../migrations', file), 'utf8');
    const statements = sql.replace(/^--.*$/gm, '').match(/\s*CREATE TRIGGER[\s\S]*?^END;|(?:[^;]+;)/gm) ?? [];
    for (const statement of statements) await DB.prepare(statement).run();
  }
  for (const user of [alice, bob]) await DB.prepare('INSERT INTO users VALUES (?,?,?,?,NULL,0,0)').bind(user.id, user.id, user.email, user.name).run();
  if (options.teamAccess) {
    for (const user of [alice, bob]) {
      await DB.prepare('INSERT OR REPLACE INTO account_plan_assignments (user_id, plan_id) VALUES (?, ?)').bind(user.id, 'contact').run();
    }
  }
  const limit = { limit: async () => ({ success: true }) };
  const env = { DB, BUCKET: await mf.getR2Bucket('BUCKET'), JOBS: { send: async () => {}, sendBatch: async () => {} }, APP_URL: 'http://localhost', SESSION_SECRET: 'local-test-only', API_RATE_LIMITER: limit, WRITE_RATE_LIMITER: limit, AUTH_RATE_LIMITER: limit, EXPORT_RATE_LIMITER: limit } as unknown as Env;
  return { env, close: () => mf.dispose() };
}
