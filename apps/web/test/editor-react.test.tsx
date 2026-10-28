// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { EditorView } from "@codemirror/view";
import { undo, redo } from "@codemirror/commands";
import { findPreset, resolvePreset } from "@dg/core/presets";
import { EditorPage } from "../src/features/editor/EditorPage.tsx";
import * as api from "../src/shared/api.ts";
import * as cloud from "../src/shared/cloud.ts";
import * as ui from "../src/shared/ui.ts";

const auth = vi.hoisted(() => ({ id: "", session: { status: "local" as string, user: undefined as { id: string } | undefined, v1: undefined as boolean | undefined }, disposals: vi.fn(), schedule: vi.fn(), flush: vi.fn(async () => {}), disconnect: vi.fn() }));
vi.mock("../src/components/AuthGate.tsx", () => ({ AuthGate: ({ children }: { children: (user: { id: string }) => React.ReactNode }) => children({ id: auth.id }) }));
vi.mock("../src/app/session.ts", () => ({ useSessionState: () => auth.session }));
vi.mock("../src/shared/api.ts", async (original) => ({ ...await original<typeof api>(), loadExamples: vi.fn(), renderDiagram: vi.fn() }));
vi.mock("../src/shared/cloud.ts", async (original) => ({
  ...await original<typeof cloud>(), listTeams: vi.fn(), listRemote: vi.fn(),
  CloudSync: class {
    schedule = auth.schedule;
    flush = auth.flush;
    dispose = auth.disposals;
    isSaved = () => false;
    idOf = () => undefined;
    isShared = () => false;
  },
}));
vi.mock("../src/shared/ui.ts", async (original) => ({ ...await original<typeof import("../src/shared/ui.ts")>(), loadPolyfills: vi.fn(), toast: vi.fn() }));

function mount(client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  const result = render(<QueryClientProvider client={client}><MemoryRouter initialEntries={["/editor"]}><EditorPage /></MemoryRouter></QueryClientProvider>);
  return { ...result, client };
}
function editor(): EditorView {
  const element = document.querySelector<HTMLElement>(".cm-editor")!;
  return EditorView.findFromDOM(element)!;
}

const FLOW = 'flow "Flow"\nstep a "A"\nstep b "B"\na -> b "go"\n';

function rawExportPreview() {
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
  };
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
    ok: true,
    compiled: true,
    applied: false,
    saved: false,
    outcome: "proposal",
    preset: { id: "raw", name: "Raw diagram", destination: "file" },
    currentSource: { qualityOk: false, severeErrors: 1, collisionOrClippingErrors: 0, warnings: 2 },
    proposal: { available: true, direction: "down", after: { qualityOk: true, severeErrors: 0, collisionOrClippingErrors: 0, warnings: 3 } },
    optimization: {
      presetId: "raw",
      chosenDirection: "down",
      changed: true,
      before: placement(6.6, 1),
      after: placement(8.2, 0),
      recommendations: ["font-size: choose a larger placement or simplify the source"],
    },
    diagnostics: [],
  };
}

function layoutFetch() {
  return vi.fn(async (url: string) => url.endsWith("/api/optimize")
    ? { ok: true, status: 200, json: async () => layoutProposal() }
    : { ok: true, status: 200, json: async () => rawExportPreview() });
}

async function openLayoutCheck() {
  await waitFor(() => expect(editor().state.doc.toString()).toBe(FLOW));
  fireEvent.click(document.querySelector<HTMLButtonElement>('[data-export="preset"]')!);
  await screen.findByText("480 × 240 px");
  fireEvent.click(await screen.findByRole("button", { name: "Check layout" }));
  return await screen.findByRole("button", { name: "Apply direction down" });
}
beforeEach(() => {
  vi.clearAllMocks(); localStorage.clear(); sessionStorage.clear(); auth.id = ""; auth.session = { status: "local", user: undefined, v1: undefined };
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect = auth.disconnect; });
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => setTimeout(() => callback(0), 0));
  vi.stubGlobal("cancelAnimationFrame", clearTimeout);
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
  URL.createObjectURL = vi.fn(() => "blob:preview"); URL.revokeObjectURL = vi.fn();
  HTMLDialogElement.prototype.close = vi.fn();
  HTMLElement.prototype.hidePopover = vi.fn();
  vi.mocked(api.loadExamples).mockResolvedValue({ "place-order.dg": 'sequence "Order"\nAlice -> Bob "Hi"\n', "second.dg": 'flow "Second"\n' });
  vi.mocked(api.renderDiagram).mockResolvedValue({ ok: true, svg: "<svg />", width: 100, height: 100, kind: "sequence", diagnostics: [] });
  vi.mocked(cloud.listTeams).mockResolvedValue([]);
  vi.mocked(cloud.listRemote).mockResolvedValue({ sources: { "one.dg": 'flow "One"\n' }, diagrams: [], role: "owner" });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("React workbench lifecycle", () => {
  it("mounts once per entry, disposes CodeMirror and observer, and reopens the local draft", async () => {
    const first = mount();
    await waitFor(() => expect(editor().state.doc.toString()).toContain('sequence "Order"'));
    expect(document.querySelectorAll(".cm-editor")).toHaveLength(1);
    expect(document.querySelector(".site-header")).toBeNull();
    const view = editor();
    view.dispatch({ changes: { from: view.state.doc.length, insert: "# my draft\n" } });
    const destroy = vi.spyOn(view, "destroy");
    first.unmount();
    expect(destroy).toHaveBeenCalledOnce(); expect(auth.disconnect).toHaveBeenCalled();
    expect(URL.revokeObjectURL).toHaveBeenCalled();
    mount();
    await waitFor(() => expect(editor().state.doc.toString()).toContain("# my draft"));
    expect(document.querySelectorAll(".cm-editor")).toHaveLength(1);
  });
  it("keeps each file's undo and redo state when switching tabs", async () => {
    mount(); await screen.findByRole("button", { name: "place-order.dg" });
    const view = editor();
    view.dispatch({ changes: { from: view.state.doc.length, insert: "# saved history\n" } });
    fireEvent.change(screen.getByLabelText("File"), { target: { value: "second.dg" } });
    fireEvent.change(screen.getByLabelText("File"), { target: { value: "place-order.dg" } });
    expect(editor().state.doc.toString()).toContain("saved history");
    expect(undo(editor())).toBe(true); expect(editor().state.doc.toString()).not.toContain("saved history");
    expect(redo(editor())).toBe(true); expect(editor().state.doc.toString()).toContain("saved history");
  });
  it("opens the lazy preset dialog from the existing export menu", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("preview unavailable")));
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
    vi.stubGlobal("fetch", layoutFetch());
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
    vi.stubGlobal("fetch", layoutFetch());
    mount();
    const apply = await openLayoutCheck();
    const view = editor();
    view.dispatch({ changes: { from: 0, insert: "# edited while the check was open\n" } });
    fireEvent.click(apply);
    expect((await screen.findByRole("alert")).textContent).toContain("The draft changed since the layout check");
    expect(screen.getByRole("dialog", { name: "Export for…" })).toBeTruthy();
    expect(editor().state.doc.toString()).not.toContain("direction down");
  });

  it("lets read-only viewers check a layout but offers no apply action", async () => {
    auth.id = "viewer";
    vi.mocked(api.loadExamples).mockResolvedValue({ "flow.dg": FLOW });
    vi.mocked(cloud.listRemote).mockResolvedValue({ sources: { "flow.dg": FLOW }, diagrams: [], role: "viewer" });
    vi.stubGlobal("fetch", layoutFetch());
    mount();
    await screen.findByRole("button", { name: "flow.dg" });
    fireEvent.click(document.querySelector<HTMLButtonElement>('[data-export="preset"]')!);
    await screen.findByText("480 × 240 px");
    fireEvent.click(screen.getByRole("button", { name: "Check layout" }));
    expect(await screen.findByText(/cannot apply a source change/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Apply direction/ })).toBeNull();
  });

  it("gates the scoped export menu item to local Node or a signed-in V1 account", async () => {
    auth.id = "alice";
    auth.session = { status: "signed-in", user: { id: "alice" }, v1: false };
    const disabled = mount();
    await screen.findByRole("button", { name: "one.dg" });
    expect(document.querySelector<HTMLButtonElement>('[data-export="preset"]')?.hidden).toBe(true);
    disabled.unmount();

    auth.session = { status: "signed-in", user: { id: "alice" }, v1: true };
    mount();
    await screen.findByRole("button", { name: "one.dg" });
    expect(document.querySelector<HTMLButtonElement>('[data-export="preset"]')?.hidden).toBe(false);
  });
  it("ignores late initialization after disposal and removes global drop listeners", async () => {
    let finish!: (files: api.Files) => void;
    vi.mocked(api.loadExamples).mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const first = mount(); const root = document.querySelector<HTMLElement>(".editor-workbench")!;
    first.unmount(); finish({ "place-order.dg": "flow\n" });
    await Promise.resolve(); await Promise.resolve();
    fireEvent.dragEnter(window, { dataTransfer: { types: ["Files"] } });
    expect(root.dataset.dropping).toBeUndefined();
    expect(api.renderDiagram).not.toHaveBeenCalled();
    expect(localStorage.getItem("dg:workspace")).toBeNull();
  });
  it("keeps unsaved journals per account and never restores another user's draft", async () => {
    auth.id = "alice"; const first = mount();
    await waitFor(() => expect(editor().state.doc.toString()).toContain('flow "One"'));
    editor().dispatch({ changes: { from: 0, insert: "# Alice private\n" } });
    first.unmount(); expect(auth.disposals).toHaveBeenCalledOnce();
    expect(localStorage.getItem("dg:cloud-draft:alice:")).toContain("Alice private");
    auth.id = "bob"; const second = mount();
    await waitFor(() => expect(editor().state.doc.toString()).toContain('flow "One"'));
    expect(editor().state.doc.toString()).not.toContain("Alice private");
    second.unmount(); auth.id = "alice"; mount();
    await waitFor(() => expect(editor().state.doc.toString()).toContain("Alice private"));
  });
  it("fails closed on cloud load failure without opening browser-only examples", async () => {
    auth.id = "alice"; vi.mocked(cloud.listRemote).mockRejectedValue(new Error("Cloud unavailable"));
    mount(); await screen.findByText("Cloud unavailable");
    expect(api.loadExamples).not.toHaveBeenCalled();
    expect(editor().state.readOnly).toBe(true);
    expect(auth.schedule).not.toHaveBeenCalled();
  });
  it("keeps a conflicting unsaved draft without writing over newer cloud changes", async () => {
    auth.id = "alice";
    localStorage.setItem("dg:cloud-draft:alice:", JSON.stringify({ files: { "one.dg": "flow \"My unsaved edit\"\n" }, active: "one.dg", base: { "one.dg": "flow \"Old\"\n" } }));
    mount();
    await waitFor(() => expect(editor().state.doc.toString()).toContain("My unsaved edit"));
    expect(auth.schedule).not.toHaveBeenCalled();
    expect(await screen.findByText(/Changed elsewhere; your draft is preserved/)).toBeTruthy();
    expect(localStorage.getItem("dg:cloud-draft:alice:")).toContain("My unsaved edit");
  });
  it("retries a failed workspace entry with a new editor lifecycle", async () => {
    auth.id = "alice"; vi.mocked(cloud.listRemote).mockRejectedValueOnce(new Error("Temporary failure"));
    mount(); fireEvent.click(await screen.findByRole("button", { name: "Retry loading workspace" }));
    await waitFor(() => expect(editor().state.doc.toString()).toContain('flow "One"'));
    expect(document.querySelectorAll(".cm-editor")).toHaveLength(1);
  });
  it("keeps viewer workspaces read only and skips pending example handoffs", async () => {
    auth.id = "viewer"; vi.mocked(cloud.listRemote).mockResolvedValue({ sources: { "one.dg": "flow\n" }, diagrams: [], role: "viewer" });
    sessionStorage.setItem("dg:open-in-editor", JSON.stringify({ name: "injected.dg", source: "flow\n" }));
    mount(); await waitFor(() => expect(editor().state.doc.toString()).toBe("flow\n"));
    expect(editor().state.readOnly).toBe(true);
    expect(auth.schedule).not.toHaveBeenCalled();
    expect(localStorage.getItem("dg:cloud-draft:viewer:")).toBeNull();
  });

  it("initializes under actual StrictMode with one shared QueryClient after an aborted first entry", async () => {
    auth.id = "alice";
    vi.mocked(cloud.listTeams).mockImplementationOnce((signal) => new Promise((_resolve, reject) => {
      signal?.addEventListener("abort", () => queueMicrotask(() => reject(new DOMException("Aborted", "AbortError"))), { once: true });
    }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<React.StrictMode><QueryClientProvider client={client}><MemoryRouter initialEntries={["/editor"]}><EditorPage /></MemoryRouter></QueryClientProvider></React.StrictMode>);
    await waitFor(() => expect(editor().state.doc.toString()).toContain('flow "One"'));
    expect(cloud.listTeams).toHaveBeenCalledTimes(2);
    expect(document.querySelectorAll(".cm-editor")).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Retry loading workspace" })).toBeNull();
  });
  it("starts a fresh source request when remounting immediately with the same QueryClient", async () => {
    auth.id = "alice";
    let firstSignal: AbortSignal | undefined;
    vi.mocked(cloud.listRemote).mockImplementationOnce((_space, signal) => {
      firstSignal = signal;
      return new Promise((_resolve, reject) => {
        signal?.addEventListener("abort", () => queueMicrotask(() => reject(new DOMException("Aborted", "AbortError"))), { once: true });
      });
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const first = mount(client);
    await waitFor(() => expect(cloud.listRemote).toHaveBeenCalledOnce());
    first.unmount(); mount(client);
    expect(firstSignal?.aborted).toBe(true);
    await waitFor(() => expect(editor().state.doc.toString()).toContain('flow "One"'));
    expect(cloud.listRemote).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("button", { name: "Retry loading workspace" })).toBeNull();
  });

  it("notifies when sharing the active diagram fails", async () => {
    auth.id = "alice";
    mount();
    await screen.findByRole("button", { name: "one.dg" });
    fireEvent.click(document.querySelector<HTMLButtonElement>('[data-export="share"]')!);
    expect(auth.flush).toHaveBeenCalled();
    await waitFor(() => expect(ui.toast).toHaveBeenCalledWith("Save your latest changes before sharing. Your unsaved text is kept on this device.", "error"));
  });

  it("lets a rejected save flush escape sharing to the export error handler", async () => {
    auth.id = "alice";
    auth.flush.mockRejectedValueOnce(new api.ApiError("Sharing refused", 503));
    mount();
    await screen.findByRole("button", { name: "one.dg" });
    fireEvent.click(document.querySelector<HTMLButtonElement>('[data-export="share"]')!);
    await waitFor(() => expect(ui.toast).toHaveBeenCalledWith("Sharing refused", "error"));
  });
});
it('keeps a shaped workspace placeholder until cloud files arrive',async()=>{
 auth.id='loading-user';
 let resolve!: (value:Awaited<ReturnType<typeof cloud.listRemote>>)=>void;
 vi.mocked(cloud.listRemote).mockImplementationOnce(()=>new Promise(done=>{resolve=done;}));
 mount();
 expect(screen.getByText('Loading workspace…')).toBeTruthy();
 await waitFor(()=>expect(resolve).toBeTypeOf('function'));
 resolve({sources:{'one.dg':'flow "One"\n'},diagrams:[],role:'owner'});
 await waitFor(()=>expect(screen.queryByText('Loading workspace…')).toBeNull());
 expect(document.querySelector<HTMLElement>('.workbench')!.style.visibility).toBe('');
});
