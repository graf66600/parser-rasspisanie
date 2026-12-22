// Pure, loss-averse reconciliation. Missing fields never mean "erase".
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const own = (value, key) => Object.prototype.hasOwnProperty.call(value || {}, key);
const MERGED_META_FIELDS = ['topic', 'notes', 'type', 'subgroup'];
const emptyMeta = value => value === undefined || value === null || value === '';

export function mergeJournalEntry(local, remote, baseline, preferLocal = false) {
  if (!local) return { entry: remote, fields: [] };
  if (!remote) return { entry: local, fields: [] };
  const fields = [];
  const paths = [];
  function mergeValue(a, b, base, path, segments = []) {
    if (same(a, b) || b === undefined) return a;
    if (a === undefined) return b;
    if (object(a) && object(b)) {
      const result = {};
      const keys = new Set([...Object.keys(a), ...Object.keys(b), ...Object.keys(object(base) ? base : {})]);
      for (const key of keys) {
        const av = a[key];
        const bv = b[key];
        const baseVal = object(base) ? base[key] : undefined;
        if (baseVal !== undefined && (av === undefined || bv === undefined)) {
          if (av === undefined && same(bv, baseVal)) continue;
          if (bv === undefined && same(av, baseVal)) continue;
          fields.push(`${path}.${key}`);
          paths.push([...segments, key]);
          if (av !== undefined) result[key] = av;
          else if (bv !== undefined) result[key] = bv;
          continue;
        }
        const mergedVal = mergeValue(av, bv, baseVal, `${path}.${key}`, [...segments, key]);
        if (mergedVal !== undefined) result[key] = mergedVal;
      }
      return result;
    }
    if (base !== undefined) {
      if (same(a, base)) return b;
      if (same(b, base)) return a;
    }
    // Without a verified baseline we cannot infer whether an empty mark is a deletion.
    // Keep the device's value visible, archive both, and request an explicit choice.
    fields.push(path);
    paths.push(segments);
    return a;
  }
  const entry = preferLocal ? { ...remote, ...local } : { ...local, ...remote };
  if (own(local, 'attendance') || own(remote, 'attendance')) {
    entry.attendance = mergeValue(local.attendance || {}, remote.attendance || {}, baseline?.attendance, 'attendance', ['attendance']);
  }
  for (const key of MERGED_META_FIELDS) {
    if (!own(local, key) && !own(remote, key)) continue;
    const lv = local[key];
    const rv = remote[key];
    const bv = baseline ? baseline[key] : undefined;
    if (same(lv, rv) || (bv === undefined && emptyMeta(lv) && emptyMeta(rv))) {
      if (own(local, key) || own(remote, key)) entry[key] = emptyMeta(lv) && !emptyMeta(rv) ? rv : lv;
      continue;
    }
    if (bv !== undefined) {
      if (same(lv, bv)) { entry[key] = rv; continue; }
      if (same(rv, bv)) { entry[key] = lv; continue; }
      fields.push(key);
      paths.push([key]);
      entry[key] = lv;
    } else if (emptyMeta(lv) && !emptyMeta(rv)) {
      entry[key] = rv;
    } else if (!emptyMeta(lv) && emptyMeta(rv)) {
      entry[key] = lv;
    } else {
      fields.push(key);
      paths.push([key]);
      entry[key] = preferLocal ? lv : rv;
    }
  }
  // Preserve unknown/extra fields if an older payload omits them.
  for (const key of Object.keys(local)) {
    if (!own(remote, key)) entry[key] = local[key];
  }
  return { entry, fields, paths };
}

export function mergeJournalLists(local, remote, { baseline = {}, pending = new Set(), removed = new Set(), changed = new Set() } = {}) {
  const byId = new Map(local.filter(entry => !removed.has(entry.id)).map(entry => [entry.id, entry]));
  const conflicts = [];
  for (const incoming of remote) {
    if (!incoming?.id || removed.has(incoming.id)) continue;
    const previous = byId.get(incoming.id);
    const result = mergeJournalEntry(previous, incoming, baseline[incoming.id], pending.has(incoming.id) || changed.has(incoming.id));
    if (result.fields.length) conflicts.push({ id: incoming.id, local: previous, remote: incoming, fields: result.fields, paths: result.paths });
    byId.set(incoming.id, result.entry);
  }
  return { entries: [...byId.values()], conflicts };
}
