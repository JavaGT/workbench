import { type RecoveryCliArgs } from './recovery-types.js';
export declare function parseRecoveryCliArgs(argv: readonly string[]): RecoveryCliArgs;
export declare const RECOVERY_CLI_USAGE: string;
export declare function runRecoveryCli(argv: readonly string[]): Promise<number>;
