# Prepara el .docx de la memoria técnica de diseño de Cantabria (Mod. MTD-BT,
# Anexo II), y también el del certificado (Mod. CI-BT, Anexo IV), que tiene la
# misma cabecera, para convertirlos a PDF con LibreOffice.
#
# La cabecera de la primera hoja es un grupo (escudo, «GOBIERNO de CANTABRIA»
# y la consejería): LibreOffice coloca mal los cuadros de texto de los grupos
# de dibujo modernos y monta el texto encima del escudo. El archivo trae, para
# Word antiguo, el mismo grupo en VML, que LibreOffice sí coloca bien: aquí se
# deja solo esa versión. No cambia ningún texto ni ninguna medida del impreso.
#
# Uso:  python3 -I scripts/documentos/mtd-cantabria.py original.docx corregido.docx
#
# El .docx es un archivo descargado: se ejecuta con -I y desde una carpeta
# distinta de la suya.
import re
import sys
import zipfile

source, target = sys.argv[1], sys.argv[2]
GROUP = re.compile(r'<mc:AlternateContent><mc:Choice Requires="wpg">.*?</mc:Choice><mc:Fallback>(.*?)</mc:Fallback></mc:AlternateContent>', re.S)

changed = 0
with zipfile.ZipFile(source) as zin, zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as zout:
    for item in zin.infolist():
        data = zin.read(item.filename)
        if re.fullmatch(r"word/header\d+\.xml", item.filename):
            text, count = GROUP.subn(r"\1", data.decode("utf-8"))
            if count:
                changed += count
                data = text.encode("utf-8")
        zout.writestr(item, data)
if changed == 0:
    raise SystemExit("no hay grupos que cambiar: ¿ha cambiado el impreso?")
print("ok", changed, "grupos")
