// @vitest-environment jsdom
import React, { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { findPreset, resolvePreset } from "@dg/core/presets";
import type { ExportPreviewResult } from "@dg/api";
import { ExportDialog, type ExportSnapshot } from "../src/features/editor/ExportDialog.tsx";

function previewResult(options: { preset?: string; format?: "svg" | "png" | "jpeg" | "pdf"; theme?: "auto" | "light" | "dark"; source?: boolean; fonts?: boolean; background?: boolean; implemented?: boolean; runtime?: "local" | "cloud" } = {}): ExportPreviewResult {
  const preset = findPreset(options.preset ?? "raw")!;
  const format = options.format ?? "png";
  const settings = resolvePreset(preset, format, {
    theme: options.theme ?? "auto",
    background: options.background ?? preset.defaultBackground,
    source: options.source ?? false,
    fonts: options.fonts ?? false,
  });
  return {
    ok: true,
    compiled: true,
    saved: false,
    presetExportImplemented: options.implemented ?? false,
    preset: { id: preset.id, name: preset.name, destination: preset.destination },
    settings,
    formatRuntimeCapability: { runtime: options.runtime ?? "local", format, scope: "generic-format-rendering", renderable: true },
    estimateScope: "raster",
    estimateNote: "Estimate only.",
    diagnostics: [],
    dimensions: {
      diagram: { width: 240, height: 120, unit: "css-px" },
      estimated: { width: 480, height: 240, unit: "px" },
    },
    placement: { unit: "css-px", margins: settings.margins, targetWidth: settings.targetWidth },
    exportPreview: { settings, scale: 2, outputWidth: 480, outputHeight: 240, downscaled: false, requestedScale: 2, warnings: ["Estimate warning"] },
    qualityReport: { ok: true, score: 100, findings: [], summary: { errors: 0, warnings: 0, info: 0 }, target: { name: "raw", width: 240 }, readability: { smallestTextAtPageWidth: 12, aspect: 2 } },
  } as ExportPreviewResult;
}

function makeSnapshot(overrides: Partial<ExportSnapshot> = {}): ExportSnapshot {
  return {
    id: "open-one",
    files: Object.freeze({ "diagram.dg": "flow\n" }),
    entry: "diagram.dg",
    diagnostics: [],
    valid: true,
    ...overrides,
  };
}

function Harness({ snapshot = makeSnapshot(), runtime = "local" as const }: { snapshot?: ExportSnapshot; runtime?: "local" | "cloud" }) {
  const [open, setOpen] = useState(true);
  return open ? <ExportDialog snapshot={snapshot} accountId="user-a" runtime={runtime} returnFocus={null} onDismiss={() => setOpen(false)} /> : null;
}

function mount(ui: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return { ...render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>), client };
}

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () {
    if (!this.hasAttribute("open")) return;
    this.removeAttribute("open");
    setTimeout(() => this.dispatchEvent(new Event("close")), 0);
  };
});

function loadingStatuses(): string[] {
  return screen.getAllByRole("status").map((node) => node.textContent ?? "");
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("preset export dialog", () => {
  it("reserves a stable estimate skeleton, sends source off by default, and never shows a stale estimate", async () => {
    let resolveNext!: (value: { ok: boolean; status: number; json: () => Promise<ExportPreviewResult> }) => void;
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => previewResult() })
      .mockImplementationOnce(() => new Promise((resolve) => { resolveNext = resolve; }));
    vi.stubGlobal("fetch", fetchMock);
    const mounted = mount(<Harness />);
    expect(screen.getByRole("dialog", { name: "Export for…" })).toBeTruthy();
    await screen.findByText("480 × 240 px");
    expect(screen.getByText("Estimate warning")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Download" }) as HTMLButtonElement).disabled).toBe(true);
    const firstPayload = JSON.parse(fetchMock.mock.calls[0]![1].body as string);
    expect(firstPayload.source).toBe(false);
    expect(firstPayload.files).toEqual({ "diagram.dg": "flow\n" });
    expect(JSON.stringify(mounted.client.getQueryCache().getAll().map((query) => query.queryKey))).not.toContain("flow");

    fireEvent.click(screen.getByLabelText("Include editable source"));
    expect(screen.getByText(/Anyone with this file can inspect the editable diagram source and its included dependencies/)).toBeTruthy();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(loadingStatuses()).toContain("Loading export estimate");
    expect(screen.queryByText("Estimate warning")).toBeNull();
    expect(JSON.parse(fetchMock.mock.calls[1]![1].body as string).source).toBe(true);

    const querySignal = fetchMock.mock.calls[1]![1].signal as AbortSignal;
    fireEvent.click(screen.getByRole("button", { name: "Close export dialog" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(querySignal.aborted).toBe(true);
    expect(screen.queryByText(/Anyone with this file can inspect the editable diagram source and its included dependencies/)).toBeNull();
    expect(mounted.client.getQueryCache().findAll({ queryKey: ["private", "user-a", "export-preview"] })).toHaveLength(0);
    expect(resolveNext).toBeTypeOf("function");
  });

  it("drops the old destination estimate while a new destination is being previewed", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => previewResult() })
      .mockImplementationOnce(() => new Promise(() => {}));
    vi.stubGlobal("fetch", fetchMock);
    mount(<Harness />);
    await screen.findByText("Raw diagram");
    fireEvent.change(screen.getByLabelText("Destination"), { target: { value: "github-readme-dark" } });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(loadingStatuses()).toContain("Loading export estimate");
    expect(screen.queryByText("Raw diagram")).toBeNull();
    expect(JSON.parse(fetchMock.mock.calls[1]![1].body as string)).toMatchObject({ preset: "github-readme-dark", format: "png", source: false });
  });

  it("changes the preview input and font flags when the format changes", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => previewResult() })
      .mockImplementationOnce(() => new Promise(() => {}));
    vi.stubGlobal("fetch", fetchMock);
    mount(<Harness />);
    await screen.findByText("480 × 240 px");
    fireEvent.change(screen.getByLabelText("File format"), { target: { value: "svg" } });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(loadingStatuses()).toContain("Loading export estimate");
    expect(screen.queryByText("Estimate warning")).toBeNull();
    expect(JSON.parse(fetchMock.mock.calls[1]![1].body as string)).toMatchObject({ format: "svg", source: false, fonts: true });
    expect(screen.getByLabelText("Embed fonts")).toBeTruthy();
  });

  it("aborts the preview and removes private data when the dialog owner unmounts", async () => {
    const fetchMock = vi.fn((_url: string, options: RequestInit) => new Promise<Response>((_resolve, reject) => {
      options.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
    }));
    vi.stubGlobal("fetch", fetchMock);
    const mounted = mount(<Harness />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    const signal = fetchMock.mock.calls[0]![1].signal as AbortSignal;
    mounted.unmount();
    expect(signal.aborted).toBe(true);
    expect(mounted.client.getQueryCache().findAll({ queryKey: ["private", "user-a", "export-preview"] })).toHaveLength(0);
  });

  it("filters cloud PDF and allows raster output only when the preset contract is ready", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => previewResult({ implemented: true, runtime: "cloud" }) })
      .mockResolvedValue({ ok: true, status: 200, json: async () => previewResult({ preset: "a4-portrait", format: "svg", theme: "light", fonts: true, implemented: true, runtime: "cloud" }) });
    vi.stubGlobal("fetch", fetchMock);
    mount(<Harness runtime="cloud" />);
    await screen.findByText("480 × 240 px");
    expect(screen.getByText(/PDF exports are not available in the cloud runtime/)).toBeTruthy();
    expect(screen.queryByRole("option", { name: "PDF" })).toBeNull();
    expect(screen.getByRole("button", { name: "Download" }).hasAttribute("disabled")).toBe(false);
    fireEvent.change(screen.getByLabelText("Destination"), { target: { value: "a4-portrait" } });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(screen.getByText(/Raster export is disabled for this destination/)).toBeTruthy();
    expect(screen.queryByRole("option", { name: "PNG" })).toBeNull();
    expect((screen.getByLabelText("File format") as HTMLSelectElement).value).toBe("svg");
  });

  it("locks settings during a real file request and ignores a late response after close", async () => {
    let resolveFile!: (response: Response) => void;
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => previewResult({ implemented: true }) })
      .mockImplementationOnce(() => new Promise<Response>((resolve) => { resolveFile = resolve; }));
    vi.stubGlobal("fetch", fetchMock);
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    mount(<Harness />);
    const downloadButton = await screen.findByRole("button", { name: "Download" });
    await waitFor(() => expect((downloadButton as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(downloadButton);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    const fileSignal = fetchMock.mock.calls[1]![1].signal as AbortSignal;
    expect((screen.getByLabelText("Destination") as HTMLSelectElement).disabled).toBe(true);
    expect((screen.getByLabelText("Theme") as HTMLSelectElement).matches(":disabled")).toBe(true);
    expect((screen.getByLabelText("Include editable source") as HTMLInputElement).matches(":disabled")).toBe(true);
    expect((screen.getByRole("button", { name: "Preparing…" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Close export dialog" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(fileSignal.aborted).toBe(true);
    resolveFile(new Response(new Blob(["late file"], { type: "image/png" }), {
      headers: { "content-type": "image/png", "content-disposition": 'attachment; filename="diagram.png"' },
    }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(click).not.toHaveBeenCalled();
  });

  it("shows local compiler errors and disables preview and download", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const snapshot = makeSnapshot({
      valid: false,
      diagnostics: [{ code: "E113", severity: "error", message: "Cannot load import", line: 2, column: 5 }],
    });
    mount(<Harness snapshot={snapshot} />);
    expect(screen.getByText(/Fix the source diagnostics/)).toBeTruthy();
    expect(document.querySelector(".export-diagnostics li")?.textContent).toContain("E113");
    expect(document.querySelector(".export-diagnostics li")?.textContent).toContain("Cannot load import");
    expect(fetchMock).not.toHaveBeenCalled();
    expect((screen.getByRole("button", { name: "Download" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("calls onDismiss once and restores focus on every dismissal path while the owner stays mounted", async () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => {})));
    const opener = document.createElement("button");
    document.body.append(opener);
    const paths: Array<[string, () => void]> = [
      ["close button", () => fireEvent.click(screen.getByRole("button", { name: "Close export dialog" }))],
      ["cancel button", () => fireEvent.click(screen.getByRole("button", { name: "Cancel" }))],
      ["escape", () => fireEvent(screen.getByRole("dialog", { hidden: true }), new Event("cancel", { cancelable: true }))],
      ["backdrop", () => fireEvent.click(screen.getByRole("dialog", { hidden: true }))],
    ];
    for (const [, dismiss] of paths) {
      const onDismiss = vi.fn();
      const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
      const { unmount } = render(<QueryClientProvider client={client}>
        <ExportDialog snapshot={makeSnapshot()} accountId="user-a" runtime="local" returnFocus={opener} onDismiss={onDismiss} />
      </QueryClientProvider>);
      dismiss();
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(onDismiss).toHaveBeenCalledTimes(1);
      expect(document.activeElement).toBe(opener);
      unmount();
    }
    opener.remove();
  });

  it("still calls onDismiss once when a browser closes the dialog without firing a close event", async () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => {})));
    HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
    const onDismiss = vi.fn();
    mount(<ExportDialog snapshot={makeSnapshot()} accountId="user-a" runtime="local" returnFocus={null} onDismiss={onDismiss} />);
    fireEvent.click(screen.getByRole("button", { name: "Close export dialog" }));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
