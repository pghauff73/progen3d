# The continued operator

A dot places a shape once and carries its outgoing frame forward. An unchanged frame advances by the measured local X width. The brackets in this example restore the drawing transform. The deformed geometry still sets the spacing.

~~~
Start -> PI() : ....

PI() -> [
    DSX(2 1 1)
    I(Cube gold 1)
]
~~~

Four placements cover X from −1 through 5. Changing the first scale from 2 to 3 changes the spacing from 1.5 to 2. Setting the second scale to zero collapses one side and can trigger Linux solid-integrity error SIC003. Bounding intervals meeting does not guarantee matching surface profiles.

## Continue a group

~~~
PIx-> PI() : ...
PIx() : ...

PI()-> [ DSX(2 1 1) I(Cube gold 1) ]
~~~

PIx binds three placements. Its next definition continues the prior group three times, producing nine. A count such as PI() 3:. is shorthand for three dots. Start may be written before its target. Without Start, the last resolved definition is the entry.

## Continue rotation arguments

~~~
Start -> Series(3)
Seed() -> [ T(2 0 0) I(Cube gold 1) ] R(390,2)
Series(n) n: R(. 1) .
~~~

Each step applies the continued angle around Y and then places Seed, which also applies its own outgoing turn. R(. ,.) continues both operands. R(45 .) continues only the axis. The original 390 degrees survive. Values come from the relevant outgoing rotation of the referenced definition. A bracket-local turn cannot supply them. An unrelated translation cannot stand in for rotation.

Continued documents are bounded to 20,000 characters, 64 definitions, 512 written references, counts from 1 through 512 and 4,096 expanded rule visits. Native limits also apply. Missing references, unresolved rotation values, cycles and excessive counts fail compilation. Conventional grammar still follows its existing path. Static spacing assumes a deterministic shape at the sampled time. Save the compact source when editing. Some native diagnostics and trace columns refer to the generated ordinary rule bodies.

Run the headless native regression with `tests/run_continued_operator.sh` from the repository root. It uses the desktop grammar, transformation and scene sources without creating a window.
