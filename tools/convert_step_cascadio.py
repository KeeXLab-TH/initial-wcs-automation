import json
import os
import struct
import time
import cascadio

STEP_PATH = r"d:\GitHub\Initial_WCS_Automation\Conveyor_Station.STEP"
OUT_DIR = r"d:\GitHub\Initial_WCS_Automation\web\public\models"
OUT_GLB = os.path.join(OUT_DIR, "conveyor_station.glb")
OUT_META = os.path.join(OUT_DIR, "conveyor_station_meta.json")

os.makedirs(OUT_DIR, exist_ok=True)

print("Converting STEP -> GLB with native 64-bit OpenCASCADE (cascadio)...")
t0 = time.time()
res = cascadio.step_to_glb(
    STEP_PATH,
    OUT_GLB,
    tol_linear=1.2,
    tol_angular=0.68,
    tol_relative=False,
    merge_primitives=True,
    use_parallel=True,
)
elapsed = time.time() - t0
size_mb = os.path.getsize(OUT_GLB) / (1024 * 1024)
print(f"Done in {elapsed:.1f}s! Result={res}, GLB size={size_mb:.2f} MB")

# Inspect GLB JSON header to extract exact node names, bounds, and counts
with open(OUT_GLB, "rb") as f:
    magic, version, total_len = struct.unpack("<III", f.read(12))
    chunk_len, chunk_type = struct.unpack("<II", f.read(8))
    gltf = json.loads(f.read(chunk_len).decode("utf-8"))

nodes = gltf.get("nodes", [])
meshes = gltf.get("meshes", [])
accessors = gltf.get("accessors", [])
materials = gltf.get("materials", [])

global_min = [float("inf")] * 3
global_max = [float("-inf")] * 3
total_tris = 0

mesh_info = []
for m_idx, m in enumerate(meshes):
    mn = [float("inf")] * 3
    mx = [float("-inf")] * 3
    tris = 0
    for prim in m.get("primitives", []):
        pos_acc_idx = prim.get("attributes", {}).get("POSITION")
        if pos_acc_idx is not None:
            acc = accessors[pos_acc_idx]
            if "min" in acc and "max" in acc:
                for k in range(3):
                    mn[k] = min(mn[k], acc["min"][k])
                    mx[k] = max(mx[k], acc["max"][k])
                    global_min[k] = min(global_min[k], acc["min"][k])
                    global_max[k] = max(global_max[k], acc["max"][k])
        idx_acc_idx = prim.get("indices")
        if idx_acc_idx is not None:
            tris += accessors[idx_acc_idx]["count"] // 3
    total_tris += tris
    mesh_info.append({
        "meshIndex": m_idx,
        "name": m.get("name", f"mesh_{m_idx}"),
        "triangles": tris,
        "min": [round(v, 4) for v in mn] if mn[0] != float("inf") else None,
        "max": [round(v, 4) for v in mx] if mx[0] != float("-inf") else None,
    })

node_summary = [
    {
        "index": i,
        "name": n.get("name", f"node_{i}"),
        "mesh": n.get("mesh"),
        "children": n.get("children", []),
        "translation": n.get("translation"),
        "rotation": n.get("rotation"),
        "scale": n.get("scale"),
    }
    for i, n in enumerate(nodes)
]

meta = {
    "source": "Conveyor_Station.STEP",
    "glbSizeMB": round(size_mb, 2),
    "nodeCount": len(nodes),
    "meshCount": len(meshes),
    "materialCount": len(materials),
    "totalTriangles": total_tris,
    "globalBounds": {
        "min": [round(v, 4) for v in global_min],
        "max": [round(v, 4) for v in global_max],
        "size": [round(global_max[k] - global_min[k], 4) for k in range(3)],
        "center": [round((global_max[k] + global_min[k]) / 2, 4) for k in range(3)],
    },
    "nodes": node_summary,
    "meshes": mesh_info,
}

with open(OUT_META, "w", encoding="utf-8") as f:
    json.dump(meta, f, indent=2)

print(f"Nodes: {len(nodes)}, Meshes: {len(meshes)}, Materials: {len(materials)}, Triangles: {total_tris:,}")
print("Global bounds:", meta["globalBounds"])
print("Top nodes:")
for n in node_summary[:25]:
    print(f"  [{n['index']}] {n['name']} (mesh={n['mesh']}, children={len(n['children'])})")
