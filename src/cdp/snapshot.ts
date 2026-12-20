/**
 * Instantané compact de la page à partir de l'arbre d'accessibilité.
 * Bien moins cher en tokens qu'une capture d'écran ou que le HTML.
 *
 * Format (une ligne par nœud utile, indentation = imbrication) :
 *   # Titre de la page
 *   - heading "Connexion" [level=1]
 *   - textbox "E-mail" [ref=e412] value="..."
 *   - button "Se connecter" [ref=e418]
 *   - text: Mot de passe oublié ?
 *
 * Les refs sont dérivées du backendNodeId : stables tant que le nœud existe,
 * ce qui permet d'envoyer seulement les différences entre deux étapes.
 */

export interface AXValue {
  type: string;
  value?: unknown;
}

export interface AXNode {
  nodeId: string;
  ignored: boolean;
  role?: AXValue;
  name?: AXValue;
  value?: AXValue;
  properties?: { name: string; value: AXValue }[];
  childIds?: string[];
  parentId?: string;
  backendDOMNodeId?: number;
}

export interface SnapshotOptions {
  /** Seulement les éléments cliquables / remplissables (+ titres pour s'orienter). */
  interactiveOnly?: boolean;
  /** Plafond de caractères renvoyés. */
  maxChars?: number;
  /** Longueur max d'un texte. */
  maxTextLength?: number;
}

const INTERACTIVE = new Set([
  "button", "link", "textbox", "searchbox", "combobox", "checkbox", "radio", "switch",
  "slider", "spinbutton", "menuitem", "menuitemcheckbox", "menuitemradio", "tab",
  "option", "treeitem", "listbox",
]);

/** Rôles dont on n'affiche pas les enfants : leur nom les résume déjà. */
const LEAF = new Set([
  "button", "link", "heading", "menuitem", "menuitemcheckbox", "menuitemradio", "tab",
  "option", "checkbox", "radio", "switch", "textbox", "searchbox", "combobox",
  "img", "image", "spinbutton", "slider", "treeitem",
]);

/** Conteneurs sans valeur propre : on remonte leurs enfants. */
const TRANSPARENT = new Set([
  "generic", "none", "presentation", "LineBreak", "InlineTextBox", "paragraph",
  "group", "Section", "div", "LayoutTable", "LayoutTableRow", "LayoutTableCell",
  "sectionheader", "sectionfooter", "ListMarker", "LabelText",
]);

const STATE_PROPS = ["disabled", "checked", "selected", "expanded", "pressed", "required", "invalid", "focused"];

const str = (v: AXValue | undefined) => (v?.value === undefined || v.value === null ? "" : String(v.value));

function truncate(s: string, max: number) {
  const clean = s.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

export const refFor = (backendNodeId: number) => `e${backendNodeId}`;

export function parseRef(ref: string): number {
  const m = /^e(\d+)$/.exec(ref.trim());
  if (!m) throw new Error(`ref invalide : ${ref}`);
  return Number(m[1]);
}

export function renderSnapshot(nodes: AXNode[], opts: SnapshotOptions = {}): string[] {
  const maxText = opts.maxTextLength ?? 120;
  const byId = new Map(nodes.map((n) => [n.nodeId, n]));
  const root = nodes.find((n) => !n.parentId) ?? nodes[0];
  if (!root) return [];

  const lines: string[] = [];
  const title = str(root.name);
  if (title) lines.push(`# ${truncate(title, maxText)}`);

  const describe = (n: AXNode, role: string): string => {
    const name = truncate(str(n.name), maxText);
    let line = role;
    if (name) line += ` ${JSON.stringify(name)}`;
    if (INTERACTIVE.has(role) && n.backendDOMNodeId) line += ` [ref=${refFor(n.backendDOMNodeId)}]`;
    for (const p of n.properties ?? []) {
      if (p.name === "level") line += ` [level=${str(p.value)}]`;
      else if (STATE_PROPS.includes(p.name)) {
        const v = str(p.value);
        if (v && v !== "false") line += v === "true" ? ` [${p.name}]` : ` [${p.name}=${v}]`;
      }
    }
    const value = truncate(str(n.value), maxText);
    if (value && value !== name) line += ` value=${JSON.stringify(value)}`;
    return line;
  };

  const walk = (id: string, depth: number) => {
    const n = byId.get(id);
    if (!n) return;
    const role = str(n.role);
    const kids = n.childIds ?? [];
    const lift = () => kids.forEach((k) => walk(k, depth));

    if (n.ignored || n === root || TRANSPARENT.has(role)) return lift();

    if (role === "StaticText") {
      if (opts.interactiveOnly) return;
      const text = truncate(str(n.name), maxText);
      if (text) lines.push(`${"  ".repeat(depth)}- text: ${text}`);
      return;
    }

    const keep = opts.interactiveOnly ? INTERACTIVE.has(role) || role === "heading" : true;
    // Un conteneur anonyme (list, row, navigation sans nom…) n'apporte rien en mode interactif.
    if (!keep) return lift();

    lines.push(`${"  ".repeat(opts.interactiveOnly ? 0 : depth)}- ${describe(n, role)}`);
    if (!LEAF.has(role)) kids.forEach((k) => walk(k, depth + 1));
  };

  walk(root.nodeId, 0);
  return lines;
}

export function capLines(lines: string[], maxChars: number): string {
  let total = 0;
  const out: string[] = [];
  for (const l of lines) {
    if (total + l.length + 1 > maxChars) {
      out.push(`… (${lines.length - out.length} lignes coupées, utilise interactiveOnly ou text())`);
      break;
    }
    out.push(l);
    total += l.length + 1;
  }
  return out.join("\n");
}

/** Différences entre deux instantanés (ensembles de lignes, ordre ignoré). */
export function diffLines(prev: string[], next: string[]): string {
  const before = new Map<string, number>();
  const norm = (l: string) => l.trim().replace(/^- /, "");
  for (const l of prev) before.set(norm(l), (before.get(norm(l)) ?? 0) + 1);
  const added: string[] = [];
  for (const l of next) {
    const k = norm(l);
    const c = before.get(k) ?? 0;
    if (c > 0) before.set(k, c - 1);
    else added.push(`+ ${k}`);
  }
  const removed: string[] = [];
  for (const [k, c] of before) for (let i = 0; i < c; i++) removed.push(`- ${k}`);
  if (!added.length && !removed.length) return "(aucun changement)";
  return [...removed, ...added].join("\n");
}
