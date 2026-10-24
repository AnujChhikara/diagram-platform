import type { Env } from './env.ts';
import { HttpError, isLocal } from './http.ts';
/** Publishing primitives are local-on and production-opt-in until release gates pass. */
export function v1Publishing(env: Env): boolean {
 return env.V1_PUBLISHING_ENABLED === 'true' || env.V1_PUBLISHING_ENABLED === undefined && isLocal(new URL(env.APP_URL));
}
export function requireV1Publishing(env: Env): void {
 if (!v1Publishing(env)) throw new HttpError(404, 'not found');
}
/** Layout optimization is local-on and production-off until its own release gate passes. */
export function layoutOptimizerEnabled(env: Env): boolean {
 if (env.LAYOUT_OPTIMIZER_ENABLED === 'true') return true;
 if (env.LAYOUT_OPTIMIZER_ENABLED !== undefined) return false;
 return env.APP_URL !== undefined && isLocal(new URL(env.APP_URL));
}
export function requireLayoutOptimizer(env: Env): void {
 if (!layoutOptimizerEnabled(env)) throw new HttpError(404, 'not found');
}
