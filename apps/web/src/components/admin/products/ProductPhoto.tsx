"use client";

import { useState } from "react";
import { PackageOpen } from "lucide-react";
import { cn } from "@/lib/utils";

// Failed supplier URLs include hosts refused by the image CSP. Advance to the
// next photo or a matching local illustration without retrying a broken URL.
export function useProductPhoto(sources: string[]) {
  const [failed, setFailed] = useState<string[]>([]);
  const src = sources.find(url => !failed.includes(url));
  const illustration = !!src?.startsWith("/images/picks/");
  function onError() {
    if (src) setFailed(prev => prev.includes(src) ? prev : [...prev, src]);
  }
  return { src, illustration, onError };
}

export function ProductPhoto({ sources, alt, className }: {
  sources: string[];
  alt: string;
  className: string;
}) {
  const { src, illustration, onError } = useProductPhoto(sources);
  if (!src) return (
    <span className={cn(className, "flex items-center justify-center bg-warm-100 dark:bg-dark-800")}
      aria-label={alt ? alt + " — image unavailable" : undefined}>
      <PackageOpen className="h-5 w-5 text-dark-900/25 dark:text-neutral-600" />
    </span>
  );
  return (
    <img key={src} src={src} alt={alt} decoding="async" loading="lazy" onError={onError}
      title={illustration ? "Reference illustration" : undefined}
      data-illustration={illustration || undefined} className={className} />
  );
}
