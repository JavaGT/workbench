import { type RecoveryListing, type RecoverySource, type RecoveryState } from './recovery-types.js';
export type RecoveryProbeDeps = {
    readonly source: RecoverySource;
    readonly root: string;
    readonly dataFile: string;
    readonly backupsDir: string;
    readonly quarantineDir: string;
    readonly moveToQuarantine: (dir: string) => string;
    readonly now: () => Date;
};
export type RecoveryProbe = {
    list(): readonly RecoveryListing[];
    reconcileNow(): {
        quarantined: string[];
    };
    probe(): RecoveryState;
};
export declare function createRecoveryProbe(deps: RecoveryProbeDeps): RecoveryProbe;
