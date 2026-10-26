import { afterEach, expect, it, vi } from 'vitest';
import { renderDiagram } from '../src/shared/api.ts';

afterEach(() => vi.unstubAllGlobals());

it('renders a 100-node diagram locally without fetching the cloud renderer', async () => {
  const fetcher = vi.fn(() => { throw new Error('unexpected fetch'); });
  vi.stubGlobal('fetch', fetcher);
  const nodeCount = 100;
  const lines: string[] = ['model "Browser render probe"'];
  for (let i = 0; i < nodeCount; i += 1) {
    lines.push(`service n${String(i).padStart(3, '0')} "Node ${i}"`);
  }
  for (let j = 0; j < 120; j += 1) {
    const from = `n${String(j % nodeCount).padStart(3, '0')}`;
    const to = `n${String((j * 7 + 13) % nodeCount).padStart(3, '0')}`;
    lines.push(`${from} -> ${to} "r${j}"`);
  }
  const result = await renderDiagram({ 'probe.dg': lines.join('\n') }, 'probe.dg', 'light');
  expect(result.ok).toBe(true);
  expect(result.svg).toContain('<svg');
  expect(fetcher).not.toHaveBeenCalled();
});

it('returns diagnostics for invalid source without fetching', async () => {
  const fetcher = vi.fn(() => { throw new Error('unexpected fetch'); });
  vi.stubGlobal('fetch', fetcher);
  const result = await renderDiagram({ 'probe.dg': 'service { missing_id' }, 'probe.dg', 'light');
  expect(result.ok).toBe(false);
  expect(result.diagnostics.length).toBeGreaterThan(0);
  expect(fetcher).not.toHaveBeenCalled();
});
