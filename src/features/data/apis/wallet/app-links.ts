export function formatAppLink(prefix: string | undefined, uri: string): string {
  if (!prefix) {
    return uri;
  }
  const scheme = prefix.includes('://') ? prefix : `${prefix.replace(/[/:]/g, '')}://`;
  const base = scheme.endsWith('/') ? scheme : `${scheme}/`;
  return `${base}wc?uri=${encodeURIComponent(uri)}`;
}
