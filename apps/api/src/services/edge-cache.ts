export interface EdgeCacheService {
  match(request: Request): Promise<Response | null>;
  put(request: Request, response: Response, ttlSeconds: number): Promise<void>;
  invalidatePaths(paths: string[]): Promise<void>;
}

function getDefaultCache(): Cache | null {
  try {
    const cs = (globalThis as unknown as { caches?: CacheStorage & { default?: Cache } }).caches;
    return cs?.default ?? null;
  } catch {
    return null;
  }
}

export function createEdgeCache(origin: string): EdgeCacheService {
  const cache = getDefaultCache();
  if (!cache) {
    return {
      async match() {
        return null;
      },
      async put() {},
      async invalidatePaths() {},
    };
  }

  return {
    async match(request: Request): Promise<Response | null> {
      if (request.method !== 'GET') return null;
      const hit = await cache.match(new Request(request.url, { method: 'GET' }));
      if (!hit) return null;
      const headers = new Headers(hit.headers);
      headers.set('X-GoBuss-Cache', 'HIT');
      return new Response(hit.body, {
        status: hit.status,
        statusText: hit.statusText,
        headers,
      });
    },

    async put(request: Request, response: Response, ttlSeconds: number): Promise<void> {
      if (request.method !== 'GET' || response.status !== 200) return;
      const headers = new Headers(response.headers);
      headers.set('Cache-Control', `public, max-age=${ttlSeconds}, s-maxage=${ttlSeconds}`);
      headers.set('X-GoBuss-Cache', 'MISS');
      const toCache = new Response(response.clone().body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
      await cache.put(new Request(request.url, { method: 'GET' }), toCache);
    },

    async invalidatePaths(paths: string[]): Promise<void> {
      await Promise.all(
        paths.map((p) => {
          const target = p.startsWith('http') ? p : `${origin}${p.startsWith('/') ? p : `/${p}`}`;
          return cache.delete(new Request(target, { method: 'GET' })).catch(() => false);
        })
      );
    },
  };
}
