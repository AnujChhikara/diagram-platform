/** Resources belong to a single route entry, including late asynchronous results. */
export class EditorLifetime {
  active = true;
  readonly controller = new AbortController();
  private cleanups: (() => void)[] = [];
  private timers = new Set<ReturnType<typeof setTimeout>>();

  own(cleanup: () => void): void {
    if (this.active) this.cleanups.push(cleanup);
    else cleanup();
  }

  listen<K extends keyof (HTMLElementEventMap & DocumentEventMap)>(target: EventTarget, type: K, handler: (event: (HTMLElementEventMap & DocumentEventMap)[K]) => void, options?: boolean | AddEventListenerOptions): void {
    if (!this.active) return;
    const listener: EventListener = (event) => {
      if (this.active) handler(event as (HTMLElementEventMap & DocumentEventMap)[K]);
    };
    target.addEventListener(type, listener, options);
    // Rebuilt file/problem rows can be collected before the route ends.
    const targetRef = new WeakRef(target);
    const listenerRef = new WeakRef(listener);
    this.own(() => {
      const current = listenerRef.deref();
      if (current) targetRef.deref()?.removeEventListener(type, current, options);
    });
  }

  later(callback: () => void, delay: number): ReturnType<typeof setTimeout> {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      if (this.active) callback();
    }, delay);
    if (this.active) this.timers.add(timer);
    else clearTimeout(timer);
    return timer;
  }

  cancel(timer: ReturnType<typeof setTimeout> | undefined): void {
    clearTimeout(timer);
    if (timer !== undefined) this.timers.delete(timer);
  }

  async wait<T>(promise: Promise<T> | T): Promise<T> {
    const result = await promise;
    if (!this.active) throw new DOMException("Editor disposed", "AbortError");
    return result;
  }

  dispose(): void {
    if (!this.active) return;
    this.active = false;
    this.controller.abort();
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
    for (const cleanup of this.cleanups.splice(0).reverse()) cleanup();
  }
}
