import { type HistoryContributionPolicy } from './history-contribution-policy.js';
import { compileRegionFieldPolicy } from './annotated-text-region-operation.js';
import type { PipelineCommitHook } from './pipeline.js';
export interface AnnotatedTextKernelSeam {
    historyActions: Record<string, any>;
    nativeInsertPolicies: readonly HistoryContributionPolicy[];
    privateHistoryScopes: ReadonlySet<string>;
    commitHook: PipelineCommitHook;
    authorize(context: any, app: any): Promise<boolean | null>;
    admitProject(event: any, app: any): Promise<boolean>;
}
export interface CompiledComposedAnnotatedAction {
    compoundContributionPolicy: ReturnType<typeof compileRegionFieldPolicy>;
    contributionPolicy: HistoryContributionPolicy;
    dedupeReceiptMatches: (receipt: any, request: any) => boolean;
    historyAction: {
        inverse: (input: any) => Record<string, unknown>;
        redo: (input: any) => Record<string, unknown>;
    };
}
/**
 * Compile a registered action's closed `operations` declaration of
 * `annotatedTextOperation` handles at app-assembly time. Returns `null` when
 * the action declares no annotated operations.
 */
export declare function compileComposedAnnotatedTextAction(declaration: any, entities: Map<string, any>, db: any): CompiledComposedAnnotatedAction | null;
/**
 * Pipeline commit hook for composed annotated-text registered actions
 * (scope#992 W2/W3): transforms a composed action's commit or history
 * compensation inside the coordinated transaction, constructs its single
 * compound private-fact envelope, and unwraps the narrow application view for
 * opted-in projections.
 */
export declare function createAnnotatedTextCommitHook(): PipelineCommitHook;
export declare function createAnnotatedTextKernelSeam(entities: Map<string, any>): AnnotatedTextKernelSeam;
