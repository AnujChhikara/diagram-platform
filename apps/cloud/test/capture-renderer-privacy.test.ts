import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { vi } from 'vitest';
import { expect, it, beforeAll, afterAll, beforeEach } from 'vitest';

vi.mock('@resvg/resvg-wasm', () => ({
  Resvg: vi.fn(function () {
    return { render: () => ({ asPng: () => new Uint8Array([1]), pixels: new Uint8Array(4), width: 1, height: 1 }) };
  }),
  initWasm: vi.fn(async () => {}),
}));
vi.mock('@resvg/resvg-wasm/index_bg.wasm', () => ({ default: new ArrayBuffer(8) }));
vi.mock('../../../packages/fonts/files/Inter-Regular.ttf', () => {
  const bytes = readFileSync(resolve(process.cwd(), 'packages/fonts/files/Inter-Regular.ttf'));
  return { default: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
});
vi.mock('../../../packages/fonts/files/Inter-SemiBold.ttf', () => {
  const bytes = readFileSync(resolve(process.cwd(), 'packages/fonts/files/Inter-SemiBold.ttf'));
  return { default: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
});

import { themeSvgFor } from '../src/engine.ts';
import type { Files } from '@dg/core/portable';
import { readSvgSource, decodeSource } from '@dg/export/source';
import { database, alice } from './helpers/database.ts';
import { createDiagram } from '../src/diagrams.ts';
import { captureSnapshot, listSnapshots, privateSnapshot } from '../src/render-snapshots.ts';

const entry = 'view.dg';
const files: Files = {
  'model.dg': 'model shop\n# PRIVATE-COMMENT-MARKER\nperson customer "Customer"\nservice api "API"\nservice secretNode "Secret Service"\n',
  'view.dg': 'architecture "Order path"\nuse ./model.dg\ndirection right\nshow customer, api\n',
};

const expectedLabels = ['Order path', 'Customer', 'API'];

function assertSourceFree(svg: string) {
  expect(svg).toContain('<svg');
  for (const label of expectedLabels) expect(svg).toContain(label);
  expect(readSvgSource(svg)).toBeUndefined();
  expect(svg).not.toContain('<metadata id="dg-source"');
  expect(svg).not.toContain('PRIVATE-COMMENT-MARKER');
  expect(svg).not.toContain('Secret Service');
}

it('actual renderer emits source-free SVG for light, dark, auto, and default themes', async () => {
  const light = await themeSvgFor(files, entry, 'light', false);
  const dark = await themeSvgFor(files, entry, 'dark', false);
  const auto = await themeSvgFor(files, entry, 'auto', false);
  const defaulted = await themeSvgFor(files, entry, 'light');

  expect(light).toBeDefined();
  expect(dark).toBeDefined();
  expect(auto).toBeDefined();
  expect(defaulted).toBeDefined();
  assertSourceFree(light!);
  assertSourceFree(dark!);
  assertSourceFree(auto!);
  assertSourceFree(defaulted!);
});

it('actual renderer decodes the real source payload only when source is requested', async () => {
  const sourceSvg = await themeSvgFor(files, entry, 'light', true);
  expect(sourceSvg).toBeDefined();
  const sourceText = readSvgSource(sourceSvg!);
  expect(sourceText).toBeDefined();
  const decoded = decodeSource(sourceText!);
  expect(decoded.entry).toBe(entry);
  expect(decoded.files['model.dg']).toContain('PRIVATE-COMMENT-MARKER');
  expect(decoded.files['model.dg']).toContain('Secret Service');
  expect(decoded.files['view.dg']).toContain('show customer, api');
});

it('source-free and source-included SVGs differ only by source control with the same labels', async () => {
  const sourceFree = await themeSvgFor(files, entry, 'light', false);
  const sourceIncluded = await themeSvgFor(files, entry, 'light', true);
  expect(sourceFree).toBeDefined();
  expect(sourceIncluded).toBeDefined();

  const withoutMetadata = sourceIncluded!.replace(/<metadata id="dg-source">[\s\S]*?<\/metadata>\n?/, '');
  expect(withoutMetadata).toBe(sourceFree);
  for (const label of expectedLabels) {
    expect(sourceFree).toContain(label);
    expect(sourceIncluded).toContain(label);
  }
});

let harness: Awaited<ReturnType<typeof database>>;
beforeAll(async () => {
  harness = await database();
});
afterAll(async () => {
  await harness?.close();
});
beforeEach(async () => {
  await harness.env.DB.batch([
    harness.env.DB.prepare('DELETE FROM diagrams'),
    harness.env.DB.prepare('DELETE FROM account_daily_usage'),
  ]);
});

it('captureSnapshot persists a source-free SVG and retains the private dependency payload', async () => {
  const model = await createDiagram(harness.env, alice, 'u:alice', 'model.dg', files['model.dg']);
  const view = await createDiagram(harness.env, alice, 'u:alice', 'view.dg', files['view.dg']);

  const pin = await captureSnapshot(harness.env, alice, view.id, 'light');
  const frozen = await privateSnapshot(harness.env, alice, view.id, pin.id);

  expect(readSvgSource(frozen.svg)).toBeUndefined();
  expect(frozen.svg).not.toContain('<metadata id="dg-source"');
  expect(frozen.files['model.dg']).toContain('PRIVATE-COMMENT-MARKER');

  const record = await harness.env.DB.prepare('SELECT storage_key FROM render_snapshots WHERE id = ? AND diagram_id = ?')
    .bind(pin.id, view.id)
    .first<{ storage_key: string }>();
  expect(record?.storage_key).toBeTruthy();
  const object = await harness.env.BUCKET.get(record!.storage_key);
  expect(object).toBeTruthy();
  const stored = await object!.json<{ svg: string; files: Record<string, string> }>();
  expect(readSvgSource(stored.svg)).toBeUndefined();
  expect(stored.files['model.dg']).toContain('PRIVATE-COMMENT-MARKER');

  const listed = await listSnapshots(harness.env, alice, view.id);
  expect(listed).toHaveLength(1);
  expect(listed[0]).not.toHaveProperty('files');
  expect(listed[0]).not.toHaveProperty('svg');
  expect(listed[0]).not.toHaveProperty('source');
});
