// @vitest-environment jsdom
import {cleanup, render, screen} from '@testing-library/react';
import {afterEach,expect,it} from 'vitest';
import {MemoryRouter} from 'react-router-dom';
import {PageSkeleton,RouteSkeleton,LoadingRows} from '../src/components/Loading.tsx';
afterEach(cleanup);
it('reserves an editor-shaped loading surface with one accessible announcement',()=>{
 render(<MemoryRouter initialEntries={['/editor']}><RouteSkeleton /></MemoryRouter>);
 expect(screen.getByRole('main').className).toContain('loading-editor');
 expect(screen.getByRole('main').getAttribute('aria-busy')).toBe('true');
 expect(document.querySelectorAll('.skeleton[aria-hidden="true"]').length).toBeGreaterThan(5);
});
it('reserves account panels and the default diagram list while data is pending',()=>{
 const page=render(<PageSkeleton kind="account" label="Loading your account…"/>);
 expect(document.querySelector('.account-allowances')).toBeTruthy();
 expect(screen.getByRole('status').textContent).toContain('Loading your account');
 page.rerender(<PageSkeleton kind="diagrams"/>);
 expect(screen.getByRole('main').className).toContain('1120px');
 expect(screen.getByRole('main').className).toContain('md:pt-16');
 expect(document.querySelectorAll('.skeleton[style*="100px"]')).toHaveLength(3);
 expect(document.querySelector('aside .skeleton')).toBeTruthy();
});
it('can show an inline loading state without nested main landmarks',()=>{
 render(<main><LoadingRows label="Loading members…"/></main>);
 expect(screen.getAllByRole('main')).toHaveLength(1);
 expect(screen.getByRole('status').textContent).toBe('Loading members…');
});
