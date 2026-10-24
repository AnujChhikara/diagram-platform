import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { findPreset, listPresets, resolvePreset, type ExportFormat, type ExportPreset } from "@dg/core/presets";
import type { ExportPreviewResult } from "@dg/api";
import type { Diagnostic, Files } from "../../shared/api.ts";
import { keys } from "../../app/keys.ts";
import { requestExportFile, requestExportPreview, type PresetExportPayload } from "./export-client.ts";
import "./export-dialog.css";

export type ExportSnapshot = {
  id: string;
  files: Files;
  entry: string;
  diagnostics: readonly Diagnostic[];
  valid: boolean;
};

export type ExportRuntime = "local" | "cloud";

type ExportDialogProps = {
  snapshot: ExportSnapshot;
  accountId: string;
  runtime: ExportRuntime;
  returnFocus: HTMLElement | null;
  onDismiss: () => void;
};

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

export function ExportDialog({ snapshot, accountId, runtime, returnFocus, onDismiss }: ExportDialogProps) {
  const queryClient = useQueryClient();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const downloadController = useRef<AbortController | undefined>(undefined);
  const dismissed = useRef(false);
  const activeUrls = useRef(new Set<string>());
  const revokeTimers = useRef(new Set<number>());
  const [presetId, setPresetId] = useState(INITIAL_PRESET.id);
  const [format, setFormat] = useState<ExportFormat>("png");
  const [theme, setTheme] = useState<"auto" | "light" | "dark">(INITIAL_PRESET.defaultTheme);
  const [background, setBackground] = useState(INITIAL_PRESET.defaultBackground);
  const [includeSource, setIncludeSource] = useState(false);
  const [embedFonts, setEmbedFonts] = useState(true);
  const [downloadError, setDownloadError] = useState("");
  const [downloading, setDownloading] = useState(false);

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
  }

  async function download(): Promise<void> {
    if (!readyToDownload || downloading) return;
    const controller = new AbortController();
    downloadController.current = controller;
    setDownloading(true);
    setDownloadError("");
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
      const timer = window.setTimeout(() => {
        URL.revokeObjectURL(url);
        activeUrls.current.delete(url);
        revokeTimers.current.delete(timer);
      }, 1000);
      revokeTimers.current.add(timer);
    } catch (error) {
      if (!controller.signal.aborted) setDownloadError(error instanceof Error ? error.message : "Could not download this export.");
    } finally {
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
    className="export-dialog"
    aria-labelledby="preset-export-title"
    aria-describedby="preset-export-description"
    onCancel={(event) => { event.preventDefault(); dismiss(); }}
    onClose={dismiss}
    onClick={(event) => { if (event.target === event.currentTarget) dismiss(); }}
  >
    <div className="export-dialog-body">
      <header className="export-dialog-header">
        <div>
          <p className="export-eyebrow">PRESET EXPORT</p>
          <h2 id="preset-export-title">Export for…</h2>
          <p id="preset-export-description">Shape this diagram for a destination. Your current source stays unchanged.</p>
        </div>
        <button className="export-close" type="button" data-export-close aria-label="Close export dialog" onClick={dismiss}>
          <span aria-hidden="true">×</span>
        </button>
      </header>

      <div className="export-fields">
        <label className="export-field">
          Destination
          <select value={preset.id} disabled={downloading} onChange={(event) => choosePreset(event.target.value)}>
            {PRESETS.map((item) => <option key={item.id} value={item.id}>{item.destination} · {item.name}</option>)}
          </select>
        </label>
        <label className="export-field">
          File format
          <select value={selectedFormat} disabled={downloading} onChange={(event) => { setFormat(event.target.value as ExportFormat); setDownloadError(""); }}>
            {formats.map((item) => <option key={item} value={item}>{item.toUpperCase()}</option>)}
          </select>
        </label>
      </div>

      <fieldset className="export-options" disabled={downloading}>
        <legend>Output options</legend>
        <label className="export-field">
          Theme
          <select value={theme} onChange={(event) => setTheme(event.target.value as typeof theme)}>
            <option value="auto">Automatic</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </label>
        {preset.supportsTransparency && selectedFormat !== "jpeg" ? <label className="export-check">
          <input type="checkbox" checked={!background} onChange={(event) => setBackground(!event.target.checked)} />
          <span>Transparent background</span>
        </label> : null}
        {selectedFormat !== "jpeg" ? <label className="export-check export-source-option">
          <input type="checkbox" checked={includeSource} onChange={(event) => setIncludeSource(event.target.checked)} />
          <span>Include editable source</span>
        </label> : null}
        {selectedFormat === "svg" ? <label className="export-check">
          <input type="checkbox" checked={embedFonts} onChange={(event) => setEmbedFonts(event.target.checked)} />
          <span>Embed fonts</span>
        </label> : null}
      </fieldset>
      {source ? <p className="export-privacy-note" role="note">
        Anyone with this file can inspect the editable diagram source and its included dependencies. Sharing remains off.
      </p> : null}

      {unsupportedPdf ? <p className="export-notice" role="note">PDF exports are not available in the cloud runtime. Choose an available format or use local Node.</p> : null}
      {unsupportedCloudRaster ? <p className="export-notice" role="note">Raster export is disabled for this destination in the cloud runtime. Choose SVG or use local Node.</p> : null}

      {snapshot.valid && preview.isPending ? <span className="visually-hidden" role="status">Loading export estimate</span> : null}
      <section className="export-preview" aria-labelledby="export-preview-title" aria-live="polite" aria-busy={preview.isFetching}>
        <h3 id="export-preview-title">Placement &amp; estimate</h3>
        {!snapshot.valid ? <div className="export-preview-message" role="status">Fix the source diagnostics below to preview this export.</div> : null}
        {snapshot.valid && preview.isPending ? <>
          <div className="export-skeleton" aria-hidden="true">
            <span></span><span></span><span></span>
          </div>
        </> : null}
        {preview.isError ? <p className="export-preview-message" role="alert">{preview.error instanceof Error ? preview.error.message : "Could not load an export estimate."}</p> : null}
        {preview.data?.ok === false ? <p className="export-preview-message" role="alert">The export service could not compile this source. Review the diagnostics before trying again.</p> : null}
        {preview.data && !exactPreview ? <p className="export-preview-message" role="alert">The export service returned a preview for different settings. Change an option or retry.</p> : null}
        {preview.data?.ok && exactPreview ? <div className="export-estimate">
          <p><strong>{preview.data.preset.name}</strong><span>{preview.data.preset.destination}</span></p>
          <p>Diagram <b>{Math.round(preview.data.dimensions.diagram.width)} × {Math.round(preview.data.dimensions.diagram.height)} CSS px</b></p>
          <p>Estimated file <b>{preview.data.dimensions.estimated.width.toLocaleString()} × {preview.data.dimensions.estimated.height.toLocaleString()} {preview.data.dimensions.estimated.unit}</b></p>
          {preview.data.placement.targetWidth || preview.data.placement.targetHeight ? <p>Placement <b>{preview.data.placement.targetWidth ?? "auto"} × {preview.data.placement.targetHeight ?? "auto"} CSS px</b></p> : null}
          {preview.data.placement.contentWidth !== undefined || preview.data.placement.contentHeight !== undefined ? <p>Content area <b>{preview.data.placement.contentWidth ?? "auto"} × {preview.data.placement.contentHeight ?? "auto"} CSS px</b></p> : null}
          <p className="export-margins">Margins (CSS px): {preview.data.placement.margins.top} top · {preview.data.placement.margins.right} right · {preview.data.placement.margins.bottom} bottom · {preview.data.placement.margins.left} left</p>
        </div> : null}
        {preview.data?.ok && exactPreview && warnings.length ? <ul className="export-warnings" aria-label="Export quality warnings">
          {warnings.map((warning) => <li key={warning}>{warning}</li>)}
          {preview.data.qualityReport.findings.filter((finding) => finding.severity === "warning" || finding.severity === "error").map((finding, index) =>
            <li key={`${finding.category}-${index}`}>{finding.message}</li>)}
        </ul> : null}
        {preview.data && exactPreview && preview.data.presetExportImplemented === false ? <p className="export-notice" role="status">This preset and format are not available for download in this runtime. {preview.data.estimateNote}</p> : null}
        {preview.data && exactPreview && preview.data.formatRuntimeCapability.renderable === false ? <p className="export-notice" role="status">{preview.data.formatRuntimeCapability.reason ?? `${selectedFormat.toUpperCase()} is unavailable in this runtime.`}</p> : null}
      </section>

      {diagnostics.length ? <section className="export-diagnostics" aria-label="Compile diagnostics">
        <h3>Compile diagnostics</h3>
        <ul>{diagnostics.map((diagnostic, index) => <li key={`${diagnostic.code}-${diagnostic.line}-${index}`} data-severity={diagnostic.severity}>
          <span>{diagnostic.code} · {diagnostic.line}:{diagnostic.column}</span> {diagnostic.message}
        </li>)}</ul>
      </section> : null}

      {downloadError ? <p className="export-download-error" role="alert">{downloadError}</p> : null}
      <p className="export-status" role="status" aria-live="polite">
        {downloading ? "Preparing your file…" : readyToDownload ? "Ready to download." : "Download is unavailable until this exact preset export is ready."}
      </p>
      <footer className="export-dialog-actions">
        <button className="btn" type="button" disabled={false} onClick={dismiss}>Cancel</button>
        <button className="btn btn-primary" type="button" disabled={!readyToDownload || downloading} onClick={() => void download()}>
          {downloading ? "Preparing…" : "Download"}
        </button>
      </footer>
    </div>
  </dialog>;
}
