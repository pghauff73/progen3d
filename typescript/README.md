# ProGen3D spatial visitor

This standalone TypeScript adapter exercises a subset of the native grammar without OpenGL. It does not replace the C++ parser or load Paper Studio.

Run from this directory with Node 24 or later.

```sh
npm ci
npm run check
```

The tests alone run with `node --test test.mjs` without installation.

```ts
import { compile } from "./spatial.ts";

const result = compile(`
Start -> T(2 0 0) [ S(3 1 1) Child ] Camera(outside)
Child -> T(4 0 0) I(Cube material(red) 1 1) Camera(inside)
`, { seed: 42 });
console.log(result.scene.leaves().map(leaf => [leaf.name, leaf.world[12]]));
// Cube 14, inside 14, outside 2
```

## State contract

- compile parses first. SpatialVisitor.run creates a new identity root with empty bindings and scene on each run. Start is preferred, otherwise the first rule runs.
- Each operation returns the next context. Column-major matrices postmultiply in source order. Unbracketed rule calls expand inline for transforms. Brackets restore the prior transform. Local bindings are copied on declaration and leave scope on return.
- Leaves carry immutable world matrices. Camera(name) is an experimental pose leaf. Projection, view extraction, geometry and GPU uploads belong to the host.
- The optional footprint callback returns world-space cell IDs for a primitive. Without it no cells are claimed. The optional accept callback may query context.scene.occupied(cell) before commit. Both callbacks must be pure. A persistent log supports rollback and linear occupancy lookup for small tests.
- For a spatial alternative use visitor.continueWith(parent, "Try", "Roof"). Only SpatialRejection retries from the original parent. Both entries return their final contexts. Other errors propagate. GrammarError.diagnostic has one-based UTF-16 columns with exclusive end positions.
- Path-based random values use seed, operation path and variable name. Inserting an earlier sibling with the same label can change an occurrence index. This prototype does not reproduce native RNG streams.

## Coverage

One rule header per line, unparameterised calls, brackets, T, S, A(degrees axis), R and R* declarations, scalar literals or names, I(name material(name) [alpha [scale]]) and line comments. R* uses inclusive inward-rounded bounds with at most 2^32 choices. The visitor caps depth at 128 and operations at 100,000 per evaluation.

The [native guide](../examples/Progen3D_Example_Grammar_Corpus/reference/Progen3D_Grammar_Writing_Guide.md) describes the broader language. Probability arrows, repeats, expressions, dual transforms and catalogue validation are outside this adapter. The suite checks the repository README example and independently calculated transforms. It does not compare native binaries.
