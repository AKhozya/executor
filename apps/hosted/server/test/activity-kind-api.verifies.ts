import type { TestFile } from "@executor-js/test-policy";

export default {
  id: "hosted-activity-kind-api",
  kind: "surface",
  surfaces: ["cloud-api", "self-host-api"],
  tests: {
    "accepts-query-or-mutation": {
      title:
        "AC8: the organization tool call list accepts kind as query or mutation beside its other parameters, and answers 400 to any other kind",
      verifies: [
        "http cloud GET /api/organizations/:organization/tool-calls",
        "http self-host GET /api/organizations/:organization/tool-calls",
      ],
    },
  },
} as const satisfies TestFile;
