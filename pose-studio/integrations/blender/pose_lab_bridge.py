"""POSE / LAB Bridge for Blender 3.6+ and 4.x.

Sends the selected objects to a locally running POSE / LAB studio as a
self-contained GLB: props become library assets, rigged humanoids (Rigify,
Mixamo or Unreal bone names) become character shells. Nothing leaves this
computer: the studio listens on 127.0.0.1 only.

Install: Edit > Preferences > Add-ons > Install... > pick this file.
Use: 3D Viewport > N sidebar > POSE/LAB.
Command line (no UI):
  blender -b scene.blend --python pose_lab_bridge.py -- --name "Workbench" --kind prop
"""
bl_info = {
    "name": "POSE / LAB Bridge",
    "author": "POSE / LAB",
    "version": (1, 0, 0),
    "blender": (3, 6, 0),
    "location": "3D Viewport > Sidebar (N) > POSE/LAB",
    "description": "Send models and rigged characters to the local POSE / LAB studio",
    "category": "Import-Export",
}

import json
import os
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request

import bpy
from bpy.props import BoolProperty, EnumProperty, PointerProperty, StringProperty
from bpy_extras.io_utils import ExportHelper
from mathutils import Vector

DEFAULT_URL = "http://127.0.0.1:5173"


def export_objects(context, selected_only):
    objects = context.selected_objects if selected_only else context.scene.objects
    return [o for o in objects if o.type in {"MESH", "ARMATURE", "CURVE", "SURFACE", "META", "FONT"}]


def world_size(context, objects):
    """Bounding size in metres, converted to glTF axes (X width, Y height, Z depth)."""
    depsgraph = context.evaluated_depsgraph_get()
    low, high = Vector((1e9, 1e9, 1e9)), Vector((-1e9, -1e9, -1e9))
    found = False
    for obj in objects:
        if obj.type == "ARMATURE":
            continue
        evaluated = obj.evaluated_get(depsgraph)
        for corner in evaluated.bound_box:
            point = evaluated.matrix_world @ Vector(corner)
            low = Vector(map(min, low, point))
            high = Vector(map(max, high, point))
            found = True
    if not found:
        return None
    scale = context.scene.unit_settings.scale_length or 1.0
    size = (high - low) * scale
    return (size.x, size.z, size.y)


def export_glb(path, settings, selected_only=True):
    character = settings.kind == "character"
    options = dict(
        filepath=path,
        export_format="GLB",
        use_selection=selected_only,
        export_apply=settings.apply_modifiers,
        export_yup=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_skins=character,
        export_animations=character,
        export_def_bones=character,
        export_cameras=False,
        export_lights=False,
    )
    # Option names differ between Blender versions; pass only the known ones.
    known = bpy.ops.export_scene.gltf.get_rna_type().properties.keys()
    bpy.ops.export_scene.gltf(**{key: value for key, value in options.items() if key in known})


def post_asset(url, data, name, kind, collision, size):
    headers = {
        "Content-Type": "model/gltf-binary",
        "X-Pose-Lab": "1",
        "X-Asset-Name": urllib.parse.quote(name),
        "X-Asset-Kind": kind,
        "X-Asset-Collision": collision,
    }
    if size:
        headers["X-Asset-Dimensions"] = ",".join(f"{v:.5f}" for v in size)
    request = urllib.request.Request(url.rstrip("/") + "/api/assets/import", data=data, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(request, timeout=120) as response:
            return json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as error:
        try:
            message = json.loads(error.read().decode("utf-8")).get("error")
        except Exception:
            message = None
        raise RuntimeError(message or f"Студия ответила {error.code}") from error
    except urllib.error.URLError as error:
        raise RuntimeError("Студия не отвечает. Запусти START_POSE_LAB.bat и проверь адрес " + url) from error


def send_to_studio(context, settings, selected_only=True):
    objects = export_objects(context, selected_only)
    if not objects:
        raise RuntimeError("Нечего отправлять: выдели меш (и арматуру для персонажа)")
    if settings.kind == "character" and not any(o.type == "ARMATURE" for o in objects):
        raise RuntimeError("Для персонажа выдели и меш, и арматуру (скелет)")
    name = settings.asset_name.strip() or (context.active_object.name if context.active_object else objects[0].name)
    size = world_size(context, objects)
    handle, path = tempfile.mkstemp(suffix=".glb", prefix="pose-lab-")
    os.close(handle)
    try:
        export_glb(path, settings, selected_only)
        with open(path, "rb") as file:
            data = file.read()
    finally:
        try:
            os.remove(path)
        except OSError:
            pass
    return post_asset(settings.url, data, name, settings.kind, settings.collision, size)


class PoseLabSettings(bpy.types.PropertyGroup):
    url: StringProperty(name="Студия", description="Адрес запущенной POSE / LAB", default=DEFAULT_URL)
    asset_name: StringProperty(name="Название", description="Имя в библиотеке; пусто — имя активного объекта", default="")
    kind: EnumProperty(name="Тип", items=[("prop", "Предмет", "Модель окружения с коллайдером"), ("character", "Персонаж", "Меш со скелетом Rigify, Mixamo или Unreal")], default="prop")
    collision: EnumProperty(name="Столкновения", items=[("mesh", "По форме", "Повторяет поверхность модели"), ("box", "Бокс", "Габаритный бокс")], default="mesh")
    selected_only: BoolProperty(name="Только выделенное", default=True)
    apply_modifiers: BoolProperty(name="Применить модификаторы", default=True)


class POSELAB_OT_send(bpy.types.Operator):
    bl_idname = "pose_lab.send"
    bl_label = "Отправить в студию"
    bl_description = "Экспортировать GLB и добавить в библиотеку POSE / LAB"

    def execute(self, context):
        settings = context.scene.pose_lab
        try:
            entry = send_to_studio(context, settings, settings.selected_only)
        except Exception as error:
            self.report({"ERROR"}, str(error))
            return {"CANCELLED"}
        verb = "обновлено" if entry.get("replaced") else "добавлено"
        self.report({"INFO"}, f"POSE / LAB: {entry.get('name')} — {verb}")
        return {"FINISHED"}


class POSELAB_OT_check(bpy.types.Operator):
    bl_idname = "pose_lab.check"
    bl_label = "Проверить связь"

    def execute(self, context):
        url = context.scene.pose_lab.url.rstrip("/") + "/api/assets/status"
        try:
            with urllib.request.urlopen(url, timeout=5) as response:
                data = json.loads(response.read().decode("utf-8"))
            self.report({"INFO"}, f"Связь есть: {data.get('app', 'POSE / LAB')}")
            return {"FINISHED"}
        except Exception:
            self.report({"ERROR"}, "Студия не отвечает. Запусти START_POSE_LAB.bat")
            return {"CANCELLED"}


class POSELAB_OT_save(bpy.types.Operator, ExportHelper):
    bl_idname = "pose_lab.save_glb"
    bl_label = "Сохранить GLB…"
    bl_description = "Сохранить файл для ручного импорта (вкладка «Из Blender» в библиотеке)"
    filename_ext = ".glb"

    def execute(self, context):
        settings = context.scene.pose_lab
        try:
            export_glb(self.filepath, settings, settings.selected_only)
        except Exception as error:
            self.report({"ERROR"}, str(error))
            return {"CANCELLED"}
        self.report({"INFO"}, "Сохранено: " + self.filepath)
        return {"FINISHED"}


class POSELAB_PT_panel(bpy.types.Panel):
    bl_label = "POSE / LAB"
    bl_space_type = "VIEW_3D"
    bl_region_type = "UI"
    bl_category = "POSE/LAB"

    def draw(self, context):
        settings = context.scene.pose_lab
        layout = self.layout
        layout.prop(settings, "asset_name")
        layout.prop(settings, "kind", expand=True)
        if settings.kind == "prop":
            layout.prop(settings, "collision")
        layout.prop(settings, "selected_only")
        layout.prop(settings, "apply_modifiers")
        layout.operator(POSELAB_OT_send.bl_idname, icon="EXPORT")
        row = layout.row(align=True)
        row.operator(POSELAB_OT_save.bl_idname, icon="FILE_TICK")
        row.operator(POSELAB_OT_check.bl_idname, icon="LINKED")
        layout.prop(settings, "url")
        box = layout.box()
        box.label(text="1 единица = 1 метр, Z вверх → Y в студии")
        box.label(text="Перед: −Y в Blender (вид спереди, Numpad 1)")
        if settings.kind == "character":
            box.label(text="Кости: Rigify (DEF-…), Mixamo или Unreal")


CLASSES = (PoseLabSettings, POSELAB_OT_send, POSELAB_OT_check, POSELAB_OT_save, POSELAB_PT_panel)


def register():
    for cls in CLASSES:
        bpy.utils.register_class(cls)
    bpy.types.Scene.pose_lab = PointerProperty(type=PoseLabSettings)


def unregister():
    del bpy.types.Scene.pose_lab
    for cls in reversed(CLASSES):
        bpy.utils.unregister_class(cls)


def run_from_command_line(argv):
    """blender -b file.blend --python pose_lab_bridge.py -- --name N --kind prop|character --url URL"""
    import argparse
    parser = argparse.ArgumentParser(prog="pose_lab_bridge")
    parser.add_argument("--name", default="")
    parser.add_argument("--kind", choices=["prop", "character"], default="prop")
    parser.add_argument("--collision", choices=["mesh", "box"], default="mesh")
    parser.add_argument("--url", default=DEFAULT_URL)
    args = parser.parse_args(argv)
    register()
    settings = bpy.context.scene.pose_lab
    settings.asset_name, settings.kind, settings.collision, settings.url = args.name, args.kind, args.collision, args.url
    entry = send_to_studio(bpy.context, settings, selected_only=False)
    print("POSE / LAB:", entry.get("name"), entry.get("id"))


if __name__ == "__main__":
    if "--" in sys.argv:
        run_from_command_line(sys.argv[sys.argv.index("--") + 1:])
    else:
        register()
