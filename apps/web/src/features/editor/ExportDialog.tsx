import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { findPreset, listPresets, resolvePreset, type ExportFormat, type ExportPreset } from "@dg/core/presets";
import type { ExportPreviewResult } from "@dg/api";
import type { Diagnostic, Files } from "../../shared/api.ts";
import { keys } from "../../app/keys.ts";
import { optimizeDraft, type OptimizeContentBox, type OptimizeDirection, type OptimizePlacement, type OptimizeProposal } from "../../shared/optimize-api.ts";
import { requestExportFile, requestExportPreview, type PresetExportPayload } from "./export-client.ts";
import { trackExportFailed, trackExportStarted, trackExportSucceeded } from "../../shared/journey.ts";

export type ExportSnapshot = {
  id: string;
  files: Files;
  entry: string;
  diagnostics: readonly Diagnostic[];
  valid: boolean;
  /** Monotonic editor revision at the moment this immutable draft snapshot was taken. */
  revision?: number;
};

export type ExportRuntime = "local" | "cloud";

/** What an explicit Apply sends back to the editor. The editor revalidates all of it at click time. */
export type ExportApplyRequest = {
  direction: OptimizeDirection;
  presetId: string;
  entry: string;
  source: string;
  files: Files;
  fingerprint: string;
  revision: number;
};

export type ExportApplyResult = { ok: true } | { ok: false; message: string };
export type ExportApplyHandler = (request: ExportApplyRequest) => Promise<ExportApplyResult>;

type ExportDialogProps = {
  snapshot: ExportSnapshot;
  accountId: string;
  runtime: ExportRuntime;
  layoutOptimizer: boolean;
  applyDirection?: ExportApplyHandler | undefined;
  returnFocus: HTMLElement | null;
  onDismiss: () => void;
};

type CheckRequest = { presetId: string; fingerprint: string; revision: number; request: number };

const PRESETS = listPresets();
const INITIAL_PRESET = findPreset("raw") ?? PRESETS[0]!;

function extension(format: ExportFormat): string {
  return format === "jpeg" ? "jpg" : format;
}

function sourceName(entry: string): string {
  return entry.split("/").at(-1)?.replace(/\.dg$/i, "") || "diagram";
}

function formatsForRuntime(preset: ExportPreset, runtime: ExportRuntime): ExportFormat[] {
  if (runtime === "local") return [...preset.formats];
  return preset.formats.filter((format) => format !== "pdf" &&
    ((format !== "png" && format !== "jpeg") || preset.cloudRaster));
}

function matchesSettings(
  result: ExportPreviewResult,
  expected: ReturnType<typeof resolvePreset>,
): boolean {
  const actual = result.settings;
  return result.preset.id === expected.preset.id && actual.preset.id === expected.preset.id &&
    actual.format === expected.format && actual.theme === expected.theme && actual.background === expected.background &&
    actual.source === expected.source && actual.fonts === expected.fonts && actual.scale === expected.scale &&
    actual.targetWidth === expected.targetWidth && actual.targetHeight === expected.targetHeight &&
    actual.margins.top === expected.margins.top && actual.margins.right === expected.margins.right &&
    actual.margins.bottom === expected.margins.bottom && actual.margins.left === expected.margins.left;
}

/** A small stable, non-cryptographic digest for cache keys. It never leaves the browser. */
function draftFingerprint(files: Files, entry: string): string {
  const text = `${entry}\u0000${Object.keys(files).sort().map((name) => `${name}\u0000${files[name] ?? ""}`).join("\u0001")}`;
  let hash = 2166136261;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `${text.length.toString(36)}-${(hash >>> 0).toString(36)}`;
}

function sameNumber(actual: number | undefined, expected: number): boolean {
  return actual !== undefined && Number.isFinite(actual) && Math.abs(actual - expected) < 0.01;
}

/**
 * The optimizer measures the preset's default content box. It has no custom
 * margin or target-width inputs, so Apply is gated on the real export preview
 * using that same box rather than on an assumed match.
 */
function contentBoxMatches(before: OptimizeContentBox, preview: Extract<ExportPreviewResult, { ok: true }>): boolean {
  if (!sameNumber(preview.placement.contentWidth, before.width)) return false;
  return before.height === undefined || sameNumber(preview.placement.contentHeight, before.height);
}

function pointsLabel(value: number | undefined): string {
  return value === undefined ? "not measured" : `${value.toFixed(1)} pt`;
}

function placementCounts(placement: OptimizePlacement) {
  return { errors: placement.severeErrors, warnings: placement.warnings };
}

export function ExportDialog({ snapshot, accountId, runtime, layoutOptimizer, applyDirection, returnFocus, onDismiss }: ExportDialogProps) {
  const queryClient = useQueryClient();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const downloadController = useRef<AbortController | undefined>(undefined);
  const dismissed = useRef(false);
  const activeUrls = useRef(new Set<string>());
  const revokeTimers = useRef(new Set<number>());
  const nextCheck = useRef(0);
  const [presetId, setPresetId] = useState(INITIAL_PRESET.id);
  const [format, setFormat] = useState<ExportFormat>("png");
  const [theme, setTheme] = useState<"auto" | "light" | "dark">(INITIAL_PRESET.defaultTheme);
  const [background, setBackground] = useState(INITIAL_PRESET.defaultBackground);
  const [includeSource, setIncludeSource] = useState(false);
  const [embedFonts, setEmbedFonts] = useState(true);
  const [downloadError, setDownloadError] = useState("");
  const [downloading, setDownloading] = useState(false);
  const [checkRequest, setCheckRequest] = useState<CheckRequest | null>(null);
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState("");

  const snapshotRevision = snapshot.revision ?? 0;
  const fingerprint = useMemo(() => draftFingerprint(snapshot.files, snapshot.entry), [snapshot]);
  const preset = findPreset(presetId) ?? INITIAL_PRESET;
  const formats = formatsForRuntime(preset, runtime);
  const selectedFormat = formats.includes(format) ? format : formats[0]!;
  const fonts = selectedFormat === "svg" && embedFonts;
  const source = selectedFormat !== "jpeg" && includeSource;
  const backgroundSetting = preset.supportsTransparency && selectedFormat !== "jpeg" ? background : true;
  const payload = useMemo<PresetExportPayload>(() => ({
    files: snapshot.files,
    entry: snapshot.entry,
    preset: preset.id,
    format: selectedFormat,
    theme,
    background: backgroundSetting,
    source,
    fonts,
  }), [snapshot, preset, selectedFormat, theme, backgroundSetting, source, fonts]);
  const expectedSettings = useMemo(() => resolvePreset(preset, selectedFormat, {
    theme,
    background: backgroundSetting,
    source,
    fonts,
  }), [preset, selectedFormat, theme, backgroundSetting, source, fonts]);
  const previewKey = keys.private.exportPreview(accountId, snapshot.id, preset.id, selectedFormat, theme, backgroundSetting, source, fonts);
  const preview = useQuery({
    queryKey: previewKey,
    queryFn: ({ signal }) => requestExportPreview(payload, signal),
    enabled: snapshot.valid && formats.length > 0,
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  const exactPreview = preview.data !== undefined && matchesSettings(preview.data, expectedSettings) &&
    preview.data.formatRuntimeCapability.runtime === runtime && preview.data.formatRuntimeCapability.format === selectedFormat;
  const renderable = preview.data?.formatRuntimeCapability.renderable === true;
  const readyToDownload = snapshot.valid && exactPreview && preview.data?.ok === true && preview.data.compiled === true &&
    Boolean(preview.data.presetExportImplemented) && renderable;
  const busy = downloading || applying;

  /**
   * Manual only: there is no query until the user runs a check. The key fixes
   * the immutable draft fingerprint, editor revision, preset and account, so a
   * later setting or source change cannot silently reuse another answer.
   */
  const checkKey = keys.private.layoutCheck(accountId, snapshot.id, checkRequest?.presetId ?? "none", fingerprint, snapshotRevision, checkRequest?.request ?? 0);
  const layoutCheck = useQuery({
    queryKey: checkKey,
    queryFn: ({ signal }) => optimizeDraft(snapshot.files, snapshot.entry, checkRequest!.presetId, signal),
    enabled: layoutOptimizer && snapshot.valid && checkRequest !== null,
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  const checked = layoutCheck.data?.ok === true ? layoutCheck.data as OptimizeProposal : undefined;
  const checkedMatchesPreset = checked !== undefined && checkRequest !== null &&
    checkRequest.presetId === preset.id && checked.optimization.presetId === preset.id && checked.preset.id === preset.id;
  const checkedBefore = checked?.optimization.before;
  const checkedAfter = checked?.optimization.after;
  const proposedDirection = checked?.optimization.changed === true ? checked.optimization.chosenDirection : null;
  const directionSupported = proposedDirection === "right" || proposedDirection === "down";
  const previewBoxMatches = Boolean(
    exactPreview && !preview.isFetching && preview.data?.ok === true &&
    checkedBefore !== undefined && contentBoxMatches(checkedBefore.content, preview.data),
  );
  const canApply = Boolean(
    layoutOptimizer && applyDirection && snapshot.valid && checked && checked.outcome === "proposal" &&
    checked.optimization.changed === true && directionSupported && checkedMatchesPreset && previewBoxMatches,
  );
  const checkRunning = checkRequest !== null && layoutCheck.isFetching;
  const applyScopeMessage = !checked ? "" :
    !checkedMatchesPreset ? `The destination changed since this check. Run Check layout again for ${preset.name}; Apply stays off.` :
    preview.isFetching ? "The export preview is refreshing. Apply stays unavailable until the exact preview settles." :
    !exactPreview || preview.data?.ok !== true ? "Apply waits for the exact export preview for these settings." :
    !previewBoxMatches ? `The checked result used the default ${preset.name} placement, but this export preview uses a different content box. Apply stays off; reset the destination/format or run Check layout again.` :
    "";
  const applyAvailability = checked?.optimization.changed && directionSupported && !applyDirection
    ? "This view can check the layout but cannot apply a source change."
    : "";


  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dismissed.current = false;
    if (!dialog.open) {
      if (typeof dialog.showModal === "function") dialog.showModal();
      else dialog.setAttribute("open", "");
    }
    dialog.querySelector<HTMLElement>("[data-export-close]")?.focus();
  }, [snapshot.id]);

  useEffect(() => () => {
    downloadController.current?.abort();
    downloadController.current = undefined;
    void queryClient.cancelQueries({ queryKey: keys.private.exportPreviewOpen(accountId, snapshot.id) });
    queryClient.removeQueries({ queryKey: keys.private.exportPreviewOpen(accountId, snapshot.id) });
    void queryClient.cancelQueries({ queryKey: keys.private.layoutCheckOpen(accountId, snapshot.id) });
    queryClient.removeQueries({ queryKey: keys.private.layoutCheckOpen(accountId, snapshot.id) });
    for (const timer of revokeTimers.current) window.clearTimeout(timer);
    revokeTimers.current.clear();
    for (const url of activeUrls.current) URL.revokeObjectURL(url);
    activeUrls.current.clear();
  }, [queryClient, accountId, snapshot.id]);

  function dismiss(): void {
    if (dismissed.current) return;
    dismissed.current = true;
    if (dialogRef.current?.open) dialogRef.current.close();
    onDismiss();
    if (returnFocus?.isConnected) returnFocus.focus();
  }

  function choosePreset(nextId: string): void {
    const next = findPreset(nextId);
    if (!next) return;
    const allowed = formatsForRuntime(next, runtime);
    setPresetId(next.id);
    setFormat((allowed.includes("png") ? "png" : allowed[0]) ?? next.formats[0]!);
    setTheme(next.defaultTheme);
    setBackground(next.defaultBackground);
    setDownloadError("");
    setApplyError("");
  }

  function runLayoutCheck(): void {
    if (!layoutOptimizer || !snapshot.valid || checkRunning) return;
    setApplyError("");
    nextCheck.current += 1;
    setCheckRequest({ presetId: preset.id, fingerprint, revision: snapshotRevision, request: nextCheck.current });
  }

  async function applyRecommendation(): Promise<void> {
    if (!canApply || !applyDirection || !checkRequest || !directionSupported || !proposedDirection || busy) return;
    setApplying(true);
    setApplyError("");
    try {
      const result = await applyDirection({
        direction: proposedDirection,
        presetId: checkRequest.presetId,
        entry: snapshot.entry,
        source: snapshot.files[snapshot.entry] ?? "",
        files: snapshot.files,
        fingerprint: checkRequest.fingerprint,
        revision: checkRequest.revision,
      });
      if (result.ok) {
        dismiss();
        return;
      }
      setApplyError(result.message);
    } catch (error) {
      setApplyError(error instanceof Error ? error.message : "Could not apply this direction.");
    } finally {
      setApplying(false);
    }
  }

  async function download(): Promise<void> {
    if (!readyToDownload || busy) return;
    const controller = new AbortController();
    downloadController.current = controller;
    setDownloading(true);
    setDownloadError("");
    trackExportStarted(selectedFormat);
    let delivery: "succeeded" | undefined;
    try {
      const result = await requestExportFile(payload, `${sourceName(snapshot.entry)}.${extension(selectedFormat)}`, controller.signal);
      if (controller.signal.aborted || !dialogRef.current?.open) return;
      const url = URL.createObjectURL(result.blob);
      activeUrls.current.add(url);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = result.filename;
      anchor.hidden = true;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      delivery = "succeeded";
      const timer = window.setTimeout(() => {
        URL.revokeObjectURL(url);
        activeUrls.current.delete(url);
        revokeTimers.current.delete(timer);
      }, 1000);
      revokeTimers.current.add(timer);
    } catch (error) {
      if (!controller.signal.aborted) {
        setDownloadError(error instanceof Error ? error.message : "Could not download this export.");
        trackExportFailed(selectedFormat);
      }
    } finally {
      if (delivery !== undefined) trackExportSucceeded(selectedFormat);
      if (downloadController.current === controller) {
        downloadController.current = undefined;
        setDownloading(false);
      }
    }
  }

  const diagnostics = snapshot.valid ? preview.data?.diagnostics ?? [] : snapshot.diagnostics;
  const warnings = preview.data?.ok && exactPreview ? preview.data.exportPreview.warnings : [];
  const unsupportedPdf = runtime === "cloud" && preset.formats.includes("pdf");
  const unsupportedCloudRaster = runtime === "cloud" && !preset.cloudRaster && preset.formats.some((candidate) => candidate === "png" || candidate === "jpeg");

  return <dialog
    ref={dialogRef}
    className="export-dialog w-[min(560px,calc(100vw-24px))] max-h-[min(88dvh,820px)] overflow-x-hidden overflow-y-auto overscroll-contain motion-reduce:transition-opacity motion-reduce:duration-100 motion-reduce:transform-none"
    aria-labelledby="preset-export-title"
    aria-describedby="preset-export-description"
    onCancel={(event) => { event.preventDefault(); dismiss(); }}
    onClose={dismiss}
    onClick={(event) => { if (event.target === event.currentTarget) dismiss(); }}
  >
    <div className="export-dialog-body grid gap-4 min-w-0 p-[clamp(16px,4vw,24px)]">
      <header className="export-dialog-header flex items-start justify-between gap-[14px] min-w-0">
        <div className="min-w-0">
          <p className="export-eyebrow m-0 mb-1 text-[color:var(--pencil)] font-mono text-[10px] font-semibold tracking-[0.09em]">PRESET EXPORT</p>
          <h2 id="preset-export-title" className="m-0 text-[21px] leading-[1.25]">Export for…</h2>
          <p id="preset-export-description" className="mt-1.5 mb-0 text-[color:var(--text-muted)] text-[13px] leading-[1.45]">Shape this diagram for a destination. Your current source stays unchanged.</p>
        </div>
        <button className="export-close flex-none grid place-items-center w-11 h-11 m-[-5px_-5px_0_0] border border-transparent rounded-[var(--radius)] bg-transparent text-[color:var(--text-muted)] font-inherit text-[25px] leading-none cursor-pointer hover:border-[var(--border)] hover:bg-[var(--surface-2)] hover:text-[var(--text)] focus-visible:border-[var(--border)] focus-visible:bg-[var(--surface-2)] focus-visible:text-[var(--text)]" type="button" data-export-close aria-label="Close export dialog" onClick={dismiss}>
          <span aria-hidden="true">×</span>
        </button>
      </header>

      <div className="export-fields grid grid-cols-2 gap-3 max-[480px]:grid-cols-1">
        <label className="export-field grid gap-1.5 min-w-0 text-[color:var(--text-muted)] text-[12.5px] font-[560]">
          Destination
          <select className="w-full min-w-0 h-11 px-0 pl-[11px] pr-[34px] border border-[var(--border-strong)] rounded-[var(--radius)] bg-[var(--surface)] text-[var(--text)] font-inherit text-[13px] appearance-none bg-[linear-gradient(45deg,transparent_50%,currentColor_50%),linear-gradient(135deg,currentColor_50%,transparent_50%)] bg-[position:right_15px_center,right_10px_center] bg-[size:5px_5px] bg-no-repeat cursor-pointer hover:border-[var(--text-faint)]" value={preset.id} disabled={busy} onChange={(event) => choosePreset(event.target.value)}>
            {PRESETS.map((item) => <option key={item.id} value={item.id}>{item.destination} · {item.name}</option>)}
          </select>
        </label>
        <label className="export-field grid gap-1.5 min-w-0 text-[color:var(--text-muted)] text-[12.5px] font-[560]">
          File format
          <select className="w-full min-w-0 h-11 px-0 pl-[11px] pr-[34px] border border-[var(--border-strong)] rounded-[var(--radius)] bg-[var(--surface)] text-[var(--text)] font-inherit text-[13px] appearance-none bg-[linear-gradient(45deg,transparent_50%,currentColor_50%),linear-gradient(135deg,currentColor_50%,transparent_50%)] bg-[position:right_15px_center,right_10px_center] bg-[size:5px_5px] bg-no-repeat cursor-pointer hover:border-[var(--text-faint)]" value={selectedFormat} disabled={busy} onChange={(event) => { setFormat(event.target.value as ExportFormat); setDownloadError(""); }}>
            {formats.map((item) => <option key={item} value={item}>{item.toUpperCase()}</option>)}
          </select>
        </label>
      </div>

      <fieldset className="export-options flex flex-wrap items-center gap-x-4 gap-y-1 min-w-0 m-0 p-3 border border-[var(--border)] rounded-[var(--radius)] max-[480px]:items-stretch" disabled={busy}>
        <legend className="px-[5px] text-[color:var(--text-muted)] text-[12px] font-semibold">Output options</legend>
        <label className="export-field flex-[1_1_150px] grid gap-1.5 min-w-0 text-[color:var(--text-muted)] text-[12.5px] font-[560]">
          Theme
          <select className="w-full min-w-0 h-11 px-0 pl-[11px] pr-[34px] border border-[var(--border-strong)] rounded-[var(--radius)] bg-[var(--surface)] text-[var(--text)] font-inherit text-[13px] appearance-none bg-[linear-gradient(45deg,transparent_50%,currentColor_50%),linear-gradient(135deg,currentColor_50%,transparent_50%)] bg-[position:right_15px_center,right_10px_center] bg-[size:5px_5px] bg-no-repeat cursor-pointer hover:border-[var(--text-faint)]" value={theme} onChange={(event) => setTheme(event.target.value as typeof theme)}>
            <option value="auto">Automatic</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </label>
        {preset.supportsTransparency && selectedFormat !== "jpeg" ? <label className="export-check flex items-center gap-[9px] min-h-11 text-[var(--text)] text-[13px] cursor-pointer">
          <input className="flex-none w-[18px] h-[18px] m-0 accent-[var(--pencil)]" type="checkbox" checked={!background} onChange={(event) => setBackground(!event.target.checked)} />
          <span>Transparent background</span>
        </label> : null}
        {selectedFormat !== "jpeg" ? <label className="export-check export-source-option flex items-center gap-[9px] min-h-11 text-[var(--text)] text-[13px] cursor-pointer basis-full">
          <input className="flex-none w-[18px] h-[18px] m-0 accent-[var(--pencil)]" type="checkbox" checked={includeSource} onChange={(event) => setIncludeSource(event.target.checked)} />
          <span>Include editable source</span>
        </label> : null}
        {selectedFormat === "svg" ? <label className="export-check flex items-center gap-[9px] min-h-11 text-[var(--text)] text-[13px] cursor-pointer">
          <input className="flex-none w-[18px] h-[18px] m-0 accent-[var(--pencil)]" type="checkbox" checked={embedFonts} onChange={(event) => setEmbedFonts(event.target.checked)} />
          <span>Embed fonts</span>
        </label> : null}
      </fieldset>
      {source ? <p className="export-privacy-note m-[-7px_0_0] p-[10px_12px] border-l-[3px] border-l-[var(--pencil)] rounded-[0_var(--radius)_var(--radius)_0] bg-[var(--pencil-soft)] text-[var(--text)] text-[12.5px] leading-[1.5]" role="note">
        Anyone with this file can inspect the editable diagram source and its included dependencies. Sharing remains off.
      </p> : null}

      {unsupportedPdf ? <p className="export-notice m-[-7px_0_0] p-[10px_12px] border-l-[3px] border-l-[var(--amber)] rounded-[0_var(--radius)_var(--radius)_0] bg-[var(--amber-soft)] text-[var(--text)] text-[12.5px] leading-[1.5]" role="note">PDF exports are not available in the cloud runtime. Choose an available format or use local Node.</p> : null}
      {unsupportedCloudRaster ? <p className="export-notice m-[-7px_0_0] p-[10px_12px] border-l-[3px] border-l-[var(--amber)] rounded-[0_var(--radius)_var(--radius)_0] bg-[var(--amber-soft)] text-[var(--text)] text-[12.5px] leading-[1.5]" role="note">Raster export is disabled for this destination in the cloud runtime. Choose SVG or use local Node.</p> : null}

      {snapshot.valid && preview.isPending ? <span className="visually-hidden" role="status">Loading export estimate</span> : null}
      <section className="export-preview min-w-0 min-h-[164px] p-[13px_14px] border border-[var(--border)] rounded-[var(--radius)] bg-[var(--surface-2)]" aria-labelledby="export-preview-title" aria-live="polite" aria-busy={preview.isFetching}>
        <h3 id="export-preview-title" className="m-0 mb-[9px] text-[12px] font-[650] tracking-[0.01em]">Placement &amp; estimate</h3>
        {!snapshot.valid ? <div className="export-preview-message grid min-h-[100px] content-center text-[color:var(--text-muted)] text-[13px]" role="status">Fix the source diagnostics below to preview this export.</div> : null}
        {snapshot.valid && preview.isPending ? <>
          <div className="export-skeleton grid gap-2.5 py-1" aria-hidden="true">
            <span className="block w-[76%] h-3 rounded-[4px] bg-[var(--surface-3)] animate-[export-skeleton-pulse_1.1s_ease-in-out_infinite_alternate] motion-reduce:animate-none motion-reduce:opacity-70"></span><span className="block w-[93%] h-3 rounded-[4px] bg-[var(--surface-3)] animate-[export-skeleton-pulse_1.1s_ease-in-out_infinite_alternate] motion-reduce:animate-none motion-reduce:opacity-70" style={{ animationDelay: "100ms" }}></span><span className="block w-[56%] h-3 rounded-[4px] bg-[var(--surface-3)] animate-[export-skeleton-pulse_1.1s_ease-in-out_infinite_alternate] motion-reduce:animate-none motion-reduce:opacity-70" style={{ animationDelay: "180ms" }}></span>
          </div>
        </> : null}
        {preview.isError ? <p className="export-preview-message grid min-h-[100px] content-center text-[color:var(--text-muted)] text-[13px]" role="alert">{preview.error instanceof Error ? preview.error.message : "Could not load an export estimate."}</p> : null}
        {preview.data?.ok === false ? <p className="export-preview-message grid min-h-[100px] content-center text-[color:var(--text-muted)] text-[13px]" role="alert">The export service could not compile this source. Review the diagnostics before trying again.</p> : null}
        {preview.data && !exactPreview ? <p className="export-preview-message grid min-h-[100px] content-center text-[color:var(--text-muted)] text-[13px]" role="alert">The export service returned a preview for different settings. Change an option or retry.</p> : null}
        {preview.data?.ok && exactPreview ? <div className="export-estimate grid gap-1 text-[color:var(--text-muted)] text-[12px] leading-[1.45]">
          <p className="flex justify-between gap-3 min-w-0 m-0 first:mb-[3px] first:text-[var(--text)]"><strong>{preview.data.preset.name}</strong><span className="text-[color:var(--text-faint)] text-end">{preview.data.preset.destination}</span></p>
          <p className="flex justify-between gap-3 min-w-0 m-0">Diagram <b className="text-[var(--text)] font-mono text-[11.5px] font-medium text-end">{Math.round(preview.data.dimensions.diagram.width)} × {Math.round(preview.data.dimensions.diagram.height)} CSS px</b></p>
          <p className="flex justify-between gap-3 min-w-0 m-0">Estimated file <b className="text-[var(--text)] font-mono text-[11.5px] font-medium text-end">{preview.data.dimensions.estimated.width.toLocaleString()} × {preview.data.dimensions.estimated.height.toLocaleString()} {preview.data.dimensions.estimated.unit}</b></p>
          {preview.data.placement.targetWidth || preview.data.placement.targetHeight ? <p className="flex justify-between gap-3 min-w-0 m-0">Placement <b className="text-[var(--text)] font-mono text-[11.5px] font-medium text-end">{preview.data.placement.targetWidth ?? "auto"} × {preview.data.placement.targetHeight ?? "auto"} CSS px</b></p> : null}
          {preview.data.placement.contentWidth !== undefined || preview.data.placement.contentHeight !== undefined ? <p className="flex justify-between gap-3 min-w-0 m-0">Content area <b className="text-[var(--text)] font-mono text-[11.5px] font-medium text-end">{preview.data.placement.contentWidth ?? "auto"} × {preview.data.placement.contentHeight ?? "auto"} CSS px</b></p> : null}
          <p className="export-margins block mt-1 text-[color:var(--text-faint)] text-[11px]">Margins (CSS px): {preview.data.placement.margins.top} top · {preview.data.placement.margins.right} right · {preview.data.placement.margins.bottom} bottom · {preview.data.placement.margins.left} left</p>
        </div> : null}
        {preview.data?.ok && exactPreview && warnings.length ? <ul className="export-warnings grid gap-1.5 m-[11px_0_0] pl-[18px] text-[color:var(--amber)] text-[12px] leading-[1.45]" aria-label="Export quality warnings">
          {warnings.map((warning) => <li key={warning}>{warning}</li>)}
          {preview.data.qualityReport.findings.filter((finding) => finding.severity === "warning" || finding.severity === "error").map((finding, index) =>
            <li key={`${finding.category}-${index}`}>{finding.message}</li>)}
        </ul> : null}
        {preview.data && exactPreview && preview.data.presetExportImplemented === false ? <p className="export-notice m-[10px_0_0] p-[10px_12px] border-l-[3px] border-l-[var(--amber)] rounded-[0_var(--radius)_var(--radius)_0] bg-[var(--amber-soft)] text-[var(--text)] text-[12.5px] leading-[1.5]" role="status">This preset and format are not available for download in this runtime. {preview.data.estimateNote}</p> : null}
        {preview.data && exactPreview && preview.data.formatRuntimeCapability.renderable === false ? <p className="export-notice m-[10px_0_0] p-[10px_12px] border-l-[3px] border-l-[var(--amber)] rounded-[0_var(--radius)_var(--radius)_0] bg-[var(--amber-soft)] text-[var(--text)] text-[12.5px] leading-[1.5]" role="status">{preview.data.formatRuntimeCapability.reason ?? `${selectedFormat.toUpperCase()} is unavailable in this runtime.`}</p> : null}
      </section>

      {layoutOptimizer ? <section className="layout-check min-w-0 min-h-[150px] p-[13px_14px] border border-[var(--border)] rounded-[var(--radius)] bg-[var(--surface-2)]" aria-labelledby="layout-check-title" aria-live="polite" aria-busy={checkRunning}>
        <div className="layout-check-head flex items-start justify-between gap-3 max-[480px]:flex-col max-[480px]:items-stretch">
          <div className="min-w-0">
            <h3 id="layout-check-title" className="m-0 text-[12px] font-[650] tracking-[0.01em]">Layout check</h3>
            <p className="layout-check-intro max-w-[44ch] mt-1 mb-0 text-[color:var(--text-muted)] text-[12px] leading-[1.45]">Advisory only. Checks whether turning this diagram improves the preset&apos;s default placement. Nothing is saved or exported.</p>
          </div>
          <button className="btn layout-check-button flex-none min-h-9 px-3 text-[12px] max-[480px]:w-full" type="button" disabled={!snapshot.valid || checkRunning || busy} onClick={runLayoutCheck}>
            {checkRunning ? "Checking…" : checkRequest ? "Check again" : "Check layout"}
          </button>
        </div>
        {checkRequest && layoutCheck.isPending ? <div className="layout-check-skeleton grid gap-[9px] content-center min-h-[86px]" aria-hidden="true">
          <span className="block w-[84%] h-3 rounded-[4px] bg-[var(--surface-3)] animate-[export-skeleton-pulse_1.1s_ease-in-out_infinite_alternate] motion-reduce:animate-none motion-reduce:opacity-70"></span><span className="block w-[95%] h-3 rounded-[4px] bg-[var(--surface-3)] animate-[export-skeleton-pulse_1.1s_ease-in-out_infinite_alternate] motion-reduce:animate-none motion-reduce:opacity-70" style={{ animationDelay: "100ms" }}></span><span className="block w-[62%] h-3 rounded-[4px] bg-[var(--surface-3)] animate-[export-skeleton-pulse_1.1s_ease-in-out_infinite_alternate] motion-reduce:animate-none motion-reduce:opacity-70" style={{ animationDelay: "180ms" }}></span>
        </div> : null}
        {layoutCheck.isError ? <p className="layout-check-message m-0 text-[color:var(--text-muted)] text-[12px] leading-[1.45]" role="alert">{layoutCheck.error instanceof Error ? layoutCheck.error.message : "Could not check this layout."}</p> : null}
        {layoutCheck.data?.ok === false ? <p className="layout-check-message m-0 text-[color:var(--text-muted)] text-[12px] leading-[1.45]" role="alert">The layout service could not compile this source. Review the diagnostics and try again.</p> : null}
        {checked && checkedBefore && checkedAfter ? <>
          <div className="layout-compare grid grid-cols-2 gap-[9px] max-[480px]:grid-cols-1">
            <div className="layout-column layout-current grid gap-[5px] min-w-0 p-[9px_10px] border border-[var(--border)] rounded-[calc(var(--radius)-2px)] bg-[var(--surface)]" data-layout="current">
              <span className="layout-column-label mb-0.5 text-[color:var(--text-muted)] font-mono text-[10px] font-semibold tracking-[0.06em] uppercase">Current</span>
              <p className="flex items-baseline justify-between gap-2.5 m-0 text-[color:var(--text-muted)] text-[11.5px] leading-[1.35]"><span>Smallest text</span><b className="text-[var(--text)] font-mono text-[11.5px] font-medium text-end" data-metric="smallest">{pointsLabel(checkedBefore.smallestTextPoints)}</b></p>
              <p className="flex items-baseline justify-between gap-2.5 m-0 text-[color:var(--text-muted)] text-[11.5px] leading-[1.35]"><span>Severe errors</span><b className="text-[var(--text)] font-mono text-[11.5px] font-medium text-end" data-metric="errors">{placementCounts(checkedBefore).errors}</b></p>
              <p className="flex items-baseline justify-between gap-2.5 m-0 text-[color:var(--text-muted)] text-[11.5px] leading-[1.35]"><span>Warnings</span><b className="text-[var(--text)] font-mono text-[11.5px] font-medium text-end" data-metric="warnings">{placementCounts(checkedBefore).warnings}</b></p>
            </div>
            <div className="layout-column layout-proposed grid gap-[5px] min-w-0 p-[9px_10px] border border-[var(--pencil)] rounded-[calc(var(--radius)-2px)] bg-[var(--pencil-soft)]" data-layout="proposed">
              <span className="layout-column-label mb-0.5 text-[color:var(--text-muted)] font-mono text-[10px] font-semibold tracking-[0.06em] uppercase">Proposed{checked.optimization.changed && directionSupported ? ` · ${proposedDirection}` : ""}</span>
              <p className="flex items-baseline justify-between gap-2.5 m-0 text-[color:var(--text-muted)] text-[11.5px] leading-[1.35]"><span>Smallest text</span><b className="text-[var(--text)] font-mono text-[11.5px] font-medium text-end" data-metric="smallest">{pointsLabel(checkedAfter.smallestTextPoints)}</b></p>
              <p className="flex items-baseline justify-between gap-2.5 m-0 text-[color:var(--text-muted)] text-[11.5px] leading-[1.35]"><span>Severe errors</span><b className="text-[var(--text)] font-mono text-[11.5px] font-medium text-end" data-metric="errors">{placementCounts(checkedAfter).errors}</b></p>
              <p className="flex items-baseline justify-between gap-2.5 m-0 text-[color:var(--text-muted)] text-[11.5px] leading-[1.35]"><span>Warnings</span><b className="text-[var(--text)] font-mono text-[11.5px] font-medium text-end" data-metric="warnings">{placementCounts(checkedAfter).warnings}</b></p>
            </div>
          </div>
          {checked.optimization.changed && directionSupported
            ? <p className="layout-check-verdict m-0 text-[var(--text)] text-[12.5px] leading-[1.45] [&[data-state=proposal]>b]:text-[var(--pencil)] [&[data-state=proposal]>b]:capitalize" data-state="proposal">Turning <b>{proposedDirection}</b> improves the checked placement.</p>
            : <p className="layout-check-verdict m-0 text-[var(--text)] text-[12.5px] leading-[1.45]" data-state="none">No direction change is recommended for this diagram. The current direction is kept.</p>}
          {checked.optimization.recommendations.length ? <div className="layout-recommendations">
            <h4 className="m-0 mb-[5px] text-[color:var(--text-muted)] text-[11.5px] font-[650]">Remaining recommendations</h4>
            <ul className="grid gap-[5px] m-0 pl-[17px] text-[color:var(--text-muted)] text-[11.5px] leading-[1.45]">{checked.optimization.recommendations.map((recommendation, index) => <li key={`${index}-${recommendation}`}>{recommendation}</li>)}</ul>
          </div> : null}
          {checked.optimization.changed && directionSupported && applyScopeMessage ? <p className="layout-check-message m-0 text-[color:var(--text-muted)] text-[12px] leading-[1.45]" role="status">{applyScopeMessage}</p> : null}
          {checked.optimization.changed && directionSupported && !applyScopeMessage && applyAvailability ? <p className="layout-check-message m-0 text-[color:var(--text-muted)] text-[12px] leading-[1.45]" role="status">{applyAvailability}</p> : null}
          {canApply ? <div className="layout-apply-row flex flex-wrap items-center gap-x-3 gap-y-2">
            <button className="btn btn-primary layout-apply min-h-10 active:scale-[0.98]" type="button" disabled={applying || busy} data-direction={proposedDirection} onClick={() => void applyRecommendation()}>
              {applying ? "Applying…" : `Apply direction ${proposedDirection}`}
            </button>
            <span className="layout-apply-note flex-[1_1_180px] text-[color:var(--text-faint)] text-[11.5px] leading-[1.4]">Changes this file&apos;s source. Saving follows the editor&apos;s normal save status.</span>
          </div> : null}
          {applyError ? <p className="export-download-error layout-apply-error m-0 p-[10px_12px] border-l-[3px] border-l-[var(--danger)] rounded-[0_var(--radius)_var(--radius)_0] bg-[var(--danger-soft)] text-[var(--text)] text-[12.5px] leading-[1.5]" role="alert">{applyError}</p> : null}
        </> : null}
      </section> : null}

      {diagnostics.length ? <section className="export-diagnostics min-w-0" aria-label="Compile diagnostics">
        <h3 className="m-0 mb-[9px] text-[12px] font-[650] tracking-[0.01em]">Compile diagnostics</h3>
        <ul className="grid gap-1.5 m-[11px_0_0] pl-[18px] text-[color:var(--text-muted)] text-[12px] leading-[1.45] [overflow-wrap:anywhere]">{diagnostics.map((diagnostic, index) => <li key={`${diagnostic.code}-${diagnostic.line}-${index}`} data-severity={diagnostic.severity} className="data-[severity=error]:text-[var(--danger)]">
          <span className="text-[color:var(--text-faint)] font-mono text-[11px]">{diagnostic.code} · {diagnostic.line}:{diagnostic.column}</span> {diagnostic.message}
        </li>)}</ul>
      </section> : null}

      {downloadError ? <p className="export-download-error m-0 p-[10px_12px] border-l-[3px] border-l-[var(--danger)] rounded-[0_var(--radius)_var(--radius)_0] bg-[var(--danger-soft)] text-[var(--text)] text-[12.5px] leading-[1.5]" role="alert">{downloadError}</p> : null}
      <p className="export-status min-h-5 m-[-5px_0_0] text-[color:var(--text-faint)] text-[12px]" role="status" aria-live="polite">
        {downloading ? "Preparing your file…" : readyToDownload ? "Ready to download." : "Download is unavailable until this exact preset export is ready."}
      </p>
      <footer className="export-dialog-actions flex justify-end gap-[9px] pt-1 border-t border-[var(--border)]">
        <button className="btn min-w-[104px] min-h-11 justify-center active:scale-[0.98]" type="button" disabled={false} onClick={dismiss}>Cancel</button>
        <button className="btn btn-primary min-w-[104px] min-h-11 justify-center active:scale-[0.98]" type="button" disabled={!readyToDownload || busy} onClick={() => void download()}>
          {downloading ? "Preparing…" : "Download"}
        </button>
      </footer>
    </div>
  </dialog>;
}
