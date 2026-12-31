# Prepara el fondo del certificado de instalación de Madrid, que está
# publicado en el BOCM (Resolución de 28 de junio de 2022, BOCM n.º 163, de 11
# de julio de 2022, página 125):
#  1) se queda la hoja del modelo (página 3 del PDF);
#  2) se tapa lo que es del boletín y no del modelo: la cabecera, el pie con el
#     código QR, el número de inserción y el rótulo vertical del margen;
#  3) se dejan vacías las casillas «Pot. Amp./mod.» y «Pot. Original», que
#     vienen con el «N/A» de una instalación nueva: lo escribe el programa
#     cuando toca (nota 6 y 7 del modelo);
#  4) se quitan los datos del archivo (fechas, programa).
# El resto no se toca.
#
# Uso:  python3 -I scripts/documentos/bocm-madrid.py bocm.pdf public/impresos/madrid/certificado-base.pdf
#
# El PDF es un archivo descargado: se ejecuta con -I y desde otra carpeta.
import sys

from pypdf import PdfReader, PdfWriter
from pypdf.generic import ContentStream

PAGE = 3
# Recuadros, en puntos desde la esquina superior izquierda
WHITE = [(0, 0, 595, 92), (0, 764, 595, 78), (560, 680, 35, 90)]
GREY = [(123.4, 337.2, 38.6, 9.9), (123.4, 348.9, 38.6, 9.9)]
# El gris de las casillas del modelo, tal como sale en pantalla (199, 201, 203)
GREY_RGB = "0.780 0.788 0.796"

reader = PdfReader(sys.argv[1])
writer = PdfWriter()
page = writer.add_page(reader.pages[PAGE - 1])
height = float(page.mediabox.height)


def rects(boxes):
    return " ".join(f"{x} {height - y - h} {w} {h} re" for x, y, w, h in boxes)


content = ContentStream(page.get_contents(), reader)
covers = f"\nQ\nq 1 g {rects(WHITE)} f {GREY_RGB} rg {rects(GREY)} f Q\n"
content.set_data(b"q\n" + content.get_data() + covers.encode())
page.replace_contents(content)
if "/Annots" in page:
    del page["/Annots"]

writer.add_metadata({"/Title": "Certificado de instalación eléctrica en baja tensión, modelo de la Comunidad de Madrid (fondo para InstalaCalc)"})
writer.compress_identical_objects()
writer.write(sys.argv[2])
print("ok", len(writer.pages))
