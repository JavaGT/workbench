// router(opts) factory, split from router.ts so auth routes can import
// it without importing app.ts (which would cycle through the plugin
// assembly). A router is a reusable declaration blueprint: each parent
// app resolves a private instance with that application's registry.

import { makeMountable } from './router.ts';

// router(opts) — a mini-app mounted bare into a parent app with
// `app.mount(path, router)`. `{ mergeParams: true }` lets a child read a parent
// path param. A router resolves its routes relative to its own base ('/') and is
// re-based when mounted.
export function router(options: any = {}) {
  const mergeParams = options.mergeParams === true;
  const surface = makeMountable({ mergeParams });
  // A router is a reusable declaration blueprint. Each parent application
  // resolves a private instance with that application's entity registry, so a
  // cached route can never retain another application's database-bound facade.
  surface.resolveFor = async (entityOf: any) => {
    const instance = makeMountable({ mergeParams, entityOf });
    instance.declarations.push(...surface.declarations);
    await instance.resolveRoutes();
    return instance.routes;
  };
  return surface;
}
