// Authored public declaration authority for the `workbench/client` entry point.
//
// Split from the formerly hand-written root `client.d.ts`. `scripts/generate-dts.mjs`
// emits the published declaration from this module graph. A later B1 slice
// replaces the restatements with references to the browser implementation.

export interface AuthClientConfig {
  baseUrl: string;
  fetchImpl?: typeof globalThis.fetch;
}

export interface LoginResult {
  user: { id: string; username: string };
}

export interface AuthClient {
  register(username: string, password: string): Promise<LoginResult>;
  login(username: string, password: string): Promise<LoginResult>;
  logout(): Promise<{ ok: boolean }>;
}

export declare function createAuthClient(config?: AuthClientConfig): AuthClient;

// ---------------------------------------------------------------------------
// createQueryClient — authorized query-family and search HTTP calls (#312)
// ---------------------------------------------------------------------------
