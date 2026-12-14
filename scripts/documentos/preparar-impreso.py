# Prepara un impreso oficial en PDF para usarlo como fondo:
#  1) quita el formulario interactivo (XFA y casillas) y deja solo el dibujo
#     de las páginas, para poder escribir encima con pdf-lib;
#  2) (aparte, con pdftoppm) se sacan las páginas como imágenes PNG para la
#     vista previa.
#
# Uso:  python3 -I scripts/documentos/preparar-impreso.py impreso.pdf base.pdf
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
from pypdf.generic import NameObject

reader = PdfReader(sys.argv[1])
writer = PdfWriter()
for page in reader.pages:
    writer.add_page(page)
for page in writer.pages:
    if "/Annots" in page:
        del page[NameObject("/Annots")]
root = writer._root_object
for key in ("/AcroForm", "/Names", "/OpenAction", "/AA", "/Perms", "/Extensions", "/NeedsRendering", "/Metadata"):
    if key in root:
        del root[NameObject(key)]
writer.compress_identical_objects(remove_duplicates=True, remove_unreferenced=True)
for page in writer.pages:
    page.compress_content_streams()
writer.write(sys.argv[2])
print("ok", len(writer.pages), "páginas")
