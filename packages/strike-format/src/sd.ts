export const STRIKE_DIRS = {
  kits: 'Kits',
  instruments: 'Instruments',
  samples: 'Samples',
} as const;

/**
 * Normalize a Strike SD relative path (forward slashes, no leading slash, no `..` traversal).
 */
export function normalizeStrikeRelPath(raw: string): string {
  const cleaned = raw
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .split('/')
    .filter((seg) => seg.length > 0 && seg !== '.')
    .join('/');
  if (!cleaned || cleaned.split('/').some((seg) => seg === '..')) {
    throw new Error(`Unsafe Strike relative path: ${JSON.stringify(raw)}`);
  }
  return cleaned;
}

export function isAppleDoubleFilename(name: string): boolean {
  const base = name.split('/').pop() ?? name;
  return base.startsWith('._') || base === '.DS_Store';
}

export function ensureExtension(relPath: string, ext: '.sin' | '.skt' | '.wav'): string {
  const norm = normalizeStrikeRelPath(relPath);
  return norm.toLowerCase().endsWith(ext) ? norm : `${norm}${ext}`;
}
