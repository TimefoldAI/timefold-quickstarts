import { appViteConfig } from "@timefoldai/viz-cli/vite";
import { defineConfig, mergeConfig } from "vitest/config";

// The shared config every Timefold visualization builds on: React, Tailwind,
// relative asset URLs, the CSS layer order, vendor chunks, and the dev-server
// fix for viz-react's MapLibre worker import.
export default mergeConfig(
    appViteConfig({ appDir: import.meta.dirname, port: 5173 }),
    defineConfig({
        // In quarkus:dev, Quinoa runs this dev server and proxies to it. Pin IPv4:
        // "localhost" can resolve to ::1 alone, which Quinoa does not probe.
        server: { host: "127.0.0.1" },
        test: {
            // viz-react's dist imports its own .css files, which Node cannot load.
            server: { deps: { inline: [/@timefoldai\/viz-/] } },
        },
    }),
);
