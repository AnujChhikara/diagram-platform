// @vitest-environment jsdom
import {cleanup,fireEvent,render,screen,within} from '@testing-library/react';
import {QueryClientProvider} from '@tanstack/react-query';
import {MemoryRouter} from 'react-router-dom';
import {afterEach,expect,it,vi} from 'vitest';
import {Header} from '../src/components/Header.tsx';
import {createQueryClient} from '../src/app/query-client.ts';
import {keys} from '../src/app/keys.ts';
vi.mock('../src/components/AccountSlot.tsx',()=>({AccountSlot:()=> <button>Account</button>,ThemeToggle:()=> <button>Theme</button>}));
afterEach(cleanup);

const account = {id:'header-user',email:'header@test.dev',name:'Header User',avatarUrl:null};
const authenticatedSession = {kind:'cloud' as const,user:account,google:true};
const anonymousSession = {kind:'cloud' as const,user:null,google:true};

function renderHeader(session?: typeof authenticatedSession | typeof anonymousSession) {
  const client = createQueryClient();
  if (session) client.setQueryData(keys.session,session);
  return {client,...render(<QueryClientProvider client={client}><MemoryRouter><Header/></MemoryRouter></QueryClientProvider>)};
}

it('exposes a navigation disclosure, closes on Escape, and returns focus to its trigger',()=>{
  renderHeader(anonymousSession);
  const toggle=screen.getByRole('button',{name:'Open navigation'});
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(toggle);
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  expect(toggle.getAttribute('aria-controls')).toBe(screen.getByRole('navigation',{name:'Main'}).id);
  fireEvent.keyDown(document,{key:'Escape'});
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  expect(document.activeElement).toBe(toggle);
});
it('places navigation after its trigger in keyboard order and dismisses it on selection or outside interaction',()=>{
  renderHeader(anonymousSession);
  const toggle=screen.getByRole('button',{name:'Open navigation'});
  const nav=screen.getByRole('navigation',{name:'Main'});
  expect(toggle.compareDocumentPosition(nav)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.click(toggle);fireEvent.click(screen.getByRole('link',{name:'Docs'}));
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(toggle);fireEvent.pointerDown(screen.getByRole('button',{name:'Theme'}));
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
});
it('shows the public navigation and no Product or Workspace for anonymous sessions',()=>{
  renderHeader(anonymousSession);
  for (const label of ['AI agents','Editor','Templates','Integrations','Pricing','Docs']) {
    expect(screen.getByRole('link',{name:label})).toBeTruthy();
  }
  expect(screen.queryByRole('button',{name:'Product'})).toBeNull();
  expect(screen.queryByRole('link',{name:'Workspace'})).toBeNull();
});
it('discloses the Product submenu through a real button with Editor, Agents, and Workspace links',()=>{
  renderHeader(authenticatedSession);
  const product=screen.getByRole('button',{name:'Product'});
  expect(product.getAttribute('aria-expanded')).toBe('false');
  expect(product.getAttribute('aria-haspopup')).toBe('menu');
  fireEvent.click(product);
  expect(product.getAttribute('aria-expanded')).toBe('true');
  const menu=screen.getByRole('list',{name:'Product menu'});
  expect(within(menu).getByRole('link',{name:'Editor'})).toBeTruthy();
  expect(within(menu).getByRole('link',{name:'Agents'})).toBeTruthy();
  expect(within(menu).getByRole('link',{name:'Workspace'})).toBeTruthy();
});
it('closes the Product submenu on Escape and restores focus to its trigger',()=>{
  renderHeader(authenticatedSession);
  const product=screen.getByRole('button',{name:'Product'});
  fireEvent.click(product);
  expect(product.getAttribute('aria-expanded')).toBe('true');
  fireEvent.keyDown(document,{key:'Escape'});
  expect(product.getAttribute('aria-expanded')).toBe('false');
  expect(document.activeElement).toBe(product);
});
it('closes the Product submenu on outside interaction',()=>{
  renderHeader(authenticatedSession);
  const product=screen.getByRole('button',{name:'Product'});
  fireEvent.click(product);
  fireEvent.pointerDown(screen.getByRole('button',{name:'Theme'}));
  expect(product.getAttribute('aria-expanded')).toBe('false');
});
it('closes the Product submenu when a submenu link is selected',()=>{
  renderHeader(authenticatedSession);
  const product=screen.getByRole('button',{name:'Product'});
  fireEvent.click(product);
  const menu=screen.getByRole('list',{name:'Product menu'});
  fireEvent.click(within(menu).getByRole('link',{name:'Editor'}));
  expect(product.getAttribute('aria-expanded')).toBe('false');
});