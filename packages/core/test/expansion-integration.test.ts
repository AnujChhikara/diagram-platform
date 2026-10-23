import {expect,it} from 'vitest';
import {parse} from '@dg/dsl';
import {KINDS} from '@dg/model';
import {listKinds,editSource,compile,toMermaid} from '../src/index.ts';
import {mermaidFor} from '../../api/src/index.ts';
it('makes intent aliases, features and limitations discoverable for agents',()=>{
 const kinds=listKinds();expect(kinds.find(k=>k.kind==='deployment')?.aliases).toContain('infrastructure');
 expect(kinds.find(k=>k.kind==='chart')?.aliases).toContain('scatter');
 for(const k of kinds){expect(k.features.length).toBeGreaterThan(0);expect(k.renderFormats).toContain('svg');}
 expect(kinds.find(k=>k.kind==='chart')?.mermaidExport).toBe('unsupported');
});
it('renames Git branches and commits without breaking ancestry',()=>{
 const source=KINDS.git.example;
 const next=editSource(source,[{op:'rename',id:'main',to:'trunk'},{op:'rename',id:'c2',to:'feature_commit'}]);
 expect(parse(next).diagnostics).toEqual([]);
 expect(next).toContain('branch=trunk');expect(next).toContain('merge=feature_commit');
});
it('rejects edits that leave dangling Git references or invalid journey scores',()=>{
 expect(()=>editSource(KINDS.git.example,[{op:'remove',id:'feature'}])).toThrow(/branch/);
 expect(()=>editSource(KINDS.journey.example,[{op:'set_attr',id:'form',key:'score',value:'9'}])).toThrow(/score/);
});
it('updates chart series by stable ID and preserves other series and comments',()=>{
 const source=KINDS.chart.example.replace('series sales','# Sales numbers\nseries sales')+'\nseries costs "Costs" [8,12,15]';
 const changed=editSource(source,[{op:'set_series',series:{id:'sales',values:[12,22,32]}}]);
 const p=parse(changed);expect(p.diagnostics).toEqual([]);expect(p.doc.chart?.series[0]?.values).toEqual([12,22,32]);expect(p.doc.chart?.series[0]?.label).toBe('Sales');expect(p.doc.chart?.series[1]?.values).toEqual([8,12,15]);expect(changed).toContain('# Sales numbers');
});
it.each(['chart','git','journey','kanban'] as const)('refuses unsupported %s Mermaid export instead of dropping data',kind=>{
 const files={'x.dg':KINDS[kind].example};
 expect(()=>toMermaid(compile(files,'x.dg'))).toThrow(/not supported|unsupported/);
 expect(()=>mermaidFor({files,entry:'x.dg'})).toThrow(/not supported|unsupported/);
});
it('warns when converting a DFD into a generic Mermaid flowchart',()=>expect(toMermaid(compile({'x.dg':KINDS.dfd.example},'x.dg')).warnings.join(' ')).toMatch(/data.flow|trust|DFD/i));
