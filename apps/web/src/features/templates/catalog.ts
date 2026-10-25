export type DiagramTemplate = {
  id: string;
  title: string;
  description: string;
  category: string;
  tags: string[];
  entry: string;
  files: Record<string, string>;
};

export const DIAGRAM_TEMPLATES: DiagramTemplate[] = [
  {
    id: "system-architecture",
    title: "System architecture",
    description: "A platform map with users, edge, services and data stores.",
    category: "Architecture",
    tags: ["model", "services", "data"],
    entry: "system-architecture.dg",
    files: {
      "system-architecture.dg": `model system
person user "User"
group edge "Edge" {
  service cdn "CDN"
}
group platform "Platform" {
  service web "Web app"
  service api "API"
}
group data "Data" {
  store db "Database" icon=postgres
  queue events "Events" icon=kafka
}
external payment "Payment provider"

user -> cdn "HTTPS"
cdn -> web
web -> api "REST"
api -> db "SQL"
api ->> events "publish"
api -> payment "charge"
`,
    },
  },
  {
    id: "microservices",
    title: "Microservices",
    description: "Gateway, services and shared data with event flows.",
    category: "Architecture",
    tags: ["microservices", "gateway", "events"],
    entry: "microservices.dg",
    files: {
      "microservices.dg": `architecture "Microservices"
direction right
group gateway "Gateway" {
  service gw "API Gateway"
}
group services "Services" {
  service orders "Orders"
  service billing "Billing"
  service users "Users"
}
group data "Data" {
  store ordersDb "Orders DB" icon=postgres
  queue bus "Event bus" icon=kafka
}

gw -> orders "REST"
gw -> billing
gw -> users
orders -> ordersDb "SQL"
orders ->> bus "OrderCreated"
billing ->> bus "InvoicePaid"
`,
    },
  },
  {
    id: "data-pipeline",
    title: "Data pipeline",
    description: "Ingest, transform and route data to analytics and ML.",
    category: "Data",
    tags: ["sankey", "pipeline", "analytics"],
    entry: "data-pipeline.dg",
    files: {
      "data-pipeline.dg": `sankey "Data pipeline"
unit rows
Sources -> Ingest: 1000
Ingest -> Transform: 980
Transform -> Warehouse: 950
Transform -> Rejects: 30
Warehouse -> Analytics: 700
Warehouse -> ML: 250
`,
    },
  },
  {
    id: "ai-application",
    title: "AI application",
    description: "Prompt, retrieval, model, safety check and response flow.",
    category: "Application",
    tags: ["flow", "ai", "safety", "Security"],
    entry: "ai-application.dg",
    files: {
      "ai-application.dg": `flow "AI application"
direction down
start prompt "User prompt"
step retrieve "Retrieve context"
step model "LLM"
decision safe "Safe to answer?"
step answer "Respond"
end done "Done"

prompt -> retrieve
retrieve -> model
model -> safe
safe -> answer "yes"
safe -> done "no"
answer -> done
`,
    },
  },
  {
    id: "infrastructure-iac",
    title: "Infrastructure (IaC)",
    description: "Cloud network, compute and data services.",
    category: "Infrastructure",
    tags: ["cloud", "network", "compute"],
    entry: "infrastructure-iac.dg",
    files: {
      "infrastructure-iac.dg": `model platform
group cloud "Cloud" {
  group network "Network" {
    service lb "Load balancer" icon=aws-alb
  }
  group compute "Compute" {
    service app "Application" icon=aws-ecs
    service worker "Worker" icon=aws-lambda
  }
  group data "Data" {
    store db "Database" icon=aws-rds
    store cache "Cache" icon=redis
  }
}

lb -> app "HTTPS"
app -> db "SQL"
app -> cache "read"
app ->> worker "jobs"
`,
    },
  },
  {
    id: "org-chart",
    title: "Org chart",
    description: "Reporting lines for an engineering organisation.",
    category: "Team",
    tags: ["orgchart", "people", "teams", "Team"],
    entry: "org-chart.dg",
    files: {
      "org-chart.dg": `orgchart "Engineering"
Asha Rao, VP Engineering
  Ben Ortiz, Platform lead
    Priya Shah, Backend
    Luis Gomez, Frontend
  Chen Li, Product lead
    Maya Park, Designer
`,
    },
  },
  {
    id: "sequence-flow",
    title: "Sequence flow",
    description: "Checkout messages, branching and error handling.",
    category: "Product",
    tags: ["sequence", "checkout", "errors", "Product"],
    entry: "sequence-flow.dg",
    files: {
      "sequence-flow.dg": `sequence "Checkout"
person buyer "Buyer"
service orders "Orders API"
external stripe "Stripe"
store db "Postgres"

buyer -> orders: POST /checkout
orders -> db: read cart
orders -> stripe: charge card
alt payment accepted
  stripe --> orders: paid
  orders --> buyer: 201 Created
else declined
  stripe -x buyer: 402 Payment Required
end
`,
    },
  },
  {
    id: "kubernetes-deployment",
    title: "Kubernetes deployment",
    description: "Ingress, workloads, storage and event queue.",
    category: "Infrastructure",
    tags: ["kubernetes", "ingress", "workloads"],
    entry: "kubernetes-deployment.dg",
    files: {
      "kubernetes-deployment.dg": `model kubernetes
group cluster "Kubernetes cluster" {
  service ingress "Ingress" icon=k8s-ingress
  group workloads "Workloads" {
    service api "API" icon=k8s-deployment
    service worker "Worker" icon=k8s-deployment
  }
  store db "Postgres" icon=postgres
  queue events "Events" icon=kafka
}

ingress -> api "HTTPS"
api -> db "SQL"
api ->> events "publish"
events ->> worker "consume"
`,
    },
  },
];

export const TEMPLATE_CATEGORIES = ["All", "Architecture", "Data", "Infrastructure", "Application", "Security", "Product", "Team"] as const;
