import type { Env } from './env.ts';
import { HttpError, isLocal } from './http.ts';
/** Publishing primitives are local-on and production-opt-in until release gates pass. */
export function v1Publishing(env: Env): boolean {
 return env.V1_PUBLISHING_ENABLED === 'true' || env.V1_PUBLISHING_ENABLED === undefined && isLocal(new URL(env.APP_URL));
}
export function requireV1Publishing(env: Env): void {
 if (!v1Publishing(env)) throw new HttpError(404, 'not found');
}
