import { expect } from "@effect/vitest";
import { endpointShapes, tests } from "@executor-js/lab";
import { HostedApi } from "@executor-js/hosted-server/contracts";
import { Effect, Option, Schema } from "effect";
import declarations from "./tool-call-kind.verifies.ts";

const path = "/api/organizations/:organization/tool-calls";

tests(declarations, {
  "accepts-kind": () =>
    Effect.gen(function* () {
      const list = endpointShapes(HostedApi).find(
        (shape) => shape.method === "GET" && shape.path === path,
      );
      const query = list?.endpoint.query;
      if (list === undefined || query === undefined)
        return yield* Effect.die(new Error(`GET ${path} takes no query`));
      const read = (sent: Readonly<Record<string, string>>) =>
        Option.getOrElse(
          Schema.decodeUnknownOption(
            query as Schema.Codec<unknown, unknown>,
            list.parseOptions.query,
          )(sent),
          () => "refused",
        );
      expect(read({ kind: "query" })).toEqual({ kind: "query" });
      expect(read({ kind: "mutation", status: "failed" })).toEqual({
        kind: "mutation",
        status: "failed",
      });
      expect(read({})).toEqual({});
      expect(read({ status: "unheard-of" })).toBe("refused");
      expect(read({ kind: "unheard-of" })).toBe("refused");
    }),
});
