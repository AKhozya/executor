import type { TestFile } from "@executor-js/test-policy";

export default {
  id: "local-tool-call-kind",
  kind: "surface",
  surfaces: ["local-api"],
  tests: {
    "kind-narrows-list": {
      title:
        "AC1: kind=mutation lists only calls that can make changes and kind=query only reads, each total counting only those, with calls of unknown kind in neither",
      verifies: [
        "http local GET /dashboard/api/tool-calls",
        "http local POST /v1/apps/deploy",
        "http local GET /api/framework/release",
      ],
    },
    "no-kind-lists-all-and-invalid-kind-refused": {
      title:
        "AC2: without kind every call is listed, unknown kind included, and a kind other than query or mutation is refused as an invalid request",
      verifies: [
        "http local GET /dashboard/api/tool-calls",
        "http local POST /v1/apps/deploy",
        "http local GET /api/framework/release",
      ],
    },
    "kind-combines-and-yields-to-reference": {
      title:
        "AC3: kind combines with status, and a search for an exact call reference ignores the kind filter",
      verifies: [
        "http local GET /dashboard/api/tool-calls",
        "http local POST /v1/apps/deploy",
        "http local GET /api/framework/release",
      ],
    },
  },
} as const satisfies TestFile;
