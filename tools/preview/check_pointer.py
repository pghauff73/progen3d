"""Check that --visual-test ignores mouse hover. Requires Linux, xvfb-run and Pillow."""
from pathlib import Path
import argparse
import ctypes as c
import hashlib
import os
import subprocess
import sys
import tempfile

from PIL import Image


def move_test_pointer(library, display, x, y):
    pointer = c.c_void_p
    window = c.c_ulong
    library.XDefaultRootWindow.argtypes = [pointer]
    library.XDefaultRootWindow.restype = window
    root = library.XDefaultRootWindow(display)
    library.XWarpPointer.argtypes = [pointer, window, window, c.c_int, c.c_int,
                                     c.c_uint, c.c_uint, c.c_int, c.c_int]
    library.XWarpPointer(display, 0, root, 0, 0, 0, 0, x, y)
    library.XQueryPointer.argtypes = [pointer, window] + [pointer] * 7
    fields = [window(), window(), c.c_int(), c.c_int(), c.c_int(), c.c_int(), c.c_uint()]
    ok = library.XQueryPointer(display, root, *[c.byref(field) for field in fields])
    if not ok or tuple(field.value for field in fields[2:4]) != (x, y):
        raise RuntimeError("Could not position the private display pointer")


def capture(editor, scene, directory, explicit):
    target = directory / 'frame.ppm'
    command = [str(editor), '--open', str(scene), '--preview-isometric',
               '--preview-fit-extents']
    if explicit:
        command.append('--visual-test')
    command.extend(['--capture-preview', str(target)])
    result = subprocess.run(command, cwd=directory, capture_output=True, text=True, timeout=120)
    log = result.stdout + result.stderr
    if (result.returncode or 'PROGEN3D_GUI_VISUAL_CAPTURE_PASSED' not in log
            or 'PROGEN3D_GUI_FIT_EXTENTS_PASSED' not in log or 'OpenGL error' in log
            or 'Loaded startup document: ' + str(scene) not in log):
        raise RuntimeError(log[-2400:])
    drivers = [line for line in log.splitlines() if line.startswith('PREVIEW_DRIVER ')]
    if len(drivers) != 1 or not drivers[0].split(maxsplit=1)[1:]:
        raise RuntimeError("Expected one renderer identification line")
    driver = drivers[0]
    with Image.open(target) as frame:
        if frame.size != (1140, 639):
            raise RuntimeError(f"Unexpected viewport {frame.size}")
        image = frame.convert('RGB')
        if all(low == high for low, high in image.getextrema()):
            raise RuntimeError("The scene produced a uniform image")
        rgb = image.tobytes()
    return driver, rgb


def isolated_check(editor, scene):
    library = c.CDLL('libX11.so.6')
    library.XOpenDisplay.restype = c.c_void_p
    display = library.XOpenDisplay(None)
    if not display:
        raise RuntimeError("Could not open the private test display")
    captures = []
    try:
        trials = [(800, 500, True), (1, 1, True), (800, 500, True), (800, 500, False)]
        for x, y, explicit in trials:
            move_test_pointer(library, display, x, y)
            with tempfile.TemporaryDirectory() as directory:
                driver, rgb = capture(editor, scene, Path(directory), explicit)
            mode = '--visual-test' if explicit else '--capture-preview'
            print(driver, mode, (x, y), hashlib.sha256(rgb).hexdigest(), flush=True)
            captures.append((driver, rgb))
    finally:
        library.XCloseDisplay.argtypes = [c.c_void_p]
        library.XCloseDisplay(display)
    reference_driver, reference = captures[0]
    for index, (driver, rgb) in enumerate(captures[1:], start=2):
        if driver != reference_driver:
            raise SystemExit(f"Renderer changed at capture {index}")
        if rgb != reference:
            changed = sum(rgb[i:i+3] != reference[i:i+3] for i in range(0, len(rgb), 3))
            raise SystemExit(f"Capture {index} differs from capture 1 at {changed} pixels")
    print("PASS — identical renderer and RGB across all four captures")


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('editor', type=Path)
    parser.add_argument('--scene', type=Path,
                        default=Path(__file__).resolve().parents[2] / 'tests/preview/scenes/elbow_AB.p3d')
    args = parser.parse_args()
    # Always create an isolated server. Never reposition the user's desktop pointer.
    entry = "import sys,runpy; runpy.run_path(sys.argv[1])['isolated_check'](*sys.argv[2:])"
    env = dict(os.environ, LIBGL_ALWAYS_SOFTWARE='1')
    env.pop('DISPLAY', None)
    env.pop('WAYLAND_DISPLAY', None)
    test = ['xvfb-run', '-a', '-s', '-screen 0 1600x1000x24 -nolisten tcp',
            sys.executable, '-B', '-c', entry, str(Path(__file__).resolve()),
            str(args.editor.resolve(strict=True)), str(args.scene.resolve(strict=True))]
    with tempfile.TemporaryDirectory(prefix='progen3d-pointer-') as home:
        env.update(HOME=home, XDG_CONFIG_HOME=home, XDG_CACHE_HOME=home, XDG_RUNTIME_DIR=home)
        raise SystemExit(subprocess.run(test, env=env).returncode)
