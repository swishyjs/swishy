/** Starts the test cache server; `served` lists the requested image names ("d1", "m2" …). */
export function startCacheServer(): Promise<{ url: string; served: string[]; close(): Promise<void> }>;
