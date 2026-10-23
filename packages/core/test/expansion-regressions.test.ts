import {expect,it} from 'vitest';
import {parse} from '@dg/dsl';
import {compile,layout} from '../src/portable.ts';
import {sourceFromModel} from '../src/model-io.ts';
import {itemBounds} from '@dg/layout';
it('round-trips empty scatter series through typed JSON and text',()=>{
 const model={kind:'chart',nodes:[],chart:{type:'scatter',series:[{id:'empty',points:[]}]}};
 const source=sourceFromModel(model);expect(parse(source).diagnostics).toEqual([]);expect(parse(source).doc.chart?.series[0]?.points).toEqual([]);
 expect(parse('chart\nseries empty []\nplot scatter').diagnostics).toEqual([]);
});
it('reserves space for multiline network container labels and addresses',async()=>{
 const c=compile({'x.dg':'network\nsubnet s "Production subnet" address=10.0.0.0/24 {\ndevice d "D"\n}'},'x.dg');
 const scene=await layout(c);
 const label=scene.items.find(i=>i.kind==='text'&&i.role==='group-label')!;
 const child=scene.items.find(i=>i.kind==='shape'&&i.role==='node')!;
 expect(itemBounds(label).maxY).toBeLessThan(itemBounds(child).minY);
});
it('rejects imported data-flow nodes that would bypass semantic rules',()=>{
 const c=compile({'x.dg':'dfd\nuse ./model.dg\nstore b\na -> b "Data"','model.dg':'model\nstore a'},'x.dg');
 expect(c.ok).toBe(false);expect(c.diagnostics.some(d=>d.message.includes('use'))).toBe(true);
});
it('requires deployment connections to target deployed nodes rather than hidden model definitions',()=>{
 const c=compile({'x.dg':'deployment\nuse ./m.dg\nhost h {\ninstance i ref=api\n}\ni -> api','m.dg':'model\nservice api'},'x.dg');
 expect(c.ok).toBe(false);expect(c.diagnostics.some(d=>d.message.includes('deployed'))).toBe(true);
});
it('rejects unsupported JSON data instead of silently dropping it on format',()=>{
 for(const model of [
  {kind:'git',nodes:[],steps:[{kind:'note',over:['x'],text:'lost'}]},
  {kind:'chart',nodes:[],view:{direction:'right'}},
  {kind:'tree',nodes:[{id:'x',type:'item',attrs:{}}],view:{hide:['x']}},
  {kind:'network',nodes:[{id:'x',type:'device',label:'two\nlines',attrs:{}}]},
  {kind:'chart',nodes:[],chart:{type:'bar',categories:['A'],series:[{id:'s',label:'two\nlines',values:[1]}]}},
 ])expect(()=>sourceFromModel(model)).toThrow();
});
