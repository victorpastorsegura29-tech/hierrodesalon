# Prepara el certificado de instalación de Ceuta (Imp. Mod. IEDBT). El único
# ejemplar que se puede descargar es el que publica la distribuidora, y no está
# en blanco: es el de una obra, con los datos tapados con rectángulos blancos y
# valores de ejemplo escritos encima, y con el sello de una empresa al pie.
#
# El impreso en blanco está entero debajo. En el dibujo de la página van
# primero el impreso, luego el sello (cuatro imágenes) y al final los tapados y
# los valores. Aquí se queda solo el impreso: no se redibuja nada, y los datos
# de esa empresa no llegan a la web. También se quita la palabra «EMPRESA» que
# alguien añadió, dibujada, detrás de «Nº DE REGISTRO».
#
# Uso:  python3 -I scripts/documentos/certificado-ceuta.py CIE_CEUTA.pdf certificado-base.pdf
#
# El PDF es un archivo descargado: se ejecuta con -I y desde otra carpeta.
import hashlib
import sys

from pypdf import PdfReader, PdfWriter
from pypdf.generic import ContentStream, DictionaryObject, NameObject

SHA256 = "481ba23d6ddc27487910b0db44bba63a42359a8bf5d951797a0e040837db5288"
STAMP = {"/Image11", "/Image12", "/Image13", "/Image14"}

data = open(sys.argv[1], "rb").read()
if hashlib.sha256(data).hexdigest() != SHA256:
    sys.exit("No es el mismo PDF: hay que volver a mirar qué trae escrito encima")

page = PdfReader(sys.argv[1]).pages[0]
writer = PdfWriter()
operations = ContentStream(page.get_contents(), writer).operations


def groups(ops):
    """Trozos «q … Q» de primer nivel dentro del impreso, con lo que va suelto entre ellos."""
    start, depth = 0, 0
    for index, (_, operator) in enumerate(ops):
        if operator == b"q":
            if depth == 0 and index > start:
                yield ops[start:index]
                start = index
            depth += 1
        elif operator == b"Q":
            depth -= 1
            if depth == 0:
                yield ops[start : index + 1]
                start = index + 1
    if start < len(ops):
        yield ops[start:]


def is_stamp(group):
    return any(operator == b"Do" and str(operands[0]) in STAMP for operands, operator in group)


def is_added_word(group):
    """Las siete letras de «EMPRESA», dibujadas como contornos."""
    moves = [operands for operands, operator in group if operator == b"cm" and len(operands) == 6]
    return any(690 < float(m[4]) < 723 and 786 < float(m[5]) < 788 for m in moves) and not any(operator == b"TJ" for _, operator in group)


# Lo de encima empieza al cerrar el dibujo del impreso, justo detrás del sello
last_stamp = max(i for i, (operands, operator) in enumerate(operations) if operator == b"Do" and str(operands[0]) in STAMP)
end = last_stamp
while operations[end + 1][1] == b"Q":
    end += 1
head, body = operations[:3], operations[3 : end + 1]
kept, removed = [], 0
for group in groups(body):
    if is_stamp(group) or is_added_word(group):
        removed += 1
        # Los «Q» que cierran el dibujo entero se ponen al final
        continue
    kept.extend(group)
depth = sum((o == b"q") - (o == b"Q") for _, o in head + kept)
if depth < 0:
    sys.exit("El dibujo no cierra bien: ¿ha cambiado el impreso?")
content = ContentStream(None, writer)
content.operations = head + kept + [([], b"Q")] * depth
print("quitados", removed, "trozos; profundidad", depth)

used = {str(operands[0]) for operands, operator in content.operations if operator == b"Do"}
if used & STAMP or any(name.startswith("/X") for name in used):
    sys.exit("Queda algo de lo escrito encima")
new_page = writer.add_blank_page(float(page.mediabox.width), float(page.mediabox.height))
resources = page["/Resources"].get_object()
new_page[NameObject("/Resources")] = DictionaryObject(
    {
        NameObject("/Font"): resources["/Font"].clone(writer),
        NameObject("/XObject"): DictionaryObject({NameObject(name): resources["/XObject"].raw_get(name).clone(writer) for name in sorted(used)}),
    }
)
new_page.replace_contents(content)
new_page.compress_content_streams()
writer.write(sys.argv[2])
