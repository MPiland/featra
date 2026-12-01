/**
 * STORY-78 AC2 over the real source: each primary Button, found in the parsed JSX (vite's parser, the build's own),
 * sits in an action group (`data-actions`), and no group holds two primaries that can show at once.
 *
 * - A primary's group is the nearest element round it, in its own JSX, that carries `data-actions`.
 * - A component may take buttons through a prop it draws inside a group (Dialog's `actions`): a primary passed in that
 *   prop is in that group.
 * - A component whose primary has no group in its own file (AcceptStory) is a primary wherever it is drawn, and each
 *   of those places must give it a group.
 * - A variant worked out at run time is a primary whenever it can be one: `besideAccept ? "secondary" : "primary"` is
 *   a primary unless `besideAccept`, and where its component is drawn, unless what that prop is given. Any other
 *   expression that mentions "primary" is a primary always.
 * - Two primaries in one group are fine only when they can't show together: one only if X and the other only if not X
 *   (`X && …`, either side of `X ? … : …`, or a variant that is primary unless X).
 */
import { parseAst } from "vite";

/** An ESTree node as the parser gives it: its type, its span and its children under any key. */
interface Node {
  type: string;
  start: number;
  end: number;
  [key: string]: unknown;
}

export interface Source {
  file: string;
  text: string;
}

/** A primary found in the source, with the group it sits in. */
export interface Primary {
  file: string;
  line: number;
  /** The element drawn: Button, or a component that draws a primary. */
  element: string;
  /** The component it is drawn in. */
  component: string | undefined;
  /** The group's element, as `file:offset`, or null. */
  group: string | null;
  /** When it shows: `if:X` or `not:X`, X the condition's source text. */
  conditions: string[];
}

/** A component that is a primary wherever it is drawn: always, or only if (or unless) one of its props. */
interface DrawnAsPrimary {
  prop?: string;
  when?: "if" | "not";
}

interface Parsed extends Source {
  ast: Node;
}

const isNode = (v: unknown): v is Node => typeof v === "object" && v !== null && typeof (v as Node).type === "string";

/** Walks a tree, giving each node with its ancestors, nearest last. */
function walk(node: Node, visit: (node: Node, path: readonly Node[]) => void, path: Node[] = []) {
  visit(node, path);
  path.push(node);
  for (const [key, value] of Object.entries(node)) {
    if (key === "parent") continue;
    for (const child of Array.isArray(value) ? value : [value]) if (isNode(child)) walk(child, visit, path);
  }
  path.pop();
}

const nameOf = (el: Node): string | undefined => {
  const name = (el.openingElement as Node | undefined)?.name as Node | undefined;
  return name?.type === "JSXIdentifier" ? (name.name as string) : undefined;
};

const attr = (el: Node, name: string) =>
  ((el.openingElement as Node).attributes as Node[]).find(
    (a) => a.type === "JSXAttribute" && (a.name as Node).name === name,
  );

/** An attribute's value: the string, or the expression in its braces. */
const valueOf = (a: Node | undefined): Node | undefined => {
  const v = a?.value as Node | null | undefined;
  if (!v) return undefined;
  return v.type === "JSXExpressionContainer" ? (v.expression as Node) : v;
};

const isPrimary = (n: Node | undefined) => n?.type === "Literal" && n.value === "primary";

/** Whether a node holds the string "primary" anywhere: a variant that can be primary. */
function mentionsPrimary(node: Node): boolean {
  let found = false;
  walk(node, (n) => {
    if (isPrimary(n)) found = true;
  });
  return found;
}

/** The component a node is drawn in: the nearest named function round it. */
function componentOf(path: readonly Node[]): string | undefined {
  for (let i = path.length - 1; i >= 0; i--) {
    const n = path[i]!;
    if (n.type === "FunctionDeclaration") return ((n.id as Node | null)?.name as string) ?? undefined;
    if (n.type === "VariableDeclarator" && /Function/.test((n.init as Node | null)?.type ?? ""))
      return (n.id as Node).name as string;
  }
  return undefined;
}

const textOf = (source: Parsed, n: Node) => source.text.slice(n.start, n.end).replace(/\s+/g, " ");

/** The (component, prop) pairs whose prop is drawn inside a group: `{actions}` in Dialog's `data-actions` row. */
function groupedSlots(parsed: readonly Parsed[]): Set<string> {
  const slots = new Set<string>();
  for (const { ast } of parsed)
    walk(ast, (n, path) => {
      if (n.type !== "JSXExpressionContainer" || (n.expression as Node).type !== "Identifier") return;
      const inGroup = path.some((p) => p.type === "JSXElement" && attr(p, "data-actions"));
      const component = componentOf(path);
      if (inGroup && component) slots.add(`${component}.${(n.expression as Node).name as string}`);
    });
  return slots;
}

/** Where a primary sits (`path` ends with it): its group, and the conditions it is drawn under on the way there. */
function placeOf(source: Parsed, path: readonly Node[], slots: ReadonlySet<string>) {
  const conditions: string[] = [];
  for (let i = path.length - 2; i >= 0; i--) {
    const n = path[i]!;
    const child = path[i + 1];
    if (n.type === "ConditionalExpression" && child && child !== n.test)
      conditions.push(`${child === n.consequent ? "if" : "not"}:${textOf(source, n.test as Node)}`);
    if (n.type === "LogicalExpression" && n.operator === "&&" && child === n.right)
      conditions.push(`if:${textOf(source, n.left as Node)}`);
    if (n.type === "JSXElement" && attr(n, "data-actions")) return { group: `${source.file}:${n.start}`, conditions };
    if (n.type === "JSXAttribute") {
      const owner = path[i - 2];
      const component = owner && nameOf(owner);
      if (component && slots.has(`${component}.${(n.name as Node).name as string}`))
        return { group: `${source.file}:${owner.start}`, conditions };
    }
  }
  return { group: null, conditions };
}

/** Whether an element is a primary, and the condition of its own it is one under. */
function primaryOf(source: Parsed, el: Node, drawn: ReadonlyMap<string, DrawnAsPrimary>) {
  const name = nameOf(el);
  if (name === undefined) return null;
  const as = drawn.get(name);
  if (as) {
    if (!as.prop) return { name, conditions: [] };
    const given = valueOf(attr(el, as.prop));
    // A prop not given is false: a primary "unless" it is one always, a primary "if" it is none.
    if (!given) return as.when === "not" ? { name, conditions: [] } : null;
    return { name, conditions: [`${as.when}:${textOf(source, given)}`] };
  }
  if (name !== "Button" && name !== "MenuButton") return null;
  const variant = valueOf(attr(el, "variant"));
  if (!variant || !mentionsPrimary(variant)) return null;
  const { consequent, alternate, test } = variant as { consequent?: Node; alternate?: Node; test?: Node };
  // One side of a `? :` of two strings: a primary only on that side. Anything else that can be primary always is.
  const sided =
    variant.type === "ConditionalExpression" && consequent?.type === "Literal" && alternate?.type === "Literal";
  if (!sided || isPrimary(consequent) === isPrimary(alternate)) return { name, conditions: [] };
  return { name, conditions: [`${isPrimary(consequent) ? "if" : "not"}:${textOf(source, test!)}`] };
}

const parse = (text: string) => parseAst(text, { lang: "tsx" }) as unknown as Node;

/** Every JSX element `<name …>` in a source, as its opening tag's text: read by the parser, so no string fools it. */
export function openingTags(text: string, name: string): string[] {
  const out: string[] = [];
  walk(parse(text), (n) => {
    if (n.type === "JSXOpeningElement" && (n.name as Node).type === "JSXIdentifier" && (n.name as Node).name === name)
      out.push(text.slice(n.start, n.end));
  });
  return out;
}

/** Every primary in the source. */
export function primaries(sources: readonly Source[]): Primary[] {
  const parsed = sources.map((s) => ({ ...s, ast: parse(s.text) }));
  const slots = groupedSlots(parsed);
  const found: Primary[] = [];
  // Components drawn as a primary: any whose own primary is left to the group of the place that draws it.
  const drawn = new Map<string, DrawnAsPrimary>();
  let grew = true;
  while (grew) {
    grew = false;
    found.length = 0;
    for (const source of parsed)
      walk(source.ast, (n, path) => {
        if (n.type !== "JSXElement") return;
        const primary = primaryOf(source, n, drawn);
        if (!primary) return;
        const place = placeOf(source, [...path, n], slots);
        const component = componentOf(path);
        const line = source.text.slice(0, n.start).split("\n").length;
        const conditions = [...primary.conditions, ...place.conditions];
        found.push({ file: source.file, line, element: primary.name, component, group: place.group, conditions });
        if (place.group !== null || !component || drawn.has(component)) return;
        // Left to its caller's group. A variant that turns on one of the component's own props goes with it to each
        // caller; any other condition only makes it show less often, so it is a primary as far as the caller can tell.
        const own = primary.conditions.length === 1 ? primary.conditions[0]!.match(/^(if|not):(\w+)$/) : null;
        drawn.set(component, own ? { when: own[1] as "if" | "not", prop: own[2] } : {});
        grew = true;
      });
  }
  return found;
}

/** Whether two primaries can't show together: one only if X, the other only if not X. */
const exclusive = (a: Primary, b: Primary) =>
  a.conditions.some((c) => {
    const at = c.indexOf(":");
    return b.conditions.includes(`${c.slice(0, at) === "if" ? "not" : "if"}${c.slice(at)}`);
  });

/** What breaks one primary per group, as readable lines; none is the goal. */
export function primaryProblems(sources: readonly Source[]): string[] {
  const found = primaries(sources);
  const problems: string[] = [];
  // A primary with no group in its own file is left to the place that draws its component, which is a primary of its
  // own above; so it needs a place that draws it.
  for (const p of found)
    if (p.group === null && !found.some((q) => q.element === p.component))
      problems.push(`a primary in no group: ${p.file}:${p.line}`);
  const byGroup = new Map<string, Primary[]>();
  for (const p of found) if (p.group !== null) byGroup.set(p.group, [...(byGroup.get(p.group) ?? []), p]);
  for (const [group, members] of byGroup)
    for (let a = 0; a < members.length; a++)
      for (let b = a + 1; b < members.length; b++)
        if (!exclusive(members[a]!, members[b]!))
          problems.push(`two primaries in one group (${group}): lines ${members[a]!.line} and ${members[b]!.line}`);
  return problems;
}
