import { defineCloudflareConfig } from "@opennextjs/cloudflare/config";

// Every page depends on who is signed in, so there is no page cache to set up.
export default defineCloudflareConfig({});
