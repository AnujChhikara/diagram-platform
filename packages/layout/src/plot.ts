import type {Chart,Document} from '@dg/model';
import {wrapText} from '@dg/fonts';
import {finishScene,textBlock,type Point,type Scene,type SceneItem} from './scene.ts';
const numeric=(v:number):string=>v!==0&&(Math.abs(v)>=1e6||Math.abs(v)<0.001)?v.toExponential(2):Number(v.toPrecision(4)).toLocaleString('en-US');
function scale(values:number[],range:number,reverse=false):{at:(v:number)=>number;ticks:number[]}{
 let lo=Math.min(0,...values),hi=Math.max(0,...values);
 if(lo===hi){lo=0;hi=1;}
 const magnitude=Math.max(Math.abs(lo),Math.abs(hi));const low=lo/magnitude,span=hi/magnitude-low;
 return {at:v=>(reverse?1-(v/magnitude-low)/span:(v/magnitude-low)/span)*range,ticks:Array.from({length:6},(_,i)=>(low+span*i/5)*magnitude)};
}
function line(items:SceneItem[],points:Point[],tone?:number):void{
 items.push({kind:'line',role:'series',style:'rule',points,...(tone===undefined?{}:{tone})});
}
export function layoutPlot(doc:Document):Scene{
 const chart=doc.chart;if(!chart?.series.length)return finishScene([],doc.title);
 if(chart.type==='pie'||chart.type==='donut')return circular(chart,doc.title);
 const scatter=chart.type==='scatter';const count=chart.categories?.length??0;
 const width=Math.max(560,Math.min(1600,count*70)),height=320;
 const ys=chart.series.flatMap(s=>scatter?s.points!.map(p=>p[1]):s.values!.filter((v):v is number=>v!==null));
 const y=scale(ys,height,true),x=scale(chart.series.flatMap(s=>s.points?.map(p=>p[0])??[]),width);
 const items:SceneItem[]=[];
 // Axis labels stay horizontal and wrap rather than requiring rotated text.
 items.push(textBlock('axis-label',0,-45,wrapText([chart.yLabel,chart.unit?`(${chart.unit})`:undefined].filter(Boolean).join(' '),13,width),'start',13));
 for(const tick of y.ticks){const py=y.at(tick);items.push({kind:'line',role:'grid',style:'grid',points:[{x:0,y:py},{x:width,y:py}]});items.push(textBlock('axis-label',-10,py-8,[numeric(tick)],'end',12));}
 line(items,[{x:0,y:0},{x:0,y:height},{x:width,y:height}]);
 const step=width/Math.max(count,1),categoryX=(i:number)=>(i+0.5)*step;
 if(scatter){for(const tick of x.ticks)items.push(textBlock('axis-label',x.at(tick),height+12,[numeric(tick)],'middle',12));}
 else{
  const stride=Math.max(1,Math.ceil(count/16));
  chart.categories?.forEach((label,i)=>{if(i%stride===0||i===count-1)items.push(textBlock('axis-label',categoryX(i),height+12,wrapText(label,12,Math.max(35,step*stride-8)),'middle',12));});
 }
 let categoryHeight=0;
 if(!scatter)categoryHeight=Math.max(0,...(chart.categories??[]).map(c=>wrapText(c,12,Math.max(35,step*Math.max(1,Math.ceil(count/16))-8)).length*17));
 const legendTop=height+40+categoryHeight;
 if(chart.xLabel)items.push(textBlock('axis-label',width/2,legendTop,wrapText(chart.xLabel,13,width),'middle',13));
 let legendY=legendTop+35;
 chart.series.forEach((series,index)=>{
  const tone=index%6;
  items.push({kind:'shape',role:'series',shape:'bar',x:0,y:legendY+2,width:14,height:10,tone});
  const label=wrapText(series.label??series.id,13,width-25);items.push(textBlock('node-label',24,legendY,label,'start',13));legendY+=label.length*19+8;
  if(scatter){for(const p of series.points??[])items.push({kind:'shape',role:'series',shape:'event',x:x.at(p[0])-4,y:y.at(p[1])-4,width:8,height:8,tone});return;}
  const values=series.values??[];
  if(chart.type==='bar'){
   values.forEach((v,i)=>{if(v===null)return;const barWidth=Math.max(1,step*0.78/chart.series.length),zero=y.at(0),py=y.at(v);items.push({kind:'shape',role:'series',shape:'bar',x:i*step+step*0.11+index*barWidth,y:Math.min(zero,py),width:barWidth-1>0?barWidth-1:barWidth,height:Math.max(0.5,Math.abs(zero-py)),tone});});return;
  }
  let segment:Point[]=[];
  const flush=()=>{
   if(!segment.length)return;
   if(chart.type==='area'){
    const first=segment[0]!,last=segment.at(-1)!;
    items.push({kind:'path',role:'series',x:0,y:0,width,height,path:`M${first.x} ${y.at(0)} L${segment.map(p=>`${p.x} ${p.y}`).join(' L')} L${last.x} ${y.at(0)} Z`,tone,opacity:0.22});
   }
   if(segment.length>1)line(items,segment,tone);
   for(const p of segment)items.push({kind:'shape',role:'series',shape:'event',x:p.x-3,y:p.y-3,width:6,height:6,tone});segment=[];
  };
  values.forEach((v,i)=>{if(v===null)flush();else segment.push({x:categoryX(i),y:y.at(v)});});flush();
 });
 return finishScene(items,doc.title);
}
function circular(chart:Chart,title:string|undefined):Scene{
 const series=chart.series[0]!,values=series.values as number[];
 const max=Math.max(...values),sum=values.reduce((a,v)=>a+v/max,0);
 const radius=130,inner=chart.type==='donut'?70:0,cx=radius,cy=radius;
 const items:SceneItem[]=[];let angle=-Math.PI/2,legendY=0;
 const at=(a:number,r:number)=>`${cx+Math.cos(a)*r} ${cy+Math.sin(a)*r}`;
 values.forEach((value,i)=>{
  const fraction=value/max/sum,end=angle+fraction*Math.PI*2;
  if(value>0){
   // Split a complete disk into two arcs; a single SVG arc cannot close a full turn.
   const sweep=fraction>=1?fraction/2:fraction,mid=angle+sweep*Math.PI*2;
   let path=`M${at(angle,radius)} A${radius} ${radius} 0 ${mid-angle>Math.PI?1:0} 1 ${at(mid,radius)}`;
   if(fraction>=1)path+=` A${radius} ${radius} 0 1 1 ${at(end,radius)}`;
   if(inner){path+=` L${at(end,inner)} A${inner} ${inner} 0 ${end-angle>Math.PI?1:0} 0 ${at(angle,inner)}`;if(fraction>=1)path=`M${at(angle,radius)} A${radius} ${radius} 0 1 1 ${at(angle+Math.PI,radius)} A${radius} ${radius} 0 1 1 ${at(angle+Math.PI*2,radius)} L${at(angle,inner)} A${inner} ${inner} 0 1 0 ${at(angle+Math.PI,inner)} A${inner} ${inner} 0 1 0 ${at(angle+Math.PI*2,inner)}`;}
   else path+=` L${cx} ${cy}`;
   items.push({kind:'path',role:'series',x:0,y:0,width:radius*2,height:radius*2,path:path+' Z',tone:i%6});
  }
  const label=wrapText(`${chart.categories![i]}: ${numeric(value)}${chart.unit?' '+chart.unit:''} (${(fraction*100).toFixed(1)}%)`,13,300);
  items.push({kind:'shape',role:'series',shape:'bar',x:radius*2+30,y:legendY+4,width:12,height:10,tone:i%6});
  items.push(textBlock('node-label',radius*2+52,legendY,label,'start',13));legendY+=label.length*19+8;angle=end;
 });
 items.push(textBlock('node-label',0,-30,wrapText(series.label??series.id,14,550),'start',14,'semibold'));
 return finishScene(items,title);
}
