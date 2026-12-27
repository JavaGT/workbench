import type { router } from "../router-factory.ts";
import { requireUser } from "../route-gate.ts";
import type { AccessRequestApi } from "./access-request.ts";
import type { AuthRequest, AuthResponse, AuthNext } from "./route-types.ts";

export function accessRequestRoutes(
  s: ReturnType<typeof router>,
  api: AccessRequestApi,
): void {
  const sendError = (next: AuthNext, error: unknown) => {
    const e = error as { status?: number; message?: string };
    next({ status: e.status ?? 500, message: e.message });
  };
  s.post(
    "/access-request/create",
    requireUser(),
    async (req: AuthRequest, res: AuthResponse, next: AuthNext) => {
      try {
        res.status(201).json(
          await api.createAccessRequest({
            ...(req.body as {
              targetEntity: string;
              targetId: string;
              role: string;
            }),
            principal: req.principal,
          }),
        );
      } catch (error) {
        sendError(next, error);
      }
    },
  );
  s.get(
    "/access-request",
    requireUser(),
    async (req: AuthRequest, res: AuthResponse, next: AuthNext) => {
      try {
        res.json(
          await api.listAccessRequests({
            targetEntity: String(req.query.targetEntity ?? ""),
            targetId: String(req.query.targetId ?? ""),
            principal: req.principal,
          }),
        );
      } catch (error) {
        sendError(next, error);
      }
    },
  );
  s.post(
    "/access-request/:id/approve",
    requireUser(),
    async (req: AuthRequest, res: AuthResponse, next: AuthNext) => {
      try {
        const body = (req.body ?? {}) as { targetEntity?: string; targetId?: string };
        await api.approveAccessRequest({
          id: String(req.params.id),
          targetEntity: String(body.targetEntity ?? ""),
          targetId: String(body.targetId ?? ""),
          principal: req.principal,
        });
        res.sendStatus(204);
      } catch (error) {
        sendError(next, error);
      }
    },
  );
  s.post(
    "/access-request/:id/decline",
    requireUser(),
    async (req: AuthRequest, res: AuthResponse, next: AuthNext) => {
      try {
        const body = (req.body ?? {}) as { targetEntity?: string; targetId?: string };
        await api.declineAccessRequest({
          id: String(req.params.id),
          targetEntity: String(body.targetEntity ?? ""),
          targetId: String(body.targetId ?? ""),
          principal: req.principal,
        });
        res.sendStatus(204);
      } catch (error) {
        sendError(next, error);
      }
    },
  );
}
