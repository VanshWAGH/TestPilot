/** Translate stored local screenshot locations into project-relative storage keys. */
export function localScreenshotKey(location: string | null | undefined, projectId: string): string | null {
  if (!location || !location.startsWith("file://")) return null;
  const normalized = location.replace(/\\/g, "/");
  const prefix = `projects/${projectId}/crawls/`;
  const index = normalized.lastIndexOf("/" + prefix);
  if (index < 0) return null;
  const key = normalized.slice(index + 1);
  if (!/^projects\/[a-zA-Z0-9-]+\/crawls\/[a-zA-Z0-9-]+\/(?:login|\d+)\.png$/.test(key)) return null;
  return key;
}

export function screenshotDisplayUrl(location: string | null | undefined, projectId: string, pageId: string): string | null {
  if (localScreenshotKey(location, projectId)) {
    return `/api/crawler/projects/${projectId}/pages/${pageId}/screenshot`;
  }
  return location && /^https?:\/\//i.test(location) ? location : null;
}
