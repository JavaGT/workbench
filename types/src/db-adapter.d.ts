import type { DbHandle } from './driver.js';
type DbAdapterPathKey = 'filename' | 'path' | 'file';
export type DbAdapterOptions = Readonly<Record<string, unknown>> & {
    readonly [Key in DbAdapterPathKey]?: never;
};
export type DbAdapterConfig<Options extends DbAdapterOptions = DbAdapterOptions> = {
    readonly directory?: string;
    readonly name?: string;
    readonly mode?: 'file' | 'memory';
    readonly options?: Options;
};
export type DbCapabilities = {
    readonly transactionalDdl: boolean;
    readonly onlineBackup: boolean;
    readonly readOnlyConnections: boolean;
    readonly integrityCheck: boolean;
    readonly maintenance: boolean;
    readonly encryption: false;
};
export type DbCapabilityFlag = Exclude<keyof DbCapabilities, 'encryption'>;
export type IntegrityFinding = {
    readonly severity: 'error' | 'warning';
    readonly message: string;
};
export type IntegrityReport = {
    readonly ok: boolean;
    readonly checkedAt: string;
    readonly findings: readonly IntegrityFinding[];
};
export type ReadMirrorDescription = {
    readonly kind: 'read-mirror';
    readonly mode: 'read-only';
    readonly readOnly: true;
    readonly connectionString: string;
    readonly options?: DbAdapterOptions;
};
export type OpenedDatabase = {
    readonly handle: DbHandle;
    readonly capabilities: DbCapabilities;
    close(): void;
    checkpoint(): void;
    integrityCheck(): IntegrityReport;
};
export interface DbAdapter {
    open(config: DbAdapterConfig): Promise<OpenedDatabase>;
    readMirror(): ReadMirrorDescription;
}
export declare function capabilitiesOf(flags?: Partial<Record<DbCapabilityFlag, boolean>>): DbCapabilities;
export {};
