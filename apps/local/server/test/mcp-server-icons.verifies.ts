import type { TestFile } from "@executor-js/test-policy";

export default {
  id: "mcp-server-icons",
  kind: "surface",
  surfaces: ["local-api"],
  tests: {
    "imported-app-carries-icons": {
      title:
        "AC3: an app imported from an MCP server carries the server's icons in order, and other apps do not",
      verifies: ["http local GET /v1/apps", "http local GET /v1/apps/:app"],
    },
    "skips-unusable-icons": {
      title:
        "AC4: icons that are malformed or unsafe are skipped and the usable ones after them kept",
      verifies: ["http local GET /v1/apps/:app", "http local POST /dashboard/api/apps/import"],
    },
    "keeps-icons-within-limits": {
      title: "AC4: icons past 8 entries or 32 KiB are skipped and smaller ones after them kept",
      verifies: ["http local GET /v1/apps/:app", "http local POST /dashboard/api/apps/import"],
    },
    "follows-the-server": {
      title:
        "AC8: reading an app's tools updates or removes the server's icons, and a failed read keeps them",
      verifies: ["http local GET /v1/apps/:app"],
    },
  },
} as const satisfies TestFile;
