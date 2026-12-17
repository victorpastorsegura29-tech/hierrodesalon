# Prepara un impreso oficial en PDF para usarlo como fondo:
#  1) quita el formulario interactivo (XFA y casillas) y deja solo el dibujo
#     de las páginas, para poder escribir encima con pdf-lib. Con
#     --con-textos-fijos, lo que el impreso pone en casillas que salen al
#     imprimir (cabeceras, cláusulas, recuadros) se pasa al dibujo tal cual se
#     imprimiría, para no perderlo (impreso de Madrid);
#  2) (aparte, con pdftoppm) se sacan las páginas como imágenes PNG para la
#     vista previa.
#
# Uso:  python3 -I scripts/documentos/preparar-impreso.py impreso.pdf base.pdf [--con-textos-fijos]
#       pdftoppm -r 130 -gray -png base.pdf prefijo
#       python3 -I scripts/documentos/preparar-impreso.py --png prefijo-1.png salida-1.png
#
# El PDF es un archivo descargado: se ejecuta con -I y desde otra carpeta.
import sys

if sys.argv[1] == "--png":
    # Reduce la imagen a 16 grises: pesa mucho menos y el impreso se lee igual
    from PIL import Image

    image = Image.open(sys.argv[2]).convert("L")
    image = image.quantize(colors=16, dither=Image.Dither.NONE)
    image.save(sys.argv[3], optimize=False)
    print("ok", image.size)
    sys.exit(0)

from pypdf import PdfReader, PdfWriter
from pypdf.generic import ContentStream, DictionaryObject, NameObject

PRINT_FLAG = 4
PUSH_BUTTON = 65536


def inherited(annot, key):
    node = annot
    while node is not None:
        if key in node:
            return node[key]
        node = node["/Parent"].get_object() if "/Parent" in node else None
    return None


def stamp_printed_widgets(page, writer):
    """Dibuja en la página el aspecto impreso de sus casillas (como al imprimir el impreso vacío)."""
    resources = page["/Resources"].get_object()
    if "/XObject" not in resources:
        resources[NameObject("/XObject")] = DictionaryObject()
    xobjects = resources["/XObject"].get_object()
    operations = []
    for index, ref in enumerate(page.get("/Annots") or []):
        annot = ref.get_object()
        if annot.get("/Subtype") != "/Widget" or not int(annot.get("/F", 0)) & PRINT_FLAG:
            continue
        if inherited(annot, "/FT") == "/Btn" and int(inherited(annot, "/Ff") or 0) & PUSH_BUTTON:
            continue
        normal = annot.get("/AP", {}).get("/N")
        if normal is None:
            continue
        appearance_ref = annot["/AP"].raw_get("/N")
        normal = normal.get_object()
        if "/BBox" not in normal:
            # Casilla de verificación: el aspecto depende de su estado (vacía en el impreso en blanco)
            state = annot.get("/AS", NameObject("/Off"))
            if state not in normal:
                continue
            appearance_ref = normal.raw_get(state)
            normal = normal[state].get_object()
        x0, y0, x1, y1 = (float(v) for v in annot["/Rect"])
        x0, x1 = min(x0, x1), max(x0, x1)
        y0, y1 = min(y0, y1), max(y0, y1)
        bx0, by0, bx1, by1 = (float(v) for v in normal["/BBox"])
        if bx1 == bx0 or by1 == by0:
            continue
        sx = (x1 - x0) / (bx1 - bx0)
        sy = (y1 - y0) / (by1 - by0)
        # Algunos aspectos no dicen que son un dibujo (Form XObject): se les pone
        normal[NameObject("/Type")] = NameObject("/XObject")
        normal[NameObject("/Subtype")] = NameObject("/Form")
        name = f"/Impreso{index}"
        xobjects[NameObject(name)] = appearance_ref
        operations.append(f"q {sx:.5f} 0 0 {sy:.5f} {x0 - bx0 * sx:.4f} {y0 - by0 * sy:.4f} cm {name} Do Q")
    if operations:
        existing = page.get_contents()
        data = b"q\n" + (existing.get_data() if existing is not None else b"") + b"\nQ\n" + "\n".join(operations).encode("ascii") + b"\n"
        content = ContentStream(None, writer)
        content.set_data(data)
        page.replace_contents(content)


keep_fixed_texts = "--con-textos-fijos" in sys.argv[3:]
reader = PdfReader(sys.argv[1])
writer = PdfWriter()
for page in reader.pages:
    writer.add_page(page)
for page in writer.pages:
    if keep_fixed_texts:
        stamp_printed_widgets(page, writer)
    if "/Annots" in page:
        del page[NameObject("/Annots")]
    # Página girada (/Rotate): se pasa el giro al dibujo para que la página
    # quede derecha y sus casillas coincidan con las de campos-impreso.py
    if page.get("/Rotate", 0) % 360:
        page.transfer_rotation_to_content()
root = writer._root_object
for key in ("/AcroForm", "/Names", "/OpenAction", "/AA", "/Perms", "/Extensions", "/NeedsRendering", "/Metadata"):
    if key in root:
        del root[NameObject(key)]
writer.compress_identical_objects(remove_duplicates=True, remove_unreferenced=True)
for page in writer.pages:
    page.compress_content_streams()
writer.write(sys.argv[2])
print("ok", len(writer.pages), "páginas")
