export declare const ROUTE_VERBS: readonly ['list', 'read', 'create', 'update', 'remove'];
export type RouteVerb = (typeof ROUTE_VERBS)[number];
export interface PrincipalLike {
    type: string;
    [k: string]: unknown;
}
declare const GATE_BRAND: unique symbol;
export type Gate = ((principal: PrincipalLike) => boolean) & {
    [GATE_BRAND]: true;
};
export declare function isGate(value: unknown): value is Gate;
export declare function requireUser(): Gate;
export declare function allowAnonymous(): Gate;
export type RouteGateDeclaration = Partial<Record<RouteVerb, Gate>>;
export declare function resolveRouteGate(declared?: RouteGateDeclaration): Readonly<Record<RouteVerb, Gate>>;
export declare function routeGateFor(resolvedGate: Readonly<Record<RouteVerb, Gate>>, verb: string, principal: PrincipalLike): boolean;
export {};
