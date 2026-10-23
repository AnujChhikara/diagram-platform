import {expect,it} from 'vitest';
import {parse,print} from '@dg/dsl';
import {compile,layout,toSvg} from '../src/portable.ts';
import {sourceFromModel} from '../src/model-io.ts';
const examples={
 kanban:'kanban "Release"\ncolumn todo "To do" {\n card api "Build API" owner=Anuj priority=high\n}\ncolumn done "Done" {\n card docs "Write docs" owner=Team priority=low\n}',
 journey:'journey "Onboarding"\nstage signup "Sign up" {\n action form "Complete form" actor=Customer score=2\n action verify "Verify email" actor=Customer score=4\n}\nstage start "First use" {\n action diagram "Save first diagram" actor=Customer score=5\n}'
};
it.each(Object.entries(examples))('%s round-trips card metadata and renders readable rows',async(kind,source)=>{
 const p=parse(source);expect(p.diagnostics).toEqual([]);expect(print(parse(print(p.doc)).doc)).toBe(print(p.doc));
 expect(parse(sourceFromModel(p.doc)).doc.nodes).toEqual(p.doc.nodes);
 const svg=toSvg(await layout(compile({'x.dg':source},'x.dg')));expect(svg).not.toMatch(/NaN|Infinity/);
 if(kind==='kanban'){expect(svg).toContain('Anuj');expect(svg).toContain('high');}
 else {expect(svg).toContain('Customer');expect(svg).toContain('2/5');}
});
it.each(['journey\naction x score=6','journey\nstage s {\naction x score=0\n}','journey\nstage s {\naction x score=NaN\n}','kanban\ncard x','kanban\ncolumn c {\ncard x priority=urgent\n}'])('rejects invalid board containment and metadata',text=>expect(parse(text).diagnostics.some(d=>d.severity==='error')).toBe(true));
it('bounds board cards before layout',()=>expect(parse('kanban\ncolumn todo {\n'+Array.from({length:101},(_,i)=>'card c'+i).join('\n')+'\n}').diagnostics.some(d=>d.message.includes('100'))).toBe(true));
