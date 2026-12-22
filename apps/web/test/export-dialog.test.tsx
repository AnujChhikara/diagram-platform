// @vitest-environment jsdom
import React, { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { findPreset, resolvePreset } from "@dg/core/presets";
import type { ExportPreviewResult } from "@dg/api";
import { ExportDialog, type ExportApplyHandler, type ExportApplyRequest, type ExportSnapshot } from "../src/features/editor/ExportDialog.tsx";
import * as exportClient from "../src/features/editor/export-client.ts";
import * as optimizeApi from "../src/shared/optimize-api.ts";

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

function previewResult(options: {
  preset?: string;
  format?: "svg" | "png" | "jpeg" | "pdf";
  theme?: "auto" | "light" | "dark";
  source?: boolean;
  fonts?: boolean;
  background?: boolean;
  implemented?: boolean;
  contentWidth?: number | null;
  contentHeight?: number | null;
} = {}): ExportPreviewResult {
  const preset = findPreset(options.preset ?? "raw")!;
  const format = options.format ?? "png";
  const settings = resolvePreset(preset, format, {
    theme: options.theme ?? "auto",
    background: options.background ?? preset.defaultBackground,
    source: options.source ?? false,
    fonts: options.fonts ?? false,
  });
  const contentWidth = options.contentWidth === undefined
    ? (settings.targetWidth ?? 240) - settings.margins.left - settings.margins.right
    : options.contentWidth;
  const contentHeight = options.contentHeight === undefined
    ? (settings.targetHeight ?? 120) - settings.margins.top - settings.margins.bottom
    : options.contentHeight;
  return {
    ok: true,
    compiled: true,
    saved: false,
    presetExportImplemented: options.implemented ?? false,
    preset: { id: preset.id, name: preset.name, destination: preset.destination },
    settings,
    formatRuntimeCapability: { runtime: "local", format, scope: "generic-format-rendering", renderable: true },
    estimateScope: format === "svg" || format === "pdf" ? "vector" : "raster",
    estimateNote: "Estimate only.",
    diagnostics: [],
    dimensions: {
      diagram: { width: 240, height: 120, unit: "css-px" },
      estimated: { width: 480, height: 240, unit: format === "svg" || format === "pdf" ? "css-px" : "px" },
    },
    placement: {
      unit: "css-px",
      margins: settings.margins,
      ...(settings.targetWidth === undefined ? {} : { targetWidth: settings.targetWidth }),
      ...(settings.targetHeight === undefined ? {} : { targetHeight: settings.targetHeight }),
      ...(contentWidth === null ? {} : { contentWidth }),
      ...(contentHeight === null ? {} : { contentHeight }),
    },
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

function Harness({
  snapshot = makeSnapshot(),
  layoutOptimizer = false,
  applyDirection,
}: {
  snapshot?: ExportSnapshot;
  layoutOptimizer?: boolean;
  applyDirection?: ExportApplyHandler;
}) {
  const [open, setOpen] = useState(true);
  return open ? (
    <ExportDialog
      snapshot={snapshot}
      runtime="local"
      layoutOptimizer={layoutOptimizer}
      applyDirection={applyDirection}
      returnFocus={null}
      onDismiss={() => setOpen(false)}
    />
  ) : null;
}

function mount(ui: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return { ...render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>), client };
}

function loadingStatuses(): string[] {
  return screen.getAllByRole("status").map((node) => node.textContent ?? "");
}

function placement(options: {
  smallestTextPoints?: number;
  errors?: number;
  warnings?: number;
  width?: number;
  height?: number | undefined;
  content?: { width: number; height?: number };
} = {}) {
  const content = options.content ?? { width: options.width ?? 240, ...(options.height === undefined ? {} : { height: options.height }) };
  return {
    content,
    ...(options.smallestTextPoints === undefined ? {} : { smallestTextPoints: options.smallestTextPoints }),
    severeErrors: options.errors ?? 0,
    collisionOrClippingErrors: 0,
    warnings: options.warnings ?? 0,
    info: 0,
  };
}

function optimizeResult(options: {
  changed?: boolean;
  direction?: "right" | "down" | null;
  preset?: string;
  before?: ReturnType<typeof placement>;
  after?: ReturnType<typeof placement>;
  recommendations?: string[];
} = {}) {
  const preset = findPreset(options.preset ?? "raw")!;
  const changed = options.changed ?? true;
  const direction = options.direction ?? (changed ? "down" as const : null);
  const before = options.before ?? placement({ smallestTextPoints: 6.6, errors: 1, warnings: 2 });
  const after = options.after ?? placement({ smallestTextPoints: 8.2, errors: 0, warnings: 3 });
  const summary = (item: ReturnType<typeof placement>) => ({
    qualityOk: item.severeErrors === 0,
    severeErrors: item.severeErrors,
    collisionOrClippingErrors: 0,
    warnings: item.warnings,
  });
  return {
    ok: true as const,
    compiled: true as const,
    applied: false as const,
    saved: false as const,
    outcome: changed ? "proposal" as const : "no-proposal" as const,
    preset: { id: preset.id, name: preset.name, destination: preset.destination },
    currentSource: summary(before),
    proposal: { available: changed, direction, after: summary(after) },
    optimization: {
      presetId: preset.id,
      chosenDirection: direction,
      changed,
      before,
      after,
      recommendations: options.recommendations ?? ["font-size: choose a larger placement or simplify the source"],
    },
    diagnostics: [],
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  URL.createObjectURL = vi.fn(() => "blob:export");
  URL.revokeObjectURL = vi.fn();
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () {
    if (!this.hasAttribute("open")) return;
    this.removeAttribute("open");
    setTimeout(() => this.dispatchEvent(new Event("close")), 0);
  };
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("preset export dialog (local runtime)", () => {
  it("reserves a stable estimate skeleton, sends source off by default, and never shows a stale estimate", async () => {
    let resolveNext!: (value: ExportPreviewResult) => void;
    vi.mocked(exportClient.requestExportPreview)
      .mockResolvedValueOnce(previewResult())
      .mockImplementationOnce(() => new Promise((resolve) => { resolveNext = resolve; }));

    const mounted = mount(<Harness />);
    expect(screen.getByRole("dialog", { name: "Export for…" })).toBeTruthy();
    await screen.findByText("480 × 240 px");
    expect(screen.getByText("Estimate warning")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Download" }) as HTMLButtonElement).disabled).toBe(true);
    const firstPayload = vi.mocked(exportClient.requestExportPreview).mock.calls[0]![0];
    expect(firstPayload.source).toBe(false);
    expect(firstPayload.files).toEqual({ "diagram.dg": "flow\n" });
    expect(JSON.stringify(mounted.client.getQueryCache().getAll().map((query) => query.queryKey))).not.toContain("flow");

    fireEvent.click(screen.getByLabelText("Include editable source"));
    expect(screen.getByText(/Anyone with this file can inspect the editable diagram source and its included dependencies/)).toBeTruthy();
    await waitFor(() => expect(exportClient.requestExportPreview).toHaveBeenCalledTimes(2));
    expect(loadingStatuses()).toContain("Loading export estimate");
    expect(screen.queryByText("Estimate warning")).toBeNull();
    expect(vi.mocked(exportClient.requestExportPreview).mock.calls[1]![0].source).toBe(true);

    const querySignal = vi.mocked(exportClient.requestExportPreview).mock.calls[1]![1]!;
    fireEvent.click(screen.getByRole("button", { name: "Close export dialog" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(querySignal.aborted).toBe(true);
    expect(screen.queryByText(/Anyone with this file can inspect the editable diagram source and its included dependencies/)).toBeNull();
    expect(mounted.client.getQueryCache().getAll()).toHaveLength(0);
    expect(resolveNext).toBeTypeOf("function");
  });

  it("drops the old destination estimate while a new destination is being previewed", async () => {
    vi.mocked(exportClient.requestExportPreview)
      .mockResolvedValueOnce(previewResult())
      .mockImplementationOnce(() => new Promise(() => {}));

    mount(<Harness />);
    await screen.findByText("Raw diagram");
    fireEvent.change(screen.getByLabelText("Destination"), { target: { value: "github-readme-dark" } });
    await waitFor(() => expect(exportClient.requestExportPreview).toHaveBeenCalledTimes(2));
    expect(loadingStatuses()).toContain("Loading export estimate");
    expect(screen.queryByText("Raw diagram")).toBeNull();
    expect(vi.mocked(exportClient.requestExportPreview).mock.calls[1]![0]).toMatchObject({
      preset: "github-readme-dark",
      format: "png",
      source: false,
    });
  });

  it("changes the preview input and font flags when the format changes", async () => {
    vi.mocked(exportClient.requestExportPreview)
      .mockResolvedValueOnce(previewResult())
      .mockImplementationOnce(() => new Promise(() => {}));

    mount(<Harness />);
    await screen.findByText("480 × 240 px");
    fireEvent.change(screen.getByLabelText("File format"), { target: { value: "svg" } });
    await waitFor(() => expect(exportClient.requestExportPreview).toHaveBeenCalledTimes(2));
    expect(loadingStatuses()).toContain("Loading export estimate");
    expect(screen.queryByText("Estimate warning")).toBeNull();
    expect(vi.mocked(exportClient.requestExportPreview).mock.calls[1]![0]).toMatchObject({
      format: "svg",
      source: false,
      fonts: true,
    });
    expect(screen.getByLabelText("Embed fonts")).toBeTruthy();
  });

  it("aborts the preview and removes cached queries when the dialog owner unmounts", async () => {
    vi.mocked(exportClient.requestExportPreview).mockImplementation((_payload, signal) => new Promise((_resolve, reject) => {
      signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
    }));

    const mounted = mount(<Harness />);
    await waitFor(() => expect(exportClient.requestExportPreview).toHaveBeenCalledOnce());
    const signal = vi.mocked(exportClient.requestExportPreview).mock.calls[0]![1]!;
    mounted.unmount();
    expect(signal.aborted).toBe(true);
    expect(mounted.client.getQueryCache().getAll()).toHaveLength(0);
  });

  it("keeps all preset formats including PDF and raster output available in the local runtime", async () => {
    vi.mocked(exportClient.requestExportPreview)
      .mockResolvedValueOnce(previewResult({ implemented: true }))
      .mockResolvedValueOnce(previewResult({ preset: "a4-portrait", format: "png", theme: "light", implemented: true }));

    mount(<Harness />);
    await screen.findByText("480 × 240 px");
    expect(screen.queryByText(/not available in the cloud runtime/i)).toBeNull();
    expect(screen.getByRole("option", { name: "SVG" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "PNG" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "JPEG" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "PDF" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Download" }).hasAttribute("disabled")).toBe(false);

    fireEvent.change(screen.getByLabelText("Destination"), { target: { value: "a4-portrait" } });
    await waitFor(() => expect(exportClient.requestExportPreview).toHaveBeenCalledTimes(2));
    expect(screen.queryByText(/Raster export is disabled/i)).toBeNull();
    expect(screen.getByRole("option", { name: "PDF" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "SVG" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "PNG" })).toBeTruthy();
    expect((screen.getByLabelText("File format") as HTMLSelectElement).value).toBe("png");
  });

  it("locks settings during a file download and ignores a late response after close", async () => {
    let resolveFile!: (value: exportClient.ExportFileResponse) => void;
    vi.mocked(exportClient.requestExportPreview).mockResolvedValueOnce(previewResult({ implemented: true }));
    vi.mocked(exportClient.requestExportFile).mockImplementationOnce(() => new Promise((resolve) => { resolveFile = resolve; }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    mount(<Harness />);
    const downloadButton = await screen.findByRole("button", { name: "Download" });
    await waitFor(() => expect((downloadButton as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(downloadButton);
    await waitFor(() => expect(exportClient.requestExportFile).toHaveBeenCalledOnce());
    const fileSignal = vi.mocked(exportClient.requestExportFile).mock.calls[0]![2]!;
    expect((screen.getByLabelText("Destination") as HTMLSelectElement).disabled).toBe(true);
    expect((screen.getByLabelText("Theme") as HTMLSelectElement).matches(":disabled")).toBe(true);
    expect((screen.getByLabelText("Include editable source") as HTMLInputElement).matches(":disabled")).toBe(true);
    expect((screen.getByRole("button", { name: "Preparing…" }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Close export dialog" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(fileSignal.aborted).toBe(true);
    resolveFile({
      blob: new Blob(["late file"], { type: "image/png" }),
      contentType: "image/png",
      filename: "diagram.png",
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(click).not.toHaveBeenCalled();
  });

  it("shows local compiler errors and disables preview and download", () => {
    const snapshot = makeSnapshot({
      valid: false,
      diagnostics: [{ code: "E113", severity: "error", message: "Cannot load import", line: 2, column: 5 }],
    });
    mount(<Harness snapshot={snapshot} />);
    expect(screen.getByText(/Fix the source diagnostics/)).toBeTruthy();
    expect(document.querySelector(".export-diagnostics li")?.textContent).toContain("E113");
    expect(document.querySelector(".export-diagnostics li")?.textContent).toContain("Cannot load import");
    expect(exportClient.requestExportPreview).not.toHaveBeenCalled();
    expect((screen.getByRole("button", { name: "Download" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("calls onDismiss once and restores focus on every dismissal path while the owner stays mounted", async () => {
    vi.mocked(exportClient.requestExportPreview).mockImplementation(() => new Promise(() => {}));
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
      const { unmount } = render(
        <QueryClientProvider client={client}>
          <ExportDialog snapshot={makeSnapshot()} runtime="local" layoutOptimizer={false} returnFocus={opener} onDismiss={onDismiss} />
        </QueryClientProvider>,
      );
      dismiss();
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(onDismiss).toHaveBeenCalledTimes(1);
      expect(document.activeElement).toBe(opener);
      unmount();
    }
    opener.remove();
  });

  it("still calls onDismiss once when a browser closes the dialog without firing a close event", async () => {
    vi.mocked(exportClient.requestExportPreview).mockImplementation(() => new Promise(() => {}));
    HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
    const onDismiss = vi.fn();
    mount(
      <ExportDialog snapshot={makeSnapshot()} runtime="local" layoutOptimizer={false} returnFocus={null} onDismiss={onDismiss} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Close export dialog" }));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});

describe("layout check", () => {
  it("does not run on open, then shows current versus proposed metrics and recommendations", async () => {
    vi.mocked(exportClient.requestExportPreview).mockResolvedValue(previewResult());
    vi.mocked(optimizeApi.optimizeDraft).mockResolvedValue(optimizeResult());

    mount(<Harness layoutOptimizer />);
    await screen.findByText("480 × 240 px");
    expect(optimizeApi.optimizeDraft).not.toHaveBeenCalled();
    expect(screen.queryByText("Current")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Check layout" }));
    await screen.findByText("Current");
    expect(optimizeApi.optimizeDraft).toHaveBeenCalledWith({ "diagram.dg": "flow\n" }, "diagram.dg", "raw", expect.any(AbortSignal));
    const current = document.querySelector('[data-layout="current"]')!;
    const proposed = document.querySelector('[data-layout="proposed"]')!;
    expect(current.querySelector('[data-metric="smallest"]')?.textContent).toBe("6.6 pt");
    expect(current.querySelector('[data-metric="errors"]')?.textContent).toBe("1");
    expect(proposed.querySelector('[data-metric="smallest"]')?.textContent).toBe("8.2 pt");
    expect(proposed.querySelector('[data-metric="errors"]')?.textContent).toBe("0");
    expect(screen.getByText("Remaining recommendations")).toBeTruthy();
    expect(screen.getByText(/font-size:/)).toBeTruthy();
    expect(screen.getByText(/Nothing is saved or exported/)).toBeTruthy();
  });

  it("applies only after an explicit click and closes the dialog", async () => {
    vi.mocked(exportClient.requestExportPreview).mockResolvedValue(previewResult());
    vi.mocked(optimizeApi.optimizeDraft).mockResolvedValue(optimizeResult());
    const apply = vi.fn<ExportApplyHandler>(async () => ({ ok: true }));

    mount(<Harness layoutOptimizer applyDirection={apply} />);
    await screen.findByText("480 × 240 px");
    fireEvent.click(screen.getByRole("button", { name: "Check layout" }));
    const button = await screen.findByRole("button", { name: "Apply direction down" });
    expect(apply).not.toHaveBeenCalled();
    fireEvent.click(button);
    await waitFor(() => expect(apply).toHaveBeenCalledOnce());
    const request = apply.mock.calls[0]![0] as ExportApplyRequest;
    expect(request).toMatchObject({ direction: "down", presetId: "raw", entry: "diagram.dg", source: "flow\n" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("keeps Apply off when the real preview content box differs from the checked default placement", async () => {
    vi.mocked(exportClient.requestExportPreview).mockResolvedValue(previewResult({ contentWidth: 200 }));
    vi.mocked(optimizeApi.optimizeDraft).mockResolvedValue(optimizeResult());
    const apply = vi.fn<ExportApplyHandler>(async () => ({ ok: true }));

    mount(<Harness layoutOptimizer applyDirection={apply} />);
    await screen.findByText("480 × 240 px");
    fireEvent.click(screen.getByRole("button", { name: "Check layout" }));
    await screen.findByText(/different content box/);
    expect(screen.queryByRole("button", { name: /Apply direction/ })).toBeNull();
    expect(screen.getByText(/default Raw diagram placement/)).toBeTruthy();
    expect(apply).not.toHaveBeenCalled();
  });

  it("never authorizes Apply from an old preview while the exact preview is refetching", async () => {
    let finish!: (value: ExportPreviewResult) => void;
    vi.mocked(exportClient.requestExportPreview)
      .mockResolvedValueOnce(previewResult())
      .mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    vi.mocked(optimizeApi.optimizeDraft).mockResolvedValue(optimizeResult());
    const apply = vi.fn<ExportApplyHandler>(async () => ({ ok: true }));

    mount(<Harness layoutOptimizer applyDirection={apply} />);
    await screen.findByText("480 × 240 px");
    fireEvent.click(screen.getByRole("button", { name: "Check layout" }));
    await screen.findByRole("button", { name: "Apply direction down" });

    fireEvent.change(screen.getByLabelText("File format"), { target: { value: "svg" } });
    await screen.findByText(/export preview is refreshing/);
    expect(screen.queryByRole("button", { name: /Apply direction/ })).toBeNull();
    finish(previewResult({ format: "svg", fonts: true }));
    expect(await screen.findByRole("button", { name: "Apply direction down" })).toBeTruthy();
  });

  it("blocks Apply after the destination changes, keeping the old result visible for re-check", async () => {
    vi.mocked(exportClient.requestExportPreview)
      .mockResolvedValueOnce(previewResult())
      .mockResolvedValueOnce(previewResult({ preset: "google-docs", format: "png", theme: "light", contentWidth: 624, contentHeight: 300 }));
    vi.mocked(optimizeApi.optimizeDraft).mockResolvedValue(optimizeResult());
    const apply = vi.fn<ExportApplyHandler>(async () => ({ ok: true }));

    mount(<Harness layoutOptimizer applyDirection={apply} />);
    await screen.findByText("480 × 240 px");
    fireEvent.click(screen.getByRole("button", { name: "Check layout" }));
    await screen.findByRole("button", { name: "Apply direction down" });

    fireEvent.change(screen.getByLabelText("Destination"), { target: { value: "google-docs" } });
    await screen.findByText(/destination changed since this check/i);
    expect(screen.queryByRole("button", { name: /Apply direction/ })).toBeNull();
    expect(screen.getByText("Current")).toBeTruthy();
    expect(apply).not.toHaveBeenCalled();
  });

  it("allows Apply when a natural optimizer report matches a settled natural preview", async () => {
    vi.mocked(exportClient.requestExportPreview).mockResolvedValue(previewResult());
    vi.mocked(optimizeApi.optimizeDraft).mockResolvedValue(optimizeResult({
      before: placement({ content: { width: 240, height: 120 } }),
      after: placement({ content: { width: 240, height: 120 } }),
    }));
    const apply = vi.fn<ExportApplyHandler>(async () => ({ ok: true }));

    mount(<Harness layoutOptimizer applyDirection={apply} />);
    await screen.findByText("480 × 240 px");
    fireEvent.click(screen.getByRole("button", { name: "Check layout" }));
    await screen.findByText("Current");
    const button = await screen.findByRole("button", { name: "Apply direction down" });
    expect(apply).not.toHaveBeenCalled();
    fireEvent.click(button);
    await waitFor(() => expect(apply).toHaveBeenCalledOnce());
    const request = apply.mock.calls[0]![0] as ExportApplyRequest;
    expect(request).toMatchObject({ direction: "down", presetId: "raw", entry: "diagram.dg", source: "flow\n" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("blocks Apply when a natural optimizer report meets a preview with custom fixed-width settings", async () => {
    vi.mocked(exportClient.requestExportPreview).mockImplementation(async (payload) => previewResult({
      preset: payload.preset,
      format: payload.format,
      theme: payload.theme,
      background: payload.background,
      source: payload.source,
      fonts: payload.fonts,
    }));
    vi.mocked(optimizeApi.optimizeDraft).mockResolvedValue(optimizeResult({
      preset: "google-docs",
      before: placement({ content: { width: 240, height: 120 } }),
      after: placement({ content: { width: 240, height: 120 } }),
    }));
    const apply = vi.fn<ExportApplyHandler>(async () => ({ ok: true }));

    mount(<Harness layoutOptimizer applyDirection={apply} />);
    await screen.findByText("480 × 240 px");
    fireEvent.change(screen.getByLabelText("Destination"), { target: { value: "google-docs" } });
    await waitFor(() => expect(exportClient.requestExportPreview).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByRole("button", { name: "Check layout" }));
    await screen.findByText(/different content box/i);
    expect(screen.queryByRole("button", { name: /Apply direction/ })).toBeNull();
    expect(apply).not.toHaveBeenCalled();
  });

  it("blocks Apply when a natural optimizer report meets a preview with a fixed height", async () => {
    vi.mocked(exportClient.requestExportPreview).mockImplementation(async (payload) => previewResult({
      preset: payload.preset,
      format: payload.format,
      theme: payload.theme,
      background: payload.background,
      source: payload.source,
      fonts: payload.fonts,
    }));
    vi.mocked(optimizeApi.optimizeDraft).mockResolvedValue(optimizeResult({
      preset: "a4-portrait",
      before: placement({ content: { width: 240, height: 120 } }),
      after: placement({ content: { width: 240, height: 120 } }),
    }));
    const apply = vi.fn<ExportApplyHandler>(async () => ({ ok: true }));

    mount(<Harness layoutOptimizer applyDirection={apply} />);
    await screen.findByText("480 × 240 px");
    fireEvent.change(screen.getByLabelText("Destination"), { target: { value: "a4-portrait" } });
    await waitFor(() => expect(exportClient.requestExportPreview).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByRole("button", { name: "Check layout" }));
    await screen.findByText(/different content box/i);
    expect(screen.queryByRole("button", { name: /Apply direction/ })).toBeNull();
    expect(apply).not.toHaveBeenCalled();
  });

  it("shows specialized advice with no apply, and no fake improved verdict", async () => {
    vi.mocked(exportClient.requestExportPreview).mockResolvedValue(previewResult());
    vi.mocked(optimizeApi.optimizeDraft).mockResolvedValue(optimizeResult({
      changed: false,
      direction: null,
      recommendations: ["orgchart uses the specialized tree layout and cannot be turned safely; split the diagram into focused views or choose a larger placement."],
    }));

    mount(<Harness layoutOptimizer applyDirection={vi.fn<ExportApplyHandler>(async () => ({ ok: true }))} />);
    await screen.findByText("480 × 240 px");
    fireEvent.click(screen.getByRole("button", { name: "Check layout" }));
    await screen.findByText(/specialized tree layout/);
    expect(screen.queryByRole("button", { name: /Apply direction/ })).toBeNull();
    expect(screen.getByText(/No direction change is recommended/)).toBeTruthy();
    expect(screen.queryByText(/improves the checked placement/)).toBeNull();
  });

  it("aborts an in-flight check and removes its cache entry on unmount", async () => {
    let checkSignal: AbortSignal | undefined;
    vi.mocked(exportClient.requestExportPreview).mockResolvedValue(previewResult());
    vi.mocked(optimizeApi.optimizeDraft).mockImplementation((_files, _entry, _preset, signal) => {
      checkSignal = signal;
      return new Promise((_resolve, reject) => {
        checkSignal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
      });
    });

    const mounted = mount(<Harness layoutOptimizer applyDirection={vi.fn<ExportApplyHandler>(async () => ({ ok: true }))} />);
    await screen.findByText("480 × 240 px");
    fireEvent.click(screen.getByRole("button", { name: "Check layout" }));
    await waitFor(() => expect(checkSignal).toBeTypeOf("object"));
    mounted.unmount();
    expect(checkSignal?.aborted).toBe(true);
    expect(mounted.client.getQueryCache().getAll()).toHaveLength(0);
  });

  it("hides the check entirely when layoutOptimizer is off", async () => {
    vi.mocked(exportClient.requestExportPreview).mockResolvedValue(previewResult());
    mount(<Harness layoutOptimizer={false} />);
    await screen.findByText("480 × 240 px");
    expect(screen.queryByRole("button", { name: "Check layout" })).toBeNull();
    expect(optimizeApi.optimizeDraft).not.toHaveBeenCalled();
  });

  it("offers no apply action in a read-only dialog", async () => {
    vi.mocked(exportClient.requestExportPreview).mockResolvedValue(previewResult());
    vi.mocked(optimizeApi.optimizeDraft).mockResolvedValue(optimizeResult());
    mount(<Harness layoutOptimizer />);
    await screen.findByText("480 × 240 px");
    fireEvent.click(screen.getByRole("button", { name: "Check layout" }));
    await screen.findByText(/cannot apply a source change/);
    expect(screen.queryByRole("button", { name: /Apply direction/ })).toBeNull();
  });

  it("keeps the dialog open and shows the editor's stale rejection when apply is refused", async () => {
    vi.mocked(exportClient.requestExportPreview).mockResolvedValue(previewResult());
    vi.mocked(optimizeApi.optimizeDraft).mockResolvedValue(optimizeResult());
    const apply = vi.fn<ExportApplyHandler>(async () => ({
      ok: false,
      message: "The draft changed since the layout check. Run it again before applying.",
    }));

    mount(<Harness layoutOptimizer applyDirection={apply} />);
    await screen.findByText("480 × 240 px");
    fireEvent.click(screen.getByRole("button", { name: "Check layout" }));
    fireEvent.click(await screen.findByRole("button", { name: "Apply direction down" }));
    expect((await screen.findByRole("alert")).textContent).toContain("The draft changed since the layout check");
    expect(screen.getByRole("dialog", { name: "Export for…" })).toBeTruthy();
  });
});
