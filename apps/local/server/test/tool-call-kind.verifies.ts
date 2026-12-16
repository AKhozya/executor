import type { TestFile } from "@executor-js/test-policy";

export default {
  id: "local-tool-call-kind",
  kind: "surface",
  surfaces: ["local-api"],
  tests: {
    "changes-only": {
      title:
        "AC2: kind=mutation lists a write tool's succeeded, failed and denied calls, counts only those, and leaves out the read",
      verifies: ["http local GET /dashboard/api/tool-calls"],
    },
    "reads-only": {
      title: "AC3: kind=query lists only the read tool's calls and counts only those",
      verifies: ["http local GET /dashboard/api/tool-calls"],
    },
    "combines-with-filters": {
      title:
        "AC5: a kind combines with app, status and search, can match nothing, and is ignored for an exact reference",
      verifies: ["http local GET /dashboard/api/tool-calls"],
    },
    "older-pages": {
      title: "AC5: following next with a kind returns only older calls of that kind, none repeated",
      verifies: ["http local GET /dashboard/api/tool-calls"],
    },
    "unrecorded-kind": {
      title: "AC7: a call with no recorded kind is listed without a kind and under neither kind",
      verifies: ["http local GET /dashboard/api/tool-calls"],
    },
  },
} as const satisfies TestFile;
