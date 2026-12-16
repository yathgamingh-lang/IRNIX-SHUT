import prodJson from '../../config/production.json' with { type: 'json' };

export const DEFAULT_PRODUCTION_URL = String(prodJson.productionBaseUrl || '').trim().replace(/\/+$/, '');
export const DEFAULT_GITHUB_OWNER = String(prodJson.githubOwner || 'yathgamingh-lang').trim();
export const DEFAULT_GITHUB_REPO = String(prodJson.githubRepo || 'IRNIX-SHUT').trim();
export const DEFAULT_GITHUB_SLUG = `${DEFAULT_GITHUB_OWNER}/${DEFAULT_GITHUB_REPO}`;

export function isLoopbackHttpUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase();
    return (
      parsed.protocol === 'http:' &&
      (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]')
    );
  } catch {
    return false;
  }
}

export function resolveConfiguredProductionUrl(): string {
  const override = (process.env.IRNIX_PRODUCTION_URL || process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (override && /^https:\/\/[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(override)) {
    return override;
  }
  return DEFAULT_PRODUCTION_URL;
}
