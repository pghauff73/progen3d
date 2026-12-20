# Building ProGen3D Editor GUI

## Supported Baseline

The current desktop editor targets Linux with:

- C++17
- GNU Make
- Dear ImGui 1.90.1
- GLFW
- OpenGL
- GLM
- libcurl with OpenSSL
- D-Bus and an XDG Desktop Portal file chooser

The repository contains the expected ImGui, GLFW, GLAD, curl, and OpenSSL dependency layout under `third_party/`.
Native File Dialog Extended 1.3.0 is pinned under `third_party/vendor/nativefiledialog-extended-1.3.0/`; the Linux build compiles its portal backend and obtains D-Bus flags through `pkg-config dbus-1`.

## Clean Build

```bash
make clean
make -j2 all
```

The resulting executables are:

```text
./progen3d-editor-gui
./p3d_to_3dtexmesh
./p3d_to_3view
```

The compatibility target creates a `progen3d` symbolic link:

```bash
make progen3d
```

## Deterministic Binary Package

Build the editor and both conversion tools into a reproducible Linux archive:

```bash
make package
./tests/run_conversion_package_checks.sh
```

The package target writes
`build/packages/progen3d-linux-x86_64.tar.gz` and a matching `.sha256` file.
The package check creates the archive twice, requires byte-identical archives,
verifies the internal `SHA256SUMS`, and exercises both converter help paths.

## Grammar Verification

Run the complete inherited P0, P1, and P2 grammar verification suite:

```bash
./tests/run_p2_checks.sh
```

The focused grammar suite and the complete application build are separate gates. A release candidate must pass both.

## GUI Startup Verification

Run the deterministic GUI startup smoke check:

```bash
./tests/run_gui_smoke_check.sh
```

The check launches `progen3d-editor-gui --smoke-test` under Xvfb when available, verifies initial scene generation, and requires a clean application shutdown.

The smoke mode also renders one complete editor frame and verifies that the active scene reaches the preview texture.

Capture deterministic preview evidence from a local grammar:

```bash
./progen3d-editor-gui \
  --visual-test \
  --capture-preview /tmp/progen3d-preview.ppm \
  --open tests/fixtures/transform_evidence/100_identity_axes.p3d
```

`--visual-test` includes the normal smoke gate. `--capture-preview` writes the resolved preview framebuffer as a top-left-oriented binary PPM image.

## Pointer-independent preview captures

Both `--visual-test` and `--capture-preview <file>` disable ImGui mouse input for the
automated run. A pointer over the preview can otherwise add an outline to the
captured geometry. A click on the orientation cube can also change the camera
during export. Ordinary editor sessions retain picking, highlighting and cube clicks.

On Linux, run `make preview-pointer-check` with Python 3, Pillow, libX11, libXtst,
Mesa software rendering, Xvfb, xvfb-run and xauth installed. The check opens its
own private display, loads the separated elbows and compares the complete RGB
image at the centre, the corner and the centre again. It also exercises the
capture shorthand. A fifth run clicks the cube on the private Xvfb display using
XTEST. Each run must preserve the requested isometric angles within 0.001°.
A late click can change the reported camera even when the saved pixels match.

The test uses a 1600 × 1000 display and a 1140 × 639 preview. When the layout
changes, verify that removing the hover guard exposes the right elbow at the
centre and that removing only the cube guard changes the camera at (1088, 150).
The coordinates alone cannot guarantee that either control was hit.

CI uses Mesa version overrides for this software test because the editor requests
OpenGL 4.6. Keep the overrides local to the test process. A passing result checks
pointer independence on one renderer. It gives no hardware qualification.
Review existing snapshots for hover outlines before changing expected images.

## Startup Document

Open a specific local grammar when the editor starts:

```bash
./progen3d-editor-gui --open examples/P2_time_showcase.p3d
```

`--document` is accepted as an equivalent spelling. The local path remains separate from cloud identity.

## Temporal GUI Verification

Run the packaged P2 showcase through initial generation, a deterministic grammar-time sample, and one rendered preview frame:

```bash
./tests/run_temporal_gui_smoke_check.sh
```

## Editor Service Verification

Run the local document persistence checks:

```bash
./tests/run_document_persistence_checks.sh
```

The harness verifies initial save, replacement save, exact source reload, temporary-file cleanup, and expected failures for invalid paths.

Run the native local-file dialog and unsaved-document workflow checks:

```bash
./tests/run_local_file_dialog_workflow_checks.sh
```

The harness verifies typed dialog outcomes, filters, Unicode paths, one-shot requests, failure-atomic reads, and the shared New/Open/Cloud Open/Exit replacement guard. The normal GUI uses `Ctrl+O`, `Ctrl+S`, and `Ctrl+Shift+S` for Open, Save, and Save As.

Run all focused editor architecture checks, including repository fakes, part-catalog fallback, AI proposal review, preview controllers, diagnostics, logging, and mesh export:

```bash
./tests/run_editor_architecture_checks.sh
```

Run the focused transform, positioning, visual, and supervisor evidence:

```bash
./tests/run_transform_scope_checks.sh
./tests/run_transform_grammar_scene_checks.sh
./tests/run_collision_positioning_checks.sh
./tests/run_transform_visual_checks.sh
./tests/run_transform_supervisor_matrix.sh
```

Run the complete AxialProfilev1 focused set:

```bash
./tests/run_axial_profile_geometry_checks.sh
./tests/run_axial_profile_grammar_scene_checks.sh
./tests/run_axial_profile_editor_checks.sh
./tests/run_axial_profile_gui_smoke_check.sh
./tests/run_axial_profile_temporal_gui_smoke_check.sh
./tests/run_axial_profile_evidence_checks.sh
```

Run the complete clean-build release gate used by CI:

```bash
./tests/run_release_checks.sh
```

Application sources compile with `-Wall -Wextra -Wpedantic`. Vendored Dear ImGui sources retain their upstream warning policy.

## Clean-State Requirement

Do not use retained object files as build evidence. Run `make clean` before validating changes to public headers, source lists, compiler flags, or third-party linkage.
