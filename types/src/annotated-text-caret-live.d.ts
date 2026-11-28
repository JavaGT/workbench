interface CaretConnection {
    id: unknown;
    principal: unknown;
    closed: boolean;
    send(message: unknown): void;
}
interface CaretEntityRecord {
    name: string;
    fields: Record<string, any>;
    scopeFilter(principal: unknown): {
        sql: string;
        params: Record<string, unknown>;
    };
    hydrate?: (raw: unknown, principal: unknown) => unknown;
}
interface CaretFanout {
    hasCaretInterest(conn: CaretConnection, scope: string, field: string): boolean;
    recipients(scope: string, field: string): Iterable<[CaretConnection, unknown]>;
    setOnCaretInterestChange?: (callback: (conn: CaretConnection, scope: string, removedFields: string[]) => void) => void;
    setOnCaretInterestAdded?: (callback: (conn: CaretConnection, scope: string, addedFields: string[]) => void) => void;
}
type MayVerb = (entityRecord: unknown, verb: string, row: unknown, principal: unknown) => Promise<boolean>;
export declare function createAnnotatedTextCaretLive({ db, resolveEntity, mayVerb, fanout, delay }: {
    db: {
        prepare(sql: string): {
            get(...args: unknown[]): any;
            all(...args: unknown[]): any[];
            run(...args: unknown[]): {
                changes: number;
            };
        };
    };
    resolveEntity: (name: string) => CaretEntityRecord | null | undefined;
    mayVerb: MayVerb;
    fanout: CaretFanout;
    delay?: number | (() => Promise<unknown>) | null;
}): {
    update: (conn: CaretConnection, message: unknown) => Promise<void>;
    clear: (conn: CaretConnection, message: unknown) => Promise<void>;
    removeConnection: (conn: CaretConnection, scope?: string | null) => Promise<void>;
};
export {};
