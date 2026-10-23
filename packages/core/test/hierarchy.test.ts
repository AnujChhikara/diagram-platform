import {expect,it} from 'vitest';
import {parse,print} from '@dg/dsl';
import {compile,layout,toSvg} from '../src/portable.ts';
import {sourceFromModel} from '../src/model-io.ts';
const source='tree "Project"\nitem root "src" {\n item ui "components, shared" {\n  item button "Button.tsx"\n }\n item api "api.ts"\n}';
it.each(['tree','wbs'])('%s preserves explicit IDs and nested hierarchy',async kind=>{
 const text=source.replace(/^tree/,kind),p=parse(text);expect(p.diagnostics).toEqual([]);
 const formatted=print(p.doc);expect(print(parse(formatted).doc)).toBe(formatted);
 expect(parse(sourceFromModel(p.doc)).doc.nodes.map(n=>[n.id,n.parent])).toEqual(p.doc.nodes.map(n=>[n.id,n.parent]));
 const svg=toSvg(await layout(compile({'x.dg':text},'x.dg')));
 expect(svg).toContain('components, shared');expect(svg).not.toMatch(/NaN|Infinity/);
 if(kind==='wbs')expect(svg).toContain('1.1.1');
});
it('rejects multiple roots, excessive nesting and too many hierarchy items',()=>{
 expect(parse('tree\nitem a\nitem b').diagnostics.some(d=>d.message.includes('root'))).toBe(true);
 const deep='tree\n'+Array.from({length:34},(_,i)=>'item n'+i+' {').join('\n')+'\n'+'}\n'.repeat(34);
 expect(parse(deep).diagnostics.some(d=>d.message.includes('depth'))).toBe(true);
 expect(parse('tree\nitem root {\n'+Array.from({length:201},(_,i)=>'item n'+i).join('\n')+'\n}').diagnostics.some(d=>d.message.includes('200'))).toBe(true);
});
it('rejects cyclic JSON hierarchies before a formatter can drop their nodes',()=>{
 expect(()=>sourceFromModel({kind:'tree',nodes:[{id:'a',parent:'b',type:'item',attrs:{}},{id:'b',parent:'a',type:'item',attrs:{}}]})).toThrow();
});
