// Request, response and next-callback types shared by the auth route modules.

import type { Principal } from '../principal.ts';
import type { ResponseFacade } from '../http-response-factory.ts';

export interface AuthRequest {
  body: Record<string, unknown> | null | undefined;
  params: Record<string, string>;
  query: Record<string, string>;
  principal: Principal;
  headers: { cookie?: string; authorization?: string };
}

export type AuthResponse = ResponseFacade;
export type AuthNext = (err?: unknown) => void;
