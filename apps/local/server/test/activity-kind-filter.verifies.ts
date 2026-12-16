import type { TestFile } from "@executor-js/test-policy";

export default {
  id: "local-activity-kind-filter",
  kind: "surface",
  surfaces: ["local-api"],
  tests: {
    "write-and-read-in-every-status": {
      title:
        "AC2: write lists the calls recorded as a mutation in every status, read lists those recorded as a query, and a call with no recorded kind is in none of the kinds",
      verifies: [
        "http local GET /dashboard/api/tool-calls",
        "http local POST /v1/tools/call",
        "http local POST /v1/tools/resume",
      ],
    },
    "destructive-is-a-declared-write": {
      title:
        "AC3: destructive lists only calls to tools that make changes and declare destructiveHint true, whatever their status, and write lists them too",
      verifies: [
        "http local GET /dashboard/api/tool-calls",
        "http local POST /v1/tools/call",
        "http local POST /v1/tools/resume",
      ],
    },
    "redeploy-does-not-move-calls": {
      title:
        "AC4: deploying a version that adds or removes a tool's destructiveHint leaves the calls already logged where they were",
      verifies: ["http local GET /dashboard/api/tool-calls", "http local POST /v1/apps/deploy"],
    },
    "combines-with-the-other-filters": {
      title:
        "AC7: a kind with a status, an app or search text lists only calls matching all of them, and an exact call reference ignores the kind",
      verifies: ["http local GET /dashboard/api/tool-calls"],
    },
    "pages-through-one-kind": {
      title: "AC7: following the cursor with a kind chosen adds only calls of that kind, each once",
      verifies: ["http local GET /dashboard/api/tool-calls"],
    },
    "filters-items-and-total": {
      title:
        "AC8: kind filters the items and the total, leaves each item's own kind as query, mutation or null, and changes nothing when it is left out",
      verifies: ["http local GET /dashboard/api/tool-calls"],
    },
    "refuses-an-unknown-kind": {
      title: "AC8: any other kind is refused with RequestInvalid, as an unrecognized status is",
      verifies: ["http local GET /dashboard/api/tool-calls"],
    },
  },
} as const satisfies TestFile;
