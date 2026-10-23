import type {Document} from '@dg/model';
import {wrapText} from '@dg/fonts';
import {finishScene,textBlock,type Scene,type SceneItem} from './scene.ts';
const WIDTH=270,PAD=14,GAP=20,LINE=20;
/** Bounded column groups keep both boards and journeys legible on a document page. */
export function layoutBoard(doc:Document):Scene{
 const journey=doc.kind==='journey';
 const columns=doc.nodes.filter(n=>n.type===(journey?'stage':'column'));
 const entries=columns.map((column,index)=>{
  const heading=wrapText(`${journey?`${index+1}. `:''}${column.label??column.id}`,15,WIDTH-PAD*2,'semibold');
  const cards=doc.nodes.filter(n=>n.parent===column.id).map(node=>{
   const label=wrapText(node.label??node.id,14,WIDTH-PAD*4,'semibold');
   const metadata=journey?[`Actor: ${node.attrs.actor}`,`Experience: ${node.attrs.score}/5`]:[node.attrs.owner?`Owner: ${node.attrs.owner}`:undefined,node.attrs.priority?`Priority: ${node.attrs.priority}`:undefined].filter((s):s is string=>s!==undefined);
   const details=metadata.flatMap(t=>wrapText(t,12,WIDTH-PAD*4));
   const height=PAD*2+label.length*LINE+details.length*17+(journey?16:0);
   return {node,label,details,height};
  });
  const headHeight=heading.length*22+PAD*2;
  return {column,heading,cards,headHeight,height:headHeight+cards.reduce((a,c)=>a+c.height+PAD,0)+PAD};
 });
 const items:SceneItem[]=[];let rowY=0;
 for(let start=0;start<entries.length;start+=3){
  const row=entries.slice(start,start+3),rowHeight=Math.max(80,...row.map(e=>e.height));
  row.forEach((entry,index)=>{
   const x=index*(WIDTH+GAP),tone=(start+index)%6;
   items.push({kind:'shape',role:'group',shape:'group',x,y:rowY,width:WIDTH,height:rowHeight});
   items.push(textBlock('node-label',x+PAD,rowY+PAD,entry.heading,'start',15,'semibold'));
   let y=rowY+entry.headHeight;
   for(const card of entry.cards){
    items.push({kind:'shape',role:'node',shape:'topic',x:x+PAD,y,width:WIDTH-PAD*2,height:card.height,tone});
    items.push(textBlock('node-label',x+PAD*2,y+PAD,card.label,'start',14,'semibold'));
    items.push(textBlock('node-caption',x+PAD*2,y+PAD+card.label.length*LINE,card.details,'start',12));
    if(journey)items.push({kind:'shape',role:'series',shape:'bar',x:x+PAD*2,y:y+card.height-PAD-6,width:(WIDTH-PAD*4)*Number(card.node.attrs.score)/5,height:6,tone:Number(card.node.attrs.score)>=4?1:2});
    y+=card.height+PAD;
   }
   if(!entry.cards.length)items.push(textBlock('node-caption',x+PAD,rowY+entry.headHeight,['No items yet'],'start',12));
  });
  rowY+=rowHeight+GAP*2;
 }
 return finishScene(items,doc.title);
}
