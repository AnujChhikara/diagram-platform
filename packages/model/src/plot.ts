import {z} from 'zod';
export const PLOT_TYPES=['bar','line','area','scatter','pie','donut'] as const;
export const ChartSeries=z.object({
 id:z.string().regex(/^[A-Za-z_]\w*$/),label:z.string().optional(),comments:z.array(z.string()).optional(),
 values:z.array(z.number().finite().nullable()).max(100).optional(),
 points:z.array(z.tuple([z.number().finite(),z.number().finite()])).max(100).optional(),
});
export const Chart=z.object({
 type:z.enum(PLOT_TYPES),categories:z.array(z.string()).max(100).optional(),
 xLabel:z.string().optional(),yLabel:z.string().optional(),unit:z.string().optional(),
 series:z.array(ChartSeries).max(12),
});
export type ChartSeries=z.infer<typeof ChartSeries>;
export type Chart=z.infer<typeof Chart>;
export function chartIssues(chart:Chart):string[]{
 const errors:string[]=[];
 if(chart.series.length>12)errors.push('at most 12 series');
 if((chart.categories?.length??0)>100)errors.push('at most 100 categories');
 const seen=new Set<string>();
 for(const s of chart.series){
  if(s.label?.includes("\n"))errors.push("series labels must stay on one source line");
  if(seen.has(s.id))errors.push(`duplicate series "${s.id}"`);seen.add(s.id);
  if(chart.type==='scatter'){
   if(!s.points||s.values)errors.push('scatter series need numeric [x,y] pairs, not category values');
   if(s.points?.some(p=>p.length!==2||!p.every(Number.isFinite)))errors.push('scatter points must be finite [x,y] pairs');
   if((s.points?.length??0)>100)errors.push('at most 100 points per series');
  }else{
   if(!s.values||s.points)errors.push('a categorical series needs a values array');
   if(s.values?.some(v=>v!==null&&!Number.isFinite(v)))errors.push('chart values must be finite numbers or null');
   if(s.values?.length!==chart.categories?.length)errors.push('series values must match categories');
   if((s.values?.length??0)>100)errors.push('at most 100 values per series');
  }
 }
 if(chart.series.length&&chart.type!=='scatter'&&!chart.categories?.length)errors.push('provide categories for the chart');
 if(chart.type==='pie'||chart.type==='donut'){
  if(chart.series.length>1)errors.push('pie/donut charts require one series');
  const values=chart.series[0]?.values;
  if(values?.some(v=>v===null||v<0))errors.push('pie/donut values must be nonnegative numbers without null gaps');
  if(values?.length&&!values.some(v=>v!==null&&v>0))errors.push('pie/donut needs a positive total');
 }
 return errors;
}
