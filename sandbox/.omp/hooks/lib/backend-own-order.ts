/**
 * A list's own order, and whether a test asserts it.
 *
 * `ordered(query, Model, sort, order, *default)` takes the order a list has when
 * the caller names no sort. A default that chooses which rows lead - a
 * descending term, or a boolean column, which the database sorts false before
 * true - is behaviour nothing else in the gate can tell right from wrong: the
 * query runs either way, every count and membership assertion holds, and
 * coverage is complete. Only a test that seeds rows on both sides of the choice
 * and asserts which one comes back first says what the list is for.
 *
 * Measured over the lists written against one such requirement: every one
 * that had a test asserting the unsorted order had the direction right, the
 * reversed ones had none, and one of those ended behind a green gate
 * (decks/harness-history).
 *
 * The readers are pure (source text in, facts out); the tree walk is last.
 * Nothing here names a domain, a column, or a direction that is "right" - the
 * expected order is the requirement's, and the check only asks that the query
 * was compared with it and that a test states it.
 *
 * Boundaries, on purpose: a default handed over as a starred name is not read;
 * a sort passed positionally is not seen as a sort; a loop over the result is
 * not followed. Each of those stays silent rather than guess.
 */
// @ts-expect-error — Node builtin, not project-compiled
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
// @ts-expect-error — Node builtin, not project-compiled
import { join } from "node:path";
import { layerFiles } from "./backend-layout.ts";

export interface OwnOrder {
  /** The method a caller reaches the order through (the first of `methods`). */
  method: string;
  /** Every such method: the one holding the call, or the public callers of a private one. */
  methods: string[];
  line: number;
  terms: string[];
  /** The name the method's sort travels under - `ordered`'s third argument. */
  sortArgument: string;
}

export interface Lead {
  term: string;
  /** What the query does now, as a clause after the method's name. */
  does: string;
  /** How the term is turned around, when it is a plain column. */
  reverse: string | null;
  /** What two seeded rows must differ in for a test to see the choice. */
  differIn: string;
  /** The terms ordered before this one: the two rows must tie on them. */
  tieOn: string[];
}

/** Index just past the bracket that closes the one opened before `open`. */
function closing(source: string, open: number): number {
  let depth = 1;
  for (let index = open; index < source.length; index++) {
    const char = source[index];
    if (char === "(" || char === "[" || char === "{") depth++;
    if (char === ")" || char === "]" || char === "}") depth--;
    if (depth === 0) return index + 1;
  }
  return source.length;
}

/** Index of the bracket that opens the one closed at `close`, or -1. */
function opening(source: string, close: number): number {
  let depth = 0;
  for (let index = close; index >= 0; index--) {
    const char = source[index];
    if (char === ")" || char === "]" || char === "}") depth++;
    if (char === "(" || char === "[" || char === "{") depth--;
    if (depth === 0) return index;
  }
  return -1;
}

/** The arguments of the call whose `(` ends just before `open`, split at top-level commas. */
export function callArguments(source: string, open: number): string[] {
  const args: string[] = [];
  let depth = 1;
  let current = "";
  for (let index = open; index < source.length; index++) {
    const char = source[index];
    if (char === "(" || char === "[" || char === "{") depth++;
    if (char === ")" || char === "]" || char === "}") depth--;
    if (depth === 0) break;
    if (char === "," && depth === 1) {
      args.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }
  if (current.trim()) args.push(current.trim());
  return args;
}

/** Python source with comments and triple-quoted strings blanked; every offset and line break stays where it was. */
export function maskNonCode(source: string): string {
  let out = "";
  let quote = "";
  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    if (quote) {
      if (char === "\\") {
        const next = source[index + 1] ?? "";
        out += quote.length === 3 ? ` ${next === "\n" ? "\n" : next ? " " : ""}` : char + next;
        index++;
      } else if (source.startsWith(quote, index)) {
        out += quote;
        index += quote.length - 1;
        quote = "";
      } else if (char === "\n" && quote.length === 1) {
        quote = "";
        out += char;
      } else {
        out += quote.length === 3 && char !== "\n" ? " " : char;
      }
    } else if (char === '"' || char === "'") {
      quote = source.startsWith(char.repeat(3), index) ? char.repeat(3) : char;
      out += quote;
      index += quote.length - 1;
    } else if (char === "#") {
      out += " ";
      while (index + 1 < source.length && source[index + 1] !== "\n") {
        out += " ";
        index++;
      }
    } else {
      out += char;
    }
  }
  return out;
}

/** Every `ordered(...)` call in a repository module, with the default order it passes. */
export function ownOrders(source: string): OwnOrder[] {
  const code = maskNonCode(source);
  const blocks = [...code.matchAll(/^([ \t]*)(?:(?:async[ \t]+)?def|(class))[ \t]+(\w+)/gm)].map((match) => ({
    at: match.index ?? 0,
    indent: match[1].length,
    name: match[2] ? null : match[3],
  }));
  const definition = (at: number): boolean => /def[ \t]+$/.test(code.slice(Math.max(0, at - 16), at));
  // The outermost def a position sits in: a nested function is reached through the method around it.
  const methodAt = (at: number): string | null => {
    let limit = (/^[ \t]*/.exec(code.slice(code.lastIndexOf("\n", at - 1) + 1)) ?? [""])[0].length;
    let name: string | null = null;
    for (let index = blocks.length - 1; index >= 0 && limit > 0; index--) {
      const block = blocks[index];
      if (block.at >= at || block.indent >= limit) continue;
      limit = block.indent;
      if (block.name) name = block.name;
    }
    return name;
  };
  // A private builder is not what a test calls: the order belongs to the public methods that go through it.
  const reach = (name: string, seen: Set<string>): string[] => {
    if (!/^_(?!_)/.test(name)) return [name];
    if (seen.has(name)) return [];
    seen.add(name);
    const callers = new Set<string>();
    for (const match of code.matchAll(new RegExp(String.raw`(?<!\w)${name}\(`, "g"))) {
      const at = match.index ?? 0;
      const caller = definition(at) ? null : methodAt(at);
      if (caller && caller !== name) for (const reached of reach(caller, seen)) callers.add(reached);
    }
    return [...callers];
  };
  const found: OwnOrder[] = [];
  for (const match of code.matchAll(/(?<![\w.])ordered\(/g)) {
    const at = match.index ?? 0;
    if (definition(at)) continue;
    // query, model, sort, order - the default is what follows.
    const args = callArguments(code, at + match[0].length);
    const terms = args.slice(4).map((term) => term.replace(/\s+/g, " "));
    const owner = methodAt(at);
    const methods = owner ? reach(owner, new Set()) : [];
    if (terms.length === 0 || methods.length === 0) continue;
    found.push({
      method: methods[0],
      methods,
      line: code.slice(0, at).split("\n").length,
      terms,
      sortArgument: /^[A-Za-z_]\w*$/.test(args[2] ?? "") ? args[2] : "sort",
    });
  }
  return found;
}

const BOOLEAN_ANNOTATION = /^[ \t]+(\w+)[ \t]*:[ \t]*Mapped\[\s*(?:Optional\[\s*)?(?:None\s*\|\s*)?bool\b/;
const BOOLEAN_TYPE = /^[ \t]+(\w+)[ \t]*(?::[^=]*)?=[ \t]*mapped_column\(\s*(?:\w+\.)?Boolean\b/;

/** `Class.attribute` for every boolean column (`Mapped[bool]`, optional or not, or `mapped_column(Boolean…)`), including the ones a class inherits. */
export function booleanColumns(modelSources: string[]): Set<string> {
  const own = new Map<string, Set<string>>();
  const bases = new Map<string, string[]>();
  for (const source of modelSources) {
    const code = maskNonCode(source);
    let current = "";
    let offset = 0;
    for (const line of code.split("\n")) {
      const head = /^class[ \t]+(\w+)[ \t]*(\()?/.exec(line);
      if (head) {
        current = head[1];
        own.set(current, own.get(current) ?? new Set());
        // The base list may run over several lines; keyword arguments are not bases.
        const listed = head[2] ? callArguments(code, offset + head[0].length) : [];
        bases.set(
          current,
          listed
            .filter((base) => !/^\w+\s*=/.test(base))
            .map((base) => base.split("[")[0].trim().split(".").pop() ?? "")
            .filter(Boolean),
        );
      } else if (current) {
        const column = BOOLEAN_ANNOTATION.exec(line) ?? BOOLEAN_TYPE.exec(line);
        if (column) own.get(current)?.add(column[1]);
      }
      offset += line.length + 1;
    }
  }
  const collect = (name: string, into: Set<string>, seen: Set<string>): void => {
    if (seen.has(name)) return;
    seen.add(name);
    for (const attribute of own.get(name) ?? []) into.add(attribute);
    for (const base of bases.get(name) ?? []) collect(base, into, seen);
  };
  const all = new Set<string>();
  for (const name of own.keys()) {
    const attributes = new Set<string>();
    collect(name, attributes, new Set());
    for (const attribute of attributes) all.add(`${name}.${attribute}`);
  }
  return all;
}

const SIMPLE_TERM = /^(?:(asc|desc)\(\s*)?([A-Z]\w*)\.(\w+)\s*\)?(?:\.(asc|desc)\(\))?$/;

/**
 * The first default term that chooses which rows lead, or `null` when the
 * default is plain ascending columns. An explicit `.asc()` on a non-boolean
 * column is the bare column spelled out, not a choice. A term that is not a
 * plain column chooses when it descends, branches (`case(`) or reads a boolean.
 */
export function lead(terms: string[], booleans: Set<string>): Lead | null {
  for (const [index, raw] of terms.entries()) {
    const term = raw.replace(/\s+/g, " ");
    const tieOn = terms.slice(0, index).map((earlier) => earlier.replace(/\s+/g, " "));
    const simple = SIMPLE_TERM.exec(term);
    if (simple) {
      const attribute = simple[3];
      const descending = (simple[1] ?? simple[4]) === "desc";
      const differIn = `\`${attribute}\``;
      if (booleans.has(`${simple[2]}.${attribute}`)) {
        return descending
          ? {
              term,
              does:
                `returns the rows where \`${attribute}\` is true before the rows where it is false ` +
                `(\`${term}\` - a boolean sorts false before true, and descending turns that around)`,
              reverse: "drop the `desc`",
              differIn,
              tieOn,
            }
          : {
              term,
              does:
                `returns the rows where \`${attribute}\` is false before the rows where it is true ` +
                `(\`${term}\` - a boolean sorts false before true)`,
              reverse: "make it `.desc()`",
              differIn,
              tieOn,
            };
      }
      if (descending) {
        return {
          term,
          does: `returns the rows with the largest \`${attribute}\` first (\`${term}\` - descending)`,
          reverse: "drop the `desc`",
          differIn,
          tieOn,
        };
      }
      continue;
    }
    const reads = [...term.matchAll(/\b([A-Z]\w*\.\w+)\b/g)].map((match) => match[1]);
    if (/(?<!\w)(?:desc|case)\(/.test(term) || reads.some((name) => booleans.has(name))) {
      return {
        term,
        does: `orders by \`${term}\`, an expression that decides which rows come first`,
        reverse: null,
        differIn: "what that expression reads",
        tieOn,
      };
    }
  }
  return null;
}

/** Source split into logical statements: an open bracket, a triple-quoted string or a trailing backslash keeps a statement open. */
export function logicalStatements(source: string): string[] {
  const statements: string[] = [];
  let depth = 0;
  let current = "";
  let quote = "";
  const close = (): void => {
    if (current.trim()) statements.push(current.trim());
    current = "";
  };
  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    if (quote) {
      if (char === "\\" && quote.length === 1) {
        current += char + (source[++index] ?? "");
      } else if (source.startsWith(quote, index)) {
        current += quote;
        index += quote.length - 1;
        quote = "";
      } else if (char === "\n" && quote.length === 1) {
        quote = "";
        index--;
      } else {
        current += char === "\n" ? " " : char;
      }
      continue;
    }
    if (char === '"' || char === "'") {
      quote = source.startsWith(char.repeat(3), index) ? char.repeat(3) : char;
      current += quote;
      index += quote.length - 1;
    } else if (char === "#") {
      while (index + 1 < source.length && source[index + 1] !== "\n") index++;
    } else if (char === "\\" && source[index + 1] === "\n") {
      current += " ";
      index++;
    } else if (char === "\n" && depth === 0) {
      close();
    } else {
      if (char === "(" || char === "[" || char === "{") depth++;
      if (char === ")" || char === "]" || char === "}") depth = Math.max(0, depth - 1);
      current += char === "\n" ? " " : char;
    }
  }
  close();
  return statements;
}

const POSITION = String.raw`\[\s*(?:-?\d+\s*(?::\s*-?\d*)?|:\s*-?\d+)\s*\]`;
// What reads a sequence without regard to its order.
const REDUCTIONS = /(?<![\w.])(?:sorted|set|frozenset|len|sum|any|all|min|max)\(/g;
const LENGTH = /(?<![\w.])len\(/g;
/** A keyword argument that pages the result (`list(offset, limit)` is the repository signature). */
const WINDOW = /^(?:offset|limit)\s*=(?!=)/;
/** `len(name) == 1`, either way round, and not part of a larger sum or an `or`. */
const holdsOne = (name: string): RegExp =>
  new RegExp(
    String.raw`(?<![\w.])len\(\s*${name}\s*\)\s*==\s*1\b(?!\s*(?:[-+*/%]|or\b|if\b))|(?<![-+*/%]\s*)\b1\s*==\s*len\(\s*${name}\s*\)(?!\s*(?:[-+*/%]|or\b|if\b))`,
  );

/** The statement with every call `calls` matches cut out, arguments and all. */
function cut(statement: string, calls: RegExp): string {
  let out = "";
  let index = 0;
  for (const match of statement.matchAll(calls)) {
    const at = match.index ?? 0;
    if (at < index) continue;
    out += `${statement.slice(index, at)}_`;
    index = closing(statement, at + match[0].length);
  }
  return out + statement.slice(index);
}

/** Whether the statement compares something with a list or tuple literal of two or more items, on either side. */
function comparesLiteral(statement: string): boolean {
  const several = (open: number): boolean => {
    const items = callArguments(statement, open + 1);
    return items.length >= 2 && !/\bfor\b/.test(items[0]);
  };
  for (const match of statement.matchAll(/[=!]=/g)) {
    const at = match.index ?? 0;
    const right = /^\s*[[(]/.exec(statement.slice(at + 2));
    if (right && several(at + 2 + right[0].length - 1)) return true;
    const left = /[\])]\s*$/.exec(statement.slice(0, at));
    if (!left) continue;
    const open = opening(statement, left.index);
    // A bracket right after a name or another bracket is a call or a subscript, not a literal.
    if (open >= 0 && !/[\w\])]/.test(statement[open - 1] ?? "") && several(open)) return true;
  }
  return false;
}

const mentions = (name: string, text: string): boolean => new RegExp(String.raw`\b${name}\b`).test(text);

/**
 * Whether an assert states an order. An index or a slice pins a position
 * whatever wraps it. Otherwise the subject - the name, or with no name the
 * statement as a whole - must stand outside every order-blind reduction and be
 * compared with a literal of two or more items, with a sorted copy, or located
 * by `.index(`.
 */
function pinsPositions(statement: string, name: string | null): boolean {
  if (new RegExp(name ? String.raw`\b${name}${POSITION}` : POSITION).test(statement)) return true;
  const bare = cut(statement, REDUCTIONS);
  if (name && !mentions(name, bare)) return false;
  if (/\.index\(/.test(bare) || (name !== null && /(?<![\w.])sorted\(/.test(statement))) return true;
  return comparesLiteral(bare);
}

const VALUE = String.raw`(?!-?\d|None\b|True\b|False\b|_\b)[A-Za-z_"']`;

/** Whether an unpacked name is compared, as a whole, with something that is not a number or a constant - a row, not a count. */
function comparesRow(statement: string, name: string): boolean {
  const operator = String.raw`(?:[=!]=|\bis\s+not\b|\bis\b(?!\s+not\b))`;
  return (
    new RegExp(String.raw`(?<![\w.])${name}\s*${operator}\s*${VALUE}`).test(statement) ||
    new RegExp(String.raw`(?<![\w.])${VALUE}[\w.]*\s*${operator}\s*${name}\b(?![.\w([])`).test(statement)
  );
}

const ASSIGNMENT = /^(\(?\s*\*?[A-Za-z_]\w*(?:\s*,\s*\*?[A-Za-z_]\w*)*\s*,?\s*\)?)\s*(?::[^=]+?)?\s*=(?!=)\s*(.+)$/s;

/**
 * Whether a test calls `method` (any of them, given several) without naming a
 * sort and asserts the order of what comes back - on the call itself, or on a
 * name the result was bound or unpacked to and the names derived from it,
 * within one test function. A module helper that returns the call counts as
 * the call; `sort=None` names no sort.
 *
 * A name is tracked as the result, as one of several unpacked targets, or as a
 * position taken from the result (`first = rows[0]`). Any assert on a position
 * is an order assert; an unpacked target needs an attribute read, a pinned
 * position, or a comparison with a row - `rows, total = ...` unpacks too, and a
 * count compared with a number says nothing; the result needs a pinned
 * position. Rebinding a name to anything else stops tracking it.
 *
 * One row has no order: a binding some assert says holds exactly one row
 * (`len(rows) == 1`) asserts nothing by its position, wherever in the test
 * that assert stands, and neither does what is taken from it. So a binding is
 * settled only when it is rebound or the test ends. A window is the exception:
 * the one row of `list(offset=1, limit=1)` is the row the order put there, so
 * a call that names `offset` or `limit` is never read as one row.
 */
export function assertsOrder(testSource: string, method: string | string[], sortArgument = "sort"): boolean {
  const statements = logicalStatements(testSource);
  const names = [...new Set([sortArgument, "sort"])].join("|");
  const sorts = new RegExp(String.raw`^(?:${names})\s*=(?!=)(?!\s*None\s*$)`);
  const direct = String.raw`\.(?:${[method].flat().join("|")})\(`;
  const unsortedCall = (statement: string, pattern: string): boolean =>
    [...statement.matchAll(new RegExp(pattern, "g"))].some(
      (match) => !callArguments(statement, (match.index ?? 0) + match[0].length).some((arg) => sorts.test(arg)),
    );
  const windowedCall = (statement: string): boolean =>
    [...statement.matchAll(new RegExp(direct, "g"))].some((match) =>
      callArguments(statement, (match.index ?? 0) + match[0].length).some((arg) => WINDOW.test(arg)),
    );
  const helpers: string[] = [];
  let enclosing = "";
  for (const statement of statements) {
    const def = /^(?:async\s+)?def\s+(\w+)\(/.exec(statement);
    if (def) enclosing = def[1];
    else if (enclosing && /^return\b/.test(statement) && unsortedCall(statement, direct)) helpers.push(enclosing);
  }
  const call = helpers.length > 0 ? String.raw`${direct}|(?<![\w.])(?:${helpers.join("|")})\(` : direct;

  type Held = "result" | "unpacked" | "position";
  interface Binding {
    held: Held;
    /** An assert pinned a position on this binding. */
    asserted: boolean;
    /** An assert said this binding holds exactly one row: one row has no order. */
    single: boolean;
    /** The call named a window, so even one row is the row the order chose. */
    windowed: boolean;
    /** The bindings this one was taken from: what is taken from one row is that row. */
    from: Binding[];
  }
  let tracked = new Map<string, Binding>();
  const oneRow = (binding: Binding): boolean =>
    !binding.windowed && (binding.single || (binding.from.length > 0 && binding.from.every(oneRow)));
  const settled = (binding: Binding | undefined): boolean => Boolean(binding?.asserted && !oneRow(binding));
  const closes = (): boolean => [...tracked.values()].some(settled);
  for (const statement of statements) {
    if (/^(?:async\s+)?def\s/.test(statement)) {
      if (closes()) return true;
      tracked = new Map();
      continue;
    }
    const unsorted = unsortedCall(statement, call);
    if (/^assert\b/.test(statement)) {
      if (unsorted && unsortedCall(cut(statement, REDUCTIONS), call) && pinsPositions(statement, null)) return true;
      if (unsorted && new RegExp(String.raw`\)\s*${POSITION}`).test(statement)) return true;
      for (const [name, binding] of tracked) {
        const { held } = binding;
        if (holdsOne(name).test(statement)) binding.single = true;
        if (
          (held === "position" && mentions(name, cut(statement, LENGTH))) ||
          (held === "unpacked" && new RegExp(String.raw`\b${name}\.\w`).test(statement)) ||
          (held === "unpacked" && comparesRow(cut(statement, REDUCTIONS), name)) ||
          (held !== "position" && pinsPositions(statement, name))
        )
          binding.asserted = true;
      }
      continue;
    }
    const assignment = ASSIGNMENT.exec(statement);
    if (!assignment) continue;
    const right = assignment[2];
    const known = [...tracked.keys()];
    const sources = known.filter((name) => mentions(name, right));
    const positioned =
      known.some((name) => new RegExp(String.raw`\b${name}${POSITION}`).test(right)) ||
      (unsorted && new RegExp(String.raw`\)\s*${POSITION}`).test(right)) ||
      sources.some((name) => tracked.get(name)?.held === "position");
    const derived = unsorted || sources.length > 0;
    const from = unsorted ? [] : sources.flatMap((name) => tracked.get(name) ?? []);
    const windowed = unsorted && windowedCall(statement);
    const targets = assignment[1].replace(/[()*\s]/g, "").split(",").filter(Boolean);
    for (const target of targets) {
      if (settled(tracked.get(target))) return true;
      const held: Held | null = positioned ? "position" : derived ? (targets.length > 1 ? "unpacked" : "result") : null;
      if (held) tracked.set(target, { held, asserted: false, single: false, windowed, from });
      else tracked.delete(target);
    }
  }
  return closes();
}

/**
 * The test files of one repository module: `test_<module>.py` and its
 * `test_<module>_<aspect>.py` splits. A file that mirrors a sibling module
 * with a longer name (`test_<module>_<more>.py` for `<module>_<more>.py`)
 * belongs to that sibling.
 */
function testFilesOf(testsDir: string, module: string, modules: string[]): string[] {
  const parts = module.replace(/\.py$/, "").split("/");
  const stem = parts.pop() ?? "";
  const folder = join(testsDir, ...parts);
  if (!existsSync(folder)) return [];
  const prefix = parts.length > 0 ? `${parts.join("/")}/` : "";
  const siblings = modules
    .filter((other) => other.startsWith(prefix) && !other.slice(prefix.length).includes("/"))
    .map((other) => other.slice(prefix.length).replace(/\.py$/, ""));
  const owner = (name: string): string =>
    siblings
      .filter((sibling) => name === `test_${sibling}.py` || name.startsWith(`test_${sibling}_`))
      .sort((a, b) => b.length - a.length)[0] ?? "";
  return (readdirSync(folder) as string[])
    .filter((name) => name.endsWith(".py") && owner(name) === stem)
    .map((name) => join(folder, name))
    .filter((path) => statSync(path).isFile());
}

/** One issue per repository list whose own order chooses a lead that no test of the module asserts. */
export function ownOrderIssues(projectRoot: string): string[] {
  const app = join(projectRoot, "backend", "app");
  const repositories = join(app, "repositories");
  const models = join(app, "models");
  const booleans = booleanColumns(layerFiles(models).map((file) => readFileSync(join(models, file), "utf-8")));
  const modules = layerFiles(repositories);
  const issues: string[] = [];
  for (const module of modules) {
    const tests = testFilesOf(join(projectRoot, "backend", "tests", "repositories"), module, modules);
    // Owed once the module has a test file: the file's absence is another check's finding.
    if (tests.length === 0) continue;
    const sources = tests.map((path) => readFileSync(path, "utf-8"));
    for (const order of ownOrders(readFileSync(join(repositories, module), "utf-8"))) {
      const chosen = lead(order.terms, booleans);
      if (!chosen || sources.some((source) => assertsOrder(source, order.methods, order.sortArgument))) continue;
      const testLabel = `tests/repositories/${module.replace(/[^/]+$/, (file) => `test_${file}`)}`;
      const tie = chosen.tieOn.map((term) => `\`${term}\``).join(", ");
      issues.push(
        `backend/app/repositories/${module}:${order.line}: when the caller names no sort, ` +
          `${tie ? `among rows that tie on ${tie}, ` : ""}\`${order.method}\` ${chosen.does}. ` +
          "No test asserts this order, so nothing has checked it against the requirement. Find the requirement's " +
          "statement of this list's order and put it next to that sentence: if they agree, the query stays; if the " +
          `requirement puts the other rows first, ${chosen.reverse ? `the term is reversed - ${chosen.reverse}` : "the expression is what changes"}. ` +
          `Then, in ${testLabel}, seed two rows that ${tie ? `tie on ${tie} and ` : ""}differ in ${chosen.differIn}, ` +
          `call \`${order.method}()\` without a sort, and assert that the row the requirement puts first comes back ` +
          'first - `rows[0]`, or the whole result `== [first, second]` (backend-testing.md "Own order")',
      );
    }
  }
  return issues;
}
