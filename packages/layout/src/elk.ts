import ElkBundle from "elkjs/lib/elk.bundled.js";
import type { ELK } from "elkjs/lib/elk-api.js";

const ElkConstructor = ElkBundle as unknown as new () => ELK;

let instance: ELK | undefined;

function withoutWorkerScope<T>(create: () => T): T {
  const scope = globalThis as { self?: unknown };
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "self");
  if ("document" in globalThis || !descriptor?.configurable) return create();
  delete scope.self;
  try {
    return create();
  } finally {
    Object.defineProperty(globalThis, "self", descriptor);
  }
}

export function elk(): ELK {
  instance ??= withoutWorkerScope(() => new ElkConstructor());
  return instance;
}
