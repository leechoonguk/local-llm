/**
 * The navigation's areas, and the one pattern each of them carries.
 *
 * Nothing is declared here. Membership, the pattern per group and the
 * execution-log collection per operations domain are all read from
 * `NAV_GROUPS`, the product's own statement of what belongs together and the
 * same list `check-frontend-routing` compares against the path registry. A
 * mapping kept beside the navigation instead of in it is a second list that
 * agrees with the first only until someone adds a group — and a hook that names
 * nav groups is the classify-by-name defect `hook-domain-literals` exists to
 * refuse.
 */
// @ts-expect-error — Node builtin, not project-compiled
import { existsSync, readFileSync } from "node:fs";
// @ts-expect-error — Node builtin, not project-compiled
import { join } from "node:path";
import { resolveProjectRoot } from "./hook-project-root.ts";

export type AreaPattern = "record" | "operations" | "derived";

const AREA_PATTERN_NAMES: ReadonlySet<string> = new Set(["record", "operations", "derived"]);

export interface ExecutionLog {
  /** The router's child collection: `GET /{id}/<collection>`. */
  collection: string;
  /** The query hook that reads it, in `lib/api/hooks/use<Domain>.ts`. */
  hook: string;
}

export interface NavEntry {
  /** The nav group's subheader key, or `null` for the ungrouped head. */
  group: string | null;
  /**
   * The group's `pattern:` exactly as written — `null` when the group declares
   * none (or is the head). Validated by `isAreaPattern`, not here, so an unknown
   * word is reported rather than silently read as "no pattern".
   */
  pattern: string | null;
  /** `titleKey` — also the i18n key the sidebar renders. */
  title: string;
  /** First path segment: the domain's directory under `sections/`. */
  domain: string;
  /** The item's `executionLog:` collection, when it declares one. */
  executionLog: string | null;
}

export const NAV_FILE_LABEL = "frontend/src/layouts/dashboard/config-navigation.tsx";

const NAV_FILE = join(resolveProjectRoot(), ...NAV_FILE_LABEL.split("/"));

/**
 * Every navigation entry with the group it stands under and the group's pattern.
 *
 * Parsed from the source rather than imported: a hook runs under Node with no
 * bundler, and the file imports `PATHS` and the icon registry. The shape read
 * is the one the file's own type declares — `subheaderKey` then `pattern` per
 * group, `titleKey`/`path`/`executionLog` per item — so a rename breaks the
 * parse loudly instead of returning an empty list. An empty result is reported
 * by the caller as an unreadable navigation, never as "no areas to check".
 */
export function navEntries(): NavEntry[] {
  if (!existsSync(NAV_FILE)) return [];
  const source = readFileSync(NAV_FILE, "utf-8");
  const start = source.indexOf("export const NAV_GROUPS");
  if (start === -1) return [];
  const entries: NavEntry[] = [];
  let group: string | null = null;
  let pattern: string | null = null;
  for (const line of source.slice(start).split("\n")) {
    const subheader = /subheaderKey:\s*(?:'([^']+)'|null)/.exec(line);
    if (subheader !== null) {
      group = subheader[1] ?? null;
      pattern = null;
      continue;
    }
    const declared = /^\s*pattern:\s*(?:'([^']+)'|null)/.exec(line);
    if (declared !== null) {
      pattern = declared[1] ?? null;
      continue;
    }
    const title = /titleKey:\s*'([^']+)'/.exec(line);
    if (title === null) continue;
    const path = /path:\s*PATHS\.([\w.]+)/.exec(line);
    const log = /executionLog:\s*'([^']+)'/.exec(line);
    entries.push({
      group,
      pattern,
      title: title[1],
      domain: (path?.[1] ?? title[1]).split(".")[0],
      executionLog: log?.[1] ?? null,
    });
  }
  return entries;
}

export function isAreaPattern(value: string | null): value is AreaPattern {
  return value !== null && AREA_PATTERN_NAMES.has(value);
}

/** The pattern a nav entry answers to, or `null` when its group declares none (or an unknown one). */
export function patternOf(entry: NavEntry): AreaPattern | null {
  if (entry.group === null) return null;
  return isAreaPattern(entry.pattern) ? entry.pattern : null;
}

/**
 * Where each operations domain's executions are logged, and what reads them —
 * from the item's `executionLog:` in the navigation.
 *
 * The collection is the one word a pattern cannot derive (`runs`, `calls`,
 * `uses`); the hook is derived from it by the API layer's own naming,
 * `use<Domain><Row>List` (`batch` + `runs` → `useBatchRunList`). A domain in
 * the operations area with no entry is the defect this exists to name — a log
 * written on every exercise and read by nothing.
 */
export function executionLogs(entries: NavEntry[] = navEntries()): Record<string, ExecutionLog> {
  const logs: Record<string, ExecutionLog> = {};
  for (const entry of entries) {
    if (entry.executionLog === null) continue;
    const row = entry.executionLog.replace(/s$/, "");
    logs[entry.domain] = {
      collection: entry.executionLog,
      hook: `use${pascal(entry.domain)}${pascal(row)}List`,
    };
  }
  return logs;
}

/** `component_use` → `ComponentUse` — the API layer's hook and file naming. */
export function pascal(name: string): string {
  return name.replace(/(^|_)(\w)/g, (_match: string, _sep: string, char: string) => char.toUpperCase());
}
