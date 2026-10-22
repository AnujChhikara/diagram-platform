export type DocExample = {
  /** The id of the section the example belongs to. */
  id: string;
  /** The file name it is saved under in the editor. */
  name: string;
  /** Another example this one uses. */
  uses?: string;
  code: string;
};

export const EXAMPLES: DocExample[] = [
  {
    id: "model",
    name: "system-doc.dg",
    code: `model shop

person buyer "Buyer"
group cluster "Kubernetes" {
  service web "Web app"
  service orders "Orders API"
  worker mailer "Mailer"
}
store pg "Postgres" icon=postgres
queue events "order.events"
external stripe "Stripe"

buyer -> web "HTTPS"
web -> orders "REST"
orders -> pg "SQL"
orders ->> events "publish"
events ->> mailer "consume"
orders -> stripe "charge"`,
  },
  {
    id: "sequence",
    name: "sequence-doc.dg",
    code: `sequence "Checkout"

person buyer "Buyer"
service orders "Orders API"
external stripe "Stripe"

buyer -> orders: POST /checkout
orders -> orders: validate cart
alt card accepted
  orders -> stripe: charge
  stripe --> orders: paid
  orders --> buyer: 201 Created
else card declined
  orders -x buyer: 402 Payment Required
end
note over orders, stripe: retries are idempotent on the order id`,
  },
  {
    id: "flow",
    name: "flow-doc.dg",
    code: `flow "Refund request"
direction down

start req "Refund requested"
decision recent "Bought in the last 30 days?"
step refund "Refund to card"
step credit "Offer store credit"
end done "Customer notified"

req -> recent
recent -> refund "yes"
recent -> credit "no"
refund -> done
credit -> done`,
  },
  {
    id: "architecture",
    name: "architecture-doc.dg",
    uses: "system-doc.dg",
    code: `architecture "Order path"
use ./system-doc.dg
direction right
show buyer, cluster, pg, stripe
hide mailer`,
  },
  {
    id: "er",
    name: "er-doc.dg",
    code: `er "Billing"
direction right

table customers "Customers" {
  id uuid pk
  email text uk
}
table invoices "Invoices" {
  id uuid pk
  customer_id uuid fk
  due_on date
  paid_at timestamptz null
}
table lines "Invoice lines" {
  invoice_id uuid pk fk
  position int pk
  amount_cents bigint
}

customers ||--o{ invoices "is billed"
invoices ||--|{ lines "contains"`,
  },
  {
    id: "class",
    name: "class-doc.dg",
    code: `class "Notifications"

interface Channel {
  +send(message: Message): Receipt
}
abstract Template {
  #render(data: Map): string
}
class Email {
  -smtp: Client
  +send(message: Message): Receipt
}
class Sms {
  +send(message: Message): Receipt
}

Email ..|> Channel
Sms ..|> Channel
Email o-- Template "uses"`,
  },
  {
    id: "mindmap",
    name: "mindmap-doc.dg",
    code: `mindmap "Onboarding"

New hire
  - Week one
    - Laptop and accounts
    - Meet the team
  - First project
    - Pick a starter issue
    - Ship it
  - Learning
    - Architecture tour
    - On-call shadowing`,
  },
  {
    id: "gantt",
    name: "gantt-doc.dg",
    code: `gantt "Release 2.0"
start 2026-11-02

section Design
task research "User research" 4d
task specs "Write specs" 3d after research

section Build
task api "API" 2w after specs
task app "App" 8d after specs
milestone beta "Beta" after api, app

section Launch
task rollout "Staged rollout" 5d after beta`,
  },
  {
    id: "icons",
    name: "icons-doc.dg",
    code: `architecture "Orders on AWS"
direction right
service gw "API" icon=aws-api-gateway
group vpc "VPC" {
  service orders "Orders" icon=aws-lambda
  queue events "Order events" icon=aws-sqs
  store db "Orders DB" icon=aws-dynamodb
  store cache "Cache" icon=redis
}
store files "Receipts" icon=aws-s3
gw -> orders "POST /orders"
orders -> db
orders -> cache
orders ->> events
events ->> files "receipt"`,
  },
  {
    id: "layout",
    name: "layout-doc.dg",
    code: `@layout
pin api 120 80
rank same api worker`,
  },
];

export function sourcesOf(examples: readonly DocExample[]): Record<string, string> {
  const sources: Record<string, string> = {};
  for (const example of examples) sources[example.name] = `${example.code.trim()}\n`;
  return sources;
}
