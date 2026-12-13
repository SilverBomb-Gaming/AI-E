/**
 * Trusted Blender helper written into the job folder before each render.
 * The model never edits this file. Blender is started as an external process.
 */
export const STANDIN_LIB_SOURCE = `"""AI-E stand-in helpers. Proxy shapes and camera moves for a blocking preview."""

import math
import os
import random
from pathlib import Path

import bpy

_ACTORS = {}


def _fail(message):
    raise SystemExit(message)


def _output_dir():
    raw = os.environ.get("AIE_STANDIN_DIR", "").strip()
    if not raw:
        _fail("AIE_STANDIN_DIR is not set.")
    root = Path(raw).resolve()
    if not root.is_dir():
        _fail("AIE_STANDIN_DIR is not a directory.")
    return root


def _cycles_device():
    value = os.environ.get("AIE_STANDIN_CYCLES", "CPU").strip().upper()
    if value == "GPU":
        return "GPU"
    return "CPU"


def _link(obj):
    bpy.context.scene.collection.objects.link(obj)
    return obj


def _color(obj, rgb):
    mat = bpy.data.materials.new(name=obj.name + "_mat")
    mat.diffuse_color = (float(rgb[0]), float(rgb[1]), float(rgb[2]), 1.0)
    try:
        mat.use_nodes = True
        principled = mat.node_tree.nodes.get("Principled BSDF")
        if principled is not None:
            principled.inputs["Base Color"].default_value = (float(rgb[0]), float(rgb[1]), float(rgb[2]), 1.0)
    except Exception:
        pass
    if getattr(obj, "data", None) is not None and hasattr(obj.data, "materials"):
        obj.data.materials.append(mat)


def _mesh(name, kind):
    if kind == "cube":
        bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 0))
    elif kind == "sphere":
        bpy.ops.mesh.primitive_uv_sphere_add(radius=0.5, segments=16, ring_count=8, location=(0, 0, 0))
    elif kind == "cylinder":
        bpy.ops.mesh.primitive_cylinder_add(radius=0.5, depth=1, vertices=16, location=(0, 0, 0))
    elif kind == "cone":
        bpy.ops.mesh.primitive_cone_add(radius1=0.5, depth=1, vertices=16, location=(0, 0, 0))
    else:
        _fail("unknown primitive")
    obj = bpy.context.active_object
    obj.name = name
    return obj


def _pin_cycles(device):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = device
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
    except Exception:
        return
    if device != "CPU":
        try:
            prefs.get_devices()
        except Exception:
            pass
        return
    try:
        prefs.compute_device_type = "NONE"
    except Exception:
        pass
    for item in list(getattr(prefs, "devices", []) or []):
        try:
            if getattr(item, "type", "") != "CPU":
                item.use = False
        except Exception:
            pass


def _set_engine(engine):
    scene = bpy.context.scene
    if engine == "workbench":
        scene.render.engine = "BLENDER_WORKBENCH"
        shading = scene.display.shading
        shading.light = "STUDIO"
        shading.color_type = "MATERIAL"
        return
    if engine == "eevee":
        for candidate in ("BLENDER_EEVEE_NEXT", "BLENDER_EEVEE"):
            try:
                scene.render.engine = candidate
                return
            except TypeError:
                continue
        _fail("This Blender build has no Eevee engine.")
    if engine == "cycles":
        _pin_cycles(_cycles_device())
        return
    _fail("unknown engine")


def _linear(obj):
    action = obj.animation_data.action if obj.animation_data else None
    if action is None:
        return
    try:
        curves = list(getattr(action, "fcurves", []) or [])
    except Exception:
        return
    for curve in curves:
        for point in curve.keyframe_points:
            point.interpolation = "LINEAR"


def seed(value):
    global _ACTORS
    _ACTORS = {}
    bpy.ops.wm.read_factory_settings(use_empty=True)
    number = int(value)
    random.seed(number)
    scene = bpy.context.scene
    scene.frame_start = 1
    scene.frame_end = 1
    scene.frame_set(1)
    try:
        scene.cycles.seed = number
    except Exception:
        pass
    try:
        world = bpy.data.worlds.new("standin_world")
        scene.world = world
        world.use_nodes = False
        world.color = (0.05, 0.05, 0.06)
    except Exception:
        pass
    bpy.ops.object.light_add(type="SUN", location=(3, -4, 6))
    sun = bpy.context.active_object
    sun.name = "standin_sun"
    sun.data.energy = 3.0


def stage(length, width, color):
    bpy.ops.mesh.primitive_plane_add(size=1, location=(0, 0, 0))
    plane = bpy.context.active_object
    plane.name = "standin_ground"
    plane.scale = (float(length), float(width), 1.0)
    _color(plane, color)


def character(actor_id, color, position, scale):
    if actor_id in _ACTORS:
        _fail("duplicate actor")
    amount = float(scale)
    root = bpy.data.objects.new("actor_" + actor_id, None)
    _link(root)
    root.empty_display_type = "PLAIN_AXES"
    root.location = (float(position[0]), float(position[1]), float(position[2]))
    body = _mesh("body_" + actor_id, "cube")
    body.parent = root
    body.location = (0.0, 0.0, 0.85 * amount)
    body.scale = (0.38 * amount, 0.22 * amount, 0.75 * amount)
    _color(body, color)
    head = _mesh("head_" + actor_id, "sphere")
    head.parent = root
    head.location = (0.0, 0.0, 1.45 * amount)
    head.scale = (0.22 * amount, 0.22 * amount, 0.22 * amount)
    _color(head, color)
    _ACTORS[actor_id] = root


def prop(actor_id, kind, color, position, scale):
    if actor_id in _ACTORS:
        _fail("duplicate actor")
    primitive = {"ball": "sphere", "box": "cube", "cylinder": "cylinder", "cone": "cone"}.get(kind)
    if primitive is None:
        _fail("unknown prop")
    obj = _mesh("actor_" + actor_id, primitive)
    amount = float(scale)
    obj.location = (float(position[0]), float(position[1]), float(position[2]))
    obj.scale = (amount, amount, amount)
    _color(obj, color)
    _ACTORS[actor_id] = obj


def move(actor_id, frame, position):
    obj = _ACTORS.get(actor_id)
    if obj is None:
        _fail("unknown actor")
    obj.location = (float(position[0]), float(position[1]), float(position[2]))
    obj.keyframe_insert(data_path="location", frame=int(frame))
    _linear(obj)


def camera(mode, target, radius, height, start, end, degrees):
    if isinstance(target, str) and target not in _ACTORS:
        _fail("camera target is missing")
    cam = _link(bpy.data.objects.new("standin_camera", bpy.data.cameras.new("standin_camera")))
    bpy.context.scene.camera = cam
    constraint = cam.constraints.new(type="TRACK_TO")
    if isinstance(target, str):
        aim = _ACTORS[target]
        origin = (aim.location.x, aim.location.y, aim.location.z)
    else:
        aim = bpy.data.objects.new("standin_look_at", None)
        _link(aim)
        aim.location = (float(target[0]), float(target[1]), float(target[2]))
        origin = aim.location.x, aim.location.y, aim.location.z
    constraint.target = aim
    constraint.track_axis = "TRACK_NEGATIVE_Z"
    constraint.up_axis = "UP_Y"
    start_frame = int(start)
    end_frame = int(end)
    if mode == "static":
        cam.location = (origin[0] + float(radius), origin[1] - float(radius) * 0.15, origin[2] + float(height))
        cam.keyframe_insert(data_path="location", frame=start_frame)
        return
    if mode != "orbit":
        _fail("unknown camera mode")
    steps = max(1, min(24, end_frame - start_frame))
    sweep = math.radians(float(degrees))
    for index in range(steps + 1):
        frame = start_frame + int(round((end_frame - start_frame) * index / steps))
        angle = sweep * (index / steps)
        cam.location = (
            origin[0] + float(radius) * math.sin(angle),
            origin[1] + float(radius) * math.cos(angle),
            origin[2] + float(height),
        )
        cam.keyframe_insert(data_path="location", frame=frame)


def shot(fps, start, end, width, height, engine):
    scene = bpy.context.scene
    scene.render.fps = int(fps)
    scene.frame_start = int(start)
    scene.frame_end = int(end)
    scene.frame_set(int(start))
    scene.render.resolution_x = int(width)
    scene.render.resolution_y = int(height)
    scene.render.resolution_percentage = 100
    scene.render.use_file_extension = True
    _set_engine(str(engine))


def render(name):
    if name != "preview.mp4":
        _fail("render output must be preview.mp4")
    root = _output_dir()
    target = (root / name).resolve()
    if target.parent != root:
        _fail("render path escaped the output directory")
    scene = bpy.context.scene
    scene.render.image_settings.file_format = "FFMPEG"
    scene.render.ffmpeg.format = "MPEG4"
    scene.render.ffmpeg.codec = "H264"
    scene.render.ffmpeg.constant_rate_factor = "MEDIUM"
    scene.render.ffmpeg.audio_codec = "NONE"
    scene.render.filepath = str(target)
    bpy.ops.render.render(animation=True)
`;
