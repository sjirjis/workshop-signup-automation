// Per-visitor storage. Swap this for a Durable Object (see README) without touching the rest:
// anything with async load(id) and save(id, data) works.
export function memoryStore(max = 500) {
  const map = new Map();
  return {
    async load(id) {
      const data = map.get(id);
      if (data) { map.delete(id); map.set(id, data); } // most recently used goes last
      return data || null;
    },
    async save(id, data) {
      map.delete(id);
      map.set(id, data);
      if (map.size > max) map.delete(map.keys().next().value);
    },
  };
}
