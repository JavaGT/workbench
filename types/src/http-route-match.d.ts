export type RouteParams = Record<string, string>;
export interface RouteDefinition {
    method: string;
    path: string;
    [key: string]: unknown;
}
export type RouteMatch = {
    route: RouteDefinition;
    params: RouteParams;
} | {
    route: null;
    params: null;
    pathMatched: boolean;
};
export declare function matchRoute(routes: readonly RouteDefinition[], method: string, pathname: string): RouteMatch;
