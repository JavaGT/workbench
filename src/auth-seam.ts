// Core seam for the auth plugin. This module is core-owned and imports
// nothing from src/auth/: the auth product (entities, routes, session
// principals, membership compilation, invitation admission) registers
// ONE implementation here via registerAuthPlugin, engaged by importing
// the package entries that load the plugin assembly. Core call sites
// (app assembly, kernel admission, HTTP/fetch principal resolution,
// entity compile/CRUD) consult this seam instead of importing plugin
// modules, and fail closed (named throw or deny) when no plugin is
// engaged — never silently permissive.

import type { Principal } from './principal.ts';

export interface AuthPlugin {
  /** Framework entity declarations always registered by the kernel (User, Session, ...). */
  frameworkEntities: readonly any[];
  /** Entity name the invitation admission hooks govern. */
  invitationEntityName: string;
  sessionEntityName: string;
  /** Mount auth routes + register auth entities on the app (app.auth() body minus the db check). */
  engageAuth(app: any, options: any): void;
  /** Session-cookie principal resolver factory for an app. */
  createSessionPrincipalResolver(app: any): (req: any) => Principal;
  /** Bearer API-key principal resolver factory for an app. */
  createApiKeyPrincipalResolver(app: any): (req: any) => Principal;
  /** Extract the session token from a request's session cookie (rate-limit keying). `cookieName` defaults to `sid`. */
  sessionTokenOf(req: any, cookieName?: string): unknown;
  /** Compile a membership declaration into grant + checks. */
  compileMembershipAuthz(entityName: string, fields: Record<string, any>, config: any): any;
  admitsInvitationAcceptance(args: { event: any; principal: any }): boolean;
  admitsInvitationRemoval(principal: any, id: unknown): boolean;
  admitInvitationCreation(args: any): boolean | Promise<boolean>;
  isInvitationCreationAuthority(principal: any): boolean;
}

var authPluginState: AuthPlugin | undefined;

export function registerAuthPlugin(plugin: AuthPlugin): void {
  if (!plugin || typeof plugin !== 'object'
    || !Array.isArray(plugin.frameworkEntities)
    || typeof plugin.invitationEntityName !== 'string' || plugin.invitationEntityName.length === 0
    || typeof plugin.sessionEntityName !== 'string' || plugin.sessionEntityName.length === 0
    || typeof plugin.engageAuth !== 'function') {
    throw new TypeError('auth plugin requires frameworkEntities, invitationEntityName, sessionEntityName, and engageAuth');
  }
  // Every seam method must be present: helpers call them unguarded, so a
  // partial plugin must fail here with a named error, not later as an
  // opaque TypeError inside a resolver.
  for (const key of ['createSessionPrincipalResolver', 'createApiKeyPrincipalResolver', 'sessionTokenOf', 'compileMembershipAuthz', 'admitsInvitationAcceptance', 'admitsInvitationRemoval', 'admitInvitationCreation', 'isInvitationCreationAuthority'] as const) {
    if (typeof plugin[key] !== 'function') {
      throw new TypeError(`auth plugin is missing required method '${key}'`);
    }
  }
  if (authPluginState === plugin) return;
  if (authPluginState !== undefined) {
    throw new Error('auth plugin is already registered');
  }
  authPluginState = plugin;
}

export function authPlugin(): AuthPlugin | undefined {
  return authPluginState;
}

/** Framework entity declarations from the engaged plugin (empty when unengaged). */
export function frameworkEntities(): readonly any[] {
  return authPluginState?.frameworkEntities ?? [];
}

export function invitationEntityName(): string | undefined {
  return authPluginState?.invitationEntityName;
}

export function sessionEntityName(): string | undefined {
  return authPluginState?.sessionEntityName;
}

/** Engage auth on the app via the plugin. Throws when unengaged (fail closed). */
export function engageAuthViaPlugin(app: any, options: any): void {
  if (!authPluginState) {
    throw new Error('auth plugin is not engaged; import the package entry (workbench) that loads it');
  }
  authPluginState.engageAuth(app, options);
}

/** Session principal resolver for an app, or undefined when unengaged (anonymous default stands). */
export function sessionPrincipalResolverForApp(app: any): ((req: any) => Principal) | undefined {
  return authPluginState?.createSessionPrincipalResolver(app);
}

/** API-key principal resolver for an app, or undefined when unengaged. */
export function apiKeyPrincipalResolverForApp(app: any): ((req: any) => Principal) | undefined {
  return authPluginState?.createApiKeyPrincipalResolver(app);
}

/** Session token for rate-limit keying; undefined when unengaged. */
export function sessionTokenForRateLimit(req: any, cookieName?: string): unknown {
  return authPluginState?.sessionTokenOf(req, cookieName);
}

/**
 * The session cookie name the auth engagement set for this app, or undefined
 * when auth is not engaged or kept the default (`sid`).
 */
export function sessionCookieNameForApp(app: any): string | undefined {
  return app?._authSessionCookieName;
}

/** Compile membership via the plugin. Throws when unengaged (fail closed). */
export function compileMembershipViaPlugin(entityName: string, fields: Record<string, any>, config: any): any {
  if (!authPluginState) {
    throw new Error('membership() requires the auth plugin engaged; import the package entry (workbench) that loads it');
  }
  return authPluginState.compileMembershipAuthz(entityName, fields, config);
}

export function admitsInvitationAcceptanceViaPlugin(args: { event: any; principal: any }): boolean {
  return authPluginState?.admitsInvitationAcceptance(args) ?? false;
}

export function admitsInvitationRemovalViaPlugin(principal: any, id: unknown): boolean {
  return authPluginState?.admitsInvitationRemoval(principal, id) ?? false;
}

export function admitInvitationCreationViaPlugin(args: any): boolean | Promise<boolean> {
  return authPluginState?.admitInvitationCreation(args) ?? false;
}

export function isInvitationCreationAuthorityViaPlugin(principal: any): boolean {
  return authPluginState?.isInvitationCreationAuthority(principal) ?? false;
}
