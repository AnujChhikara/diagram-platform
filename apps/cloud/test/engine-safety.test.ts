import { beforeEach, expect, it, vi } from 'vitest';
const mocks=vi.hoisted(()=>({width:100168,height:100094,payload:vi.fn(()=>"private-source"),init:vi.fn(async()=>{}),renderer:vi.fn(function(){return {render:()=>({asPng:()=>new Uint8Array([1]),pixels:new Uint8Array(4),width:1,height:1})};})}));
vi.mock('@resvg/resvg-wasm',()=>({Resvg:mocks.renderer,initWasm:mocks.init}));
vi.mock('@resvg/resvg-wasm/index_bg.wasm',()=>({default:new ArrayBuffer(8)}));
vi.mock('@dg/fonts',()=>({FONT_FAMILY:'Inter',provideFonts:()=>{}}));
vi.mock('../../../packages/fonts/files/Inter-Regular.ttf',()=>({default:new ArrayBuffer(8)}));
vi.mock('../../../packages/fonts/files/Inter-SemiBold.ttf',()=>({default:new ArrayBuffer(8)}));
vi.mock('@dg/core/portable',()=>({compile:()=>({ok:true,doc:{kind:"flow"}}),layout:async()=>({width:mocks.width,height:mocks.height}),docsScale:()=>1,paletteOf:()=>undefined,sourcePayload:mocks.payload,toSvg:()=>`<svg width="${mocks.width}" height="${mocks.height}"></svg>`}));
import { renderRaster, thumbnailFor, themeSvgFor } from '../src/engine.ts';
beforeEach(()=>{mocks.width=100168;mocks.height=100094;mocks.init.mockClear();mocks.renderer.mockClear();});
it('rejects huge images before initializing WASM or constructing a rasterizer',async()=>{
 await expect(renderRaster({files:{'x.dg':'flow'},entry:'x.dg',scale:2,source:false})).rejects.toMatchObject({status:413});
 expect(mocks.init).not.toHaveBeenCalled();expect(mocks.renderer).not.toHaveBeenCalled();
});
it('renders common exports and shrinks oversized thumbnails before allocation',async()=>{
 mocks.width=713;mocks.height=594;
 expect((await renderRaster({files:{'x.dg':'flow'},entry:'x.dg',scale:2,source:false}))).toMatchObject({contentType:'image/png'});
 await thumbnailFor('<svg width="100168" height="100094"></svg>');
 const options=mocks.renderer.mock.calls.at(-1)![1] as {fitTo:{value:number}};
 expect(options.fitTo.value).toBeLessThan(0.01);
});

it('excludes source metadata from private theme images and only includes it explicitly', async()=>{
 mocks.width=100; mocks.height=100; mocks.payload.mockClear();
 await themeSvgFor({'x.dg':'flow'},'x.dg','light');
 expect(mocks.payload).not.toHaveBeenCalled();
 await themeSvgFor({'x.dg':'flow'},'x.dg','light',true);
 expect(mocks.payload).toHaveBeenCalledOnce();
});
