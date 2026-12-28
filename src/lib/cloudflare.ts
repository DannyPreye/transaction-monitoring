import { getCloudflareContext } from "@opennextjs/cloudflare";

type Here = {
  env: {
    HYPERDRIVE?: { connectionString: string };
    /** Cloudflare's own small store. */ NOTES?: {
      put(name: string, text: string): Promise<void>;
      delete(name: string): Promise<void>;
    };
  };
  ctx: { waitUntil(work: Promise<unknown>): void };
};
/** What Cloudflare gives the app for the request it is answering. Nothing when the app runs anywhere else. */
export function cloudflare(): Here | null {
  try {
    return getCloudflareContext() as unknown as Here;
  } catch {
    return null;
  }
}

/**
 * Cloudflare stops working on a request as soon as the browser goes away. Work given to this is finished all the same,
 * so closing the page straight after a click never loses the change.
 */
export function seeThrough<T>(work: Promise<T>): Promise<T> {
  cloudflare()?.ctx.waitUntil(
    work.then(
      () => {},
      () => {},
    ),
  );
  return work;
}
