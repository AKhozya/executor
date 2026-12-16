import type { TestFile } from "@executor-js/test-policy";

export default {
  id: "local-activity-kind",
  kind: "surface",
  surfaces: ["local-api"],
  tests: {
    "writes-and-reads-apart": {
      title:
        "AC2: kind=mutation lists writes of every status and no read, and kind=query lists reads and no write",
      verifies: ["http local GET /dashboard/api/tool-calls"],
    },
    "unsaved-kind-only-unfiltered": {
      title:
        "AC3: a call saved without a kind is listed when no kind is chosen and under neither kind",
      verifies: ["http local GET /dashboard/api/tool-calls"],
    },
    "combines-with-other-filters": {
      title: "AC4: a kind with a status or a search lists and counts only the calls matching both",
      verifies: ["http local GET /dashboard/api/tool-calls"],
    },
    "pages-within-the-kind": {
      title:
        "AC4: the pages after the first hold only older calls of the chosen kind, none repeated",
      verifies: ["http local GET /dashboard/api/tool-calls"],
    },
    "reference-ignores-the-kind": {
      title: "AC7: with kind=query, the exact reference of a write still finds that write",
      verifies: ["http local GET /dashboard/api/tool-calls"],
    },
  },
} as const satisfies TestFile;
