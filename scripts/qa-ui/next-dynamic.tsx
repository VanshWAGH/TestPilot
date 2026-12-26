import React, { lazy, Suspense } from "react";

export default function dynamic(load: () => Promise<any>) {
  const Component = lazy(async () => {
    const result = await load();
    return { default: result.default ?? result };
  });
  return function DeferredComponent(props: any) {
    return <Suspense fallback={<p role="status">Loading workspace…</p>}><Component {...props} /></Suspense>;
  };
}
