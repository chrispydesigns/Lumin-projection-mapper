/** Prefix for a GitHub Pages project site. Empty when running locally. */
export function basePath(): string {
  const value = process.env.NEXT_PUBLIC_BASE_PATH || "";
  if (!value || value === "/") return "";
  return value.endsWith("/") ? value.slice(0, -1) : value;
}

/** Root-absolute path, including the Pages project prefix when one is set. */
export function withBase(path: string): string {
  const base = basePath();
  const suffix = path.startsWith("/") ? path : `/${path}`;
  return `${base}${suffix}`;
}
