import { expect, it } from 'vitest';
import { dependencyDigest, renderIdentityHash, RENDERER_VERSION } from '../src/render-identity.ts';
it('hashes reachable dependency contents, independent of input order and unrelated files', async () => {
 const files = { 'view.dg': 'architecture\nuse ./model.dg\nshow api', 'model.dg': 'model\nservice api "API"' };
 const first = await dependencyDigest(files, 'view.dg');
 expect(await dependencyDigest({ 'unused.dg': 'flow', ...Object.fromEntries(Object.entries(files).reverse()) }, 'view.dg')).toBe(first);
 expect(await dependencyDigest({ ...files, 'model.dg': 'model\nservice api "Changed"' }, 'view.dg')).not.toBe(first);
 expect(await dependencyDigest({ 'view.dg': files['view.dg'] }, 'view.dg')).toBeUndefined();
});
it('includes renderer, revision, theme, preset, format and normalized options', async () => {
 const identity = { dependencyDigest: 'digest', rendererVersion: RENDERER_VERSION, revision: 'one', presetId: 'raw', theme: 'light', format: 'svg', options: { source: false, fonts: true } };
 const first = await renderIdentityHash(identity);
 expect(await renderIdentityHash({ ...identity, options: { fonts: true, source: false } })).toBe(first);
 for (const key of ['rendererVersion','revision','theme','presetId','format','dependencyDigest'] as const) expect(await renderIdentityHash({ ...identity, [key]: 'different' })).not.toBe(first);
});
