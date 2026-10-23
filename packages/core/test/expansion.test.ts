import { describe, expect, it } from 'vitest';
import { compile, layout, toSvg } from '../src/portable.ts';
import { sourceFromModel } from '../src/model-io.ts';
import { parse, print } from '@dg/dsl';
export const graphExamples = {
 usecase:'usecase "Checkout"\nperson buyer "Buyer"\nboundary shop "Shop" {\n usecase pay "Pay for order"\n usecase auth "Authenticate"\n}\nbuyer -> pay\npay --> auth "include"',
 deployment:'deployment "Production"\nenvironment prod "Production" {\n host edge "Cloudflare" {\n instance web "Web worker" tech=TypeScript\n }\n}\nstore db "D1"\nweb -> db "SQL"',
 network:'network "Private network"\nsubnet private "Private" address=10.0.0.0/24 {\n device router "Router" {\n port lan "LAN" address=10.0.0.1 protocol=TCP\n }\n device app "App" address=10.0.0.2\n}\nlan -> app "HTTPS"',
 dfd:'dfd "Sign in"\nexternal user "Browser"\ntrust backend "Server trust boundary" {\n process login "Validate login"\n store sessions "Sessions"\n}\nuser -> login "Credentials"\nlogin -> sessions "Session token"',
};
describe('new graph profiles',()=>{
 it.each(Object.entries(graphExamples))('%s compiles, formats and renders its semantic symbols',async(kind,source)=>{
  const parsed=parse(source);expect(parsed.diagnostics).toEqual([]);
  expect(print(parse(print(parsed.doc)).doc)).toBe(print(parsed.doc));
  expect(parse(sourceFromModel(parsed.doc)).diagnostics).toEqual([]);
  const compiled=compile({'main.dg':source},'main.dg');expect(compiled.ok).toBe(true);
  const scene=await layout(compiled);expect(Number.isFinite(scene.width)).toBe(true);expect(scene.width).toBeGreaterThan(0);
  const svg=toSvg(scene);expect(svg).not.toMatch(/NaN|Infinity|undefined/);
  if(kind==='usecase')expect(svg).toContain('<ellipse');
  if(kind==='network')expect(svg).toContain('10.0.0.1');
  if(kind==='dfd')expect(svg).toContain('Server trust boundary');
 });
 it('rejects network ports outside devices and deployment instances outside hosts',()=>{
  expect(parse('network\nport x').diagnostics.some(d=>d.severity==='error')).toBe(true);
  expect(parse('deployment\ninstance api').diagnostics.some(d=>d.severity==='error')).toBe(true);
 });
 it('rejects an unknown imported deployment model reference',()=>{
  const c=compile({'main.dg':'deployment\nuse ./model.dg\nhost h {\ninstance app ref=missing\n}','model.dg':'model\nservice api'},'main.dg');
  expect(c.ok).toBe(false);expect(c.diagnostics.some(d=>d.message.includes('missing'))).toBe(true);
 });
 it('accepts deployment instances referencing model definitions',()=>{
  const c=compile({'main.dg':'deployment\nuse ./model.dg\nhost h {\ninstance app ref=api\n}','model.dg':'model\nservice api'},'main.dg');
  expect(c.diagnostics).toEqual([]);
 });
 it('rejects cyclic JSON parents before formatting',()=>{
  expect(()=>sourceFromModel({kind:'network',nodes:[{id:'a',type:'device',parent:'b',attrs:{}},{id:'b',type:'device',parent:'a',attrs:{}}]})).toThrow(/cycle|parent|loop/i);
 });
});

it.each(Object.keys(graphExamples))('renders an empty %s safely',async kind=>{
 const c=compile({'x.dg':kind},'x.dg');expect(c.ok).toBe(true);
 const scene=await layout(c);expect(scene.width).toBeGreaterThan(0);expect(Number.isFinite(scene.height)).toBe(true);
});
it('rejects missing graph references instead of inventing deployment nodes',()=>{
 expect(parse('network\ndevice router\nrouter -> typo').diagnostics.some(d=>d.code==='E104')).toBe(true);
});
it('does not draw imported model definitions as extra deployed instances',async()=>{
 const c=compile({'x.dg':'deployment\nuse ./model.dg\nhost edge {\ninstance web ref=api\n}','model.dg':'model\nservice api "Definition only"'},'x.dg');
 const svg=toSvg(await layout(c));expect(svg).not.toContain('Definition only');expect(svg).toContain('instance of api');
});
