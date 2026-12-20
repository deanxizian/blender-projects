"""Millimetre CAD for the confirmed full frame + two removable grouped-cable lids.

uv run --python 3.11 --with cadquery==2.8.0 --with trimesh==5.1.0 \
    --with pymeshlab python build_model.py
"""
from pathlib import Path
import hashlib
import json
import math
import sys

import cadquery as cq
import numpy as np
import trimesh
import pymeshlab

ROOT = Path(__file__).resolve().parent
P = json.loads((ROOT / "parameters.json").read_text())
for folder in ("cad", "print", "preview"):
    (ROOT / folder).mkdir(exist_ok=True)
T = P["top_thickness_mm"]
H = P["confirmed_skirt_depth_mm"]
RADII = P["edge_radii_mm"]
ROUNDING_OPERATIONS = []
SEAT_X, SEAT_Y = (v/2 for v in P["lid_recess_mm"])
OPEN_X = SEAT_X-P["ledge_width_mm"]
OPEN_Y = SEAT_Y-P["ledge_width_mm"]


def box(x0, x1, y0, y1, z0, z1):
    return (cq.Workplane("XY").box(x1-x0, y1-y0, z1-z0)
            .translate(((x0+x1)/2, (y0+y1)/2, (z0+z1)/2)))


def rounded(length, width, z0, z1, radius):
    return box(-length/2, length/2, -width/2, width/2, z0, z1).edges("|Z").fillet(radius)


def apply_rounding(shape, edges, radius, name):
    assert edges, name
    print(f"Rounding {name}: {len(edges)} edges, R{radius:g}", flush=True)
    result = shape.newObject(edges).fillet(radius).clean()
    assert result.val().isValid() and len(result.val().Solids()) == 1, name
    ROUNDING_OPERATIONS.append({"feature": name, "radius_mm": radius,
                                "selected_edges": len(edges)})
    return result


def at_z(edge, z):
    bb = edge.BoundingBox()
    return abs(bb.zmin-z) < 1e-5 and abs(bb.zmax-z) < 1e-5


def wall_root(edge):
    # Leave the ledge-to-wall seating root square. Its flat bearing plane at
    # z=0 must not acquire an upward fillet that lifts a lid off its seat.
    bb, center = edge.BoundingBox(), edge.Center()
    straight_root = ((bb.ylen < 1e-5 and abs(abs(center.y)-31) < 1e-5)
                     or (bb.xlen < 1e-5 and abs(abs(center.x)-211) < 1e-5))
    corner_root = edge.geomType() == "CIRCLE" and abs(edge.radius()-3.5) < 1e-5
    return straight_root or corner_root


def inside_recess(edge):
    b = edge.BoundingBox()
    return b.xmin >= -211.001 and b.xmax <= 211.001 and b.ymin >= -31.001 and b.ymax <= 31.001


def group_cut(group):
    x, hw = group["x_mm"], group["width_mm"]/2
    top = P["lid_width_mm"]/2
    bottom = top - group["depth_mm"]
    r, f = 3.0, 1.5
    sr, sf = r/math.sqrt(2), f/math.sqrt(2)
    cut = (cq.Workplane("XY", origin=(0, 0, -H-2))
        .moveTo(x-hw-f, top+4).lineTo(x+hw+f, top+4).lineTo(x+hw+f, top)
        .threePointArc((x+hw+f-sf, top-f+sf), (x+hw, top-f))
        .lineTo(x+hw, bottom+r)
        .threePointArc((x+hw-r+sr, bottom+r-sr), (x+hw-r, bottom))
        .lineTo(x-hw+r, bottom)
        .threePointArc((x-hw+r-sr, bottom+r-sr), (x-hw, bottom+r))
        .lineTo(x-hw, top-f)
        .threePointArc((x-hw-f+sf, top-f+sf), (x-hw-f, top))
        .close().extrude(H+T+4))
    return cut.mirror("XZ") if group["edge"] == "front" else cut


def build_frame():
    inner = rounded(*P["lid_recess_mm"], -H-2, T+2, 3.5)
    flange = rounded(*P["outer_frame_mm"], 0, T, 6).cut(inner)
    skirt = rounded(*P["skirt_outer_mm"], -H, .1, P["skirt_corner_radius_mm"]).cut(inner)
    ledge = rounded(422.2, 62.2, -P["ledge_thickness_mm"], 0, 3.5)
    # Two rounded service apertures give the brace's visible upper roots
    # exactly the same R3 profile as the perimeter aperture corners.
    half_brace = P["center_brace"]["width_mm"]/2
    aperture_length = OPEN_X-half_brace
    aperture_center = (OPEN_X+half_brace)/2
    for sign in (-1, 1):
        hole = rounded(aperture_length, 2*OPEN_Y, -H-2, T+2, 3).translate((sign*aperture_center, 0, 0))
        ledge = ledge.cut(hole)
    # Retain a 1 mm ledge at both cable groups, tapering from the 5 mm
    # general ledge via rounded plan corners. The outer skirt is continuous.
    port_inner_y = SEAT_Y-P["cable_ledge_width_mm"]
    for group in P["groups"]:
        x, hw = group["x_mm"], group["width_mm"]/2 + 2
        y0, y1 = (-port_inner_y, -10) if group["edge"] == "front" else (10, port_inner_y)
        ledge = ledge.cut(box(x-hw, x+hw, y0, y1, -H-1, 1))
    # Fuse the unrounded brace first, then round the common solid. This
    # avoids coincident rounded surfaces at the brace-to-wall junctions.
    frame = flange.union(skirt).union(ledge).union(build_center_brace()).clean()
    vertical_relief = []
    relief_x = [g["x_mm"]+sign*(g["width_mm"]/2+2)
                for g in P["groups"] for sign in (-1, 1)]
    for edge in frame.edges().vals():
        bb = edge.BoundingBox()
        if (bb.xlen < 1e-5 and bb.ylen < 1e-5
                and abs(bb.zmin+P["ledge_thickness_mm"]) < 1e-5 and abs(bb.zmax) < 1e-5
                and any(abs(abs(edge.Center().y)-y) < 1e-5 for y in (OPEN_Y, port_inner_y))
                and any(abs(edge.Center().x-x) < 1e-5 for x in relief_x)):
            vertical_relief.append(edge)
    frame = apply_rounding(frame, vertical_relief, RADII["ledge_relief_vertical"],
                           "frame: corners beside both cable reliefs")
    frame = round_seating_edges(frame)

    outer_top = [e for e in frame.faces(">Z").edges().vals() if not inside_recess(e)]
    frame = apply_rounding(frame, outer_top, .5, "frame: original exterior top edge")
    inside_top = [e for e in frame.faces(">Z").edges().vals() if inside_recess(e)]
    frame = apply_rounding(frame, inside_top, RADII["frame_inner_top"], "frame: inner mouth")
    frame = apply_rounding(frame, frame.faces("<Z").edges().vals(), RADII["skirt_bottom"],
                           "frame: skirt bottom")
    return frame.clean()



def round_seating_edges(frame):
    """Round the two service apertures independently, then fuse one frame.

    Retaining both port lips makes each aperture contour continuous, so
    one seed rounds the entire upper or lower contour. Deep copies isolate
    OCCT's geometry; the temporary half split is fully fused before export.
    """
    halves = []
    for sign, order in ((-1, ("top", "bottom")), (1, ("bottom", "top"))):
        source = cq.Workplane("XY").newObject([frame.val().copy()])
        region = box(-300, 0, -100, 100, -10, 10) if sign < 0 else box(0, 300, -100, 100, -10, 10)
        half = source.intersect(region)
        half = cq.Workplane("XY").newObject([half.val().copy()])
        for feature in order:
            z = 0 if feature == "top" else -P["ledge_thickness_mm"]
            radius = RADII["ledge_free_top"] if feature == "top" else RADII["ledge_free_bottom"]
            x, y = sign*(40 if sign > 0 and feature == "bottom" else 170), sign*OPEN_Y
            seeds = [e for e in half.edges().vals() if at_z(e, z)
                     and e.geomType() == "LINE" and abs(e.Center().y-y) < 1e-5
                     and e.BoundingBox().xmin < x < e.BoundingBox().xmax]
            assert len(seeds) == 1
            half = apply_rounding(half, seeds, radius,
                                  f"frame: {'left' if sign < 0 else 'right'} {feature} tangent chain")
        halves.append(half)
    result = halves[0].union(halves[1]).clean()
    assert result.val().isValid() and len(result.val().Solids()) == 1
    return result


def build_center_brace():
    """A permanent transverse tie below the butt joint, fused to both rails.

    The lower roots reach the skirt walls at Y=31. The ledge's two R3
    apertures form the matching visible upper roots at Y=26 in V10. All
    reinforcement stays inside the original 8 mm insertion-depth envelope.
    """
    b = P["center_brace"]
    half = b["width_mm"]/2
    radius = b["root_radius_mm"]
    inner_y = P["lid_recess_mm"][1]/2
    tangent_y = inner_y-radius
    # Embed the ends in the existing 4 mm walls. A 2 mm straight end
    # segment also gives the edge fillets enough runout inside the wall.
    end_y = P["lid_recess_mm"][1]/2+2.0
    flare_x = half+radius
    s = radius/math.sqrt(2)
    brace = (cq.Workplane("XY", origin=(0, 0, -b["depth_mm"]))
        .moveTo(-flare_x, -end_y).lineTo(flare_x, -end_y).lineTo(flare_x, -inner_y)
        .threePointArc((flare_x-s, -tangent_y-s), (half, -tangent_y))
        .lineTo(half, tangent_y)
        .threePointArc((flare_x-s, tangent_y+s), (flare_x, inner_y))
        .lineTo(flare_x, end_y).lineTo(-flare_x, end_y).lineTo(-flare_x, inner_y)
        .threePointArc((-flare_x+s, tangent_y+s), (-half, tangent_y))
        .lineTo(-half, -tangent_y)
        .threePointArc((-flare_x+s, -tangent_y-s), (-flare_x, -inner_y))
        .close().extrude(b["depth_mm"]))
    ROUNDING_OPERATIONS.append({"feature": "center brace: four flared wall roots",
                                "radius_mm": radius, "profile_arcs": 4})
    assert b["top_edge_radius_mm"] == RADII["ledge_free_top"]
    assert b["bottom_edge_radius_mm"] == RADII["skirt_bottom"]
    return brace


def build_lid(group):
    is_left = group["side"] == "L"
    end = P["lid_outer_span_mm"]/2
    gap = P["lid_center_gap_mm"]/2
    x0, x1 = (-end, -gap) if is_left else (gap, end)
    w = P["lid_width_mm"]/2
    lid = box(x0, x1, -w, w, 0, T)
    # Round only the outside end. The center end is square and planar so the
    # two independent lids meet at x=0 without a designed gap or overlap.
    outer_x = -end if is_left else end
    outer_edges = [e for e in lid.edges("|Z").vals() if abs(e.Center().x-outer_x) < 1e-6]
    lid = lid.newObject(outer_edges).fillet(P["lid_outer_corner_radius_mm"])
    lid = lid.cut(group_cut(group))
    center_x = x1 if is_left else x0
    for selector, radius in ((">Z", RADII["lid_port_top"]), ("<Z", RADII["lid_port_bottom"])):
        edges = [e for e in lid.faces(selector).edges().vals()
                 if not (e.BoundingBox().xlen < 1e-6 and abs(e.Center().x-center_x) < 1e-6)]
        lid = apply_rounding(lid, edges, radius, group["id"] + ": cable and perimeter " + selector)
    a, b = (-202, -8) if is_left else (8, 202)
    rt, rh = P["lid_rib_mm"]
    rib_radii = P["lid_rib_rounding_mm"]
    direction = -1 if group["edge"] == "front" else 1
    for y in (-17, 6):
        y *= direction
        r = box(a, b, y-rt/2, y+rt/2, -rh, .1)
        r = apply_rounding(r, r.edges("|Z").vals(), rib_radii["end_plan"],
                           group["id"] + f": rib at y={y:g}, rounded ends")
        r = apply_rounding(r, r.faces("<Z").edges().vals(), rib_radii["bottom_edge"],
                           group["id"] + f": rib at y={y:g}, bottom edge")
        lid = lid.union(r).clean()
        roots = [e for e in lid.edges().vals() if at_z(e, 0)
                 and e.BoundingBox().xmin >= a-.001 and e.BoundingBox().xmax <= b+.001
                 and e.BoundingBox().ymin >= y-rt/2-.001 and e.BoundingBox().ymax <= y+rt/2+.001]
        assert len(roots) == 8, (group["id"], y, len(roots))
        lid = apply_rounding(lid, roots, rib_radii["root_to_plate"],
                           group["id"] + f": rib at y={y:g}, root to underside")
    return lid.clean()


def volume(shape):
    return sum(s.Volume() for s in shape.val().Solids())


def audit_stl(path):
    mesh = trimesh.load_mesh(path, process=True)
    assert len(mesh.split(only_watertight=False)) == 1
    assert mesh.is_watertight and mesh.is_winding_consistent and mesh.is_volume
    assert np.all(mesh.area_faces > 1e-12)
    assert len(np.unique(np.sort(mesh.faces, axis=1), axis=0)) == len(mesh.faces)
    ms = pymeshlab.MeshSet()
    ms.load_new_mesh(str(path))
    topology = ms.get_topological_measures()
    ms.compute_selection_by_self_intersections_per_face()
    intersections = int(ms.current_mesh().face_selection_array().sum())
    assert intersections == 0
    assert topology["is_mesh_two_manifold"] and topology["boundary_edges"] == 0
    return {"file": str(path.relative_to(ROOT)),
        "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
        "dimensions_mm": np.round(mesh.extents, 5).tolist(), "triangles": len(mesh.faces),
        "volume_cm3": float(round(mesh.volume/1000, 3)), "watertight": True,
        "consistent_winding": True, "connected_shells": 1,
        "self_intersecting_faces": 0, "boundary_edges": 0, "euler_number": mesh.euler_number}


def export_part(name, shape):
    assert shape.val().isValid() and len(shape.val().Solids()) == 1
    cq.exporters.export(shape, str(ROOT / "cad" / f"{name}.step"))
    bounds = shape.val().BoundingBox()
    shift = (-bounds.xmin, -bounds.ymin, -bounds.zmin)
    target = ROOT / "print" / f"{name}.stl"
    cq.exporters.export(shape.translate(shift), str(target), tolerance=.035, angularTolerance=.16)
    audit = audit_stl(target)
    audit.update({"name": name, "quantity": 1, "print_translation_mm": list(shift),
                  "cad_valid": True, "cad_volume_cm3": round(shape.val().Volume()/1000, 3)})
    print(json.dumps(audit, ensure_ascii=False), flush=True)
    return audit


def main():
    frame = build_frame()
    lids = [build_lid(g) for g in P["groups"]]
    names = ["01_Frame_V10", "02_Lid_USB_Left_V10", "03_Lid_AC_Right_V10"]
    shapes = [frame, *lids]
    report = {"revision": P["revision"], "units": "mm", "parts": [],
              "physical_fit": "NOT_TESTED", "vendor_upload_acceptance": P["vendor_upload_acceptance"],
              "strength_and_residual_warp": "NOT_PHYSICALLY_TESTED_OR_SIMULATED",
              "python": sys.version.split()[0], "cadquery": cq.__version__, "trimesh": trimesh.__version__}
    assembly = cq.Assembly(name="Desk_Cover_Frame_V10")
    for name, shape in zip(names, shapes):
        report["parts"].append(export_part(name, shape))
        assembly.add(shape, name=name, color=cq.Color(.10, .13, .15))
    assembly.save(str(ROOT / "cad" / "Desk_Cover_Assembly_V10.step"))

    collisions = []
    for i, a in enumerate(shapes):
        for j in range(i+1, len(shapes)):
            v = volume(a.intersect(shapes[j]))
            assert v < 1e-6, (names[i], names[j], v)
            collisions.append({"parts": [names[i], names[j]], "intersection_mm3": v})
    report["assembly_intersections"] = collisions

    left_bb, right_bb = (lid.val().BoundingBox() for lid in lids)
    actual_gap = right_bb.xmin-left_bb.xmax
    assert abs(actual_gap) < 1e-6
    # Full-thickness solid reaches each side of the butt joint: no tongue,
    # groove, overlap or deliberate center-edge rounding.
    for lid, x0, x1 in ((lids[0], -.5, 0), (lids[1], 0, .5)):
        seam_probe = box(x0, x1, -29, 29, .01, T-.01)
        assert abs(volume(lid.intersect(seam_probe))-volume(seam_probe)) < 1e-5
    report["center_joint"] = {"type": "flat butt joint", "nominal_gap_mm": 0,
        "measured_cad_gap_mm": actual_gap, "overlap_mm": 0,
        "center_edge_bevel_mm": 0, "physical_fit": "NOT_TESTED"}
    report["rounded_edges"] = ROUNDING_OPERATIONS
    # Check a conservative flat band within the wider ledge, away from ports.
    flat_inner, flat_outer = OPEN_Y+1.3, SEAT_Y-.2
    for y0, y1 in ((flat_inner, flat_outer), (-flat_outer, -flat_inner)):
        probe = box(-60, 60, y0, y1, -.1, 0)
        assert abs(volume(frame.intersect(probe))-volume(probe)) < 1e-5
    report["flat_seating_strip_verified_mm"] = flat_outer-flat_inner
    report["seating_ledge"] = {"inward_width_mm":P["ledge_width_mm"],
        "thickness_mm":P["ledge_thickness_mm"], "flat_strip_verified_mm":flat_outer-flat_inner,
        "cable_port_inward_width_mm":P["cable_ledge_width_mm"],
        "top_radius_mm":RADII["ledge_free_top"], "bottom_radius_mm":RADII["ledge_free_bottom"]}
    # Probe solid port lips and void immediately inside their measured
    # straight free edge; also confirm both top and bottom radii exist.
    for g in P["groups"]:
        direction = -1 if g["edge"] == "front" else 1
        inner_y = SEAT_Y-P["cable_ledge_width_mm"]
        def lip_probe(y, z):
            y *= direction
            return box(g["x_mm"]-.02, g["x_mm"]+.02, y-.01, y+.01, z-.01, z+.01)
        solid = lip_probe(inner_y+.3, -1.2)
        assert abs(volume(frame.intersect(solid))-volume(solid)) < 1e-7
        assert volume(frame.intersect(lip_probe(inner_y-.1, -1.2))) < 1e-7
        assert volume(frame.intersect(lip_probe(inner_y+.1, -.1))) < 1e-7
        assert volume(frame.intersect(lip_probe(inner_y+.1, -P["ledge_thickness_mm"]+.1))) < 1e-7
    # Both upper brace corners and perimeter corners use the same R3 plan
    # profile; small probes in the former sharp inside corners must be solid.
    for sx in (-1, 1):
        for sy in (-1, 1):
            x, y = sx*6.4, sy*(OPEN_Y-.4)
            probe = box(x-.03, x+.03, y-.03, y+.03, -1.5, -1)
            assert abs(volume(frame.intersect(probe))-volume(probe)) < 1e-6
    # Confirm the R0.5 lower edge rounds propagated along all six straight
    # ledge sections, rather than merely rounding the selected seed edges.
    for x, y in ((170,OPEN_Y+.1),(40,OPEN_Y+.1),(170,-OPEN_Y-.1),
                 (-170,OPEN_Y+.1),(-170,-OPEN_Y-.1),(-40,-OPEN_Y-.1)):
        probe = box(x-.01, x+.01, y-.01, y+.01, -2.41, -2.39)
        assert volume(frame.intersect(probe)) < 1e-7

    underside = frame.intersect(box(-300, 300, -100, 100, -H-1, -.001))
    bb = underside.val().BoundingBox()
    assert abs(bb.xlen-P["skirt_outer_mm"][0]) < 1e-5 and abs(bb.ylen-P["skirt_outer_mm"][1]) < 1e-5
    assert abs(bb.zmin+H) < 1e-5
    # Probe four uninterrupted skirt walls, away from intentional lower chamfers.
    for probe in [box(-200, 200, 31.2, 34.8, 1-H, -3), box(-200, 200, -34.8, -31.2, 1-H, -3),
                  box(211.2, 214.8, -20, 20, 1-H, -3), box(-214.8, -211.2, -20, 20, 1-H, -3)]:
        assert abs(volume(frame.intersect(probe))-volume(probe)) < 1e-4
    report["frame"] = {"underside_envelope_mm": [*P["skirt_outer_mm"], H], "continuous_skirt": True,
        "extra_deduction_from_user_insertion_envelope_per_side_mm": 0,
        "actual_raw_desktop_opening_mm": None, "user_dimension_basis": P["user_dimension_basis"],
        "straight_skirt_wall_thickness_mm": P["skirt_wall_mm"],
        "aperture_outer_boundary_at_ledge_mm": [2*OPEN_X, 2*OPEN_Y], "top_lid_recess_mm": P["lid_recess_mm"],
        "two_service_openings_nominal_mm": [OPEN_X-P["center_brace"]["width_mm"]/2, 2*OPEN_Y],
        "service_opening_note": "Each opening has rounded corners; the fixed center brace divides the former long opening."}
    # Verify a continuous solid tie and flat bearing for both square lid ends.
    brace_core = box(-5, 5, -27, 27, -7, -.1)
    assert abs(volume(frame.intersect(brace_core))-volume(brace_core)) < 1e-4
    for x0, x1 in ((-5, -.01), (.01, 5)):
        bearing = box(x0, x1, -27, 27, -.1, 0)
        assert abs(volume(frame.intersect(bearing))-volume(bearing)) < 1e-5
    # A conservative rectangular plug envelope remains open vertically on
    # each side, clear of the nominal openings' rounded corners.
    clear_outer, clear_inner = OPEN_X-3, P["center_brace"]["width_mm"]/2+3
    clear_y = OPEN_Y-3
    for x0, x1 in ((-clear_outer, -clear_inner), (clear_inner, clear_outer)):
        aperture_probe = box(x0, x1, -clear_y, clear_y, -H-1, T+1)
        assert volume(frame.intersect(aperture_probe)) < 1e-6
    report["center_brace"] = dict(P["center_brace"],
        verified_flat_bearing_width_per_lid_mm=4.99,
        verified_unobstructed_rectangle_each_side_mm=[clear_outer-clear_inner, 2*clear_y],
        existing_lid_rib_to_straight_brace_side_clearance_mm=2-P["lid_rib_rounding_mm"]["root_to_plate"],
        structural_load_test="NOT_TESTED", residual_print_warp="NOT_TESTED")
    report["nominal_assembly_clearances_mm"] = P["nominal_assembly_clearances_mm"]
    assert abs((P["lid_recess_mm"][1]-P["lid_width_mm"])/2-.3) < 1e-6
    assert abs((P["lid_recess_mm"][0]-P["lid_outer_span_mm"])/2-.3) < 1e-6

    report["lift_checks"] = []
    report["cable_checks"] = []
    for group, lid in zip(P["groups"], lids):
        other_lid = lids[1] if group["side"] == "L" else lids[0]
        for lift in (0, .1, 1, 3.2, 8, 30):
            v = volume(frame.intersect(lid.translate((0, 0, lift))))
            assert v < 1e-6
            other_v = volume(other_lid.intersect(lid.translate((0, 0, lift))))
            assert other_v < 1e-6
            report["lift_checks"].append({"group": group["id"], "lift_mm": lift,
                "frame_intersection_mm3": v, "other_lid_intersection_mm3": other_v})
        for off in (-1, 0, 1):
            x = group["x_mm"] + off*group["cable_spacing_mm"]
            y = group["cable_y_mm"]
            cyl = (cq.Workplane("XY", origin=(x, y, -H-2))
                   .circle(group["assumed_cable_od_mm"]/2).extrude(H+T+5))
            for name, shape in zip(names, shapes):
                assert volume(shape.intersect(cyl)) < 1e-6
            report["cable_checks"].append({"group": group["id"],
                "assumed_od_mm": group["assumed_cable_od_mm"], "xy_mm": [x, y],
                "assembly_intersection_mm3": 0})
    report["total_volume_cm3"] = round(sum(p["volume_cm3"] for p in report["parts"]), 3)
    report["vents_total"] = 0
    report["port_positions"] = [{"group": g["id"], "edge": g["edge"],
        "center_x_mm": g["x_mm"], "centered_on_own_lid": True,
        "width_mm": g["width_mm"], "depth_mm": g["depth_mm"]} for g in P["groups"]]
    assert abs(P["groups"][0]["x_mm"]+P["lid_outer_span_mm"]/4) < 1e-6
    assert abs(P["groups"][1]["x_mm"]-P["lid_outer_span_mm"]/4) < 1e-6
    (ROOT / "validation.json").write_text(json.dumps(report, ensure_ascii=False, indent=2)+"\n")
    print("ALL FRAME, LID, LIFT AND GROUPED-CABLE DIGITAL CHECKS PASSED", flush=True)


if __name__ == "__main__":
    main()
