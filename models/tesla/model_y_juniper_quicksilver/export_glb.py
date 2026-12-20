"""Export only the vehicle from the open Model Y Blender project."""
from pathlib import Path
import sys

import bpy


def main():
    arguments = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    if len(arguments) != 1 or Path(arguments[0]).suffix.lower() != ".glb":
        raise SystemExit("Supply an output .glb path after --")
    output = Path(arguments[0]).expanduser().resolve()
    vehicle = bpy.data.collections["MODEL | Tesla Model Y Juniper · Quicksilver"]
    result = bpy.ops.export_scene.gltf(
        filepath=str(output),
        export_format="GLB",
        collection=vehicle.name,
        export_cameras=False,
        export_lights=False,
        export_animations=False,
    )
    if "FINISHED" not in result:
        raise RuntimeError(f"Vehicle export failed for {output}")


if __name__ == "__main__":
    main()
