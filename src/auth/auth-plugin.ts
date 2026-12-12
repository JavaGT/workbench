// Auth plugin assembly: registers the auth product (entities, routes,
// session/API-key principals, membership compilation, invitation
// admission) into the core auth seam (src/auth-seam.ts). Engaged by
// importing this module from the package entries (index, server,
// internal). Core modules never import this file or src/auth/*
// directly; they consult the seam and fail closed when unengaged.

import { registerAuthPlugin } from '../auth-seam.ts';
import { config } from '../config.ts';
import { User, Session, Inbox, Credential, Invitation, ApiKey, TwoFactor } from './entities.ts';
import { authRoutes } from './routes.ts';
import { sessionPrincipalOf, apiKeyPrincipalOf, sessionTokenOf } from './session.ts';
import { compileMembershipAuthz } from './membership.ts';
import { admitInvitationAcceptance, admitsInvitationRemoval } from './invitation-acceptance-authority.ts';
import { admitInvitationCreation, isInvitationCreationAuthority } from './invitation.ts';

registerAuthPlugin({
  frameworkEntities: [User, Session, Inbox, Credential, Invitation, ApiKey, TwoFactor],
  invitationEntityName: Invitation.name,
  sessionEntityName: Session.name,

  engageAuth(app: any, options: any) {
    const authEntities = Object.fromEntries(
      [User, Session, Credential, Invitation, ApiKey, TwoFactor]
        .map((declaration) => [declaration.name, app.entity(declaration)]),
    );
    app.mount('/auth', authRoutes({
      secure: app.config.env === 'production',
      identifyBy: options.identifyBy,
      minimumPasswordLength: options.minimumPasswordLength,
      entities: authEntities,
      db: app.db,
    } as any));
    if (app.config.sessionDurationMs !== config.sessionDurationMs) {
      app._sessionSchedule = Object.freeze({
        ...Session.schedule,
        remove: Object.freeze({ ...Session.schedule.remove, delay: app.config.sessionDurationMs }),
      });
    }
  },

  createSessionPrincipalResolver(app: any) {
    return sessionPrincipalOf(app.db, app.config?.sessionDurationMs === undefined ? {} : { durationMs: app.config.sessionDurationMs });
  },

  createApiKeyPrincipalResolver(app: any) {
    return apiKeyPrincipalOf(app.db);
  },

  sessionTokenOf(req: any) {
    return sessionTokenOf(req);
  },

  compileMembershipAuthz(entityName: string, fields: Record<string, any>, membershipConfig: any) {
    return compileMembershipAuthz(entityName, fields, membershipConfig);
  },

  admitsInvitationAcceptance(args: { event: any; principal: any }) {
    return admitInvitationAcceptance(args as never);
  },

  admitsInvitationRemoval(principal: any, id: unknown) {
    return admitsInvitationRemoval(principal, id);
  },

  admitInvitationCreation(args: any) {
    return admitInvitationCreation(args as never);
  },

  isInvitationCreationAuthority(principal: any) {
    return isInvitationCreationAuthority(principal);
  },
});
