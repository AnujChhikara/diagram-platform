import { expect, it, vi } from 'vitest';
import type { Env } from '../src/env.ts';
import type { DiagramRow } from '../src/diagrams.ts';
vi.mock('../src/diagrams.ts',()=>({spaceFiles:async()=>({'x.dg':'flow'}),renderKey:(id:string,v:number)=>`renders/${id}/v${v}.svg`,thumbKey:(id:string)=>`renders/${id}/thumb.png`,pruneVersions:async()=>{}}));
vi.mock('../src/engine.ts',()=>({svgFor:async()=>'<svg></svg>',lightSvgFor:async()=>'<svg></svg>',thumbnailFor:async()=>new Uint8Array([1])}));
import { workspaceStamp } from '../src/render-cache.ts';
import { renderStored } from '../src/jobs.ts';
function fixture(changes=false) {
 let calls=0;
 const put=vi.fn();
 const env={DB:{prepare:()=>({bind:()=>({all:async()=>({results:[{id:'d',name:'x.dg',version:2,source_key:changes&&++calls>1?'new-key':'old-key',updated_at:1}]})})})},BUCKET:{put}} as unknown as Env;
 return {env,put};
}
it('invalidates a coalesced source or dependency edit even when its history version is unchanged',async()=>{
 const steady=fixture();const changed=fixture(true);
 const a=await workspaceStamp(steady.env,'u:one');
 const b=await workspaceStamp(changed.env,'u:one');
 const c=await workspaceStamp(changed.env,'u:one');
 expect(a).toBe(b);expect(c).not.toBe(a);
});
it('does not publish a stale render after a source changes during rendering',async()=>{
 const {env,put}=fixture(true);
 await renderStored(env,{id:'d',space:'u:one',name:'x.dg',version:2} as DiagramRow,true);
 expect(put).not.toHaveBeenCalled();
});
it('attaches snapshot metadata and skips thumbnail work on SVG-only requests',async()=>{
 const {env,put}=fixture();
 await renderStored(env,{id:'d',space:'u:one',name:'x.dg',version:2} as DiagramRow);
 expect(put).toHaveBeenCalledTimes(1);
 expect(put).toHaveBeenCalledWith('renders/d/v2.svg','<svg></svg>',expect.objectContaining({customMetadata:{stamp:await workspaceStamp(env,'u:one')}}));
});
