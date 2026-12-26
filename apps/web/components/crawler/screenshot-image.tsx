"use client";

import { useState } from "react";
import { Image as ImageIcon } from "lucide-react";

export function ScreenshotImage({ src, alt, className }: { src: string; alt: string; className?: string }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  if (failedSrc === src || src.startsWith("file://")) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-1 bg-secondary/50 text-muted-foreground" role="img" aria-label="Screenshot unavailable">
        <ImageIcon className="h-5 w-5 opacity-60" />
        <span className="text-[10px]">Preview unavailable</span>
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} className={className} onError={() => setFailedSrc(src)} />
  );
}
