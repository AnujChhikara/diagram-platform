export type Job =
  | { type: "render"; diagramId: string; version: number }
  | { type: "purge"; prefix: string }
  | { type: "prune"; diagramId: string; userId: string }
  | { type: "delivery-cleanup"; limit?: number }
  | { type: "cleanup-deliveries"; limit?: number };

export type Env = {
  API_RATE_LIMITER: RateLimit;
  WRITE_RATE_LIMITER: RateLimit;
  AUTH_RATE_LIMITER: RateLimit;
  EXPORT_RATE_LIMITER: RateLimit;
  DB: D1Database;
  BUCKET: R2Bucket;
  JOBS: Queue<Job>;
  ASSETS: Fetcher;
  APP_URL: string;
  V1_PUBLISHING_ENABLED?: string;
  LAYOUT_OPTIMIZER_ENABLED?: string;
  SESSION_SECRET: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  ADMIN_EMAIL?: string;
  ADMIN_PASSWORD?: string;
  DELIVERY_TOKEN_KEYS?: string;
  DELIVERY_TOKEN_KEY_VERSION?: string;
};

export type User = { id: string; email: string; name: string | null; avatarUrl: string | null; isAdmin?: boolean };
