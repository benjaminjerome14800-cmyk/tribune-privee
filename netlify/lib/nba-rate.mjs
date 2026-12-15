// Fenêtre glissante par instance. Garder le repli ESPN en cas de saturation.
const starts = [];
export function nbaFetch(url, options) {
  const now = Date.now();
  while (starts.length && starts[0] <= now - 60000) starts.shift();
  if (starts.length >= 58) throw Error("Limite NBA locale");
  starts.push(now);
  return fetch(url, options);
}
