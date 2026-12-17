# Prepara el impreso de Castilla-La Mancha (memoria técnica de diseño de baja
# tensión), que la Junta publica en Word (.docx) en su sede, no en PDF:
#  1) este script arregla lo único que LibreOffice no maqueta como Word: en la
#     hoja del esquema unifilar, la frase «Símbolos a utilizar en el esquema
#     unifilar...» queda montada sobre los símbolos. Se pone en un solo renglón,
#     algo más pequeña, debajo de ellos y dentro de su recuadro, y se deja el
#     mismo hueco debajo para que el recuadro del esquema no se mueva.
#  2) (aparte) LibreOffice lo pasa a PDF:
#       soffice --headless --convert-to pdf mtd-clm.docx
#
# Uso:  python3 -I scripts/documentos/mtd-castilla-la-mancha.py SJE4_31551.DOCX mtd-clm.docx
#
# El .docx es un archivo descargado: se ejecuta con -I y desde otra carpeta, y
# solo se cambia texto del XML (no se ejecuta nada de dentro).
import sys
import zipfile

SOURCE, TARGET = sys.argv[1], sys.argv[2]
PARAGRAPH = '<w:p w14:paraId="17ACC394" w14:textId="77777777" w:rsidR="001D7E35" w:rsidRPr="001334A9" w:rsidRDefault="001D7E35" w:rsidP="0023348F">'

with zipfile.ZipFile(SOURCE) as source:
    document = source.read("word/document.xml").decode("utf-8")
    if document.count(PARAGRAPH) != 1:
        sys.exit("No encuentro la frase de los símbolos: ¿ha cambiado el impreso?")
    start = document.index(PARAGRAPH)
    end = document.index("</w:p>", start)
    paragraph = document[start:end]
    paragraph = paragraph.replace(
        '<w:pStyle w:val="Sangradetextonormal"/>',
        '<w:pStyle w:val="Sangradetextonormal"/><w:spacing w:before="160" w:after="140" w:line="240" w:lineRule="auto"/>',
        1,
    )
    paragraph = paragraph.replace('<w:snapToGrid/><w:color w:val="000080"/></w:rPr>', '<w:snapToGrid/><w:color w:val="000080"/><w:sz w:val="13"/></w:rPr>')
    paragraph = paragraph.replace("<w:i/><w:snapToGrid/></w:rPr>", '<w:i/><w:snapToGrid/><w:sz w:val="13"/></w:rPr>')
    if "Símbolos" not in paragraph or paragraph.count('<w:sz w:val="13"/>') < 4:
        sys.exit("La frase de los símbolos no tiene la forma esperada: ¿ha cambiado el impreso?")
    document = document[:start] + paragraph + document[end:]

    with zipfile.ZipFile(TARGET, "w", zipfile.ZIP_DEFLATED) as target:
        for item in source.infolist():
            data = document.encode("utf-8") if item.filename == "word/document.xml" else source.read(item.filename)
            target.writestr(item, data)
