/** Detect verification pages without retaining their query parameters. */
export function isVerificationUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return /(^|\.)google\.[a-z.]+$/i.test(url.hostname) && /^\/sorry(?:\/|$)/i.test(url.pathname);
  } catch { return false; }
}
export function isAllowedCrawlUrl(value: string, targetHost: string, allowedDomains: string[] = []): boolean {
  try {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol) || isVerificationUrl(value)) return false;
    const host = url.host.toLowerCase();
    return host === targetHost.toLowerCase() || allowedDomains.some(domain => {
      const allowed = domain.trim().toLowerCase();
      return Boolean(allowed) && (host === allowed || host.endsWith("." + allowed));
    });
  } catch { return false; }
}
export function crawlRedirectMessage(value: string): string {
  let host = "another site";
  try { host = new URL(value).host; } catch {}
  return isVerificationUrl(value)
    ? "The target redirected to a Google verification page. Use an accessible staging URL or an approved runner with access to the target."
    : `The target redirected outside the crawl scope to ${host}. Check the target URL and allowed domains.`;
}
