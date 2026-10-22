import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { parse } from "@dg/dsl";
import { ImportError, detectFormat, formatForFile, importD2, importDiagram, importDrawio, importPlantUml, plainLabel } from "../src/index.ts";
import * as samples from "./samples.ts";

function clean(source: string): void {
  expect(parse(source).diagnostics.filter((item) => item.severity === "error")).toEqual([]);
}

describe("every sample imports to a valid diagram", () => {
  it.each(Object.entries(samples))("%s", (_, text) => {
    const result = importDiagram(text);
    expect(result.diagnostics.filter((item) => item.severity === "error")).toEqual([]);
    clean(result.source);
  });
});

describe("format detection", () => {
  it("tells formats apart by content and by file name", () => {
    expect(detectFormat(samples.PUML_SEQUENCE)).toBe("plantuml");
    expect(detectFormat(samples.DRAWIO_PLAIN)).toBe("drawio");
    expect(detectFormat(samples.DRAWIO_ARCHITECTURE_MODEL)).toBe("drawio");
    expect(detectFormat(samples.D2_ARCHITECTURE)).toBe("d2");
    expect(detectFormat(samples.D2_TABLES)).toBe("d2");
    expect(detectFormat("graph TD\n  A --> B")).toBe("mermaid");
    expect(detectFormat("sequenceDiagram\n  a->>b: hi")).toBe("mermaid");
    expect([formatForFile("a.puml"), formatForFile("b.drawio"), formatForFile("c.d2"), formatForFile("d.mmd"), formatForFile("e.txt")]).toEqual(["plantuml", "drawio", "d2", "mermaid", undefined]);
  });
});

describe("PlantUML", () => {
  it("imports a sequence diagram with participants, blocks, notes and reversed arrows", () => {
    const result = importPlantUml(samples.PUML_SEQUENCE);
    expect(result.kind).toBe("sequence");
    expect(result.source).toContain('sequence "Checkout"');
    expect(result.source).toContain('service Web "Web shop"');
    expect(result.source).toContain("store Orders");
    expect(result.source).toContain("alt card accepted\n  Web ->> Events: order.placed\n  Web --> Buyer: 201 Created\nelse card declined\n  Web -x Buyer: 402\nend");
    expect(result.source).toContain("note over Web, Orders: one transaction");
    expect(result.source).toContain("Web --> Buyer: receipt email");
    expect(result.warnings).toEqual(["line 3: not imported: skinparam monochrome true", "line 9: not imported: activate Web"]);
  });

  it("turns an activity diagram into a flow with decisions and loops", () => {
    const result = importPlantUml(samples.PUML_ACTIVITY);
    expect(result.kind).toBe("flow");
    expect(result.source).toContain('decision decision1 "Within 30 days?"');
    expect(result.source).toContain('decision1 -> step2 "yes"');
    expect(result.source).toContain('decision1 -> step3 "no"');
    expect(result.source).toContain("step4 -> decision2");
    expect(result.source).toContain('decision2 -> end1 "no"');
  });

  it("turns activity swimlanes into a swimlane diagram", () => {
    const result = importPlantUml(samples.PUML_SWIMLANE);
    expect(result.kind).toBe("swimlane");
    expect(result.source).toContain('lane Customer {\n  start start1 "Start"\n  step step1 "Ask for refund"\n}');
  });

  it("imports classes, members and relations, noting multiplicities", () => {
    const result = importPlantUml(samples.PUML_CLASS);
    expect(result.kind).toBe("class");
    expect(result.source).toContain("abstract Shape {\n  +area(): double\n}");
    expect(result.source).toContain("  +draw()");
    expect(result.source).toContain("enum Colour {\n  RED\n  GREEN\n}");
    expect(result.source).toContain("Shape <|-- Circle\nCircle ..|> Drawable\nCircle *-- Point \"centre\"");
    expect(result.warnings[0]).toContain("multiplicities are not imported");
  });

  it("imports nested states with their own start and end", () => {
    const result = importPlantUml(samples.PUML_STATE);
    expect(result.kind).toBe("state");
    expect(result.source).toContain('state Paying "Being paid" {\n  [*] -> Authorising');
    expect(result.source).toContain('Pending -> Paying "pay"');
    expect(result.warnings[0]).toContain("state descriptions are not imported");
  });

  it("turns component and deployment diagrams into architecture views", () => {
    const result = importPlantUml(samples.PUML_COMPONENT);
    expect(result.kind).toBe("architecture");
    expect(result.source).toContain("direction right");
    expect(result.source).toContain('group Shop {\n  service web "Web app"\n  service API\n  store db "Orders DB"\n}');
    expect(result.source).toContain("external Stripe");
    expect(result.source).toContain('API --> Events "publishes"');
  });

  it("imports mind maps and refuses kinds it does not know", () => {
    expect(importPlantUml(samples.PUML_MINDMAP).source).toBe("mindmap\n\nLaunch\n  Product\n    Pricing\n  Marketing\n");
    expect(() => importPlantUml("@startgantt\n[Task] lasts 5 days\n@endgantt")).toThrow(ImportError);
  });
});

describe("draw.io", () => {
  it("imports shapes, labels without HTML, edge labels and positions", () => {
    const result = importDrawio(samples.DRAWIO_PLAIN);
    expect(result.kind).toBe("flow");
    expect(result.source).toContain('decision Paid "Paid?"');
    expect(result.source).toContain('step Ship_order "Ship order"');
    expect(result.source).toContain("Ship_order --> Done");
    expect(result.source).toContain('Paid -> Done "no"');
    expect(result.source).toContain("@layout\npin Start 40 40");
    expect(result.warnings).toEqual(["free text is not imported: Free note", "colours and styles are not imported"]);
  });

  it("reads containers, cylinders, actors, AWS icons and nested positions", () => {
    const result = importDrawio(samples.DRAWIO_ARCHITECTURE_MODEL);
    expect(result.kind).toBe("architecture");
    expect(result.source).toContain('group VPC {\n  service API\n  store Orders_DB "Orders DB"\n  service Lambda icon=aws-lambda\n}');
    expect(result.source).toContain("person User");
    expect(result.source).toContain("pin API 240 80");
    expect(result.warnings).toEqual(["an arrow that is not connected at both ends is not imported: e4"]);
  });

  it("reads the compressed page format and can skip positions", () => {
    const model = /<mxGraphModel[\s\S]*<\/mxGraphModel>/.exec(samples.DRAWIO_PLAIN)![0];
    const packed = deflateRawSync(Buffer.from(encodeURIComponent(model))).toString("base64");
    const file = `<mxfile><diagram id="a" name="One">${packed}</diagram><diagram id="b" name="Two">${packed}</diagram></mxfile>`;
    const result = importDrawio(file, { keepPositions: false });
    expect(result.source).toContain('decision Paid "Paid?"');
    expect(result.source).not.toContain("@layout");
    expect(result.warnings[0]).toBe("only the first of 2 pages is imported");
  });

  it("strips HTML from labels and explains files without shapes", () => {
    expect(plainLabel("<div><b>Orders</b>&nbsp;API<br>v2</div>")).toBe("Orders API v2");
    expect(() => importDrawio("<mxGraphModel><root><mxCell id=\"0\"/></root></mxGraphModel>")).toThrow(/no shapes/);
    expect(() => importDrawio("<svg/>")).toThrow(ImportError);
  });
});

describe("D2", () => {
  it("imports containers, dotted references, shapes and connection labels", () => {
    const result = importD2(samples.D2_ARCHITECTURE);
    expect(result.kind).toBe("architecture");
    expect(result.source).toContain('person user "Shopper"');
    expect(result.source).toContain('group vpc "VPC" {\n  service api "API"\n  store db "Orders DB"\n}');
    expect(result.source).toContain("queue events");
    expect(result.source).toContain('user -> api "HTTPS"');
    expect(result.warnings).toHaveLength(2);
  });

  it("imports flows from diamonds and ovals, including chains", () => {
    const result = importD2(samples.D2_FLOW);
    expect(result.kind).toBe("flow");
    expect(result.source).toContain('start start "Start"');
    expect(result.source).toContain('decision paid "Paid?"');
    expect(result.source).toContain('end done "Done"');
    expect(result.source).toContain('paid -> done "no"');
  });

  it("imports SQL tables with constraints as a schema", () => {
    const result = importD2(samples.D2_TABLES);
    expect(result.kind).toBe("er");
    expect(result.source).toContain("table users {\n  id int pk\n  email varchar uk\n}");
    expect(result.source).toContain("orders }o--|| users");
  });

  it("imports sequence diagrams and classes", () => {
    expect(importD2(samples.D2_SEQUENCE).source).toBe('sequence\n\nservice alice "Alice"\nperson bob "Bob"\n\nalice -> bob: hello\nbob --> alice: hi back\n');
    const classes = importD2(samples.D2_CLASS);
    expect(classes.kind).toBe("class");
    expect(classes.source).toContain("class Shape {\n  +area(): float\n}");
    expect(classes.source).toContain('Circle --> Shape "extends"');
  });
});

describe("importDiagram", () => {
  it("passes Mermaid through and turns its errors into import errors", () => {
    expect(importDiagram("graph TD\n  A --> B").kind).toBe("flow");
    expect(() => importDiagram("pie\n  a: 1", "mermaid")).toThrow(ImportError);
  });
});
