// Minimal ambient shape for Bun's built-in SQLite module. The driver
// seam (src/sqlite-driver.ts) defines the exact structural surface it
// consumes and casts the imported module to it; this declaration exists
// so the typechecker can resolve the `bun:sqlite` specifier without a
// @types/bun dependency.
declare module 'bun:sqlite' {
  export class Database {
    constructor(
      filename: string,
      options?: { readonly?: boolean; create?: boolean; strict?: boolean },
    );
  }
}
