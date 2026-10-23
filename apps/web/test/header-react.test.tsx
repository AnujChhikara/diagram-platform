// @vitest-environment jsdom
import {cleanup,fireEvent,render,screen} from '@testing-library/react';
import {MemoryRouter} from 'react-router-dom';
import {afterEach,expect,it,vi} from 'vitest';
import {Header} from '../src/components/Header.tsx';
vi.mock('../src/components/AccountSlot.tsx',()=>({AccountSlot:()=> <button>Account</button>,ThemeToggle:()=> <button>Theme</button>}));
afterEach(cleanup);
it('exposes a navigation disclosure, closes on Escape, and returns focus to its trigger',()=>{
 render(<MemoryRouter><Header/></MemoryRouter>);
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
 render(<MemoryRouter><Header/></MemoryRouter>);
 const toggle=screen.getByRole('button',{name:'Open navigation'});
 const nav=screen.getByRole('navigation',{name:'Main'});
 expect(toggle.compareDocumentPosition(nav)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
 fireEvent.click(toggle);fireEvent.click(screen.getByRole('link',{name:'Docs'}));
 expect(toggle.getAttribute('aria-expanded')).toBe('false');
 fireEvent.click(toggle);fireEvent.pointerDown(screen.getByRole('button',{name:'Theme'}));
 expect(toggle.getAttribute('aria-expanded')).toBe('false');
});
