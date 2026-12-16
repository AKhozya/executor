import type { TestFile } from "@executor-js/test-policy";

export default {
  id: "local-tool-call-kind",
  kind: "surface",
  surfaces: ["local-api"],
  tests: {
    "changes-in-every-status": {
      title:
        "AC2: kind=mutation lists every call to a tool that can make changes, whatever its status, and no other call",
      verifies: ["http local GET /dashboard/api/tool-calls"],
    },
    "reads-without-unknown-kinds": {
      title:
        "AC3: kind=query lists every read and no other call, and a call with no recorded kind is listed only without a kind",
      verifies: ["http local GET /dashboard/api/tool-calls"],
    },
    "combines-with-other-filters": {
      title:
        "AC5: a kind combined with an app, a status, a tool or a search lists and counts only the calls matching both",
      verifies: ["http local GET /dashboard/api/tool-calls"],
    },
    "pages-through-one-kind": {
      title:
        "AC5: each further page adds only older calls of the chosen kind, repeats none and keeps the total",
      verifies: ["http local GET /dashboard/api/tool-calls"],
    },
    "reference-ignores-kind": {
      title: "AC7: an exact reference finds its call when the other kind is chosen",
      verifies: ["http local GET /dashboard/api/tool-calls"],
    },
    "lists-and-counts-one-kind": {
      title:
        "AC8: every item and the total follow the kind parameter, and without it calls of every kind are returned",
      verifies: ["http local GET /dashboard/api/tool-calls"],
    },
    "refuses-other-kinds": {
      title: "AC8: any other kind is refused with the error an unrecognized status gets",
      verifies: ["http local GET /dashboard/api/tool-calls"],
    },
  },
} as const satisfies TestFile;
