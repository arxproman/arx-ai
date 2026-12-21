"""Build an ARX blueprint scene inside Blender, with no external resources."""
import json
import math
from pathlib import Path
import re
import sys
import zipfile

import bpy

# Only this script, the fixed local parent process and generated data participate.
job = Path(sys.argv[sys.argv.index("--") + 1])
source = job / "scene.json"
if source.stat().st_size > 8 * 1024 * 1024:
    raise ValueError("drawing too large")
data = json.loads(source.read_text(encoding="utf-8"))
output = data["format"]
meshes = data["meshes"]
if output not in ("blend", "glb", "zip") or not 1 <= len(meshes) <= 256:
    raise ValueError("invalid scene")


def vector(value, bound):
    return isinstance(value, list) and len(value) == 3 and all(
        type(n) in (float, int) and math.isfinite(n) and abs(n) <= bound for n in value
    )


bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = "METRIC"
scene.unit_settings.length_unit = "MILLIMETERS"
count = 0
for item in meshes:
    name = item["name"]
    vertices, faces, rgb = item["vertices"], item["faces"], item["color"]
    count += len(faces)
    if count > 90000 or not re.fullmatch(r"[a-z]+_[0-9]{1,3}", name):
        raise ValueError("invalid mesh")
    if not vector(rgb, 1) or not vertices or not faces or not all(vector(v, 2) for v in vertices):
        raise ValueError("invalid geometry")
    if not all(
        len(f) == 3 and all(type(i) is int and 0 <= i < len(vertices) for i in f)
        for f in faces
    ):
        raise ValueError("invalid triangle")
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.validate()
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    material = bpy.data.materials.new(name)
    material.diffuse_color = (*rgb, 1.0)
    mesh.materials.append(material)

# Frame the small, millimeter-scale design in the default 3D viewport.
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type == "VIEW_3D":
            area.spaces.active.region_3d.view_distance = 0.36
            area.spaces.active.clip_start = 0.0001

if output in ("blend", "zip"):
    bpy.ops.wm.save_as_mainfile(filepath=str(job / "ARX.blend"), compress=True)
if output in ("glb", "zip"):
    bpy.ops.export_scene.gltf(filepath=str(job / "ARX.glb"), export_format="GLB")
if output == "zip":
    with zipfile.ZipFile(job / "ARX.zip", "w", compression=zipfile.ZIP_DEFLATED) as archive:
        for filename in ("ARX.blend", "ARX.glb"):
            archive.write(job / filename, filename)
