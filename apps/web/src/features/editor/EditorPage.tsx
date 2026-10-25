import { EditorLoading } from "../../components/Loading.tsx";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate } from "react-router-dom";
import { usePageMeta } from "../../app/meta.ts";
import { useSessionState } from "../../app/session.ts";
import { AppLink } from "../../components/AppLink.tsx";
import { AuthGate } from "../../components/AuthGate.tsx";
import { mountEditor } from "../../pages/editor.ts";
import { COLOR_SLOTS } from "./colors.ts";
import type { ExportApplyHandler, ExportRuntime, ExportSnapshot } from "./ExportDialog.tsx";

const ExportDialog = lazy(() => import("./ExportDialog.tsx").then((module) => ({ default: module.ExportDialog })));

const COLOR_GROUPS = [...new Set(COLOR_SLOTS.map((slot) => slot.group))];

function Workbench({ userId, exportRuntime, layoutOptimizer }: { userId: string | null; exportRuntime: ExportRuntime | null; layoutOptimizer: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  const client = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const [entry, restart] = useState(0);
  const [loading, setLoading] = useState(true);
  const [exportSnapshot, setExportSnapshot] = useState<ExportSnapshot | null>(null);
  const [exportReturnFocus, setExportReturnFocus] = useState<HTMLElement | null>(null);
  const [exportApply, setExportApply] = useState<ExportApplyHandler | null>(null);
  const exportEnabled = exportRuntime !== null;
  const onPresetExport = useCallback((source: Omit<ExportSnapshot, "id">, returnFocus: HTMLElement, applyDirection?: ExportApplyHandler) => {
    const id = globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    setExportSnapshot(Object.freeze({ ...source, id }));
    setExportReturnFocus(returnFocus);
    setExportApply(() => applyDirection ?? null);
  }, []);

  useEffect(() => {
    if (!exportEnabled) {
      setExportSnapshot(null);
      setExportReturnFocus(null);
      setExportApply(null);
    }
  }, [exportEnabled]);
  useEffect(() => {
    setExportSnapshot(null);
    setExportReturnFocus(null);
    setExportApply(null);
  }, [location.key]);

  useEffect(() => {
    if (!root.current) return;
    let active = true;
    setLoading(true);
    const editor = mountEditor(root.current, { userId, presetExportEnabled: exportEnabled, onPresetExport, queryClient: client, navigate, restart: () => restart((value) => value + 1) });
    void editor.ready.then(() => { if (active) setLoading(false); });
    return () => { active = false; editor.dispose(); };
  }, [userId, client, navigate, entry, location.key, exportEnabled, onPresetExport]);
  const command = (id: string, action: string): void => {
    const target = root.current?.querySelector<HTMLElement>(`#${id}`);
    if (action === "show-modal") (target as HTMLDialogElement)?.showModal();
    else if (action === "close") (target as HTMLDialogElement)?.close();
    else target?.togglePopover();
  };
  return <><div key={`${entry}:${location.key}`} ref={root} className="editor-workbench relative min-h-0 h-[calc(100dvh-var(--header-height))] w-full grid grid-rows-[minmax(0,1fr)] overflow-hidden bg-[var(--bg)] max-[760px]:h-auto max-[760px]:overflow-visible">
    {loading ? <EditorLoading /> : null}
    <main id="main" className="workbench grid grid-cols-[220px_minmax(300px,var(--left))_6px_minmax(300px,1fr)] h-full min-h-0 min-w-0 w-full max-[1100px]:grid-cols-[minmax(280px,var(--left))_6px_minmax(280px,1fr)] max-[760px]:grid-cols-1 max-[760px]:grid-rows-[60dvh_70dvh]" aria-busy={loading} style={{ visibility: loading ? "hidden" : undefined }}>
      <aside className="files-pane grid grid-rows-[auto_1fr_auto] min-h-0 border-r border-[var(--border)] bg-[var(--surface)] max-[1100px]:hidden [&:has(.space-bar)]:grid-rows-[auto_auto_minmax(0,1fr)_auto]" aria-label="Files">
        <div className="pane-header flex items-center justify-between gap-2 p-[10px_10px_10px_16px]">
          <h2 className="text-[13px] font-semibold text-[color:var(--text-muted)]">Files</h2>
          <span className="toolbar-spacer flex-1"></span>
          <button className="icon-btn" type="button" data-editor-command="import-dialog" onClick={() => command("import-dialog", "show-modal")} title="Import Mermaid, PlantUML, draw.io or D2">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5M5 21h14" /></svg>
            <span className="visually-hidden">Import a diagram</span>
          </button>
          <button className="icon-btn" type="button" data-editor-command="new-file-dialog" onClick={() => command("new-file-dialog", "show-modal")} title="New file">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
            <span className="visually-hidden">New file</span>
          </button>
        </div>
        <ul className="file-list list-none m-0 p-0 px-2 overflow-auto" role="list"></ul>
        <div className="files-footer p-[10px_8px] border-t border-[var(--border)]">
          <button className="btn btn-ghost reset-examples w-full justify-start text-[13px]" type="button">Reset to examples</button>
        </div>
      </aside>

      <section className="editor-pane grid grid-cols-[minmax(0,1fr)] min-h-0 min-w-0 [container-type:inline-size] grid-rows-[auto_minmax(0,1fr)_auto] bg-[var(--surface)]" aria-label="Source">
        <div className="pane-toolbar flex items-center gap-2 h-12 px-3 border-b border-[var(--border)] bg-[var(--surface)] min-w-0 max-[480px]:gap-1 max-[480px]:px-2">
          <label className="visually-hidden" htmlFor="file-select">File</label>
          <select id="file-select" className="select file-select hidden max-[1100px]:block max-[1100px]:max-w-[180px]"></select>
          <button className="icon-btn narrow-only hidden max-[1100px]:inline-grid" type="button" data-editor-command="new-file-dialog" onClick={() => command("new-file-dialog", "show-modal")} title="New file">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
            <span className="visually-hidden">New file</span>
          </button>
          <button className="icon-btn narrow-only hidden max-[1100px]:inline-grid" type="button" data-editor-command="import-dialog" onClick={() => command("import-dialog", "show-modal")} title="Import Mermaid, PlantUML, draw.io or D2">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5M5 21h14" /></svg>
            <span className="visually-hidden">Import a diagram</span>
          </button>
          <span className="file-name font-semibold text-[14px] max-[1100px]:hidden"></span>
          <span className="kind-badge pill flex-none whitespace-nowrap empty:hidden max-[480px]:hidden"></span>
          <span className="toolbar-spacer flex-1"></span>
          <button className="btn btn-ghost history-button" type="button" title="Version history" aria-expanded="false" aria-controls="history-panel" hidden>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5M12 7v5l3 2" /></svg>
            <span className="format-label">History</span>
          </button>
          <button className="btn btn-ghost format-button" type="button" title="Format (⌘S / Ctrl+S)">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 6h16M4 12h10M4 18h13" /></svg>
            <span className="format-label">Format</span>
          </button>
        </div>
        <div className="code-host min-h-0 overflow-hidden"></div>
        <div className="problems h-[clamp(110px,22vh,220px)] grid grid-rows-[auto_minmax(0,1fr)] border-t border-[var(--border)] bg-[var(--surface)] has-[.problems-list:empty]:h-auto has-[.problems-list:empty]:grid-rows-[auto] has-[.problems-list:empty]:[&_.problems-count]:bg-[var(--teal-soft)] has-[.problems-list:empty]:[&_.problems-count]:text-[var(--teal)]" aria-live="polite">
          <div className="problems-header flex items-center justify-between gap-2 p-[10px_10px_10px_16px] py-1.5">
            <h2 className="text-[13px] font-semibold text-[color:var(--text-muted)]">Problems</h2>
            <span className="problems-count pill bg-[var(--teal-soft)] text-[var(--teal)] empty:bg-[var(--teal-soft)]">0</span>
          </div>
          <ul className="problems-list list-none m-0 p-0 px-2 pb-2 overflow-auto empty:after:content-['No_problems._The_diagram_is_valid.'] empty:after:block empty:after:px-2 empty:after:py-1.5 empty:after:pb-1.5 empty:after:text-[color:var(--text-faint)] empty:after:text-[13px]" role="list"></ul>
        </div>
      </section>

      <div className="splitter cursor-col-resize bg-[var(--border)] relative touch-none after:content-[''] after:absolute after:inset-y-0 after:inset-x-[-4px] hover:bg-[var(--accent)] focus-visible:bg-[var(--accent)] data-[dragging]:bg-[var(--accent)] max-[760px]:hidden" role="separator" aria-orientation="vertical" aria-label="Resize editor and preview" tabIndex={0} aria-valuemin={20} aria-valuemax={80} aria-valuenow={45}></div>

      <section className="preview-pane relative grid grid-cols-[minmax(0,1fr)] min-h-0 min-w-0 [container-type:inline-size] grid-rows-[auto_minmax(0,1fr)_auto] bg-[var(--bg)] max-[760px]:border-t max-[760px]:border-[var(--border)]" aria-label="Preview">
        <div className="pane-toolbar flex flex-wrap items-center gap-2 min-h-12 py-2 px-3 border-b border-[var(--border)] bg-[var(--surface)] min-w-0 max-[480px]:gap-1 max-[480px]:px-2">
          <label className="visually-hidden" htmlFor="preview-theme">Diagram theme</label>
          <select id="preview-theme" className="select">
            <option value="page">Match page</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
          <button className="btn btn-ghost colors-button" type="button" data-editor-command="colors-dialog" onClick={() => command("colors-dialog", "show-modal")} title="Change the diagram's colours">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true"><path d="M12 3a9 9 0 1 0 0 18h1.5a2 2 0 0 0 0-4H12a2 2 0 0 1 0-4h2a7 7 0 0 0 0-14Z" /><circle cx="7.5" cy="11" r="1.1" fill="currentColor" stroke="none" /><circle cx="10.5" cy="7" r="1.1" fill="currentColor" stroke="none" /><circle cx="15" cy="8" r="1.1" fill="currentColor" stroke="none" /></svg>
            <span className="format-label">Colours</span>
          </button>
          <div className="zoom-controls flex flex-nowrap items-center gap-0.5 shrink-0" role="group" aria-label="Zoom">
            <button className="icon-btn zoom-out" type="button" title="Zoom out"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M5 12h14" /></svg><span className="visually-hidden">Zoom out</span></button>
            <button className="btn btn-ghost zoom-level min-w-16 h-8 tabular-nums" type="button" title="Fit to view">Fit</button>
            <button className="icon-btn zoom-in" type="button" title="Zoom in"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg><span className="visually-hidden">Zoom in</span></button>
          </div>
          <button className="btn btn-ghost reset-pins" type="button" title="Remove every pinned position and lay the diagram out again" hidden>Reset positions</button>
          <span className="toolbar-spacer flex-1"></span>
          <button className="btn btn-ghost copy-docs max-[760px]:hidden" type="button" title="Copy a page-width PNG for Google Docs">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></svg>
            <span className="copy-docs-label max-[640px]:hidden">Copy for Docs</span>
          </button>
          <button className="btn btn-primary export-button" type="button" data-editor-command="export-menu" onClick={() => command("export-menu", "toggle-popover")}>
            Export
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
          </button>
          <div id="file-menu" className="menu file-menu origin-top-right transition-[opacity,transform] duration-150 ease-[var(--ease-out)] transition-discrete m-0 p-1.5 min-w-[200px] border border-[var(--border)] rounded-[var(--radius)] bg-[var(--surface)] text-[color:var(--text)] shadow-[var(--shadow)] inset-auto fixed [&:popover-open]:opacity-100 [&:popover-open]:scale-100 [&:not(:popover-open)]:opacity-0 [&:not(:popover-open)]:scale-[0.97] [&:popover-open]:starting:opacity-0 [&:popover-open]:starting:scale-[0.97] [&_button]:flex [&_button]:w-full [&_button]:items-baseline [&_button]:justify-between [&_button]:gap-4 [&_button]:px-2.5 [&_button]:py-2 [&_button]:border-0 [&_button]:rounded-[4px] [&_button]:bg-transparent [&_button]:text-[color:var(--text)] [&_button]:font-inherit [&_button]:text-[13.5px] [&_button]:font-medium [&_button]:text-start [&_button]:cursor-pointer [&_button:hover]:bg-[var(--surface-2)] [&_button:focus-visible]:bg-[var(--surface-2)] [&_button_span]:text-[color:var(--text-faint)] [&_button_span]:text-[12px] [&_button_span]:font-normal [&_hr]:border-0 [&_hr]:border-t [&_hr]:border-[var(--border)] [&_hr]:my-1.5 [&_hr]:mx-1" popover="auto">
            <button type="button" data-file-action="rename">Rename or move…</button>
            <button type="button" data-file-action="duplicate">Duplicate</button>
            <hr />
            <button type="button" data-file-action="delete" className="menu-danger text-[color:var(--danger)]">Delete…</button>
          </div>
          <div id="export-menu" className="menu origin-top-right transition-[opacity,transform] duration-150 ease-[var(--ease-out)] transition-discrete m-0 p-1.5 min-w-[260px] border border-[var(--border)] rounded-[var(--radius)] bg-[var(--surface)] text-[color:var(--text)] shadow-[var(--shadow)] inset-auto fixed [&:popover-open]:opacity-100 [&:popover-open]:scale-100 [&:not(:popover-open)]:opacity-0 [&:not(:popover-open)]:scale-[0.97] [&:popover-open]:starting:opacity-0 [&:popover-open]:starting:scale-[0.97] [&_button]:flex [&_button]:w-full [&_button]:items-baseline [&_button]:justify-between [&_button]:gap-4 [&_button]:px-2.5 [&_button]:py-2 [&_button]:border-0 [&_button]:rounded-[4px] [&_button]:bg-transparent [&_button]:text-[color:var(--text)] [&_button]:font-inherit [&_button]:text-[13.5px] [&_button]:font-medium [&_button]:text-start [&_button]:cursor-pointer [&_button:hover]:bg-[var(--surface-2)] [&_button:focus-visible]:bg-[var(--surface-2)] [&_button_span]:text-[color:var(--text-faint)] [&_button_span]:text-[12px] [&_button_span]:font-normal [&_hr]:border-0 [&_hr]:border-t [&_hr]:border-[var(--border)] [&_hr]:my-1.5 [&_hr]:mx-1" popover="auto">
            <button type="button" data-export="preset" hidden={!exportEnabled}>Export for… <span>choose a destination</span></button>
            <hr hidden={!exportEnabled} />
            <button type="button" data-export="png">Download PNG <span>2× · light</span></button>
            <button type="button" data-export="png-dark">Download PNG <span>2× · dark</span></button>
            <button type="button" data-export="svg">Download SVG <span>follows reader's theme</span></button>
            <button type="button" data-export="pdf">Download PDF <span>vector · light</span></button>
            <button type="button" data-export="jpeg">Download JPEG <span>2× · light</span></button>
            <button type="button" data-export="docs">Copy for Google Docs <span>page-width PNG</span></button>
            <hr />
            <button type="button" data-export="copy-svg">Copy SVG markup</button>
            <button type="button" data-export="markdown">Copy Markdown snippet</button>
            <button type="button" data-export="mermaid">Copy as Mermaid <span>for GitHub, GitLab, Notion</span></button>
            <button type="button" data-export="mermaid-file">Download .mmd</button>
            <button type="button" data-export="source">Download .dg source</button>
            <hr className="share-only" hidden />
            <button type="button" data-export="share" className="share-only" hidden>Share link… <span>view only</span></button>
            <button type="button" data-export="unshare" className="share-only" hidden>Stop sharing</button>
          </div>
        </div>
        <aside className="history-panel absolute inset-y-12 inset-x-0 right-0 z-[6] grid grid-rows-[auto_minmax(0,1fr)_auto_auto] w-[min(320px,100%)] border-l border-[var(--border)] bg-[var(--surface)] shadow-[-12px_0_32px_-24px_var(--shadow-color)]" id="history-panel" aria-label="Version history" hidden>
          <div className="history-head flex items-center justify-between p-[10px_10px_10px_16px] border-b border-[var(--border)]">
            <h2 className="text-[13.5px] font-semibold">Version history</h2>
            <button className="icon-btn history-close" type="button" title="Close">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
              <span className="visually-hidden">Close version history</span>
            </button>
          </div>
          <ol className="version-list m-0 p-1.5 list-none overflow-auto"></ol>
          <div className="version-banner grid gap-2.5 p-[12px_14px] border-t border-[var(--border)] bg-[var(--accent-soft)] text-[13.5px]" hidden>
            <span className="version-banner-text font-[560]"></span>
            <div className="version-actions flex gap-2">
              <button className="btn version-back flex-1 h-8 text-[13px]" type="button">Back to current</button>
              <button className="btn btn-primary version-restore flex-1 h-8 text-[13px]" type="button">Restore</button>
            </div>
          </div>
          <p className="history-note p-[10px_16px_12px] border-t border-[var(--border)] text-[color:var(--text-faint)] text-[12px]">Saves within two minutes of each other become one version. The last 50 are kept.</p>
        </aside>
        <div className="preview-viewport relative overflow-auto overscroll-contain bg-[var(--bg)] cursor-grab focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)] focus-visible:outline-offset-[-2px] data-[panning]:cursor-grabbing" tabIndex={0} role="region" aria-label="Diagram preview">
          <div className="preview-surface grid place-items-center min-w-full min-h-full w-max p-8">
            <div className="preview-canvas relative block">
              <img className="preview-image block max-w-none rounded-[var(--radius-sm)] shadow-[0_0_0_1px_var(--border-strong)] select-none transition-opacity duration-150 [&:not([src])]:hidden" alt="" draggable={false} />
              <div className="handle-layer absolute inset-0 [.preview-pane[data-stale]_&]:hidden [img.preview-image:not([src])+&]:hidden" role="group" aria-label="Move nodes: drag, or focus one and use the arrow keys"></div>
            </div>
          </div>
          <div className="preview-empty absolute inset-0 grid place-items-center p-8 text-center text-[color:var(--text-faint)]" hidden>
            <p>Nothing to show yet. Start typing, or pick an example from the files list.</p>
          </div>
        </div>
        <div className="status-bar flex items-center gap-2 h-8 px-3 border-t border-[var(--border)] bg-[var(--surface)] text-[12.5px] text-[color:var(--text-muted)] min-w-0 whitespace-nowrap overflow-hidden data-[sync-error]:h-auto data-[sync-error]:min-h-8 data-[sync-error]:flex-wrap data-[sync-error]:overflow-visible data-[sync-error]:py-2 data-[sync-error]:gap-x-3 data-[sync-error]:gap-y-1.5">
          <span className="status-dot w-2 h-2 rounded-full bg-[var(--text-faint)] data-[state=ok]:bg-[var(--teal)] data-[state=error]:bg-[var(--danger)] data-[state=busy]:bg-[var(--amber)]" data-state="idle"></span>
          <span className="status-text overflow-hidden text-ellipsis">Loading…</span>
          <span className="toolbar-spacer flex-1"></span>
          <span className="save-state text-[color:var(--text-faint)] whitespace-nowrap data-[state=error]:text-[var(--danger)]" hidden></span>
          <AppLink className="allowance-link text-[var(--text)] underline-offset-3" href="/account" hidden>View daily allowance</AppLink>
          <button className="btn editor-retry" type="button" hidden onClick={() => restart((value) => value + 1)}>Retry loading workspace</button>
          <span className="status-hint text-[color:var(--text-faint)] max-[640px]:hidden max-[760px]:hidden">Drag nodes to move · double-click to unpin · <kbd>⌘</kbd><kbd>S</kbd> format · <kbd>Ctrl</kbd>+scroll zoom</span>
        </div>
      </section>
    </main>

    <dialog id="new-file-dialog" aria-labelledby="new-file-title">
      <form method="dialog" className="dialog-body new-file-form">
        <h2 id="new-file-title">New diagram</h2>
        <label className="field">
          File name
          <input name="name" required pattern="[A-Za-z0-9_\-./]+" placeholder="checkout-flow" autoComplete="off" />
          <span className="field-hint">Letters, numbers, dashes. <code>.dg</code> is added for you.</span>
        </label>
        <label className="field">
          Kind
          <select name="kind" className="kind-select"></select>
        </label>
        <div className="dialog-actions">
          <button className="btn" type="button" data-editor-command="new-file-dialog" onClick={() => command("new-file-dialog", "close")}>Cancel</button>
          <button className="btn btn-primary" type="submit" value="create">Create</button>
        </div>
      </form>
    </dialog>
    <dialog id="colors-dialog" className="w-[min(520px,calc(100%-32px))]" aria-labelledby="colors-title">
      <form method="dialog" className="dialog-body colors-form">
        <h2 id="colors-title">Colours</h2>
        <p className="field-hint">
          These go into the file as a <code>colors</code> block, so they travel with the diagram. Clear a colour to fall back to the theme.
        </p>
        {COLOR_GROUPS.map((group) => (
          <fieldset className="color-group" key={group}>
            <legend>{group}</legend>
            {COLOR_SLOTS.filter((slot) => slot.group === group).map((slot) => (
              <label className="color-slot" key={slot.slot}>
                <span className="color-slot-label">{slot.label}</span>
                <input className="color-input" type="color" data-color-slot={slot.slot} defaultValue={slot.fallback} aria-label={slot.label} />
                <button className="icon-btn color-clear" type="button" data-color-clear={slot.slot} title={`Use the theme's ${slot.label.toLowerCase()}`}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
                  <span className="visually-hidden">Use the theme's {slot.label.toLowerCase()}</span>
                </button>
              </label>
            ))}
          </fieldset>
        ))}
        <div className="dialog-actions">
          <button className="btn" type="button" data-editor-command="colors-dialog" onClick={() => command("colors-dialog", "close")}>Cancel</button>
          <button className="btn" type="button" data-colors-clear>Use theme colours</button>
          <button className="btn btn-primary" type="submit" value="apply">Apply</button>
        </div>
      </form>
    </dialog>
    <dialog id="import-dialog" aria-labelledby="import-title" className="wide-dialog w-[min(640px,calc(100%-32px))]">
      <form method="dialog" className="dialog-body import-form">
        <h2 id="import-title">Import a diagram</h2>
        <p className="field-hint">Paste or choose Mermaid, PlantUML, a draw.io file or D2. Anything that can’t be carried over is listed at the top of the new file; draw.io positions are kept as pins.</p>
        <label className="field">
          Format
          <select name="format" className="select import-format">
            <option value="">Detect automatically</option>
            <option value="mermaid">Mermaid</option>
            <option value="plantuml">PlantUML</option>
            <option value="drawio">draw.io</option>
            <option value="d2">D2</option>
          </select>
        </label>
        <label className="field">
          Diagram
          <textarea name="text" rows={12} required spellCheck={false} placeholder="sequenceDiagram&#10;  Alice->>Bob: Hello…"></textarea>
        </label>
        <label className="field">
          Or choose a file
          <input name="file" type="file" className="import-file" accept=".mmd,.mermaid,.md,.puml,.plantuml,.pu,.iuml,.wsd,.drawio,.dio,.xml,.d2,.txt" />
        </label>
        <label className="field">
          File name
          <input name="name" placeholder="imported" autoComplete="off" pattern="[A-Za-z0-9_\-./]*" />
        </label>
        <div className="dialog-actions">
          <button className="btn" type="button" data-editor-command="import-dialog" onClick={() => command("import-dialog", "close")}>Cancel</button>
          <button className="btn btn-primary" type="submit" value="import">Import</button>
        </div>
      </form>
    </dialog>
  </div>
  {exportSnapshot && exportRuntime ? <Suspense fallback={<p className="export-lazy-status fixed z-[1000] inset-auto bottom-4 right-4 p-[10px_14px] border border-[var(--border)] rounded-[var(--radius)] bg-[var(--surface)] text-[color:var(--text-muted)] shadow-[var(--shadow)] text-[13px]" role="status">Opening export options…</p>}>
    <ExportDialog
      snapshot={exportSnapshot}
      accountId={userId ?? "local-node"}
      runtime={exportRuntime}
      layoutOptimizer={layoutOptimizer}
      applyDirection={exportApply ?? undefined}
      returnFocus={exportReturnFocus}
      onDismiss={() => { setExportSnapshot(null); setExportReturnFocus(null); setExportApply(null); }}
    />
  </Suspense> : null}</>;
}

export function EditorPage() {
  usePageMeta("Editor · dg");
  const session = useSessionState();
  return <AuthGate allowLocal>{(user) => {
    const exportRuntime: ExportRuntime | null = session.status === "local"
      ? "local"
      : session.status === "signed-in" && session.user.id === user.id && session.v1 === true
        ? "cloud"
        : null;
    const layoutOptimizer = session.status === "local"
      ? true
      : session.status === "signed-in" && session.layoutOptimizer === true;
    return <Workbench key={user.id || "local"} userId={user.id || null} exportRuntime={exportRuntime} layoutOptimizer={layoutOptimizer} />;
  }}</AuthGate>;
}
export default EditorPage;