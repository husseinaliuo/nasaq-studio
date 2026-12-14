/** Types shared by the API and the React app. No runtime-specific code here. */

export const APP_ENVS = ['development', 'staging', 'production'] as const;
export type AppEnv = (typeof APP_ENVS)[number];

export type ServiceStatus = 'ok' | 'down';

export interface HealthResponse {
  ok: boolean;
  env: AppEnv;
  checks: {
    database: ServiceStatus;
    storage: ServiceStatus;
  };
  /** How many D1 migrations have been applied in this environment. */
  migrations: number;
}

/** API errors carry a code only. The app turns the code into Arabic text. */
export interface ApiError {
  error: { code: 'NOT_FOUND' | 'INTERNAL' };
}

export function toAppEnv(value: string | undefined): AppEnv {
  return APP_ENVS.find((env) => env === value) ?? 'development';
}
