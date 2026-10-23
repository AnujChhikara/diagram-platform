import {PLOT_TYPES,type Chart,type ChartSeries,type Document} from '@dg/model';
import {LineCursor} from './lexer.ts';

export class PlotError extends Error{}
function array(text:string):unknown[]{
 let data:unknown;try{data=JSON.parse(text);}catch{throw new PlotError('expected a JSON array of finite values or [x,y] pairs');}
 if(!Array.isArray(data))throw new PlotError('expected a JSON array');return data;
}
export function plotLine(doc:Document,cursor:LineCursor):ChartSeries|undefined{
 const chart:Chart=doc.chart??={type:'bar',series:[]};
 const labelLine=/^\s*(x-axis|y-axis|unit)\s+(.+)$/.exec(cursor.text);
 if(labelLine){
  let value:unknown;try{value=JSON.parse(labelLine[2]!);}catch{throw new PlotError(`${labelLine[1]} needs one quoted JSON label`);}
  if(typeof value!=='string')throw new PlotError(`${labelLine[1]} needs one quoted label`);
  const key=labelLine[1]==='x-axis'?'xLabel':labelLine[1]==='y-axis'?'yLabel':'unit';
  if(chart[key]!==undefined)throw new PlotError(`duplicate ${labelLine[1]}`);chart[key]=value;return;
 }
 const first=cursor.next();if(first?.kind!=='ident')throw new PlotError('expected plot, categories, series, x-axis, y-axis or unit');
 const word=first.text;
 if(word==='plot'){
  const type=cursor.rest().text;
  if(!(PLOT_TYPES as readonly string[]).includes(type))throw new PlotError(`plot must be ${PLOT_TYPES.join(', ')}`);
  chart.type=type as Chart['type'];return;
 }
 if(word==='categories'){
  if(chart.categories)throw new PlotError('duplicate categories');
  const data=array(cursor.rest().text);
  if(data.length>100)throw new PlotError('at most 100 categories');
  if(!data.every(v=>typeof v==='string'))throw new PlotError('categories must be JSON strings');
  chart.categories=data as string[];return;
 }
 if(word==='x-axis'||word==='y-axis'||word==='unit'){
  const value=cursor.next();if(value?.kind!=='string'||!cursor.atEnd())throw new PlotError(`${word} needs one quoted label`);
  const key=word==='x-axis'?'xLabel':word==='y-axis'?'yLabel':'unit';
  if(chart[key]!==undefined)throw new PlotError(`duplicate ${word}`);chart[key]=value.text;return;
 }
 if(word!=='series')throw new PlotError('expected plot, categories, series, x-axis, y-axis or unit');
 const id=cursor.next();if(id?.kind!=='ident')throw new PlotError('series needs a stable identifier');
 if(chart.series.some(s=>s.id===id.text))throw new PlotError(`duplicate series "${id.text}"`);
 if(chart.series.length>=12)throw new PlotError('at most 12 series');
 const label=cursor.peek()?.kind==='string'?cursor.next():undefined;
 const data=array(cursor.rest().text);
 if(data.length>100)throw new PlotError('at most 100 values or points per series');
 const item:ChartSeries={id:id.text,...(label?.kind==='string'?{label:label.text}:{})};
 if(data.some(Array.isArray)){
  if(!data.every(p=>Array.isArray(p)&&p.length===2&&p.every(v=>typeof v==='number'&&Number.isFinite(v))))throw new PlotError('points must be finite numeric [x,y] pairs');
  item.points=data as [number,number][];
 }else{
  if(!data.every(v=>v===null||typeof v==='number'&&Number.isFinite(v)))throw new PlotError('values must be finite numbers or null');
  item.values=data as (number|null)[];
 }
 chart.series.push(item);return item;
}
