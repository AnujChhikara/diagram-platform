import {expect,it} from 'vitest';
import {parse,print} from '@dg/dsl';
import {compile,layout,toSvg} from '../src/portable.ts';
import {sourceFromModel} from '../src/model-io.ts';
const chart=(plot:string,values='[10,20,30]')=>`chart "Revenue"\nplot ${plot}\ncategories ["Jan","Feb","Mar"]\nx-axis "Month"\ny-axis "Revenue"\nunit "$"\nseries sales "Sales" ${values}`;
it.each(['bar','line','area','pie','donut'])('%s charts retain typed values and render',async type=>{
 const p=parse(chart(type));expect(p.diagnostics).toEqual([]);
 expect(p.doc.chart?.series[0]?.values).toEqual([10,20,30]);
 expect(parse(print(p.doc)).doc.chart).toEqual(p.doc.chart);
 expect(parse(sourceFromModel(p.doc)).doc.chart).toEqual(p.doc.chart);
 const scene=await layout(compile({'x.dg':chart(type)},'x.dg'));
 const svg=toSvg(scene);expect(svg).toContain('Sales');expect(svg).toContain('Jan');expect(svg).not.toMatch(/NaN|Infinity|undefined/);
});
it('plots numeric scatter points without inventing categorical positions',async()=>{
 const text='chart\nplot scatter\nx-axis "Requests"\ny-axis "Latency"\nseries samples "Measured" [[-2,10],[0,20],[3,15]]';
 const p=parse(text);expect(p.diagnostics).toEqual([]);expect(p.doc.chart?.series[0]?.points).toEqual([[-2,10],[0,20],[3,15]]);
 expect(toSvg(await layout(compile({'x.dg':text},'x.dg')))).toContain('Latency');
});
it('supports negative/zero values and null gaps in cartesian charts',async()=>{
 const p=parse(chart('line','[-10,null,0]'));expect(p.diagnostics).toEqual([]);
 expect(toSvg(await layout(compile({'x.dg':print(p.doc)},'x.dg')))).not.toMatch(/NaN|Infinity/);
});
it.each([
 [chart('pie','[10,-2,30]'),'nonnegative'],[chart('pie','[0,0,0]'),'positive'],
 [chart('bar','[1,2]'),'categories'],[chart('line','[1e999,2,3]'),'finite'],
 [chart('nope'),'plot'],['chart\nplot scatter\nseries a [[1,2,3]]','pairs'],
 [chart('bar')+'\nseries sales [1,2,3]','duplicate'],
 ['chart\nplot pie\ncategories ["x"]\nseries a [1]\nseries b [2]','one series']
])('rejects invalid chart data',(source,hint)=>expect(parse(source).diagnostics.some(d=>d.message.includes(hint))).toBe(true));
it('retains comments and formats idempotently',()=>{
 const p=parse(chart('bar').replace('series sales','# Revenue numbers\nseries sales'));expect(p.diagnostics).toEqual([]);
 const formatted=print(p.doc);expect(formatted).toContain('# Revenue numbers');expect(print(parse(formatted).doc)).toBe(formatted);
});
it('rejects unbounded chart data and malformed chart JSON',()=>{
 const source='chart\nplot scatter\nseries data '+JSON.stringify(Array.from({length:101},(_,i)=>[i,i]));
 expect(parse(source).diagnostics.some(d=>d.message.includes('100'))).toBe(true);
 expect(()=>sourceFromModel({kind:'chart',nodes:[],chart:{type:'pie',categories:['A'],series:[{id:'s',values:[-1]}]}})).toThrow();
});
it('keeps extreme finite values and zero-only charts numerically stable',async()=>{
 for(const [type,values] of [['line','[-1e308,0,1e308]'],['pie','[1e308,1e308,1e308]'],['bar','[0,0,0]'],['line','[null,null,null]']]){
  const svg=toSvg(await layout(compile({'x.dg':chart(type!,values)},'x.dg')));expect(svg).not.toMatch(/NaN|Infinity/);
 }
});
it('does not bridge missing line values',async()=>{
 const scene=await layout(compile({'x.dg':chart('line','[1,null,3]')},'x.dg'));
 expect(scene.items.filter(i=>i.kind==='line'&&i.role==='series'&&i.tone!==undefined)).toHaveLength(0);
});
