import { KINDS } from './kinds.ts';
import type { Document, Node } from './schema.ts';

export type FamilyIssue={id?:string;message:string};
const NEW_GRAPH=new Set(['usecase','deployment','network','dfd','tree','wbs']);
/** Semantic checks shared by DSL and JSON authoring, before formatting/layout. */
export function familyIssues(doc:Document, external:ReadonlySet<string>=new Set(), unresolved=false):FamilyIssue[]{
 if(!NEW_GRAPH.has(doc.kind))return [];
 const issues:FamilyIssue[]=[];
 const add=(message:string,id?:string)=>issues.push(id?{message,id}:{message});
 if(doc.nodes.length>200)add('at most 200 nodes per diagram');
 if((doc.kind==='tree'||doc.kind==='wbs')&&doc.nodes.length&&doc.nodes.filter(n=>!n.parent).length!==1)add('a hierarchy must have exactly one root');
 const byId=new Map<string,Node>();
 for(const n of doc.nodes){if(byId.has(n.id))add(`duplicate id "${n.id}"`,n.id);byId.set(n.id,n);}
 for(const n of doc.nodes){
  if(!(KINDS[doc.kind].nodeTypes as readonly string[]).includes(n.type))add(`node type ${n.type} is not allowed in ${doc.kind}`,n.id);
  if(n.parent && byId.has(n.parent) && !(KINDS[doc.kind].containers as readonly string[]).includes(byId.get(n.parent)!.type))add('parent must be a container',n.id);
  const seen=new Set([n.id]);let parent=n.parent;let depth=0;
  while(parent){if(seen.has(parent)){add('parent cycle is not allowed',n.id);break;}seen.add(parent);const p=byId.get(parent);if(!p){add(`unknown parent "${parent}"`,n.id);break;}parent=p.parent;if(++depth>32){add('parent depth exceeds 32',n.id);break;}}
  if(doc.kind==='network'&&n.type==='port'&&byId.get(n.parent??'')?.type!=='device')add('a port must belong directly to a device',n.id);
  if(doc.kind==='deployment'&&n.type==='instance'){
   if(byId.get(n.parent??'')?.type!=='host')add('an instance must belong directly to a host',n.id);
   if(n.attrs.ref&&!external.has(n.attrs.ref)&&!unresolved)add(`unknown model reference "${n.attrs.ref}"`,n.id);
  }
 }
 for(const e of doc.edges){
  const a=byId.get(e.from),b=byId.get(e.to);
  if(doc.kind==='dfd'){
   if(!e.label?.trim())add('a data flow needs a label',e.from);
   if(a&&b&&(a.type==='trust'||b.type==='trust'||(a.type!=='process'&&b.type!=='process')))add('a data flow must connect through a process, not a trust boundary',e.from);
  }
  if(doc.kind==='usecase'&&(e.label==='include'||e.label==='extend')&&(a?.type!=='usecase'||b?.type!=='usecase'))add('include/extend must link two use cases',e.from);
 }
 return issues;
}
