import { defineCloudflareConfig } from "@opennextjs/cloudflare";

// Every CRM page is per-user and dynamic, so no shared incremental cache
// (and no R2 bucket) is needed.
export default defineCloudflareConfig({});
