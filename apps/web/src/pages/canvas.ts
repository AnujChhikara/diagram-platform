import { readPins, setPins, type PinPosition } from "@dg/dsl/pins";
import type { NodeHandle, RenderResult } from "../shared/api.ts";

const GRID = 8;
const KEY_STEP = 8;
const KEY_STEP_LARGE = 40;
const DRAG_THRESHOLD_PX = 3;

export type CanvasHost = {
  layer: HTMLElement;
  image: HTMLImageElement;
  scale: () => number;
  source: () => string;
  commit: (next: string, message?: string) => void;
  preview: (next: string) => Promise<RenderResult | undefined>;
  showLive: (result: RenderResult) => void;
};

type Drag = {
  handle: NodeHandle;
  element: HTMLElement;
  pointer: number;
  start: { x: number; y: number };
  origin: { x: number; y: number };
  moved: boolean;
  next?: string;
};

export type Canvas = { show: (result: RenderResult) => void; clear: () => void; dragging: () => boolean; layout: () => void; dispose: () => void };

function snap(value: number, free: boolean): number {
  return free ? Math.round(value) : Math.round(value / GRID) * GRID;
}

export function createCanvas(host: CanvasHost): Canvas {
  let disposed = false;
  let handles: NodeHandle[] = [];
  let offset = { x: 0, y: 0 };
  let drag: Drag | undefined;
  let inflight = false;
  let queued: string | undefined;

  const moves = (handle: NodeHandle, dx: number, dy: number, free: boolean): Map<string, PinPosition> => {
    const changes = new Map<string, PinPosition>();
    const pins = readPins(host.source());
    const base = pins.get(handle.id) ?? handle.pin;
    changes.set(handle.id, { x: snap(base.x + dx, free), y: snap(base.y + dy, free) });
    if (handle.descendants?.length) {
      const applied = { x: changes.get(handle.id)!.x - base.x, y: changes.get(handle.id)!.y - base.y };
      for (const id of handle.descendants) {
        const pin = pins.get(id);
        if (pin) changes.set(id, { x: pin.x + applied.x, y: pin.y + applied.y });
      }
    }
    return changes;
  };

  const sendPreview = async (next: string): Promise<void> => {
    if (inflight) {
      queued = next;
      return;
    }
    inflight = true;
    try {
      const result = await host.preview(next);
      if (!disposed && result?.svg && result.offset && drag) {
        host.showLive(result);
        const scale = host.scale();
        host.image.style.translate = `${(offset.x - result.offset.x) * scale}px ${(offset.y - result.offset.y) * scale}px`;
      }
    } finally {
      inflight = false;
      const pending = queued;
      queued = undefined;
      if (pending !== undefined && drag) void sendPreview(pending);
    }
  };

  const position = (element: HTMLElement, handle: NodeHandle): void => {
    const scale = host.scale();
    element.style.left = `${handle.x * scale}px`;
    element.style.top = `${handle.y * scale}px`;
    element.style.width = `${handle.width * scale}px`;
    element.style.height = `${handle.height * scale}px`;
  };

  const unpin = (handle: NodeHandle): void => {
    if (!handle.pinned) return;
    host.commit(setPins(host.source(), new Map([[handle.id, undefined]])), `Unpinned ${handle.label}`);
  };

  const element = (handle: NodeHandle): HTMLButtonElement => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "node-handle absolute p-0 border-0 rounded-[8px] bg-transparent cursor-grab outline outline-[1.5px] outline-dashed outline-transparent outline-offset-[3px] touch-none transition-[outline-color,background-color] duration-120 ease-[var(--ease-out)] motion-reduce:transition-none data-[group]:rounded-t-[10px] data-[group]:rounded-b-none data-[active]:cursor-grabbing data-[active]:outline-2 data-[active]:outline-[var(--accent)] data-[active]:bg-[color-mix(in_srgb,var(--accent)_8%,transparent)] focus-visible:outline-2 focus-visible:outline-[var(--accent)] hover:outline-[var(--accent)] [@media(hover:hover)_and_(pointer:fine)]:hover:outline-[var(--accent)] [.handle-layer[data-dragging]_&:not([data-active])]:invisible after:content-[''] after:absolute after:top-[-5px] after:right-[-5px] after:w-[9px] after:h-[9px] after:rounded-full after:bg-[var(--accent)] after:shadow-[0_0_0_2px_var(--bg)] after:opacity-0 after:scale-[0.6] after:transition-[opacity,transform] after:duration-120 after:ease-[var(--ease-out)] motion-reduce:after:transition-none data-[pinned]:after:opacity-[0.85] data-[pinned]:after:scale-100";
    button.dataset.id = handle.id;
    button.toggleAttribute("data-group", handle.group);
    button.toggleAttribute("data-pinned", handle.pinned);
    button.setAttribute("aria-label", `Move ${handle.label}${handle.pinned ? " (pinned; press Delete to unpin)" : ""}`);
    position(button, handle);
    button.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || !event.isPrimary) return;
      event.stopPropagation();
      event.preventDefault();
      button.focus({ preventScroll: true });
      button.setPointerCapture(event.pointerId);
      drag = { handle, element: button, pointer: event.pointerId, start: { x: event.clientX, y: event.clientY }, origin: { x: handle.x, y: handle.y }, moved: false };
    });
    button.addEventListener("pointermove", (event) => {
      if (!drag || drag.pointer !== event.pointerId) return;
      const dxScreen = event.clientX - drag.start.x;
      const dyScreen = event.clientY - drag.start.y;
      if (!drag.moved && Math.hypot(dxScreen, dyScreen) < DRAG_THRESHOLD_PX) return;
      if (!drag.moved) {
        drag.moved = true;
        host.layer.dataset.dragging = "";
        button.dataset.active = "";
      }
      const scale = host.scale();
      const changes = moves(handle, dxScreen / scale, dyScreen / scale, event.altKey);
      const target = changes.get(handle.id)!;
      const base = readPins(host.source()).get(handle.id) ?? handle.pin;
      button.style.translate = `${(target.x - base.x) * scale}px ${(target.y - base.y) * scale}px`;
      const next = setPins(host.source(), changes);
      if (next === drag.next) return;
      drag.next = next;
      void sendPreview(next);
    });
    const finish = (event: PointerEvent, cancelled: boolean): void => {
      if (!drag || drag.pointer !== event.pointerId) return;
      const done = drag;
      drag = undefined;
      queued = undefined;
      delete host.layer.dataset.dragging;
      delete button.dataset.active;
      if (cancelled || !done.moved || done.next === undefined) {
        button.style.translate = "";
        host.image.style.translate = "";
        return;
      }
      host.commit(done.next);
    };
    button.addEventListener("pointerup", (event) => finish(event, false));
    button.addEventListener("pointercancel", (event) => finish(event, true));
    button.addEventListener("dblclick", (event) => {
      event.stopPropagation();
      unpin(handle);
    });
    button.addEventListener("keydown", (event) => {
      const step = event.shiftKey ? KEY_STEP_LARGE : KEY_STEP;
      const delta: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
      if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        unpin(handle);
        return;
      }
      const move = delta[event.key];
      if (!move) return;
      event.preventDefault();
      event.stopPropagation();
      host.commit(setPins(host.source(), moves(handle, move[0], move[1], true)));
    });
    return button;
  };

  return {
    show(result) {
      if (disposed || drag) return;
      const focused = (document.activeElement as HTMLElement | null)?.dataset?.id;
      handles = result.handles ?? [];
      offset = result.offset ?? { x: 0, y: 0 };
      host.image.style.translate = "";
      host.layer.replaceChildren(...handles.map(element));
      if (focused !== undefined) host.layer.querySelector<HTMLElement>(`[data-id="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
    },
    dispose() {
      disposed = true;
      drag = undefined;
      queued = undefined;
      handles = [];
      host.layer.replaceChildren();
      delete host.layer.dataset.dragging;
      host.image.style.translate = "";
    },
    clear() {
      handles = [];
      host.layer.replaceChildren();
    },
    dragging: () => drag !== undefined,
    layout() {
      for (const child of host.layer.children) {
        const handle = handles.find((item) => item.id === (child as HTMLElement).dataset.id);
        if (handle) position(child as HTMLElement, handle);
      }
    },
  };
}
