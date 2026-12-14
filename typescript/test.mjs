import test from "node:test";
import assert from "node:assert/strict";
import { parse, GrammarError } from "./parser.ts";
import {
  compile,
  createRootContext,
  SpatialVisitor,
  SpatialRejection,
} from "./spatial.ts";

const cube = "I(Cube material(red) 1 0.5)";
const position = (leaf) =>
  leaf.world.slice(12, 15).map((v) => Math.round(v * 1e9) / 1e9);
const cells = { footprint: (leaf) => [position(leaf).join(",")] };
test("README grammar expands Start -> Building and restores identity", () => {
  const result = compile(`Start -> Building

Building ->
[
    S(8 0.25 6)
    I(CubeY material(softgreyconcrete) 1 0.5)
]`);
  assert.deepEqual(result.world, createRootContext().world);
  const [leaf] = result.scene.leaves();
  assert.equal(leaf.material, "softgreyconcrete");
  assert.deepEqual(leaf.appearance, [1, 0.5]);
  assert.deepEqual(
    [leaf.world[0], leaf.world[5], leaf.world[10]],
    [8, 0.25, 6],
  );
});
test("rule call inherits parent and bracket isolates siblings", () => {
  const result = compile(`Start -> T(2 0 0) [ S(3 1 1) Child ] Camera(outside)
Child -> T(4 0 0) ${cube} Camera(inside)`);
  assert.deepEqual(
    result.scene.leaves().map((l) => [l.name, l.world[12]]),
    [
      ["Cube", 14],
      ["inside", 14],
      ["outside", 2],
    ],
  );
});
test("noncommuting rotations X Y Z with local translation", () => {
  for (const [axis, vector, expected] of [
    [0, "0 1 0", [1, 2, 4]],
    [1, "0 0 1", [2, 2, 3]],
    [2, "1 0 0", [1, 3, 3]],
  ]) {
    const result = compile(
      `Start -> T(1 2 3) A(90 ${axis}) [ T(${vector}) Camera(child) ]`,
    );
    assert.deepEqual(position(result.scene.leaves()[0]), expected);
  }
});
test("unbracketed rule transforms persist", () => {
  assert.deepEqual(
    position(
      compile("Start -> Move Camera(a)\nMove -> T(9 0 0)").scene.leaves()[0],
    ),
    [9, 0, 0],
  );
});
test("sibling sees committed occupancy, camera contributes no cells", () => {
  const observations = [];
  const result = compile(
    `Start -> [ T(1 0 0) ${cube} ] [ Camera(b) ${cube} ]`,
    {
      ...cells,
      accept: (leaf, ctx) => {
        observations.push(ctx.scene.occupied("1,0,0"));
        return true;
      },
    },
  );
  assert.deepEqual(observations, [false, true, true]);
  assert.deepEqual(result.scene.leaves()[1].cells, []);
  assert.equal(result.scene.occupied("0,0,0"), true);
});
test("reject after nested commit discards camera, cells, binding and pose before fallback", () => {
  const parent = compile(`Start -> R H(2 2) ${cube}`, cells);
  const visitor = new SpatialVisitor(
    parse(`Try -> R H(5 5) [ T(4 0 0) ${cube} Camera(lost) ] ${cube}
Roof -> T(0 H 0) ${cube}`),
    {
      ...cells,
      accept: (leaf, ctx) =>
        leaf.cells.every((cell) => !ctx.scene.occupied(cell)),
    },
  );
  const result = visitor.continueWith(parent, "Try", "Roof");
  assert.deepEqual(result.scene.leaves().map(position), [
    [0, 0, 0],
    [0, 2, 0],
  ]);
  assert.equal(result.scene.occupied("4,0,0"), false);
  assert.equal(parent.scene.leaves().length, 1);
  assert.throws(
    () => visitor.continueWith(parent, "Try", "Try"),
    SpatialRejection,
  );
});
test("semantic failure cannot trigger fallback", () => {
  const visitor = new SpatialVisitor(
    parse("Bad -> T(Missing 0 0)\nOther -> Camera(ok)"),
  );
  assert.throws(
    () => visitor.continueWith(createRootContext(), "Bad", "Other"),
    GrammarError,
  );
});
test("parent samples inherited once and shadowing remains local", () => {
  const result = compile(
    "Start -> R H(1 5) [ Child ] [ R H(8 8) T(H 0 0) Camera(b) ] Child\nChild -> [ T(H 0 0) Camera(a) ]",
  );
  const h = result.bindings.get("H").value;
  assert.deepEqual(
    result.scene.leaves().map((l) => l.world[12]),
    [h, 8, h],
  );
});
test("repeat derivation creates fresh scene, same seed and independent named siblings", () => {
  const source =
    "Start -> [ Child ]\nChild -> R Size(1 5) T(Size 0 0) Camera(test)";
  const visitor = new SpatialVisitor(parse(source), { seed: 123 });
  const first = visitor.run(),
    second = visitor.run();
  assert.notEqual(first.scene, second.scene);
  assert.deepEqual(first, second);
  const other = compile(
    source.replace("[ Child ]", "Camera(extra) [ Child ]"),
    { seed: 123 },
  );
  assert.deepEqual(
    first.scene.leaves()[0].world,
    other.scene.leaves()[1].world,
  );
});
test("10,000 seeds keep R bounded and R* integral with both endpoints", () => {
  const document = parse("Start -> R F(-2.5 3) R* N(1.2 4.9)");
  const seen = new Set();
  for (let seed = 0; seed < 10000; seed++) {
    const { bindings } = new SpatialVisitor(document, { seed }).run();
    const f = bindings.get("F").value,
      n = bindings.get("N").value;
    assert.ok(f >= -2.5 && f <= 3);
    assert.ok(Number.isInteger(n) && n >= 2 && n <= 4);
    seen.add(n);
  }
  assert.deepEqual(seen, new Set([2, 3, 4]));
});
test("bad range, nonfinite input, invalid axis, unknown rule and recursion fail closed", () => {
  for (const body of [
    "R H(3 2)",
    "R* H(1.2 1.9)",
    "T(1e400 0 0)",
    "A(2 3)",
    "Missing",
    "Start",
  ])
    assert.throws(() => compile("Start -> " + body), GrammarError);
});
test("exact token span and rule on malformed input, CRLF", () => {
  assert.throws(
    () => compile("Start -> Bad\r\nBad -> T(1 2 )"),
    (error) => {
      const d = error.diagnostic;
      assert.equal(d.nodeId, "Bad/T#0");
      assert.equal(d.rule, "Bad");
      assert.deepEqual([d.line, d.column, d.endColumn], [2, 14, 15]);
      assert.deepEqual(d.expected, ["number", "identifier"]);
      assert.deepEqual(d.actual, { type: ")", value: ")" });
      return true;
    },
  );
});
test("unsupported alternatives and unclosed scopes are errors", () => {
  for (const source of [
    "Start -> Child -> Other",
    "Start -> [ Camera(x)",
    "Start -> Camera(x)\n-> Camera(y)",
  ])
    assert.throws(() => compile(source), GrammarError);
});
