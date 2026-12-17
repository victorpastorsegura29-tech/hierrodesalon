# Prepara el fondo de la memoria técnica de diseño de Asturias, que el
# Principado publica en dos archivos: la «parte Word» (.doc, BT-03A: titular,
# instalación, autor y datos más significativos) y la «parte Excel» (.xls,
# BT-03BC: previsión de cargas, cálculo de líneas, esquema unifilar y croquis).
#
#   1) soffice --headless --convert-to docx memoria-word.doc
#      soffice --headless --convert-to xlsx memoria-excel.xls
#   2) python3 -I mtd-asturias.py fecha memoria-word.docx word.docx
#        La línea de la fecha termina en «DE 200» (el modelo es de 2003): se
#        deja en «DE 20....» para poder escribir el año.
#      python3 -I mtd-asturias.py vaciar memoria-excel.xlsx excel.xlsx
#        La hoja de cálculo trae fórmulas que, vacías, salen como «0»,
#        «#DIV/0!» o «V=MAL»: se quitan y quedan las casillas en blanco, con su
#        formato y su color.
#   3) soffice --headless --convert-to pdf word.docx   y   ... excel.xlsx
#   4) python3 -I mtd-asturias.py unir word.pdf excel.pdf memoria.pdf
#        (2 hojas de la parte Word y 5 de la parte Excel, la 5 apaisada)
#
# Los archivos son descargados: se ejecuta con -I y desde otra carpeta, y solo
# se cambia texto del XML o valores de celdas (no se ejecuta nada de dentro).
import sys
import zipfile

command = sys.argv[1]

if command == "fecha":
    source, target = sys.argv[2], sys.argv[3]
    with zipfile.ZipFile(source) as archive:
        document = archive.read("word/document.xml").decode("utf-8")
        if document.count(" DE 200<") != 1:
            sys.exit("No encuentro «DE 200» en la línea de la fecha: ¿ha cambiado el impreso?")
        document = document.replace(" DE 200<", " DE 20....<")
        with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as out:
            for item in archive.infolist():
                out.writestr(item, document.encode("utf-8") if item.filename == "word/document.xml" else archive.read(item.filename))

elif command == "vaciar":
    import openpyxl

    workbook = openpyxl.load_workbook(sys.argv[2])
    cleared = 0
    for sheet in workbook.worksheets:
        for row in sheet.iter_rows():
            for cell in row:
                if cell.data_type == "f" or (isinstance(cell.value, str) and cell.value.startswith("=")):
                    cell.value = None
                    cleared += 1
    if cleared == 0:
        sys.exit("La hoja no trae fórmulas: ¿ha cambiado el impreso?")
    workbook.save(sys.argv[3])
    print("fórmulas quitadas:", cleared)

elif command == "unir":
    from pypdf import PdfReader, PdfWriter

    writer = PdfWriter()
    for path in sys.argv[2:4]:
        for page in PdfReader(path).pages:
            writer.add_page(page)
    if len(writer.pages) != 7:
        sys.exit(f"Salen {len(writer.pages)} hojas y deberían ser 7: ¿ha cambiado el impreso?")
    writer.add_metadata({"/Title": "Memoria técnica de diseño BT-03A y BT-03BC (fondo para InstalaCalc)"})
    with open(sys.argv[4], "wb") as handle:
        writer.write(handle)

else:
    sys.exit("Uso: mtd-asturias.py fecha|vaciar|unir ...")
