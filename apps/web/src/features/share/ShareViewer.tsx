import { useEffect, useId, useRef, useState } from "react";
import { onSchemeChange, renderedScheme } from "../../shared/theme.ts";

export type ViewerTheme = "auto" | "light" | "dark";
export type ShareViewerProps = {
  fetchSvg: (theme: ViewerTheme, signal?: AbortSignal) => Promise<string | null | undefined>;
  fallbackUrl: string;
  title: string;
  kindName: string;
  large?: boolean;
  initialTheme?: ViewerTheme;
  themeLocked?: boolean;
  onThemeChange?: (theme: ViewerTheme) => void;
};
type State =
  | { status: "loading" }
  | { status: "ready"; url: string; width: number; height: number }
  | { status: "error" | "denied" | "revoked"; message: string };
const MAX_SVG_LENGTH = 8 * 1024 * 1024;
const STEPS = [0.1, 0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.25, 1.5, 2, 3, 4, 6, 8];
const clamp = (n: number) => Math.min(8, Math.max(0.05, n));

/** SVG stays in an image context: its markup never joins the application's DOM. */
function dimensions(svg: string) {
  if (svg.length > MAX_SVG_LENGTH) throw new Error("This diagram is too large for the interactive viewer.");
  const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
  const root = doc.documentElement;
  if (root.localName !== "svg" || doc.querySelector("parsererror")) throw new Error("The diagram file is not readable.");
  const box = root.getAttribute("viewBox")?.trim().split(/[\s,]+/).map(Number);
  const width = box?.length === 4 ? box[2]! : Number(root.getAttribute("width"));
  const height = box?.length === 4 ? box[3]! : Number(root.getAttribute("height"));
  if (![width, height].every((v) => Number.isFinite(v) && v > 0)) throw new Error("The diagram has invalid dimensions.");
  return { width, height };
}

export function ShareViewer({ fetchSvg, fallbackUrl, title, kindName, large, initialTheme = "auto", themeLocked = false, onThemeChange }: ShareViewerProps) {
  const figure = useRef<HTMLElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const caption = useId();
  const [state, setState] = useState<State>({ status: "loading" });
  const [theme, setTheme] = useState<ViewerTheme>(initialTheme);
  const [scheme, setScheme] = useState(renderedScheme);
  const [zoom, setZoom] = useState<number | "fit">("fit");
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [size, setSize] = useState({ width: 640, height: 400 });
  const [fallback, setFallback] = useState(false);
  const [fallbackFailed, setFallbackFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [notice, setNotice] = useState("");
  const effectiveTheme = theme === "auto" ? scheme : theme;
  useEffect(() => onSchemeChange(setScheme), []);
  useEffect(() => { onThemeChange?.(effectiveTheme); }, [effectiveTheme, onThemeChange]);
  useEffect(() => {
    const abort = new AbortController();
    let url: string | undefined;
    setState({ status: "loading" });
    setFallback(false);
    setFallbackFailed(false);
    void (async () => {
      try {
        const svg = await fetchSvg(effectiveTheme, abort.signal);
        if (abort.signal.aborted) return;
        if (!svg) throw new Error("Interactive view is not available.");
        const bounds = dimensions(svg);
        url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
        setZoom("fit"); setPan({ x: 0, y: 0 });
        setState({ status: "ready", url, ...bounds });
      } catch (error) {
        if (abort.signal.aborted) return;
        const status = (error as { status?: number }).status;
        setState({ status: status === 401 || status === 403 ? "denied" : status === 404 || status === 410 ? "revoked" : "error", message: error instanceof Error ? error.message : "Could not load the diagram." });
      }
    })();
    return () => { abort.abort(); if (url) URL.revokeObjectURL(url); };
  }, [fetchSvg, effectiveTheme, retry]);

  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const measure = () => {
      const rect = element.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) setSize({ width: rect.width, height: rect.height });
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const fit = state.status === "ready" ? Math.min(1.5, Math.max(1, size.width - 48) / state.width, Math.max(1, size.height - 48) / state.height) : 1;
  const current = zoom === "fit" ? fit : zoom;
  const reset = () => { setZoom("fit"); setPan({ x: 0, y: 0 }); };
  const stepZoom = (direction: number) => setZoom(clamp(direction > 0 ? STEPS.find((v) => v > current + 0.001) ?? 8 : [...STEPS].reverse().find((v) => v < current - 0.001) ?? 0.05));
  const zoomRef = useRef(current); zoomRef.current = current;
  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      setZoom(clamp(zoomRef.current * Math.exp(-event.deltaY * 0.01)));
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, []);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || state.status !== "ready" || fallback) return;
    event.preventDefault(); event.currentTarget.focus();
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const pointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const before = [...pointers.current.values()];
    const old = pointers.current.get(event.pointerId);
    if (!old) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const after = [...pointers.current.values()];
    if (before.length === 2 && after.length === 2) {
      const a = before[0]!, b = before[1]!, c = after[0]!, d = after[1]!;
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      if (distance > 0) setZoom(clamp(current * Math.hypot(c.x - d.x, c.y - d.y) / distance));
      setPan((p) => ({ x: p.x + (c.x + d.x - a.x - b.x) / 2, y: p.y + (c.y + d.y - a.y - b.y) / 2 }));
    } else if (before.length === 1) setPan((p) => ({ x: p.x + event.clientX - old.x, y: p.y + event.clientY - old.y }));
  };
  const pointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(event.pointerId);
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };
  const fullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (figure.current?.requestFullscreen) await figure.current.requestFullscreen();
      else setNotice("Fullscreen is unavailable in this browser.");
    } catch { setNotice("Fullscreen could not be opened."); }
  };
  const keyboard = (event: React.KeyboardEvent) => {
    if (state.status !== "ready" || event.target !== viewport.current) return;
    if (["+", "="].includes(event.key)) stepZoom(1);
    else if (event.key === "-") stepZoom(-1);
    else if (event.key === "0") reset();
    else if (event.key.toLowerCase() === "f") void fullscreen();
    else if (event.key.startsWith("Arrow")) {
      const step = event.shiftKey ? 40 : 16;
      setPan((p) => ({ x: p.x + (event.key === "ArrowLeft" ? step : event.key === "ArrowRight" ? -step : 0), y: p.y + (event.key === "ArrowUp" ? step : event.key === "ArrowDown" ? -step : 0) }));
    } else return;
    event.preventDefault();
  };
  const available = state.status === "ready" && !fallback;
  return <figure ref={figure} className="share-canvas" aria-labelledby={caption}>
    <figcaption className="visually-hidden" id={caption}>{kindName}: {title}</figcaption>
    <div className="viewer-toolbar" role="group" aria-label="Diagram view controls">
      <div className="viewer-tool-group">
        <button className="btn btn-ghost" aria-label="Zoom out" disabled={!available} onClick={() => stepZoom(-1)}>−</button>
        <button className="btn btn-ghost viewer-zoom-label" aria-label="Fit to screen" disabled={!available} onClick={reset}>{zoom === "fit" ? "Fit" : `${Math.round(current * 100)}%`}</button>
        <button className="btn btn-ghost" aria-label="Zoom in" disabled={!available} onClick={() => stepZoom(1)}>+</button>
        <button className="btn btn-ghost" aria-label="Fullscreen" onClick={() => void fullscreen()}>⛶</button>
      </div>
      <label className="viewer-theme">Theme <select aria-label="Diagram theme" disabled={themeLocked} value={theme} onChange={(event) => { const next = event.target.value as ViewerTheme; setTheme(next); }}>
        <option value="auto">Auto</option><option value="light">Light</option><option value="dark">Dark</option>
      </select></label>
    </div>
    <div ref={viewport} className="viewer-viewport" role="group" tabIndex={0} aria-label={`${kindName}: ${title}`} onKeyDown={keyboard} onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={pointerUp} onLostPointerCapture={pointerUp}>
      {state.status === "loading" ? <div className="viewer-state" role="status"><span className="viewer-spinner" aria-hidden="true" /><p>Loading diagram…</p></div>
      : fallback ? <div className="viewer-state">{fallbackFailed ? <p role="alert">The static image is unavailable. Try reloading the diagram.</p> : <img className="viewer-fallback" src={fallbackUrl} alt={`${kindName}: ${title}`} onError={() => setFallbackFailed(true)} />}<button className="btn" onClick={() => { setFallback(false); setRetry((n) => n + 1); }}>Retry interactive view</button></div>
      : state.status === "ready" ? <img className="viewer-image" src={state.url} alt={`${kindName}: ${title}`} draggable={false} width={state.width} height={state.height} style={{ width: state.width, height: state.height, transform: `translate(-50%, -50%) translate(${pan.x}px, ${pan.y}px) scale(${current})` }} onError={() => setState({ status: "error", message: "The diagram image could not be displayed." })} />
      : <div className="viewer-state" role="alert"><p className="viewer-state-title">{state.status === "denied" ? "Access denied" : state.status === "revoked" ? "This link no longer works" : "Could not load the diagram"}</p><p>{state.message}</p>{state.status === "error" && <button className="btn" onClick={() => setFallback(true)}>Show static image</button>}<button className="btn" onClick={() => setRetry((n) => n + 1)}>Retry</button></div>}
    </div>
    <div className="viewer-help"><span>{(large || state.status === "ready" && state.width * state.height > 4_000_000) ? "Large diagram · " : ""}Focus diagram: + / − zoom · 0 fit · arrows pan · F fullscreen</span>{state.status === "ready" && <button className="btn btn-ghost" onClick={() => setFallback((v) => !v)}>{fallback ? "Interactive view" : "Static image"}</button>}</div>
    {notice && <p role="status">{notice}</p>}
  </figure>;
}
