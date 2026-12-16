import type { TestFile } from "@executor-js/test-policy";

export default {
  id: "hosted-tool-call-kind",
  kind: "surface",
  surfaces: ["cloud-api", "self-host-api"],
  tests: {
    "accepts-kind": {
      title:
        "AC8: the organization's tool-calls request carries kind=query or kind=mutation and refuses any other kind as it refuses an unknown status",
      verifies: [
        "http cloud GET /api/organizations/:organization/tool-calls",
        "http self-host GET /api/organizations/:organization/tool-calls",
      ],
    },
  },
} as const satisfies TestFile;
