export function describeCrawlFailure(error: string): { title: string; description: string } {
  if (error === "CRAWL_BROWSER_UNAVAILABLE" ||
      /browserType\.launch|executable doesn't exist|ms-playwright|playwright install/i.test(error)) {
    return {
      title: "Browser unavailable",
      description: "The server's crawl browser is unavailable. Ask the workspace administrator to redeploy the API with Chromium installed, then retry.",
    };
  }
  if (error.includes("redirected to a Google verification page")) {
    return {
      title: "Target requires verification",
      description: "The target redirected to Google's verification page. Use an accessible staging URL or an approved runner with access to the target, then retry.",
    };
  }
  if (error.includes("redirected outside the crawl scope") || error.startsWith("The target returned HTTP") || error.startsWith("The target could not be reached")) {
    return { title: "Target unavailable", description: error };
  }
  return {
    title: "Crawl could not finish",
    description: "Check the target URL and server logs, then try the crawl again.",
  };
}
