import type { KindSpec } from './kinds.ts';
export const STRUCTURED_PROFILES={
 tree:{kind:'tree',name:'Tree / file structure',summary:'A hierarchy of explicitly named items, including folders and files.',syntax:'graph',relations:'none',layout:'hierarchy',direction:'down',nodeTypes:['item'],implicitType:'item',containers:['item'],
 notes:['item id "Label" { ... } nests children. Use one root and stable IDs; commas remain part of labels.','At most 200 items and 32 nesting levels. This is a structural tree, not a filesystem import.'],example:'tree "Project"\nitem root "src" {\n  item ui "components" {\n    item button "Button.tsx"\n  }\n  item api "api.ts"\n}'},
 wbs:{kind:'wbs',name:'Work breakdown structure',summary:'Deliverables decomposed into numbered work packages.',syntax:'graph',relations:'none',layout:'hierarchy',direction:'down',nodeTypes:['item'],implicitType:'item',containers:['item'],
 notes:['Use item id "Deliverable" with braces for children. Numbering is computed from sibling order; IDs stay stable.','One root, at most 200 items and 32 levels. Durations and schedule dependencies belong in gantt.'],example:'wbs "Release"\nitem release "Release" {\n  item build "Build" {\n    item api "API"\n    item ui "Web app"\n  }\n  item launch "Launch"\n}'},
} satisfies Record<string,KindSpec>;
