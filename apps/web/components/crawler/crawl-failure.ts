export function describeCrawlFailure(error: string): { title: string; description: string } {
  if (error === "CRAWL_BROWSER_UNAVAILABLE" ||
      /browserType\.launch|executable doesn't exist|ms-playwright|playwright install/i.test(error)) {
    return {
      title: "Browser unavailable",
      description: "The server's crawl browser is unavailable. Ask the workspace administrator to redeploy the API with Chromium installed, then retry.",
    };
  }
  return {
    title: "Crawl could not finish",
    description: "Check the target URL and server logs, then try the crawl again.",
  };
}
