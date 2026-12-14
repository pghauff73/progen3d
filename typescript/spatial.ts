import {
  GrammarError,
  parse,
  type Document,
  type Operation,
  type Token,
} from "./parser.ts";

type Matrix = readonly number[];
type Binding = Readonly<{
  minimum: number;
  maximum: number;
  integer: boolean;
  value: number;
}>;
export type Leaf = Readonly<{
  kind: "instance" | "camera";
  name: string;
  path: string;
  world: Matrix;
  material?: string;
  appearance?: readonly number[];
  cells: readonly string[];
}>;
export type Context = Readonly<{
  world: Matrix;
  path: string;
  seed: number;
  bindings: ReadonlyMap<string, Binding>;
  scene: SpatialState;
}>;
export type Options = {
  seed?: number;
  // Return world-space cell IDs using the host's primitive catalogue and grid.
  footprint?: (leaf: Leaf, context: Context) => readonly string[];
  accept?: (leaf: Leaf, context: Context) => boolean;
};

// A persistent log makes reverting to a previous scene a reference change.
export class SpatialState {
  readonly previous?: SpatialState;
  readonly leaf?: Leaf;
  constructor(previous?: SpatialState, leaf?: Leaf) {
    this.previous = previous;
    this.leaf = leaf;
    Object.freeze(this);
  }
  occupied(cell: string): boolean {
    for (
      let state: SpatialState | undefined = this;
      state;
      state = state.previous
    )
      if (state.leaf?.cells.includes(cell)) return true;
    return false;
  }
  leaves(): Leaf[] {
    const output: Leaf[] = [];
    for (
      let state: SpatialState | undefined = this;
      state;
      state = state.previous
    )
      if (state.leaf) output.push(state.leaf);
    return output.reverse();
  }
}

const identity = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
export function createRootContext(seed = 0): Context {
  if (!Number.isSafeInteger(seed))
    throw new RangeError("Expected a safe integer seed");
  return Object.freeze({
    world: Object.freeze(identity()),
    path: "root",
    seed,
    bindings: new Map<string, Binding>(),
    scene: new SpatialState(),
  });
}

function transform(
  world: Matrix,
  op: Extract<Operation, { kind: "A" | "T" | "S" }>,
  [x, y, z]: number[],
): Matrix {
  const local = identity();
  if (op.kind === "T") local.splice(12, 3, x, y, z);
  else if (op.kind === "S") [local[0], local[5], local[10]] = [x, y, z];
  else {
    if (![0, 1, 2].includes(y))
      throw new GrammarError(
        op,
        ["0", "1", "2"],
        "Invalid rotation axis",
        op.args[1],
      );
    const radians = (x * Math.PI) / 180;
    const a = (y + 1) % 3,
      b = (y + 2) % 3;
    local[5 * a] = local[5 * b] = Math.cos(radians);
    local[4 * a + b] = Math.sin(radians);
    local[4 * b + a] = -Math.sin(radians);
  }
  const result = Array<number>(16).fill(0);
  for (let column = 0; column < 4; column++)
    for (let row = 0; row < 4; row++)
      for (let k = 0; k < 4; k++)
        result[4 * column + row] += world[4 * k + row] * local[4 * column + k];
  if (!result.every(Number.isFinite))
    throw new GrammarError(op, ["finite matrix"], "Transform overflow");
  return Object.freeze(result);
}

function sample(key: string): number {
  let hash = 2166136261;
  for (const character of key)
    hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  hash = Math.imul(hash ^ (hash >>> 16), 0x7feb352d);
  hash = Math.imul(hash ^ (hash >>> 15), 0x846ca68b);
  return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
}

export class SpatialRejection extends Error {}

export class SpatialVisitor {
  private readonly document: Document;
  private readonly options: Options;
  constructor(document: Document, options: Options = {}) {
    this.document = document;
    this.options = options;
  }

  private remaining = 0;
  run(): Context {
    const root = createRootContext(this.options.seed);
    return this.evaluate(root);
  }

  // Host-controlled continuation. The native probability arrow remains separate.
  evaluate(parent: Context, entry = this.document.entry): Context {
    const body = this.document.rules.get(entry);
    if (!body) throw new RangeError("Unknown entry " + entry);
    this.remaining = 100000;
    return this.sequence(body, parent, 0);
  }

  continueWith(parent: Context, primary: string, fallback: string): Context {
    try {
      return this.evaluate(parent, primary);
    } catch (error) {
      if (!(error instanceof SpatialRejection)) throw error;
      return this.evaluate(parent, fallback);
    }
  }

  private sequence(
    body: Operation[],
    incoming: Context,
    depth: number,
  ): Context {
    let current = incoming;
    for (const op of body) current = this.visit(op, current, depth);
    return current;
  }

  private visit(op: Operation, ctx: Context, depth: number): Context {
    if (--this.remaining < 0)
      throw new GrammarError(
        op,
        ["smaller expansion"],
        "Operation budget exceeded",
      );
    if (depth >= 128)
      throw new GrammarError(
        op,
        ["finite expansion"],
        "Expansion depth exceeded",
      );
    const path = ctx.path + "/" + op.id;
    const resolve = (token: Token) => {
      const value =
        token.kind === "number"
          ? Number(token.value)
          : ctx.bindings.get(token.value)?.value;
      if (value === undefined || !Number.isFinite(value))
        throw new GrammarError(
          op,
          ["number", "bound variable"],
          "Expected finite scalar",
          token,
        );
      return value;
    };
    switch (op.kind) {
      case "scope":
      case "call": {
        const body =
          op.kind === "scope" ? op.body : this.document.rules.get(op.name);
        if (!body)
          throw new GrammarError(
            op,
            ["defined rule"],
            "Unknown rule " + op.at.value,
          );
        const child = this.sequence(body, { ...ctx, path }, depth + 1);
        // Native rule calls expand inline. Only brackets restore the transform.
        return {
          ...ctx,
          scene: child.scene,
          world: op.kind === "scope" ? ctx.world : child.world,
        };
      }
      case "T":
      case "A":
      case "S":
        return {
          ...ctx,
          world: transform(ctx.world, op, op.args.map(resolve)),
        };
      case "R":
      case "R*": {
        let [minimum, maximum] = op.args.map(resolve);
        const integer = op.kind === "R*";
        if (integer) {
          minimum = Math.ceil(minimum);
          maximum = Math.floor(maximum);
        }
        if (
          minimum > maximum ||
          !Number.isFinite(maximum - minimum) ||
          (integer &&
            (![minimum, maximum].every(Number.isSafeInteger) ||
              maximum - minimum >= 4294967296))
        )
          throw new GrammarError(
            op,
            ["valid range"],
            "Invalid stochastic bounds",
            op.args[1],
          );
        const u = sample(JSON.stringify([ctx.seed, path, op.name]));
        const value = integer
          ? minimum + Math.floor(u * (maximum - minimum + 1))
          : Math.min(maximum, minimum + u * (maximum - minimum));
        const binding = Object.freeze({ minimum, maximum, integer, value });
        return {
          ...ctx,
          bindings: new Map(ctx.bindings).set(op.name, binding),
        };
      }
      case "instance":
      case "camera": {
        const appearance =
          op.kind === "instance"
            ? {
                material: op.material,
                appearance: Object.freeze(op.args.map(resolve)),
              }
            : {};
        const candidate: Leaf = Object.freeze({
          kind: op.kind,
          name: op.name,
          path,
          world: ctx.world,
          ...appearance,
          cells: Object.freeze([] as string[]),
        });
        const cells =
          op.kind === "camera"
            ? []
            : (this.options.footprint?.(candidate, ctx) ?? []);
        const leaf = Object.freeze({
          ...candidate,
          cells: Object.freeze([...cells]),
        });
        if (this.options.accept && !this.options.accept(leaf, ctx))
          throw new SpatialRejection(path);
        return { ...ctx, scene: new SpatialState(ctx.scene, leaf) };
      }
    }
  }
}

export function compile(source: string, options: Options = {}): Context {
  return new SpatialVisitor(parse(source), options).run();
}
