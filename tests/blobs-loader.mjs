// Les fonctions de production gardent le SDK Netlify. Les tests ne touchent jamais au site.
export function resolve(specifier, context, next) {
  if (specifier === "@netlify/blobs") return { shortCircuit: true, url: new URL("./memory-store.mjs", import.meta.url).href };
  return next(specifier, context);
}
