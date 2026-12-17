# Prepara el impreso de Castilla-La Mancha del certificado de instalación
# eléctrica de baja tensión, que la Junta publica en Word (.docx), no en PDF:
#  1) este script arregla lo único que LibreOffice no maqueta como Word: Word
#     lo deja en 2 hojas (certificado e instrucciones) y LibreOffice pasa la
#     fila de la firma a una hoja más por unos pocos puntos. El pie de página
#     del impreso es un renglón vacío: se acerca al borde de la hoja (distancia
#     0) y la firma vuelve a caber en la primera hoja, sin mover nada visible;
#  2) (aparte) LibreOffice lo pasa a PDF:
#       soffice --headless --convert-to pdf certificado-clm.docx
#
# Uso:  python3 -I scripts/documentos/certificado-castilla-la-mancha.py SJE4_29581.DOCX certificado-clm.docx
#
# El .docx es un archivo descargado: se ejecuta con -I y desde otra carpeta, y
# solo se cambia texto del XML (no se ejecuta nada de dentro).
import re
import sys
import zipfile

SOURCE, TARGET = sys.argv[1], sys.argv[2]
MARGINS = '<w:pgMar w:top="1276" w:right="748" w:bottom="426" w:left="680" w:header="284" w:footer="303" w:gutter="0"/>'

with zipfile.ZipFile(SOURCE) as source:
    document = source.read("word/document.xml").decode("utf-8")
    footer = source.read("word/footer1.xml").decode("utf-8")
    if document.count(MARGINS) != 1:
        sys.exit("No encuentro los márgenes de la hoja: ¿ha cambiado el impreso?")
    # El pie tiene que seguir siendo un renglón sin texto
    if re.sub(r"<[^>]+>", "", footer[footer.index("<w:ftr") :]).strip():
        sys.exit("El pie de página tiene texto: ¿ha cambiado el impreso?")
    document = document.replace(MARGINS, MARGINS.replace('w:footer="303"', 'w:footer="0"'))

    with zipfile.ZipFile(TARGET, "w", zipfile.ZIP_DEFLATED) as target:
        for item in source.infolist():
            data = document.encode("utf-8") if item.filename == "word/document.xml" else source.read(item.filename)
            target.writestr(item, data)
print("ok")
