import {gitAncestry,type Document} from '@dg/model';
import {wrapText,widestLine} from '@dg/fonts';
import {finishScene,textBlock,type Scene,type SceneItem} from './scene.ts';

/** Declaration order defines columns; branch order defines lanes. */
export function layoutGit(doc:Document):Scene{
 const branches=doc.nodes.filter(n=>n.type==='branch');
 const commits=doc.nodes.filter(n=>n.type==='commit');
 const labels=commits.map(n=>wrapText(`${n.id}${n.label?`: ${n.label}`:''}${n.attrs.tag?` [${n.attrs.tag}]`:''}`,13,140));
 const names=branches.map(n=>wrapText(n.label??n.id,14,180,'semibold'));
 const left=Math.max(100,...names.map(lines=>widestLine(lines,14,'semibold')+30));
 const rowHeight=Math.max(110,...labels.map(l=>l.length*19+55),...names.map(l=>l.length*20+35));
 const yByBranch=new Map(branches.map((n,i)=>[n.id,i*rowHeight]));
 const points=new Map(commits.map((n,i)=>[n.id,{x:left+i*170,y:yByBranch.get(n.attrs.branch??'')??0}]));
 const items:SceneItem[]=[];
 branches.forEach((n,i)=>{
  const y=yByBranch.get(n.id)!;
  items.push({kind:'line',role:'lifeline',style:'lifeline',tone:i%6,points:[{x:left-15,y},{x:left+Math.max(1,commits.length-1)*170+25,y}]});
  items.push(textBlock('node-label',0,y-names[i]!.length*10,names[i]!,'start',14,'semibold'));
 });
 for(const row of gitAncestry(doc))for(const parent of row.parents){
  const a=points.get(parent),b=points.get(row.id);if(!a||!b)continue;
  const blocked = [...points.values()].some(p=>p.y===a.y&&p.x>a.x&&p.x<b.x);
  const route = a.y===b.y&&!blocked ? [a,b] : b.x-a.x===170 ? [a,{x:a.x+85,y:a.y},{x:a.x+85,y:b.y},b] : [a,{x:a.x+85,y:a.y},{x:a.x+85,y:a.y-25},{x:b.x-85,y:a.y-25},{x:b.x-85,y:b.y},b];
  items.push({kind:'line',role:'edge',style:'sync',points:route});
 }
 commits.forEach((n,i)=>{
  const p=points.get(n.id)!;const tone=branches.findIndex(b=>b.id===n.attrs.branch)%6;
  items.push({kind:'shape',role:'node',shape:'point',x:p.x-7,y:p.y-7,width:14,height:14,tone});
  items.push(textBlock('node-label',p.x,p.y+16,labels[i]!,'middle',13));
 });
 return finishScene(items,doc.title);
}
