import { ref } from './field.ts';
import { scope } from './scope.ts';
import { grant, deny } from './grant.ts';
import { read, write, subscribe, admin, type Capability } from './grant.ts';

// Owner always receives the full capability set. This is the ONE authoring
// of that list (core-owned grant vocabulary): the membership compiler in
// the auth plugin imports it, so sugared and membership paths cannot
// confer different capability sets.
export const OWNER_CAPABILITIES: readonly Capability[] = Object.freeze([read, write, subscribe, admin]);

type IsHandle = { is: Record<string, (...args: unknown[]) => unknown> };

export function owner(): unknown {
  return ref('User', { role: 'owner', readonly: true });
}

(owner as unknown as { only: () => unknown[] }).only = () => [
  scope(({ is }: IsHandle) => is.owner()).can(
    async ({ is }: IsHandle) =>
      (await is.owner())
        ? grant(...OWNER_CAPABILITIES)
        : deny('not the owner'),
  ),
];
