/** The website as Cloudflare runs it. It is not there before `pnpm run cf:build`. */
declare module "*/.open-next/worker.js" {
  const site: { fetch: unknown };
  export default site;
}
