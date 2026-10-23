import type { KindSpec } from './kinds.ts';

export const GRAPH_PROFILES = {
 usecase: {
  kind:'usecase',name:'Use-case diagram',summary:'Actors and system capabilities, with include/extend links.',implicitNodes:false,syntax:'graph',relations:'arrows',layout:'layered',direction:'right',
  nodeTypes:['person','usecase','boundary'],implicitType:'usecase',containers:['boundary'],
  notes:['person declares an actor; usecase declares an oval capability. boundary groups capabilities inside a system.','Use a --> b "include" or "extend" between use cases; these are validated relationships. Actor links use ->.'],
  example:'usecase "Checkout"\nperson buyer "Buyer"\nboundary shop "Shop" {\n  usecase pay "Pay for order"\n  usecase auth "Authenticate"\n}\nbuyer -> pay\npay --> auth "include"',
 },
 deployment:{
  kind:'deployment',name:'Deployment diagram',summary:'Service instances deployed onto hosts inside environments.',implicitNodes:false,syntax:'graph',relations:'arrows',layout:'layered',direction:'right',
  nodeTypes:['environment','host','instance','store','external','group'],implicitType:'instance',containers:['environment','host','group'],
  notes:['Every instance belongs directly to a host. Environments and hosts nest with braces.','An optional use ./system.dg plus instance web ref=api references a model definition without reusing its ID. Connections target deployed local IDs; imported definitions are only used by ref=. tech= displays a technology caption.','This is a deployment profile, not full UML deployment interchange.'],
  example:'deployment "Production"\nenvironment prod "Production" {\n  host edge "Cloudflare" {\n    instance web "Web worker" tech=TypeScript\n  }\n}\nstore db "D1"\nweb -> db "SQL"',
 },
 network:{
  kind:'network',name:'Network topology',summary:'Devices, subnets and explicit device interfaces with address/protocol labels.',implicitNodes:false,syntax:'graph',relations:'arrows',layout:'layered',direction:'right',
  nodeTypes:['subnet','device','port','external','group'],implicitType:'device',containers:['subnet','device','group'],
  notes:['subnet and device accept braces. A port must be a child of a device; connect a port ID like any node.','address= and protocol= are visible captions. Interfaces are explicit child nodes, not arbitrary border-port coordinates. Address labels are descriptive; this does not validate a network configuration.'],
  example:'network "Private network"\nsubnet private "Private" address=10.0.0.0/24 {\n  device router "Router" {\n    port lan "LAN" address=10.0.0.1 protocol=TCP\n  }\n  device app "Application" address=10.0.0.2\n}\nlan -> app "HTTPS"',
 },
 dfd:{
  kind:'dfd',name:'Data-flow diagram',summary:'Data moving between processes, stores and external entities across trust boundaries.',implicitNodes:false,syntax:'graph',relations:'arrows',layout:'layered',direction:'right',
  nodeTypes:['process','store','external','trust'],implicitType:'process',containers:['trust'],
  notes:['process declares a rounded process, store a datastore, external an outside entity. trust groups elements inside a trust boundary.','Label every data flow. Direct external-to-store and store-to-store flows are rejected: data must pass through a process. This is a diagram, not an automatic security assessment.'],
  example:'dfd "Sign in"\nexternal user "Browser"\ntrust server "Server trust boundary" {\n  process login "Validate login"\n  store sessions "Sessions"\n}\nuser -> login "Credentials"\nlogin -> sessions "Session token"',
 },
} satisfies Record<string,KindSpec>;
