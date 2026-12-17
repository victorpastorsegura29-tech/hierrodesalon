# Prepara el impreso de Navarra del certificado de instalación (Fc7.09.009.BT),
# que el Gobierno de Navarra publica como hoja de Excel con macros (.xlsm):
#  1) este script hace una copia .xlsx sin el proyecto de macros (no se
#     ejecuta nunca) y sin los dos botones de las macros, «Insertar punto de
#     carga» y «Eliminar punto de carga», que no son parte del impreso en
#     papel. Las casillas de marcar se quedan;
#  2) (aparte) LibreOffice lo pasa a PDF, 2 hojas como el área de impresión:
#       soffice --headless --convert-to pdf certificado-navarra.xlsx
#
# Uso:  python3 -I scripts/documentos/certificado-navarra.py Fc709009BTrev27.xlsm certificado-navarra.xlsx
#
# El .xlsm es un archivo descargado: se ejecuta con -I y desde otra carpeta, y
# solo se copian y se cambian partes del XML (no se ejecuta nada de dentro).
import re
import sys
import zipfile

SOURCE, TARGET = sys.argv[1], sys.argv[2]
BUTTONS = ("Insertar punto de carga", "Eliminar punto de carga")

with zipfile.ZipFile(SOURCE) as source, zipfile.ZipFile(TARGET, "w", zipfile.ZIP_DEFLATED) as target:
    removed = 0
    for item in source.infolist():
        name = item.filename
        if "vbaProject" in name or name.endswith("vbaData.xml"):
            continue
        data = source.read(name)
        if name == "[Content_Types].xml":
            data = data.replace(b"application/vnd.ms-excel.sheet.macroEnabled.main+xml", b"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml")
            data = re.sub(rb'<Default Extension="bin" ContentType="application/vnd.ms-office.vbaProject"/>', b"", data)
            data = re.sub(rb'<Override PartName="/xl/vbaProject.bin"[^>]*/>', b"", data)
        elif name == "xl/_rels/workbook.xml.rels":
            data = re.sub(rb"<Relationship [^>]*vbaProject[^>]*/>", b"", data)
        elif name == "xl/drawings/drawing1.xml":
            text = data.decode("utf-8")
            anchors = re.findall(r"<xdr:twoCellAnchor[^>]*>.*?</xdr:twoCellAnchor>", text, re.S)
            for anchor in anchors:
                if any(label in anchor for label in BUTTONS):
                    text = text.replace(anchor, "")
                    removed += 1
            data = text.encode("utf-8")
        target.writestr(item, data)
    if removed != len(BUTTONS):
        sys.exit(f"Esperaba {len(BUTTONS)} botones de macros y he quitado {removed}: ¿ha cambiado el impreso?")
print("ok", removed, "botones fuera")
