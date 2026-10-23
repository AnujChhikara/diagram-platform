// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ShareViewer } from '../src/features/share/ShareViewer.tsx';
const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 80"><text>Diagram</text></svg>';
beforeEach(() => { URL.createObjectURL = vi.fn(() => 'blob:test'); URL.revokeObjectURL = vi.fn(); });
afterEach(cleanup);
it('keeps SVG in an image context, scopes keyboard controls and releases its object URL', async () => {
 const fetchSvg = vi.fn(async () => svg.replace('</svg>', '<script>window.BAD=true</script></svg>'));
 const view = render(<><a href="#">Outside</a><ShareViewer fetchSvg={fetchSvg} fallbackUrl="/fallback.png" title="One" kindName="Flow" /></>);
 await waitFor(() => expect(view.container.querySelector('img')?.src).toBe('blob:test'));
 expect(view.container.querySelector('script')).toBeNull();
 fireEvent.keyDown(window, { key: '+' });
 expect(screen.getByRole('button', { name: 'Fit to screen' }).textContent).toBe('Fit');
 const viewport = screen.getByRole('group', { name: 'Flow: One' });
 fireEvent.keyDown(viewport, { key: '+' });
 expect(screen.getByRole('button', { name: 'Fit to screen' }).textContent).not.toBe('Fit');
 fireEvent.keyDown(viewport, { key: '0' });
 expect(screen.getByRole('button', { name: 'Fit to screen' }).textContent).toBe('Fit');
 view.rerender(<><a href="#">Outside</a><ShareViewer fetchSvg={fetchSvg} fallbackUrl="/fallback.png" title="Updated" kindName="Flow" /></>);
 expect(fetchSvg).toHaveBeenCalledTimes(1);
 view.unmount(); expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test');
});
it('reports the resolved theme and allows a loaded view to use the static image', async () => {
 const fetchSvg = vi.fn(async () => svg);
 const onThemeChange=vi.fn();
 const view = render(<ShareViewer onThemeChange={onThemeChange} fetchSvg={fetchSvg} fallbackUrl="/fallback.png" title="One" kindName="Flow" />);
 await waitFor(() => expect(fetchSvg).toHaveBeenCalledTimes(1));
 fireEvent.change(screen.getByLabelText('Diagram theme'), { target: { value: 'dark' } });
 await waitFor(() => expect(fetchSvg).toHaveBeenCalledWith('dark', expect.any(AbortSignal)));
 expect(onThemeChange).toHaveBeenLastCalledWith('dark');
 await waitFor(() => expect(screen.getByRole('button', { name: 'Static image' })).toBeTruthy());
 fireEvent.click(screen.getByRole('button', { name: 'Static image' }));
 expect(view.container.querySelector('img')?.getAttribute('src')).toBe('/fallback.png');
});
it.each([401,403,404,410])('does not bypass access/revocation errors with a fallback (%s)', async (status) => {
 const fetchSvg = vi.fn(async () => { throw Object.assign(new Error('Denied'), { status }); });
 const view = render(<ShareViewer fetchSvg={fetchSvg} fallbackUrl="/private.png" title="One" kindName="Flow" />);
 await screen.findByRole('alert'); expect(view.container.querySelector('img')).toBeNull();
 expect(screen.queryByRole('button', { name: 'Show static image' })).toBeNull();
});

it('keeps error announcements and recovery controls outside image semantics', async () => {
 const fetchSvg=vi.fn(async()=>{throw new Error('Temporary render failure');});
 render(<ShareViewer fetchSvg={fetchSvg} fallbackUrl="/fallback.png" title="One" kindName="Flow" />);
 const error=await screen.findByRole('alert');
 expect(error.closest('[role="img"]')).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'Show static image'}));
 expect(screen.getByRole('img',{name:'Flow: One'}).getAttribute('src')).toBe('/fallback.png');
 expect(screen.getByRole('button',{name:'Retry interactive view'})).toBeTruthy();
});
