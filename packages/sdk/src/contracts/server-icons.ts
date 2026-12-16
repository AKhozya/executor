/** The icons an MCP server publishes for itself, kept on the apps created from its URL. */
import { Context, Option, Schema } from "effect";
import { AppIcon, appIconLimits, type AppIcons } from "apps/contracts";

const decodeIcon = Schema.decodeUnknownOption(AppIcon);

/**
 * The entries of a server's `serverInfo.icons` a dashboard can show, in the server's order. Each
 * entry that is malformed, has an unsafe source, or would take the kept ones past an app's icon
 * limits is skipped, so it never hides a usable entry after it.
 */
export const usableServerIcons = (icons: unknown): AppIcons => {
  if (!Array.isArray(icons)) return [];
  const kept: Array<AppIcon> = [];
  let characters = "[]".length;
  for (const entry of icons) {
    if (kept.length >= appIconLimits.icons) break;
    const icon = decodeIcon(entry);
    if (Option.isNone(icon) || !URL.canParse(icon.value.src)) continue;
    const size = JSON.stringify(icon.value).length + (kept.length === 0 ? 0 : ",".length);
    if (characters + size > appIconLimits.characters) continue;
    characters += size;
    kept.push(icon.value);
  }
  return kept;
};

/**
 * Set by a product around the `apps.deploy` that creates an app from an MCP server's URL: the
 * usable icons the server published, or none. The new app keeps them, and only an app created
 * this way later follows its server's icons. Never supplied by an API caller.
 */
export const ImportedServerIcons = Context.Reference<AppIcons | undefined>(
  "executor/ImportedServerIcons",
  { defaultValue: () => undefined },
);
