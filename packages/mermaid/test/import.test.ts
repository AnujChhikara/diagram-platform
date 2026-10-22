import { describe, expect, it } from "vitest";
import { importMermaid, MermaidError, safeId } from "../src/index.ts";

function clean(text: string) {
  const result = importMermaid(text);
  expect(result.diagnostics.filter((item) => item.severity === "error")).toEqual([]);
  return result;
}

describe("Mermaid import", () => {
  it("imports a flowchart with shapes, labels, chains and subgraphs", () => {
    const result = clean(`flowchart LR
  A[Start] --> B{Is it?}
  B -->|Yes| C[OK]
  B -- No --> D(Retry) -.-> A
  subgraph ops [Operations]
    C --> E[(Database)]
  end
  classDef red fill:#f00
`);
    expect(result.kind).toBe("flow");
    expect(result.source).toBe(
      'flow\ndirection right\n\ngroup ops "Operations" {\n  step C "OK"\n  step E "Database"\n}\nstep A "Start"\ndecision B "Is it?"\nstep D "Retry"\n\nA -> B\nB -> C "Yes"\nB -> D "No"\nD --> A\nC -> E\n',
    );
    expect(result.warnings).toEqual(["line 8: styling, classes and clicks are not imported: classDef red fill:#f00"]);
  });

  it("imports & fan-out", () => {
    expect(clean("graph TD\n a & b --> c").source).toContain("a -> c\nb -> c\n");
  });

  it("imports a sequence diagram with blocks, notes and aliases", () => {
    const result = clean(`sequenceDiagram
    autonumber
    actor U as User
    participant API as Order API
    U->>API: POST /orders
    alt paid
      API-->>U: 201
    else failed
      API-xU: 402
    end
    Note right of API: retries are idempotent
    rect rgb(0,0,0)
      API-)U: email later
    end
`);
    expect(result.source).toBe(
      'sequence\n\nperson U "User"\nservice API "Order API"\n\nU -> API: POST /orders\nalt paid\n  API --> U: 201\nelse failed\n  API -x U: 402\nend\nnote over API: retries are idempotent\nAPI ->> U: email later\n',
    );
    expect(result.warnings).toHaveLength(2);
  });

  it("imports an ER diagram with attributes and keys", () => {
    const result = clean(`erDiagram
    CUSTOMER ||--o{ ORDER : places
    CUSTOMER {
        string name
        string id PK "customer id"
    }
    ORDER {
        int id PK
        string customer_id FK
    }
`);
    expect(result.source).toBe(
      'er\n\ntable CUSTOMER "CUSTOMER" {\n  name string\n  id string pk "customer id"\n}\ntable ORDER "ORDER" {\n  id int pk\n  customer_id string fk\n}\n\nCUSTOMER ||--o{ ORDER "places"\n',
    );
  });

  it("imports a class diagram with annotations, members and relations", () => {
    const result = clean(`classDiagram
    class Animal {
      <<abstract>>
      +String name
      +speak() void
    }
    <<interface>> Pet
    Animal <|-- Dog
    Dog ..|> Pet
    Dog : +fetch() void
    Owner "1" --> "*" Dog : owns
`);
    expect(result.source).toContain("abstract Animal {\n  +String name\n  +speak() void\n}");
    expect(result.source).toContain("interface Pet\n");
    expect(result.source).toContain("class Dog {\n  +fetch() void\n}");
    expect(result.source).toContain('Animal <|-- Dog\nDog ..|> Pet\nOwner --> Dog "owns"\n');
  });

  it("imports a state diagram with composite states and choices", () => {
    const result = clean(`stateDiagram-v2
    [*] --> Still
    state "Moving fast" as Moving
    Still --> Moving : push
    state check <<choice>>
    Moving --> check
    check --> Crash : too fast
    state Crash {
      [*] --> Broken
      Broken --> [*]
    }
    Crash --> [*]
`);
    expect(result.kind).toBe("state");
    expect(result.source).toContain('state Moving "Moving fast"');
    expect(result.source).toContain("choice check");
    expect(result.source).toContain("state Crash {\n  [*] -> Broken\n  Broken -> [*]\n}");
  });

  it("imports a mind map and strips node shapes", () => {
    const result = clean("mindmap\n  root((Product))\n    Users\n      [Admins]\n    ::icon(fa fa-book)\n    Pricing");
    expect(result.source).toBe("mindmap\n\nProduct\n  Users\n    Admins\n  Pricing\n");
    expect(result.warnings).toHaveLength(1);
  });

  it("imports a gantt chart with ids, dates, after and milestones", () => {
    const result = clean(`gantt
    title Launch
    dateFormat YYYY-MM-DD
    section Build
    Design        :done, des, 2026-11-02, 3d
    Build         :active, build, after des, 1w
    section Ship
    Release       :milestone, rel, after build, 0d
`);
    expect(result.source).toBe(
      'gantt "Launch"\n\nsection Build\ntask des "Design" 3d on 2026-11-02\ntask build "Build" 1w after des\n\nsection Ship\nmilestone rel "Release" after build\n',
    );
  });

  it("imports a timeline with several events per period", () => {
    const result = clean("timeline\n  title History\n  2019 : Founded : First hire\n  section Growth\n  2021 : Series A\n       : 50 people");
    expect(result.source).toBe('timeline "History"\n\n2019: Founded\n2019: First hire\n\nsection Growth\n2021: Series A\n2021: 50 people\n');
  });

  it("reads Markdown fences and front matter titles", () => {
    expect(clean("```mermaid\n---\ntitle: Flow\n---\nflowchart TD\n a-->b\n```").source).toBe('flow "Flow"\ndirection down\n\nstep a\nstep b\n\na -> b\n');
  });

  it("refuses diagram types it does not support", () => {
    expect(() => importMermaid("pie\n  \"a\": 1")).toThrow(MermaidError);
  });

  it("makes ids safe", () => {
    expect(safeId("user-service")).toBe("user_service");
    expect(safeId("1st")).toBe("n_1st");
  });
});

describe("quadrant and Sankey import", () => {
  it("reads a quadrantChart, dropping point styling with a note", () => {
    const result = importMermaid("quadrantChart\n  title Reach\n  x-axis Low Reach --> High Reach\n  quadrant-1 Expand\n  Campaign A: [0.3, 0.6] radius: 12\n  classDef big color: #f00");
    expect(result.source).toBe('quadrant "Reach"\nx-axis Low Reach -> High Reach\n\ntop-right Expand\n\nCampaign A: 0.3, 0.6\n');
    expect(result.warnings).toHaveLength(2);
  });

  it("reads sankey-beta CSV with quoted names", () => {
    const result = importMermaid('sankey-beta\n\nAgriculture,"Bio-conversion",124.7\n"Oil, imported",Oil,504');
    expect(result.source).toBe("sankey\n\nAgriculture -> Bio-conversion: 124.7\nOil, imported -> Oil: 504\n");
    expect(result.diagnostics).toEqual([]);
  });
});
