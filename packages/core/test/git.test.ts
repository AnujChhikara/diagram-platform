import {expect,it} from 'vitest';
import {parse,print} from '@dg/dsl';
import {compile,layout,toSvg} from '../src/portable.ts';
import {sourceFromModel} from '../src/model-io.ts';
const source='git "Release"\nbranch main "Main"\nbranch feature "Feature"\ncommit c1 "Initial" branch=main\ncommit c2 "Change" branch=feature parent=c1\ncommit c3 "Main change" branch=main\ncommit c4 "Merge feature" branch=main merge=c2 tag=v1';
it('renders branch lanes and merge ancestry and round-trips stable commit IDs',async()=>{
 const p=parse(source);expect(p.diagnostics).toEqual([]);expect(print(parse(print(p.doc)).doc)).toBe(print(p.doc));
 expect(parse(sourceFromModel(p.doc)).doc.nodes).toEqual(p.doc.nodes);
 const scene=await layout(compile({'x.dg':source},'x.dg'));
 expect(scene.items.filter(i=>i.kind==='shape'&&i.shape==='point')).toHaveLength(4);
 expect(scene.items.filter(i=>i.kind==='line'&&i.role==='edge')).toHaveLength(4);
 const svg=toSvg(scene);expect(svg).toContain('v1');expect(svg).toContain('Feature');expect(svg).not.toMatch(/NaN|Infinity/);
});
it.each([
 ['commit c branch=oops','branch'],
 ['branch main\ncommit c branch=main parent=later\ncommit later branch=main','earlier'],
 ['branch main\ncommit c branch=main\ncommit d branch=main merge=c','different branch'],
 ['branch main\ncommit c branch=main parent=c','earlier'],
])('rejects invalid Git ancestry %s',(body,hint)=>expect(parse('git\n'+body).diagnostics.some(d=>d.message.includes(hint))).toBe(true));
it('bounds commit count before layout',()=>expect(parse('git\nbranch main\n'+Array.from({length:201},(_,i)=>'commit c'+i+' branch=main').join('\n')).diagnostics.some(d=>d.message.includes('200'))).toBe(true));
it('rejects invalid ancestry through JSON authoring too',()=>expect(()=>sourceFromModel({kind:'git',nodes:[{id:'c',type:'commit',attrs:{branch:'missing'}}]})).toThrow(/branch/));
it('routes merges around unrelated commits instead of through their dots',async()=>{
 const {readability}=await import('../src/readability.ts');
 const scene=await layout(compile({'x.dg':source},'x.dg'));
 expect(readability(scene).edgesThroughNodes).toBe(0);
});
