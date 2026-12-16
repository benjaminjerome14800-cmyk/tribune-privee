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
    async list() { return { blobs: [...data.keys()].map(key => ({key})) }; },
  };
}
