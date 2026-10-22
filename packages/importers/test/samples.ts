export const PUML_SEQUENCE = `@startuml
title Checkout
skinparam monochrome true
actor Buyer
participant "Web shop" as Web
database Orders
queue Events
Buyer -> Web : place order
activate Web
Web -> Orders : INSERT order
alt card accepted
  Web ->> Events : order.placed
  Web --> Buyer : 201 Created
else card declined
  Web -x Buyer : 402
end
note over Web, Orders : one transaction
Buyer <-- Web : receipt email
@enduml
`;

export const PUML_ACTIVITY = `@startuml
title Refund
start
:Customer asks for a refund;
if (Within 30 days?) then (yes)
  :Refund to card;
else (no)
  :Offer store credit;
endif
while (More items?) is (yes)
  :Check item;
endwhile (no)
stop
@enduml
`;

export const PUML_SWIMLANE = `@startuml
|Customer|
start
:Ask for refund;
|Support|
:Check order;
if (Eligible?) then (yes)
  :Approve;
else (no)
  :Decline;
endif
stop
@enduml
`;

export const PUML_CLASS = `@startuml
abstract class Shape {
  +area(): double
}
class Circle {
  -radius: double
  +area(): double
}
interface Drawable
enum Colour {
  RED
  GREEN
}
Shape <|-- Circle
Circle ..|> Drawable
Circle "1" *-- "many" Point : centre
Circle --> Colour
Circle : +draw()
@enduml
`;

export const PUML_STATE = `@startuml
[*] --> Pending
state "Being paid" as Paying {
  [*] --> Authorising
  Authorising --> Captured : ok
  Captured --> [*]
}
Pending --> Paying : pay
Paying --> Shipped
state Shipped : leaves the warehouse
Shipped --> [*]
@enduml
`;

export const PUML_COMPONENT = `@startuml
left to right direction
actor User
package "Shop" {
  [Web app] as web
  component API
  database "Orders DB" as db
}
queue Events
cloud Stripe
User --> web : HTTPS
web --> API
API --> db : SQL
API ..> Events : publishes
API -> Stripe : charge
@enduml
`;

export const PUML_MINDMAP = `@startmindmap
* Launch
** Product
*** Pricing
** Marketing
@endmindmap
`;

export const DRAWIO_PLAIN = `<mxfile host="app.diagrams.net">
  <diagram id="d1" name="Page-1">
    <mxGraphModel dx="1000" dy="600">
      <root>
        <mxCell id="0" />
        <mxCell id="1" parent="0" />
        <mxCell id="2" value="Start" style="ellipse;whiteSpace=wrap;html=1;" vertex="1" parent="1">
          <mxGeometry x="40" y="40" width="120" height="60" as="geometry" />
        </mxCell>
        <mxCell id="3" value="&lt;b&gt;Paid?&lt;/b&gt;" style="rhombus;whiteSpace=wrap;html=1;" vertex="1" parent="1">
          <mxGeometry x="40" y="160" width="120" height="80" as="geometry" />
        </mxCell>
        <mxCell id="4" value="Ship&lt;br&gt;order" style="rounded=0;whiteSpace=wrap;html=1;fillColor=#dae8fc;" vertex="1" parent="1">
          <mxGeometry x="240" y="170" width="120" height="60" as="geometry" />
        </mxCell>
        <mxCell id="5" value="Done" style="ellipse;" vertex="1" parent="1">
          <mxGeometry x="420" y="170" width="120" height="60" as="geometry" />
        </mxCell>
        <mxCell id="6" style="edgeStyle=orthogonalEdgeStyle;" edge="1" parent="1" source="2" target="3">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="7" value="yes" style="edgeStyle=orthogonalEdgeStyle;" edge="1" parent="1" source="3" target="4">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="8" style="dashed=1;" edge="1" parent="1" source="4" target="5">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="9" value="no" style="edgeLabel;" vertex="1" connectable="0" parent="10">
          <mxGeometry x="-0.2" relative="1" as="geometry" />
        </mxCell>
        <mxCell id="10" edge="1" parent="1" source="3" target="5">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="11" value="Free note" style="text;html=1;" vertex="1" parent="1">
          <mxGeometry x="600" y="40" width="80" height="20" as="geometry" />
        </mxCell>
      </root>
    </mxGraphModel>
  </diagram>
</mxfile>
`;

export const DRAWIO_ARCHITECTURE_MODEL = `<mxGraphModel><root>
<mxCell id="0"/><mxCell id="1" parent="0"/>
<mxCell id="vpc" value="VPC" style="swimlane;" vertex="1" parent="1"><mxGeometry x="200" y="20" width="400" height="300" as="geometry"/></mxCell>
<mxCell id="api" value="API" style="rounded=1;" vertex="1" parent="vpc"><mxGeometry x="40" y="60" width="120" height="60" as="geometry"/></mxCell>
<mxCell id="db" value="Orders DB" style="shape=cylinder3;" vertex="1" parent="vpc"><mxGeometry x="220" y="60" width="80" height="80" as="geometry"/></mxCell>
<UserObject label="Lambda" id="fn"><mxCell style="sketch=0;outlineConnect=0;shape=mxgraph.aws4.resourceIcon;resIcon=mxgraph.aws4.lambda;" vertex="1" parent="vpc"><mxGeometry x="40" y="180" width="78" height="78" as="geometry"/></mxCell></UserObject>
<mxCell id="user" value="User" style="shape=umlActor;" vertex="1" parent="1"><mxGeometry x="20" y="80" width="30" height="60" as="geometry"/></mxCell>
<mxCell id="e1" value="HTTPS" edge="1" parent="1" source="user" target="api"><mxGeometry relative="1" as="geometry"/></mxCell>
<mxCell id="e2" value="SQL" edge="1" parent="1" source="api" target="db"><mxGeometry relative="1" as="geometry"/></mxCell>
<mxCell id="e3" edge="1" parent="1" source="api" target="fn"><mxGeometry relative="1" as="geometry"/></mxCell>
<mxCell id="e4" edge="1" parent="1" source="api"><mxGeometry relative="1" as="geometry"/></mxCell>
</root></mxGraphModel>
`;

export const D2_ARCHITECTURE = `# Shop
direction: right
user: Shopper {
  shape: person
}
vpc: VPC {
  api: API
  db: Orders DB {
    shape: cylinder
    style.fill: "#eee"
  }
  api -> db: SQL
}
events.shape: queue
user -> vpc.api: HTTPS
vpc.api -> events: publishes {
  style.stroke-dash: 3
}
`;

export const D2_FLOW = `start: Start {shape: oval}
paid: Paid? {shape: diamond}
ship: Ship order
done: Done {shape: oval}
start -> paid -> ship: yes
paid -> done: no
ship -> done
`;

export const D2_TABLES = `users: {
  shape: sql_table
  id: int {constraint: primary_key}
  email: varchar {constraint: unique}
}
orders: {
  shape: sql_table
  id: int {constraint: primary_key}
  user_id: int {constraint: foreign_key}
}
orders.user_id -> users.id
`;

export const D2_SEQUENCE = `shape: sequence_diagram
alice: Alice
bob: Bob {shape: person}
alice -> bob: hello
bob -- alice: hi back
`;

export const D2_CLASS = `Shape: {
  shape: class
  +area(): float
}
Circle: {
  shape: class
  -radius: float
}
Circle -> Shape: extends
`;
