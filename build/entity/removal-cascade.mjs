import { mayRow } from '../row-grant.mjs';
import { forbidden } from '../outcome.mjs';
import { rawRow } from './query.mjs';

export const CASCADE_PREAUTHORIZED                = Symbol('workbench.cascade-preauthorized');
export const CASCADE_DESCENDANT                = Symbol('workbench.cascade-descendant');
export const CASCADE_PREIMAGE                = Symbol('workbench.cascade-preimage');



































function targetName(descriptor                             )                     {
  return typeof descriptor?.target === 'string' ? descriptor.target : descriptor?.target?.name;
}

export function installRemovalCascades(entities                           )                          {
  const children = new Map                    ([...entities.values()].map((entity) => [entity.name, []]));
  for (const entity of entities.values()) {
    const refs = Object.entries(entity.fields).filter(([, field]) => field?.onRemove !== undefined);
    if (refs.length > 1) throw new Error(`entity '${entity.name}' may declare only one onRemove ref`);
    if (refs.length === 0) continue;
    const [[fieldName, field]] = refs;
    if (field?.kind !== 'value' || field.type !== 'ref') throw new Error(`${entity.name}.${fieldName}.onRemove requires ref(...)`);
    if (field.onRemove !== 'cascade') throw new Error(`${entity.name}.${fieldName}.onRemove must be 'cascade'`);
    const parent = entities.get(targetName(field) );
    if (!parent) throw new Error(`${entity.name}.${fieldName} references unknown cascade target '${targetName(field)}'`);
    children.get(parent.name) .push({ entity, fieldName });
  }

  const visiting = new Set        ();
  const visited = new Set        ();
  function check(name        )       {
    if (visiting.has(name)) throw new Error(`removal cascade cycle involving '${name}'`);
    if (visited.has(name)) return;
    visiting.add(name);
    for (const child of children.get(name) ?? []) check(child.entity.name);
    visiting.delete(name);
    visited.add(name);
  }
  for (const entity of entities.values()) check(entity.name);

  for (const root of entities.values()) {
    if ((children.get(root.name) ?? []).length === 0) continue;
    // Declaration resolution happens after binding, so only actual cascade
    // roots join the transaction required to authorize and enumerate children.
    async function enumerate(id        , db          , authorize         , includeRoot         , rootRow                          )                          {
      const result                 = [];
      async function visit(entity              , row                         )                {
        const rowId = row.id          ;
        // Snapshot the pristine row before grant code runs: mayRow exposes
        // `row` itself to user `.can` bodies, so anything they write there is
        // discarded with it. The pushed preimage, event id, and child
        // enumeration all read the snapshot/rowId captured here.
        const snapshot = { ...row };
        if (authorize && !(await mayRow(entity, 'remove', row, authorize))) {
          throw forbidden();
        }
        for (const { entity: child, fieldName } of children.get(entity.name) ?? []) {
          const rows = db.prepare(`SELECT * FROM ${child.name} WHERE ${fieldName} = ? ORDER BY id ASC`).all(rowId);
          for (const childRow of rows) await visit(child, childRow);
        }
        if (includeRoot || entity !== root || rowId !== id) result.push({ entity, id: rowId, row: snapshot });
      }
      const initialRow = rootRow ?? rawRow(db, root.name, id);
      if (!initialRow) throw Object.assign(new Error(`${root.name} '${id}' not found`), { status: 404 });
      await visit(root, initialRow);
      return result;
    }
    Object.defineProperty(root, 'removalCascade', { value: async (id        , principal         , db          , rootRow                          )                          => {
      return enumerate(id, db, principal, true, rootRow);
    } });
    Object.defineProperty(root, 'removalCascadeDescendants', { value: (id        , db          ) => enumerate(id, db, null, false) });
    Object.defineProperty(root.crudHandlers[`${root.name}.remove`], 'inTransaction', { value: true });
  }
  return children;
}
