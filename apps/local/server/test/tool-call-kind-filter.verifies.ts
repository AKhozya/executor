import type { TestFile } from "@executor-js/test-policy";

export default {
  id: "local-tool-call-kind-filter",
  kind: "surface",
  surfaces: ["local-api"],
  tests: {
    "lists-one-kind-whatever-the-status": {
      title:
        "AC2: kind=mutation lists succeeded, failed, denied, expired and waiting changes, kind=query lists only reads, and a call with no recorded kind is under neither",
      verifies: ["http local GET /dashboard/api/tool-calls"],
    },
    "combines-with-other-filters": {
      title:
        "AC5: kind lists only the calls that also match the status, app, tool, source, run, search text and time range",
      verifies: ["http local GET /dashboard/api/tool-calls"],
    },
    "pages-within-one-kind": {
      title:
        "AC6: following next with the same kind returns only further calls of that kind, and the total counts only those",
      verifies: ["http local GET /dashboard/api/tool-calls"],
    },
    "reference-ignores-kind": {
      title:
        "AC6: an exact call reference returns that call whatever its kind, while other search text keeps to the kind",
      verifies: ["http local GET /dashboard/api/tool-calls"],
    },
    "refuses-an-unknown-kind": {
      title: "AC6: an unrecognized kind is refused exactly as an unrecognized status is",
      verifies: ["http local GET /dashboard/api/tool-calls"],
    },
  },
} as const satisfies TestFile;
