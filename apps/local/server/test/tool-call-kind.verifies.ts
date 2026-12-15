import type { TestFile } from "@executor-js/test-policy";

export default {
  id: "local-tool-call-kind",
  kind: "surface",
  surfaces: ["local-api", "mcp"],
  tests: {
    "ac2-kind-lists-only-that-kind": {
      title:
        "AC2: kind=mutation lists only calls recorded as mutations whatever their status, and kind=query only calls recorded as queries",
      verifies: [
        "http local GET /dashboard/api/tool-calls",
        "http local POST /v1/apps/deploy",
        "http local GET /api/framework/release",
        "mcp call",
      ],
    },
    "ac4-kind-combines-and-pages": {
      title:
        "AC4: kind combines with status and search, and paging through kind=mutation reaches only mutations, each once",
      verifies: [
        "http local GET /dashboard/api/tool-calls",
        "http local POST /v1/apps/deploy",
        "http local GET /api/framework/release",
        "mcp call",
      ],
    },
    "ac5-other-kind-refused": {
      title: "AC5: a kind other than query or mutation is refused as an invalid request",
      verifies: ["http local GET /dashboard/api/tool-calls"],
    },
    "ac6-reference-ignores-kind": {
      title:
        "AC6: a query call hidden by kind=mutation is still returned when its call reference is searched with kind=mutation",
      verifies: [
        "http local GET /dashboard/api/tool-calls",
        "http local POST /v1/apps/deploy",
        "http local GET /api/framework/release",
        "mcp call",
      ],
    },
  },
} as const satisfies TestFile;
