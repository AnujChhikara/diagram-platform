// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { EditorView } from "@codemirror/view";
import { undo, redo } from "@codemirror/commands";
import { findPreset, resolvePreset } from "@dg/core/presets";
import type { ExportPreviewResult } from "@dg/api";
import { EditorPage } from "../src/features/editor/EditorPage.tsx";
import * as api from "../src/shared/api.ts";
import * as exportClient from "../src/features/editor/export-client.ts";
import * as optimizeApi from "../src/shared/optimize-api.ts";

const lifecycle = vi.hoisted(() => ({ disconnect: vi.fn() }));

vi.mock("../src/shared/api.ts", async (original) => ({
  ...await original<typeof api>(),
  loadExamples: vi.fn(),
  renderDiagram: vi.fn(),
}));
vi.mock("../src/features/editor/export-client.ts", async (original) => ({
  ...await original<typeof exportClient>(),
  requestExportPreview: vi.fn(),
  requestExportFile: vi.fn(),
}));
vi.mock("../src/shared/optimize-api.ts", async (original) => ({
  ...await original<typeof optimizeApi>(),
  optimizeDraft: vi.fn(),
  optimizeLocal: vi.fn(),
}));
vi.mock("../src/shared/ui.ts", async (original) => ({
  ...await original<typeof import("../src/shared/ui.ts")>(),
  loadPolyfills: vi.fn(),
  toast: vi.fn(),
}));

function mount(client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  const result = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/editor"]}>
        <EditorPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...result, client };
}

function editor(): EditorView {
  const element = document.querySelector<HTMLElement>(".cm-editor")!;
  return EditorView.findFromDOM(element)!;
}

const FLOW = 'flow "Flow"\nstep a "A"\nstep b "B"\na -> b "go"\n';

function rawExportPreview(): ExportPreviewResult {
  const preset = findPreset("raw")!;
  const settings = resolvePreset(preset, "png", { theme: "auto", background: true, source: false, fonts: false });
  return {
    ok: true,
    compiled: true,
    saved: false,
    presetExportImplemented: false,
    preset: { id: preset.id, name: preset.name, destination: preset.destination },
    settings,
    formatRuntimeCapability: { runtime: "local", format: "png", scope: "generic-format-rendering", renderable: true },
    estimateScope: "raster",
    estimateNote: "Estimate only.",
    diagnostics: [],
    dimensions: {
      diagram: { width: 240, height: 120, unit: "css-px" },
      estimated: { width: 480, height: 240, unit: "px" },
    },
    placement: { unit: "css-px", margins: settings.margins, contentWidth: 240, contentHeight: 100 },
    exportPreview: { settings, scale: 2, outputWidth: 480, outputHeight: 240, downscaled: false, requestedScale: 2, warnings: [] },
    qualityReport: { ok: true, score: 100, findings: [], summary: { errors: 0, warnings: 0, info: 0 }, target: { name: "raw", width: 240 }, readability: { smallestTextAtPageWidth: 12, aspect: 2 } },
  } as ExportPreviewResult;
}

function layoutProposal() {
  const placement = (smallestTextPoints: number, severeErrors: number) => ({
    content: { width: 240, height: 100 },
    smallestTextPoints,
    severeErrors,
    collisionOrClippingErrors: 0,
    warnings: 2,
    info: 0,
  });
  return {
    ok: true as const,
    compiled: true as const,
    applied: false as const,
    saved: false as const,
    outcome: "proposal" as const,
    preset: { id: "raw", name: "Raw diagram", destination: "file" },
    currentSource: { qualityOk: false, severeErrors: 1, collisionOrClippingErrors: 0, warnings: 2 },
    proposal: { available: true, direction: "down" as const, after: { qualityOk: true, severeErrors: 0, collisionOrClippingErrors: 0, warnings: 3 } },
    optimization: {
      presetId: "raw",
      chosenDirection: "down" as const,
      changed: true,
      before: placement(6.6, 1),
      after: placement(8.2, 0),
      recommendations: ["font-size: choose a larger placement or simplify the source"],
    },
    diagnostics: [],
  };
}

async function openLayoutCheck() {
  await waitFor(() => expect(editor().state.doc.toString()).toBe(FLOW));
  fireEvent.click(document.querySelector<HTMLButtonElement>('[data-export="preset"]')!);
  await screen.findByText("480 × 240 px");
  fireEvent.click(await screen.findByRole("button", { name: "Check layout" }));
  return await screen.findByRole("button", { name: "Apply direction down" });
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    disconnect = lifecycle.disconnect;
  });
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => setTimeout(() => callback(0), 0));
  vi.stubGlobal("cancelAnimationFrame", clearTimeout);
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
  URL.createObjectURL = vi.fn(() => "blob:preview");
  URL.revokeObjectURL = vi.fn();
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
  HTMLElement.prototype.hidePopover = vi.fn();
  vi.mocked(api.loadExamples).mockResolvedValue({ "place-order.dg": 'sequence "Order"\nAlice -> Bob "Hi"\n', "second.dg": 'flow "Second"\n' });
  vi.mocked(api.renderDiagram).mockResolvedValue({ ok: true, svg: "<svg />", width: 100, height: 100, kind: "sequence", diagnostics: [] });
  vi.mocked(exportClient.requestExportPreview).mockResolvedValue(rawExportPreview());
  vi.mocked(optimizeApi.optimizeDraft).mockResolvedValue(layoutProposal());
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("React local workbench lifecycle", () => {
  it("mounts directly without auth gates, disposes CodeMirror and observer, and persists the local draft", async () => {
    const first = mount();
    await waitFor(() => expect(editor().state.doc.toString()).toContain('sequence "Order"'));
    expect(document.querySelectorAll(".cm-editor")).toHaveLength(1);
    expect(document.querySelector(".site-header")).toBeNull();
    expect(screen.queryByRole("button", { name: /Sign in/i })).toBeNull();
    expect(editor().state.readOnly).toBe(false);

    const view = editor();
    view.dispatch({ changes: { from: view.state.doc.length, insert: "# my draft\n" } });
    const saved = JSON.parse(localStorage.getItem("dg:workspace") ?? "null") as { files: Record<string, string>; active: string } | null;
    expect(saved?.active).toBe("place-order.dg");
    expect(saved?.files["place-order.dg"]).toContain("# my draft");

    const destroy = vi.spyOn(view, "destroy");
    first.unmount();
    expect(destroy).toHaveBeenCalledOnce();
    expect(lifecycle.disconnect).toHaveBeenCalled();
    expect(URL.revokeObjectURL).toHaveBeenCalled();

    mount();
    await waitFor(() => expect(editor().state.doc.toString()).toContain("# my draft"));
    expect(document.querySelectorAll(".cm-editor")).toHaveLength(1);
  });

  it.each(["update", "delete"])("protects against an external %s even before storage events arrive", async (operation) => {
    mount();
    await waitFor(() => expect(editor().state.doc.toString()).toContain('sequence "Order"'));
    const key = "dg:workspace";
    const other = JSON.stringify({ files: { "fresh.dg": FLOW }, active: "fresh.dg" });
    if (operation === "delete") localStorage.removeItem(key);
    else localStorage.setItem(key, other);
    const view = editor();
    view.dispatch({ changes: { from: 0, insert: "# local edits\n" } });
    expect(view.state.doc.toString()).toContain("# local edits");
    expect(screen.getByText(/Another tab changed this workspace/)).toBeTruthy();
    expect(document.querySelector<HTMLButtonElement>(".save-backup")?.hidden).toBe(false);
    fireEvent.change(screen.getByLabelText("File"), { target: { value: "second.dg" } });
    expect(localStorage.getItem(key)).toBe(operation === "delete" ? null : other);
    const unload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);
  });

  it("opens staged template handoffs and stores them with their dependencies in dg:workspace", async () => {
    sessionStorage.setItem(
      "dg:open-in-editor",
      JSON.stringify({
        name: "template.dg",
        source: 'flow "Template"\nuse shared.dg\n',
        extra: { "shared.dg": 'architecture "Shared"\n' },
      }),
    );

    mount();
    await waitFor(() => expect(editor().state.doc.toString()).toContain('flow "Template"'));
    expect(sessionStorage.getItem("dg:open-in-editor")).toBeNull();
    const saved = JSON.parse(localStorage.getItem("dg:workspace") ?? "null") as { files: Record<string, string>; active: string } | null;
    expect(saved?.active).toBe("template.dg");
    expect(saved?.files["template.dg"]).toContain('flow "Template"');
    expect(saved?.files["shared.dg"]).toContain('architecture "Shared"');
  });

  it("keeps each file's undo and redo state when switching tabs", async () => {
    mount();
    await screen.findByRole("button", { name: "place-order.dg" });
    const view = editor();
    view.dispatch({ changes: { from: view.state.doc.length, insert: "# saved history\n" } });
    fireEvent.change(screen.getByLabelText("File"), { target: { value: "second.dg" } });
    fireEvent.change(screen.getByLabelText("File"), { target: { value: "place-order.dg" } });
    expect(editor().state.doc.toString()).toContain("saved history");
    expect(undo(editor())).toBe(true);
    expect(editor().state.doc.toString()).not.toContain("saved history");
    expect(redo(editor())).toBe(true);
    expect(editor().state.doc.toString()).toContain("saved history");
  });

  it("opens the lazy preset dialog from the existing export menu", async () => {
    vi.mocked(exportClient.requestExportPreview).mockRejectedValueOnce(new Error("preview unavailable"));
    mount();
    await screen.findByRole("button", { name: "place-order.dg" });
    const item = document.querySelector<HTMLButtonElement>('[data-export="preset"]')!;
    expect(item.hidden).toBe(false);
    fireEvent.click(item);
    expect(await screen.findByRole("dialog", { name: "Export for…" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Download" }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Close export dialog" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(document.querySelector(".export-button"));
  });

  it("applies a checked direction to the real editor source through normal history", async () => {
    vi.mocked(api.loadExamples).mockResolvedValue({ "place-order.dg": FLOW });
    mount();
    const apply = await openLayoutCheck();
    expect(editor().state.doc.toString()).not.toContain("direction down");
    fireEvent.click(apply);
    await waitFor(() => expect(editor().state.doc.toString()).toContain("direction down"));
    expect(editor().state.doc.toString()).toContain('step a "A"');
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(undo(editor())).toBe(true);
    expect(editor().state.doc.toString()).not.toContain("direction down");
  });

  it("refuses to apply when the editor changed after the layout check", async () => {
    vi.mocked(api.loadExamples).mockResolvedValue({ "place-order.dg": FLOW });
    mount();
    const apply = await openLayoutCheck();
    const view = editor();
    view.dispatch({ changes: { from: 0, insert: "# edited while the check was open\n" } });
    fireEvent.click(apply);
    expect((await screen.findByRole("alert")).textContent).toContain("The draft changed since the layout check");
    expect(screen.getByRole("dialog", { name: "Export for…" })).toBeTruthy();
    expect(editor().state.doc.toString()).not.toContain("direction down");
  });

  it("ignores late initialization after disposal and removes global drop listeners", async () => {
    let finish!: (files: api.Files) => void;
    vi.mocked(api.loadExamples).mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const first = mount();
    const root = document.querySelector<HTMLElement>(".editor-workbench")!;
    first.unmount();
    finish({ "place-order.dg": "flow\n" });
    await Promise.resolve();
    await Promise.resolve();
    fireEvent.dragEnter(window, { dataTransfer: { types: ["Files"] } });
    expect(root.dataset.dropping).toBeUndefined();
    expect(api.renderDiagram).not.toHaveBeenCalled();
    expect(localStorage.getItem("dg:workspace")).toBeNull();
  });

  it("retries a failed workspace entry with a new editor lifecycle", async () => {
    vi.mocked(api.loadExamples).mockRejectedValueOnce(new Error("Temporary failure"));
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Retry loading workspace" }));
    await waitFor(() => expect(editor().state.doc.toString()).toContain('sequence "Order"'));
    expect(document.querySelectorAll(".cm-editor")).toHaveLength(1);
  });

  it("initializes under actual StrictMode with one shared QueryClient", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <React.StrictMode>
        <QueryClientProvider client={client}>
          <MemoryRouter initialEntries={["/editor"]}>
            <EditorPage />
          </MemoryRouter>
        </QueryClientProvider>
      </React.StrictMode>,
    );
    await waitFor(() => expect(editor().state.doc.toString()).toContain('sequence "Order"'));
    expect(document.querySelectorAll(".cm-editor")).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Retry loading workspace" })).toBeNull();
  });

  it("keeps a shaped workspace placeholder until local files arrive", async () => {
    let resolve!: (value: api.Files) => void;
    vi.mocked(api.loadExamples).mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
    mount();
    expect(screen.getByText("Loading workspace…")).toBeTruthy();
    await waitFor(() => expect(resolve).toBeTypeOf("function"));
    resolve({ "place-order.dg": 'flow "One"\n' });
    await waitFor(() => expect(screen.queryByText("Loading workspace…")).toBeNull());
    expect(document.querySelector<HTMLElement>(".workbench")!.style.visibility).toBe("");
  });
});
