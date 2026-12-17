# Prepara los impresos de La Rioja (memoria técnica de diseño, Mod. BT-21, y
# certificado de instalación, Mod. BT-20), que el Gobierno de La Rioja publica
# en Word antiguo (.doc), para que LibreOffice los maquete como Word:
#
#  - Memoria (BT-21): Word la deja en 4 hojas y LibreOffice en 6, porque los
#    recuadros del croquis (hoja 3) y del esquema unifilar (hoja 4) son una
#    fila de tabla de altura fija que, con el título encima, se pasa de la hoja
#    por unos milímetros y salta a la hoja siguiente. Aquí se acortan esas dos
#    filas lo justo para que quepan con su título (14674 → 13900 y 13495 →
#    12700 twips, unos 1,4 cm). Además, en la fila «Generadores y
#    convertidores» el «≤» es un símbolo de la letra «WP MathA», que no viene
#    con Windows: Word y LibreOffice lo sacan como «#» o como un cuadradito. Se
#    escribe «≤» como en las demás filas de la tabla (y como en el certificado
#    BT-20). No cambia ningún otro texto.
#  - Certificado (BT-20): Word lo deja en 2 hojas y LibreOffice en 4. La
#    cabecera usa la letra corporativa «Riojana», que no es libre: LibreOffice
#    pone otra más alta, la cabecera crece y empuja el texto. Se cambia por
#    Liberation Sans (la de Arial) solo en la cabecera, y el nombre de letra
#    «Arial (W1);Arial», que LibreOffice no reconoce, por «Arial».
#
# Pasos (LibreOffice 24.2):
#   soffice --headless --convert-to docx bt_bt21.doc          (y bt_bt20.doc)
#   python3 -I scripts/documentos/impresos-la-rioja.py mtd bt_bt21.docx mtd-la-rioja.docx
#   python3 -I scripts/documentos/impresos-la-rioja.py certificado bt_bt20.docx certificado-la-rioja.docx
#   soffice --headless --convert-to pdf mtd-la-rioja.docx certificado-la-rioja.docx
#
# Los .doc son archivos descargados: se ejecuta con -I y desde otra carpeta, y
# solo se cambia texto del XML (no se ejecuta nada de dentro).
import re
import sys
import zipfile

KIND, SOURCE, TARGET = sys.argv[1], sys.argv[2], sys.argv[3]

if KIND == "mtd":
    # (archivo, texto que tiene que aparecer una sola vez, texto nuevo)
    CHANGES = [
        ("word/document.xml", '<w:trHeight w:val="14674" w:hRule="atLeast"/>', '<w:trHeight w:val="13900" w:hRule="atLeast"/>'),
        ("word/document.xml", '<w:trHeight w:val="13495" w:hRule="exact"/>', '<w:trHeight w:val="12700" w:hRule="exact"/>'),
        ("word/document.xml", '<w:sym w:font="WP MathA;Symbol" w:char="f023"/>', '<w:t>≤</w:t>'),
    ]
    FONT_FILES = re.compile(r"$^")
elif KIND == "certificado":
    CHANGES = []
    FONT_FILES = re.compile(r"word/(document|header\d+|footer\d+|styles)\.xml")
else:
    sys.exit("Primer argumento: mtd o certificado")

done = 0
with zipfile.ZipFile(SOURCE) as source, zipfile.ZipFile(TARGET, "w", zipfile.ZIP_DEFLATED) as target:
    for item in source.infolist():
        data = source.read(item.filename)
        if item.filename.endswith(".xml"):
            text = data.decode("utf-8")
            for name, old, new in CHANGES:
                if name != item.filename:
                    continue
                if text.count(old) != 1:
                    sys.exit(f"No encuentro una sola vez {old!r}: ¿ha cambiado el impreso?")
                text = text.replace(old, new)
                done += 1
            if FONT_FILES.fullmatch(item.filename):
                text, count = re.subn(r'"Riojana(?: Bold)?"', '"Liberation Sans"', text)
                text, count2 = re.subn(r'"Arial \(W1\);Arial"', '"Arial"', text)
                done += count + count2
            data = text.encode("utf-8")
        target.writestr(item, data)

if KIND == "mtd" and done != len(CHANGES):
    sys.exit("No se hicieron todos los cambios: ¿ha cambiado el impreso?")
if done == 0:
    sys.exit("No había nada que cambiar: ¿ha cambiado el impreso?")
print("ok", done, "cambios")
