/** The real application: no simulated server in it (metro.config.cjs). */
export const demoFetch: ((path: string, init: { method: string; headers?: Record<string, string>; body?: string }) => Promise<Response>) | null = null;
export const DEMO_ACCOUNTS: { identifier: string; password: string; name: string; role: string }[] = [];
