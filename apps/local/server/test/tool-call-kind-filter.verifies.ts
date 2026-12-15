import type { TestFile } from "@executor-js/test-policy";

export default {
  id: "local-tool-call-kind-filter",
  kind: "surface",
  surfaces: ["local-api"],
  tests: {
    "separates-reads-from-writes": {
      title:
        "AC2: each kind lists and counts only its own calls, and a call with no recorded kind is under neither",
      verifies: ["http local GET /dashboard/api/tool-calls"],
    },
    "writes-of-every-status": {
      title: "AC3: the mutation kind lists succeeded, failed, denied, expired and waiting calls",
      verifies: ["http local GET /dashboard/api/tool-calls"],
    },
    "combines-with-other-filters": {
      title: "AC6: a kind combines with the app, the status, the search text and a chosen range",
      verifies: ["http local GET /dashboard/api/tool-calls"],
    },
    "pages-through-one-kind": {
      title: "AC6: each next page adds only older calls of the kind, with none repeated",
      verifies: ["http local GET /dashboard/api/tool-calls"],
    },
    "reference-ignores-kind": {
      title: "AC7: a whole call reference finds its call even when the chosen kind differs",
      verifies: ["http local GET /dashboard/api/tool-calls"],
    },
    "answers-with-the-asked-kind": {
      title:
        "AC8: kind=query and kind=mutation return and count only that kind, and no kind returns every call",
      verifies: ["http local GET /dashboard/api/tool-calls"],
    },
    "refuses-other-kinds": {
      title: "AC8: any other kind is refused with 400",
      verifies: ["http local GET /dashboard/api/tool-calls"],
    },
  },
} as const satisfies TestFile;
