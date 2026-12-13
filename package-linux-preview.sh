#!/bin/sh
set -eu
name=ProGen3D-Linux-x86_64-2026.12.13
tmp=$(mktemp -d)
d="$tmp/$name"
mkdir -p "$d"/lib "$d"/assets/images "$d"/examples "$d"/notices "$d"/activation
cp progen3d-editor-gui activate ACTIVATION.md CONTINUED_OPERATOR.md "$d/"
cp activation/native-verifier.pem activation/progen3d_device.py "$d/activation/"
cp -r textures continued "$d/"
cp -r examples/Airflow "$d/examples/"
for icon in progen3d pg3d-cubes; do cp snap/gui/progen3d.png "$d/assets/images/$icon.png"; done
cp -L "${GLFW_DIR:-/usr}/lib/x86_64-linux-gnu/libglfw.so.3" "$d/lib/"
cp "${GLFW_DIR:-/usr}/share/doc/libglfw3/copyright" "$d/notices/GLFW"
cp third_party/vendor/imgui-1.90.1/LICENSE.txt "$d/notices/ImGui"
cp third_party/vendor/nativefiledialog-extended-1.3.0/LICENSE "$d/notices/NFD"
cp stbimage/stb_image.h "$d/notices/"
cat >"$d/ProGen3D" <<'LAUNCH'
#!/bin/sh
set -eu
dir=$(dirname "$(readlink -f "$0")")
export LD_LIBRARY_PATH="$dir/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
if [ "$#" = 0 ];then set -- --open "$dir/continued/PI-four.p3d" --preview-isometric --preview-fit-extents;fi
exec "$dir/progen3d-editor-gui" "$@"
LAUNCH
chmod 755 "$d/ProGen3D"
chmod -R a+rX "$d"
tar -C "$tmp" --owner=0 --group=0 -czf "$name.tar.gz" "$name"
