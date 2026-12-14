"""Escribe los planos de prueba como DXF usando ezdxf, un programa independiente.

Los tests normales fabrican los DXF con nuestro propio escritor
(lib/planos/escribir-dxf.ts). Para que el lector no se pruebe solo contra
archivos que hemos escrito nosotros mismos, este guion vuelve a escribir unos
cuantos planos con la biblioteca ezdxf (https://ezdxf.mozman.at), que genera
la estructura completa de un DXF real en cada versión del formato: R12
(AutoCAD de 1992), R2000, R2004, R2007, R2010, R2013 y R2018.

Uso (solo hace falta si se cambian los planos de prueba):
    pip install ezdxf
    npx vitest run tests/planos/fixtures/exportar.test.ts   # deja los dibujos en JSON
    python3 tests/planos/fixtures/generar.py                # escribe los .dxf
"""

import json
import pathlib
import re

import ezdxf

HERE = pathlib.Path(__file__).parent


def plain_text(text: str) -> str:
    """Quita el formato de un MTEXT (para R12, que no tiene MTEXT)."""
    text = re.sub(r"\\P.*", "", text)
    text = re.sub(r"\\[A-Za-z][^;]*;", "", text)
    return text.replace("{", "").replace("}", "").strip()


def add_item(doc, space, item, version: str, mirror_arcs: bool) -> None:
    layer = {"layer": item["layer"]}
    kind = item["type"]

    if kind == "line":
        space.add_line((item["a"]["x"], item["a"]["y"]), (item["b"]["x"], item["b"]["y"]), dxfattribs=layer)

    elif kind == "polyline":
        points = [(p["x"], p["y"], p.get("bulge", 0)) for p in item["points"]]
        if version == "R12" or item.get("legacy"):
            space.add_polyline2d(points, format="xyb", close=item["closed"], dxfattribs=layer)
        else:
            space.add_lwpolyline(points, format="xyb", close=item["closed"], dxfattribs=layer)

    elif kind == "arc":
        center = (item["center"]["x"], item["center"]["y"])
        if mirror_arcs:
            # El mismo arco, guardado «del revés» como hace AutoCAD tras una simetría:
            # vector de extrusión hacia abajo, X cambiada de signo y ángulos reflejados.
            space.add_arc(
                (-center[0], center[1]),
                item["radius"],
                180 - item["endDeg"],
                180 - item["startDeg"],
                dxfattribs={**layer, "extrusion": (0, 0, -1)},
            )
        else:
            space.add_arc(center, item["radius"], item["startDeg"], item["endDeg"], dxfattribs=layer)

    elif kind == "circle":
        space.add_circle((item["center"]["x"], item["center"]["y"]), item["radius"], dxfattribs=layer)

    elif kind == "insert":
        attribs = {**layer}
        if "rotationDeg" in item:
            attribs["rotation"] = item["rotationDeg"]
        if "scaleX" in item:
            attribs["xscale"] = item["scaleX"]
        if "scaleY" in item:
            attribs["yscale"] = item["scaleY"]
        position = (item["position"]["x"], item["position"]["y"])
        insert = space.add_blockref(item["name"], position, dxfattribs=attribs)
        for tag, value in (item.get("attributes") or {}).items():
            insert.add_attrib(tag, value, position, dxfattribs={"height": 0.1, "layer": item["layer"], "invisible": True})

    elif kind == "text":
        position = (item["position"]["x"], item["position"]["y"])
        if item.get("mtext") and version != "R12":
            mtext = space.add_mtext(item["text"], dxfattribs={**layer, "char_height": item["height"]})
            mtext.set_location(position, attachment_point=5 if item.get("centered") else 1)
        else:
            content = plain_text(item["text"]) if item.get("mtext") else item["text"]
            text = space.add_text(content, dxfattribs={**layer, "height": item["height"]})
            if item.get("centered") or item.get("mtext"):
                text.set_placement(position, align=ezdxf.enums.TextEntityAlignment.MIDDLE_CENTER)
            else:
                text.set_placement(position)

    elif kind == "point":
        space.add_point((item["position"]["x"], item["position"]["y"]), dxfattribs=layer)

    else:
        raise ValueError(f"tipo desconocido: {kind}")


def write(drawing: dict, version: str, target: pathlib.Path, mirror_arcs: bool = False) -> None:
    doc = ezdxf.new(dxfversion=version)
    # 0 = «sin unidad»: el archivo no dice en qué está dibujado.
    doc.header["$INSUNITS"] = drawing["insUnits"] or 0
    for layer in drawing["layers"]:
        if layer["name"] == "0":
            continue
        entry = doc.layers.add(layer["name"])
        if layer.get("visible") is False:
            entry.off()
    # Capas que solo aparecen dentro de los dibujos (ezdxf no exige declararlas, pero AutoCAD sí).
    for block in drawing["blocks"]:
        space = doc.blocks.new(block["name"], base_point=(block["base"]["x"], block["base"]["y"]))
        for item in block["items"]:
            add_item(doc, space, item, version, mirror_arcs)
    model = doc.modelspace()
    for item in drawing["items"]:
        if item["layer"] not in doc.layers:
            doc.layers.add(item["layer"])
        add_item(doc, model, item, version, mirror_arcs)
    doc.saveas(target)


def main() -> None:
    plans = json.loads((HERE / "dibujos.json").read_text(encoding="utf-8"))
    for plan in plans:
        target = HERE / plan["file"]
        write(plan["drawing"], plan["version"], target, plan.get("mirrorArcs", False))
        print(f"{plan['file']:28} {plan['version']:6} {target.stat().st_size / 1024:6.1f} KB")


if __name__ == "__main__":
    main()
