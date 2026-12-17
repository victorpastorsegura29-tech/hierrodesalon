# Prepara el fondo del modelo andaluz de la memoria técnica de diseño, que
# solo se publica dentro del BOJA (anexo de la Resolución de 17 de junio de
# 2015, BOJA n.º 121, páginas 90 a 93):
#  1) se quedan las cuatro hojas del anexo (páginas 3 a 6 del PDF);
#  2) se tapa lo que es del boletín y no del modelo: la cabecera de cada
#     página («Núm. 121 página 90 · Boletín Oficial de la Junta de
#     Andalucía...») y el número de inserción del margen («00072175»);
#  3) se quitan los datos del archivo (fechas, programa).
# Las casillas no se tocan.
#
# Uso:  python3 -I scripts/documentos/boja-andalucia.py boja.pdf public/impresos/andalucia/mtd-base.pdf
#
# El PDF es un archivo descargado: se ejecuta con -I y desde otra carpeta.
import sys

from pypdf import PdfReader, PdfWriter
from pypdf.generic import ContentStream

FIRST_PAGE, LAST_PAGE = 3, 6
# Recuadros en blanco, en puntos desde la esquina superior izquierda: cabecera y márgenes
COVERS = [(40, 36, 515, 24), (12, 360, 30, 440), (548, 360, 40, 440)]

reader = PdfReader(sys.argv[1])
writer = PdfWriter()
for number in range(FIRST_PAGE, LAST_PAGE + 1):
    writer.add_page(reader.pages[number - 1])

for page in writer.pages:
    height = float(page.mediabox.height)
    rects = " ".join(f"{x} {height - y - h} {w} {h} re" for x, y, w, h in COVERS)
    content = ContentStream(page.get_contents(), reader)
    content.set_data(b"q\n" + content.get_data() + b"\nQ\nq 1 g " + rects.encode() + b" f Q\n")
    page.replace_contents(content)

writer.add_metadata({"/Title": "Memoria técnica de diseño, modelo de Andalucía (fondo para InstalaCalc)"})
writer.compress_identical_objects()
writer.write(sys.argv[2])
print("ok", len(writer.pages))
