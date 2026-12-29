const stubUrl = new URL('./sdk-stub.mjs', import.meta.url).href;

export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'sdk') return { url: stubUrl, shortCircuit: true };
  return nextResolve(specifier, context);
}
