import type { Gate, RouteVerb } from './route-gate.js';
export type RouteHandler = (...args: unknown[]) => unknown;
export interface FieldDescriptorLike {
    kind?: string;
    type?: string;
    [key: string]: unknown;
}
export interface CompiledEntity {
    name: string;
    gate: Readonly<Record<RouteVerb, Gate>>;
    fields: Readonly<Record<string, FieldDescriptorLike>>;
    routes?: (r: unknown, entity: CompiledEntity) => unknown;
    bind?: (runtime: unknown) => unknown;
    runtime?: unknown;
    [key: string]: unknown;
}
export interface ImperativeRouteRecord {
    method: string;
    path: string;
    gate: Gate;
    handlers: readonly RouteHandler[];
}
export interface AutoLoad {
    param: string;
    entity: CompiledEntity;
    key: string;
}
export interface RouteRecord {
    method: string;
    path: string;
    gate: Gate;
    handlers?: readonly RouteHandler[];
    verb?: string;
    entity?: CompiledEntity;
    fieldName?: string;
    autoLoad?: AutoLoad;
}
type EntityOf = (value: unknown) => CompiledEntity;
interface MountableSubrouter {
    resolveRoutes(): Promise<unknown>;
    declarations: unknown[];
    routes: RouteRecord[];
}
interface MountableResolvable {
    resolveFor(entityOf: EntityOf): Promise<RouteRecord[]>;
}
type MountTarget = MountableSubrouter | MountableResolvable | CompiledEntity;
type Declaration = {
    kind: 'imperative';
    route: ImperativeRouteRecord;
} | {
    kind: 'resource';
} | {
    kind: 'handler';
    prefix: string;
    fn: RouteHandler;
} | {
    kind: 'mount';
    path: string;
    target: MountTarget;
    autoLoad: AutoLoad | null;
};
export interface Mountable {
    mergeParams: boolean;
    routes: RouteRecord[];
    declarations: Declaration[];
    mount(path: string, target: unknown): Mountable;
    use(path: string, target: unknown): Mountable;
    resource?(): Mountable;
    get(path: string, ...rest: unknown[]): Mountable;
    head(path: string, ...rest: unknown[]): Mountable;
    post(path: string, ...rest: unknown[]): Mountable;
    put(path: string, ...rest: unknown[]): Mountable;
    patch(path: string, ...rest: unknown[]): Mountable;
    delete(path: string, ...rest: unknown[]): Mountable;
    resolveRoutes(): Promise<RouteRecord[]>;
    _handlers?: {
        prefix: string;
        fn: RouteHandler;
    }[];
    [key: string]: unknown;
}
interface MakeMountableOptions {
    mergeParams?: boolean;
    entity?: CompiledEntity | null;
    base?: string;
    entityOf?: EntityOf;
}
declare function makeMountable({ mergeParams, entity, base, entityOf, }?: MakeMountableOptions): Mountable;
export { makeMountable };
