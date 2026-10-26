// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ManagedDeliveryViewer } from '../src/features/share/ManagedDeliveryViewer.tsx';

const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><text>x</text></svg>';

beforeEach(() => { URL.createObjectURL = vi.fn(() => 'blob:test'); URL.revokeObjectURL = vi.fn(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function mount(token = 'token123') {
  return render(
    <MemoryRouter initialEntries={[`/p/${token}`]}>
      <Routes><Route path="/p/:token" element={<ManagedDeliveryViewer />} /></Routes>
    </MemoryRouter>,
  );
}

it('shows loading then ready', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(svg, { status: 200, headers: { 'content-type': 'image/svg+xml' } })));
  mount();
  expect(screen.getByText('Loading diagram…')).toBeTruthy();
  await waitFor(() => expect(screen.getByRole('img')).toBeTruthy());
  expect(vi.mocked(fetch)).toHaveBeenCalledWith('/p/token123.svg', expect.objectContaining({ credentials: 'omit', cache: 'no-store' }));
});

it('shows revoked for a 410 response', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 410 })));
  mount();
  await screen.findByText('This link no longer works');
});

it('fetches private viewer SVG with same-origin credentials', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(svg, { status: 200, headers: { 'content-type': 'image/svg+xml' } })));
  render(
    <MemoryRouter initialEntries={['/deliveries/private123/view']}>
      <Routes><Route path="/deliveries/:id/view" element={<ManagedDeliveryViewer />} /></Routes>
    </MemoryRouter>,
  );
  await waitFor(() => expect(screen.getByRole('img')).toBeTruthy());
  expect(vi.mocked(fetch)).toHaveBeenCalledWith('/api/v1/deliveries/private123/viewer.svg', expect.objectContaining({ credentials: 'same-origin', cache: 'no-store' }));
});