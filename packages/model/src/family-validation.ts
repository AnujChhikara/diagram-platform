import { chartIssues } from "./plot.ts";
import { KINDS } from './kinds.ts';
import type { Document, Node } from './schema.ts';

export type FamilyIssue={id?:string;message:string};
const NEW_GRAPH=new Set(['usecase','deployment','network','dfd','tree','wbs','git','kanban','journey']);
/** Semantic checks shared by DSL and JSON authoring, before formatting/layout. */
export function familyIssues(doc:Document, external:ReadonlySet<string>=new Set(), unresolved=false):FamilyIssue[]{
 if(doc.kind==='chart')return [
  ...(doc.view||doc.layout||doc.steps?.length||Object.keys(doc.meta??{}).length?[{message:'chart uses its dedicated payload; view, layout, steps and meta are not supported'}]:[]),
  ...(doc.nodes.length||doc.edges.length||doc.uses.length?[{message:'chart data belongs in the chart payload; nodes, edges and use are not supported'}]:[]),
  ...(doc.chart?chartIssues(doc.chart).map(message=>({message})):[])
 ];
 if(doc.chart)return [{message:'chart payload is only allowed in a chart diagram'}];
 if(!NEW_GRAPH.has(doc.kind))return [];
 const issues:FamilyIssue[]=[];
 const add=(message:string,id?:string)=>issues.push(id?{message,id}:{message});
 if(doc.steps?.length||Object.keys(doc.meta??{}).length)add('steps/meta are not supported in this diagram kind');
 if(KINDS[doc.kind].layout!=='layered'&&(doc.view||doc.layout))add(`${doc.kind} has automatic layout; view filters/direction and pins/ranks are not supported`);
 if(doc.uses.length&&doc.kind!=='deployment')add(`${doc.kind} does not support use imports; declare its typed elements locally`);
 if(doc.kind!=='git'&&doc.nodes.length>200)add('at most 200 nodes per diagram');
 if((doc.kind==='tree'||doc.kind==='wbs')&&doc.nodes.length&&doc.nodes.filter(n=>!n.parent).length!==1)add('a hierarchy must have exactly one root');
 const byId=new Map<string,Node>();
 for(const n of doc.nodes){if(byId.has(n.id))add(`duplicate id "${n.id}"`,n.id);byId.set(n.id,n);}
 for(const n of doc.nodes){
  if(n.label?.includes('\n')||Object.values(n.attrs).some(v=>v.includes('\n')))add('labels and attributes must stay on one source line',n.id);
  if(n.fields||n.implicit)add('this kind needs explicit declarations without record fields',n.id);
  if(!/^[A-Za-z_]\w*$/.test(n.id))add(`invalid identifier "${n.id}"`,n.id);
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
  if(KINDS[doc.kind].relations==='none')add(`${doc.kind} does not support explicit edges`);
  if(e.ends||e.value!==undefined)add('custom endpoint cardinalities and weighted edges are not supported in this profile');
  const a=byId.get(e.from),b=byId.get(e.to);
  for(const id of [e.from,e.to]){
   if(doc.kind==='deployment'&&!byId.has(id))add(`connection endpoint "${id}" must be a local deployed node; imported definitions belong in ref=`,id);
   else if(!byId.has(id)&&!external.has(id)&&!unresolved)add(`unknown node "${id}"`,id);
  }
  if(doc.kind==='dfd'){
   if(!e.label?.trim())add('a data flow needs a label',e.from);
   if(a&&b&&(a.type==='trust'||b.type==='trust'||(a.type!=='process'&&b.type!=='process')))add('a data flow must connect through a process, not a trust boundary',e.from);
  }
  if(doc.kind==='usecase'&&(e.label==='include'||e.label==='extend')&&(a?.type!=='usecase'||b?.type!=='usecase'))add('include/extend must link two use cases',e.from);
 }
 if(doc.kind==='kanban'||doc.kind==='journey'){
  const boardType=doc.kind==='kanban'?'column':'stage',cardType=doc.kind==='kanban'?'card':'action';
  if(doc.nodes.filter(n=>n.type===cardType).length>100)add('at most 100 cards/actions');
  if(doc.nodes.filter(n=>n.type===boardType).length>20)add('at most 20 columns/stages');
  for(const n of doc.nodes){
   if(n.type===boardType&&n.parent)add('columns/stages cannot be nested',n.id);
   if(n.type===cardType&&byId.get(n.parent??'')?.type!==boardType)add(`a ${cardType} must belong directly to a ${boardType}`,n.id);
   if(n.type==='action'){
    if(!/^[1-5]$/.test(n.attrs.score??''))add('score must be an integer from 1 to 5',n.id);
    if(!n.attrs.actor?.trim())add('an action needs actor=',n.id);
   }
   if(n.type==='card'&&n.attrs.priority&&!['low','normal','high'].includes(n.attrs.priority))add('priority must be low, normal or high',n.id);
  }
 }
 if(doc.kind==='git')issues.push(...gitIssues(doc));
 return issues;
}

export type CommitParents={id:string;branch:string;parents:string[]};
/** Deterministic ancestry; declarations are chronological, so parents cannot loop. */
export function gitAncestry(doc:Document):CommitParents[]{
 const latest=new Map<string,string>();
 return doc.nodes.filter(n=>n.type==='commit').map(n=>{
  const branch=n.attrs.branch??"";
  const first=n.attrs.parent??latest.get(branch);
  const parents=[...(first?[first]:[]),...(n.attrs.merge?[n.attrs.merge]:[])];
  latest.set(branch,n.id);return {id:n.id,branch,parents};
 });
}
function gitIssues(doc:Document):FamilyIssue[]{
 const issues:FamilyIssue[]=[];const add=(n:Node,message:string)=>issues.push({id:n.id,message});
 const branches=doc.nodes.filter(n=>n.type==='branch');const byBranch=new Set(branches.map(n=>n.id));
 const commits=doc.nodes.filter(n=>n.type==='commit');
 if(commits.length>200)issues.push({message:'at most 200 commits'});
 if(branches.length>20)issues.push({message:'at most 20 branches'});
 const seen=new Map<string,Node>();const ancestry=gitAncestry(doc);
 for(let i=0;i<commits.length;i++){
  const n=commits[i]!,row=ancestry[i]!;
  if(!byBranch.has(row.branch))add(n,`unknown branch "${row.branch}"; declare it and set branch=<id>`);
  for(const parent of row.parents)if(!seen.has(parent))add(n,`parent "${parent}" must be an earlier commit`);
  if(n.attrs.merge){
   const other=seen.get(n.attrs.merge);
   if(other?.attrs.branch===row.branch)add(n,'merge parent must be on a different branch');
   if(row.parents.length!==2||row.parents[0]===row.parents[1])add(n,'a merge needs two distinct parents');
  }
  if(n.parent)add(n,'Git commits cannot be nested');
  seen.set(n.id,n);
 }
 return issues;
}
