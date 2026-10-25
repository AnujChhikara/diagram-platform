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
it('discloses the Product submenu through a real button with Editor, Agents, and Workspace links',()=>{
 render(<MemoryRouter><Header/></MemoryRouter>);
 const product=screen.getByRole('button',{name:'Product'});
 expect(product.getAttribute('aria-expanded')).toBe('false');
 expect(product.getAttribute('aria-haspopup')).toBe('menu');
 fireEvent.click(product);
 expect(product.getAttribute('aria-expanded')).toBe('true');
 expect(screen.getByRole('link',{name:'Editor'})).toBeTruthy();
 expect(screen.getByRole('link',{name:'Agents'})).toBeTruthy();
 expect(screen.getByRole('link',{name:'Workspace'})).toBeTruthy();
});
it('closes the Product submenu on Escape and restores focus to its trigger',()=>{
 render(<MemoryRouter><Header/></MemoryRouter>);
 const product=screen.getByRole('button',{name:'Product'});
 fireEvent.click(product);
 expect(product.getAttribute('aria-expanded')).toBe('true');
 fireEvent.keyDown(document,{key:'Escape'});
 expect(product.getAttribute('aria-expanded')).toBe('false');
 expect(document.activeElement).toBe(product);
});
it('closes the Product submenu on outside interaction',()=>{
 render(<MemoryRouter><Header/></MemoryRouter>);
 const product=screen.getByRole('button',{name:'Product'});
 fireEvent.click(product);
 fireEvent.pointerDown(screen.getByRole('button',{name:'Theme'}));
 expect(product.getAttribute('aria-expanded')).toBe('false');
});
it('closes the Product submenu when a submenu link is selected',()=>{
 render(<MemoryRouter><Header/></MemoryRouter>);
 const product=screen.getByRole('button',{name:'Product'});
 fireEvent.click(product);
 fireEvent.click(screen.getByRole('link',{name:'Editor'}));
 expect(product.getAttribute('aria-expanded')).toBe('false');
});
