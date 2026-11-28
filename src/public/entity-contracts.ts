// Authored public contract vocabulary consumed by the client and root entries.
//
// Moved verbatim from the formerly hand-written root `index.d.ts` so the client
// declaration can be generated from authored TypeScript. A later B1 slice
// re-points these at the implementation modules they mirror.

import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Principal } from './core-contracts.ts';

declare const queryPredicateBrand: unique symbol;

export interface HandlerReq {
  body: Record<string, unknown>;
  params: Record<string, string>;
  query: Record<string, string>;
  principal: Principal;
  raw: IncomingMessage;
  headers: IncomingMessage['headers'];
  method: string;
  url: string;
  [key: string]: unknown;
}

export interface HandlerRes {
  status(code: number): this;
  json(value: unknown): this;
  send(value?: unknown): this;
  sendStatus(code: number): this;
  render(name: string, data?: Record<string, unknown>): this;
  stream(
    response: Response | ReadableStream<Uint8Array>,
    options?: { buffering?: boolean },
  ): Promise<this>;
  raw: ServerResponse;
}

export type Handler = (
  req: HandlerReq,
  res: HandlerRes,
  next?: (error?: unknown) => void,
) => void | Promise<void>;

export type Gate = (principal: Principal) => boolean;

export interface EntityTarget {
  readonly name: string;
}

export interface RouteBuilder {
  get(path: string, ...handlers: Array<Gate | Handler>): this;
  post(path: string, ...handlers: Array<Gate | Handler>): this;
  patch(path: string, ...handlers: Array<Gate | Handler>): this;
  delete(path: string, ...handlers: Array<Gate | Handler>): this;
  mount(path: string, target: EntityTarget | RouteBuilder | Handler): this;
  use(path: string, target: EntityTarget | RouteBuilder | Handler): this;
}

export interface EntityRouteBuilder extends RouteBuilder {
  resource(): this;
}

/** How a declared field treats absence: required columns always project; optional ones may be missing/null. */
export type FieldMode = 'required' | 'optional';

export interface FieldDescriptor<Value = unknown, Mode extends FieldMode = 'required'> {
  readonly kind: string;
  readonly type?: string;
  readonly target?: string | WorkbenchEntity;
  readonly access?: (context: unknown) => unknown;
  can(check: (context: unknown) => unknown): FieldDescriptor<Value, Mode>;
  readonly __value?: Value;
  readonly __mode?: Mode;
  readonly [property: string]: unknown;
}

export interface QueryPredicate {
  readonly [queryPredicateBrand]: true;
}

export interface FieldHandle<Value = unknown, Key extends PropertyKey = string, Mode extends FieldMode = 'required'> {
  readonly fieldName: Key;
  /** Type-level only (never set at runtime): carries the projected value/absence mode for declaration-derived shapes. */
  readonly __value?: Value;
  readonly __mode?: Mode;
  is(value: Value): QueryPredicate;
  in(values: readonly Value[]): QueryPredicate;
  isNull(): QueryPredicate;
  gte(value: Value): QueryPredicate;
  lte(value: Value): QueryPredicate;
  matches(query: string): QueryPredicate;
}

export type EntityFields<Row extends object> = Readonly<{
  [Key in keyof Row]-?: FieldHandle<Row[Key], Key, undefined extends Row[Key] ? 'optional' : 'required'>;
}> & Readonly<{ id: FieldHandle<string, 'id'> }>;

declare class CapabilityToken<Name extends string> {
  readonly capability: Name;
  #brand: Name;
}

export type Capability<Name extends string = string> = CapabilityToken<Name>;

export interface ActionHandle<Payload = Record<string, unknown>> {
  readonly brand: 'action';
  readonly type: string;
  readonly __payload?: Payload;
}

export interface EventHandle<State = unknown, Payload = Record<string, unknown>> {
  readonly brand: 'event';
  readonly type: string;
  readonly reduce: (state: State, payload: Payload) => State;
}

export type ApplicationHttpCrudVerb = 'create' | 'update' | 'remove';

export interface WorkbenchEntity<Row extends object = Record<string, unknown>> {
  readonly name: string;
  readonly fields: Readonly<Record<string, FieldDescriptor<unknown, FieldMode>>>;
  readonly indexes: readonly EntityIndexDeclaration<Row>[];
  readonly field: EntityFields<Row>;
  readonly verbs: Readonly<Record<string, ActionHandle | EventHandle>>;
  readonly routes?: (routes: EntityRouteBuilder, entity: BoundWorkbenchEntity<Row>) => unknown | Promise<unknown>;
  readonly applicationHttpActions?: readonly ApplicationHttpCrudVerb[];
  readonly [member: string]: unknown;
}

export type EntityIndexFields<Row extends object> = readonly [keyof Row & string, keyof Row & string, ...(keyof Row & string)[]];

export interface EntityIndexDeclaration<Row extends object> {
  readonly fields: EntityIndexFields<Row>;
  readonly unique: boolean;
}

type SelectedKeys<Row extends object, Fields extends readonly FieldHandle<any, any>[]> =
  Extract<Fields[number] extends FieldHandle<any, infer Key> ? Key : never, keyof Row>;

export interface QueryBuilder<Row extends object> extends PromiseLike<Row[]> {
  sort(field: FieldHandle, direction?: 'asc' | 'desc'): this;
  limit(count: number): this;
  select<Fields extends readonly FieldHandle<any, any>[]>(
    ...fields: Fields
  ): QueryBuilder<Pick<Row, SelectedKeys<Row, Fields>>>;
}

export interface HydratedRows<Row extends object> extends Array<Row> {
  select<Fields extends readonly FieldHandle<any, any>[]>(
    ...fields: Fields
  ): Array<Pick<Row, SelectedKeys<Row, Fields>>>;
}

export interface BoundWorkbenchEntity<Row extends object = Record<string, unknown>>
  extends WorkbenchEntity<Row> {
  create(payload: Partial<Row> & Record<string, unknown>): Row;
  insert(payload: Partial<Row> & Record<string, unknown>): Row;
  delete(id: string): void;
  /**
   * Unscoped/internal-friendly read primitive: reads the raw hydrated row with
   * NO tenant/row-level authorization and NO field-level projection. Trusted
   * framework/internal code only — application handlers should use
   * {@link findByIdFor} instead.
   */
  findById(id: string, principal?: Principal): Row | null;
  /** Unscoped/internal-friendly read primitive; see {@link findById}. Application handlers should use {@link findAllFor}. */
  findOne(where: QueryPredicate): Row | null;
  /** Unscoped/internal-friendly read primitive: every row, no authorization or field projection. Application handlers should use {@link findAllFor}. */
  findAll(): HydratedRows<Row>;
  /** Unscoped/internal-friendly read primitive; see {@link findAll}. Application handlers should use {@link findAllFor}. */
  findAll(where: QueryPredicate): QueryBuilder<Row>;
  getOrFail(id: string, principal?: Principal): Row;
  /**
   * Fail-closed, principal-scoped read: enforces the compiled read scope and
   * row grant and projects only readable fields. Returns null when the row is
   * missing or the principal may not read it. Throws if principal is omitted.
   */
  findByIdFor(id: string, principal: Principal): Promise<Row | null>;
  /**
   * Fail-closed, principal-scoped read: filters out unauthorized rows and
   * projects only readable fields. Returns [] when none are readable. Throws
   * if principal is omitted.
   */
  findAllFor(principal: Principal, where?: QueryPredicate): Promise<Row[]>;
}
