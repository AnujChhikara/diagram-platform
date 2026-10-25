// @vitest-environment jsdom
import {cleanup,fireEvent,render,screen} from '@testing-library/react';
import {QueryClientProvider} from '@tanstack/react-query';
import {MemoryRouter} from 'react-router-dom';
import {afterEach,expect,it,vi} from 'vitest';
import {Header} from '../src/components/Header.tsx';
import {createQueryClient} from '../src/app/query-client.ts';
import {keys} from '../src/app/keys.ts';

vi.mock('../src/components/AccountSlot.tsx',()=>({AccountSlot:()=> <button>Account</button>}));
afterEach(cleanup);

const account = {id:'header-user',email:'header@test.dev',name:'Header User',avatarUrl:null};
const authenticatedSession = {kind:'cloud' as const,user:account,google:true};
const anonymousSession = {kind:'cloud' as const,user:null,google:true};

function renderHeader(session?: typeof authenticatedSession | typeof anonymousSession, initialEntries = ['/']) {
  const client = createQueryClient();
  if (session) client.setQueryData(keys.session,session);
  return {client,...render(<QueryClientProvider client={client}><MemoryRouter initialEntries={initialEntries}><Header/></MemoryRouter></QueryClientProvider>)};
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
  fireEvent.click(toggle);
  fireEvent.click(screen.getByRole('link',{name:'AI agents'}));
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(toggle);
  fireEvent.pointerDown(screen.getByRole('button',{name:'Account'}));
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
});

it('shows primary anonymous links AI agents and Pricing only, with Pricing linking to #pricing and not active on plain home',()=>{ 
  renderHeader(anonymousSession, ['/']);
  expect(screen.getByRole('link',{name:'AI agents'})).toBeTruthy();
  const pricing = screen.getByRole('link',{name:'Pricing'});
  expect(pricing.getAttribute('href')).toBe('/#pricing');
  expect(pricing.getAttribute('aria-current')).toBeNull();
  expect(screen.queryByRole('link',{name:'Editor'})).toBeNull();
  expect(screen.queryByRole('link',{name:'Templates'})).toBeNull();
  expect(screen.queryByRole('link',{name:'Integrations'})).toBeNull();
  expect(screen.queryByRole('link',{name:'Docs'})).toBeNull();
  expect(screen.queryByRole('button',{name:'Product'})).toBeNull();
  expect(screen.getByRole('button',{name:'Account'})).toBeTruthy();
  expect(screen.queryByRole('button',{name:'Theme'})).toBeNull();
});

it('shows AI agents, Editor, and Pricing only for signed in sessions',()=>{ 
  renderHeader(authenticatedSession);
  expect(screen.getByRole('link',{name:'AI agents'})).toBeTruthy();
  expect(screen.getByRole('link',{name:'Editor'})).toBeTruthy();
  expect(screen.getByRole('link',{name:'Pricing'})).toBeTruthy();
  expect(screen.queryByRole('link',{name:'Templates'})).toBeNull();
  expect(screen.queryByRole('link',{name:'Integrations'})).toBeNull();
  expect(screen.queryByRole('link',{name:'Docs'})).toBeNull();
  expect(screen.queryByRole('button',{name:'Product'})).toBeNull();
  expect(screen.getByRole('button',{name:'Account'})).toBeTruthy();
});
