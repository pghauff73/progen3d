// Phase 1 subset. Keep source spans on operands as well as operations.
export type Token = Readonly<{
  kind: string;
  value: string;
  line: number;
  column: number;
}>;
type Location = { id: string; rule: string; at: Token };
export type Operation = Location &
  (
    | { kind: "scope"; body: Operation[] }
    | { kind: "T" | "A" | "S"; args: Token[] }
    | { kind: "R" | "R*"; name: string; args: Token[] }
    | { kind: "instance"; name: string; material: string; args: Token[] }
    | { kind: "call" | "camera"; name: string }
  );
export type Document = {
  entry: string;
  rules: ReadonlyMap<string, Operation[]>;
};

export class GrammarError extends Error {
  readonly diagnostic;
  constructor(
    node: Location,
    expected: string[],
    message: string,
    actual = node.at,
  ) {
    super(message);
    this.diagnostic = {
      rule: node.rule,
      nodeId: node.id,
      line: actual.line,
      column: actual.column,
      endColumn: actual.column + actual.value.length,
      expected,
      actual: { type: actual.kind, value: actual.value },
      message,
      blocking: true,
    };
  }
}

function tokenize(source: string) {
  const tokens: Token[] = [];
  const lines = source.split(/\r\n?|\n/);
  lines.forEach((line, index) => {
    const pattern =
      /\/\/.*|->|R\*|[A-Za-z_]\w*|[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|\S/g;
    for (const match of line.matchAll(pattern)) {
      const value = match[0];
      if (value.startsWith("//")) break;
      const kind =
        value === "R*"
          ? value
          : /^[A-Za-z_]/.test(value)
            ? "identifier"
            : !Number.isNaN(Number(value))
              ? "number"
              : value;
      tokens.push({ kind, value, line: index + 1, column: match.index! + 1 });
    }
  });
  tokens.push({
    kind: "EOF",
    value: "",
    line: lines.length,
    column: lines.at(-1)!.length + 1,
  });
  return tokens;
}

export function parse(source: string): Document {
  const tokens = tokenize(source);
  let index = 0,
    rule = "<document>",
    id = "root";
  const peek = () => tokens[index];
  const location = () => ({ rule, id, at: peek() });
  function take(...expected: string[]) {
    if (!expected.includes(peek().kind))
      throw new GrammarError(
        location(),
        expected,
        "Expected " + expected.join(" or "),
      );
    return tokens[index++];
  }
  const header = () =>
    (index === 0 || tokens[index - 1].line < peek().line) &&
    peek().kind === "identifier" &&
    tokens[index + 1]?.kind === "->";
  const scalar = () => take("number", "identifier");
  function sequence(path: string, depth: number): Operation[] {
    const body: Operation[] = [];
    const counts = new Map<string, number>();
    if (depth > 128)
      throw new GrammarError(
        location(),
        ["shallower scope"],
        "Scope depth exceeded",
      );
    while (
      !header() &&
      peek().kind !== "EOF" &&
      !(depth && peek().kind === "]")
    ) {
      const label =
        peek().value +
        (["R", "R*"].includes(peek().value)
          ? ":" + tokens[index + 1].value
          : "");
      const occurrence = counts.get(label) ?? 0;
      counts.set(label, occurrence + 1);
      id = path + "/" + label + "#" + occurrence;
      const node = location();
      if (peek().kind === "[") {
        take("[");
        const children = sequence(id, depth + 1);
        id = node.id;
        take("]");
        body.push({ ...node, kind: "scope", body: children });
        continue;
      }
      const kind = take("identifier", "R*").value;
      if (kind === "R" || kind === "R*") {
        const name = take("identifier").value;
        take("(");
        body.push({ ...node, kind, name, args: [scalar(), scalar()] });
        take(")");
      } else if (kind === "T" || kind === "S" || kind === "A") {
        take("(");
        const args = [scalar(), scalar()];
        if (kind !== "A") args.push(scalar());
        take(")");
        body.push({ ...node, kind, args });
      } else if (kind === "I") {
        take("(");
        const name = take("identifier").value;
        if (peek().value !== "material")
          throw new GrammarError(
            location(),
            ["material"],
            "Expected material(name)",
          );
        take("identifier");
        take("(");
        const material = take("identifier").value;
        take(")");
        const args: Token[] = [];
        while (peek().kind !== ")" && args.length < 2) args.push(scalar());
        take(")");
        body.push({ ...node, kind: "instance", name, material, args });
      } else if (kind === "Camera" && peek().kind === "(") {
        take("(");
        const name = take("identifier").value;
        take(")");
        body.push({ ...node, kind: "camera", name });
      } else {
        body.push({ ...node, kind: "call", name: kind });
      }
    }
    return body;
  }
  const rules = new Map<string, Operation[]>();
  do {
    const token = take("identifier");
    rule = id = token.value;
    if (rules.has(rule))
      throw new GrammarError(
        location(),
        ["unique rule"],
        "Duplicate rule",
        token,
      );
    take("->");
    const body = sequence(rule, 0);
    if (!body.length)
      throw new GrammarError(location(), ["operation"], "Empty rule");
    rules.set(rule, body);
  } while (peek().kind !== "EOF");
  return {
    entry: rules.has("Start") ? "Start" : rules.keys().next().value!,
    rules,
  };
}
