const stores = new Map();
export function getStore(name) {
  if (typeof name === "object") name = name.name;
  if (!stores.has(name)) stores.set(name, new Map());
  const data = stores.get(name);
  return {
    async get(key) { return structuredClone(data.get(key) ?? null); },
    async set(key, value) { data.set(key,value); },
    async setJSON(key, value) { data.set(key,structuredClone(value)); },
    async delete(key) { data.delete(key); },
    async list(o = {}) { return { blobs: [...data.keys()].filter(k => !o.prefix || k.startsWith(o.prefix)).map(key => ({key})) }; },
  };
}
