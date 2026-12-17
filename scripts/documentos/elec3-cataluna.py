# Prepara el fondo del impreso catalán ELEC-3 (Memòria tècnica), que la
# Generalitat publica en Word (.doc), no en PDF:
#  1) (aparte) LibreOffice lo pasa a PDF:
#       soffice --headless --convert-to pdf elec3.doc
#  2) este script arregla lo único que LibreOffice no dibuja bien: el rótulo
#     vertical del margen derecho de la primera hoja («Model ELEC 3 - MEMÒRIA
#     TÈCNICA»), que sale partido letra a letra. Se tapa y se vuelve a escribir
#     en vertical, de arriba abajo, como en Word. También quita los datos del
#     archivo (fechas, programa) para que el resultado sea siempre el mismo.
#
# Uso:  python3 -I scripts/documentos/elec3-cataluna.py elec3.pdf public/impresos/cataluna/elec3-base.pdf
#
# El PDF sale de un archivo descargado: se ejecuta con -I y desde otra carpeta.
import sys

from pypdf import PdfReader, PdfWriter
from pypdf.generic import ContentStream, DictionaryObject, NameObject

LABEL = "Model ELEC 3 - MEMÒRIA TÈCNICA"
# Recuadro del rótulo en la primera hoja, en puntos desde la esquina superior izquierda
BOX = {"x0": 812.5, "x1": 834.5, "top": 47.5, "bottom": 194.0}
FONT_SIZE = 10

reader = PdfReader(sys.argv[1])
writer = PdfWriter()
for page in reader.pages:
    writer.add_page(page)

page = writer.pages[0]
height = float(page.mediabox.height)
resources = page["/Resources"].get_object()
if "/Font" not in resources:
    resources[NameObject("/Font")] = DictionaryObject()
fonts = resources["/Font"].get_object()
fonts[NameObject("/RotuloELEC")] = writer._add_object(
    DictionaryObject(
        {
            NameObject("/Type"): NameObject("/Font"),
            NameObject("/Subtype"): NameObject("/Type1"),
            NameObject("/BaseFont"): NameObject("/Helvetica-Bold"),
            NameObject("/Encoding"): NameObject("/WinAnsiEncoding"),
        }
    )
)

# Texto en WinAnsi con escapes octales (Ò y È no son ASCII)
encoded = "".join(char if char.isascii() and char not in "()\\" else f"\\{ord(char.encode('cp1252')):03o}" for char in LABEL)
centre_x = (BOX["x0"] + BOX["x1"]) / 2
# Girado -90°: la letra «mira» a la derecha y el texto baja; la línea base queda a la izquierda del centro
baseline_x = centre_x - FONT_SIZE * 0.36
start_y = height - (BOX["top"] + 4)
cover = f"{BOX['x0']} {height - BOX['bottom']} {BOX['x1'] - BOX['x0']} {BOX['bottom'] - BOX['top']} re"
drawing = f"q 1 g {cover} f Q q 0 g BT /RotuloELEC {FONT_SIZE} Tf 0 -1 1 0 {baseline_x:.2f} {start_y:.2f} Tm ({encoded}) Tj ET Q"

content = ContentStream(page.get_contents(), reader)
content.set_data(b"q\n" + content.get_data() + b"\nQ\n" + drawing.encode("latin-1"))
page.replace_contents(content)

writer.add_metadata({"/Title": "ELEC-3 Memòria tècnica (fondo para InstalaCalc)"})
writer.compress_identical_objects()
writer.write(sys.argv[2])
print("ok", len(writer.pages))
