import {KINDS,type KindSpec} from './kinds.ts';
import type {DiagramKind} from './schema.ts';
const ALIASES:Partial<Record<DiagramKind,readonly string[]>>={
 usecase:['use case','actors','functional requirements'],deployment:['infrastructure','hosting','service instances'],
 network:['topology','subnet','interfaces'],dfd:['data flow','trust boundary','threat model'],
 tree:['file tree','folder structure','hierarchy','directory'],wbs:['work breakdown','deliverables'],git:['branches','commit history','merge'],
 chart:['bar','line','area','scatter','pie','donut','data chart'],journey:['user journey','customer experience'],kanban:['board','tasks','work tracking'],
 flow:['decision tree','process','algorithm'],architecture:['system design','cloud architecture','dependency graph'],
};
const FEATURES:Partial<Record<DiagramKind,readonly string[]>>={
 usecase:['actors','boundaries','include','extend'],deployment:['environments','hosts','instances','model references'],
 network:['subnets','devices','interfaces','address labels'],dfd:['processes','stores','trust boundaries','labeled data flows'],
 tree:['stable IDs','nested items'],wbs:['stable IDs','automatic numbering'],git:['branches','commits','parents','merges','tags'],
 chart:['bar','line','area','scatter','pie','donut','null gaps'],journey:['stages','actors','scores'],kanban:['columns','cards','owners','priorities'],
};
export function kindCapabilities(spec:KindSpec){
 const nativeMermaid=new Set(['flow','sequence','er','class','state','mindmap','gantt','timeline','quadrant','sankey']);
 const unsupported=new Set(['chart','git','journey','kanban']);
 return {
  aliases:ALIASES[spec.kind]??[spec.name.toLowerCase()],
  features:FEATURES[spec.kind]??[spec.syntax,...spec.nodeTypes],
  limitations:spec.notes.filter(note=>/not |no |only |at most |must |require|cannot|needs/i.test(note)).slice(0,2),
  layout:spec.layout,
  renderFormats:['svg','png','jpeg'] as const,
  pdfRuntime:'node-only' as const,
  mermaidExport:unsupported.has(spec.kind)?'unsupported' as const:nativeMermaid.has(spec.kind)?'supported-with-warnings' as const:'approximate' as const,
  ...(spec.kind==='chart'?{limits:{series:12,valuesPerSeries:100}}:spec.kind==='git'?{limits:{commits:200,branches:20}}:spec.kind==='tree'||spec.kind==='wbs'?{limits:{items:200,depth:32}}:spec.kind==='kanban'||spec.kind==='journey'?{limits:{items:100,columns:20}}:{}),
 };
}
export function capabilityFor(kind:DiagramKind){return kindCapabilities(KINDS[kind]);}
