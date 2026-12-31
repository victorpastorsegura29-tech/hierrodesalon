# Prepara los impresos de Melilla (certificado de instalación, ID 0319-08, y
# memoria técnica de diseño, ID 0321-08), que la Ciudad Autónoma publica en
# Word antiguo (.doc) con casillas de formulario:
#
#  - Las listas desplegables sin elegir salen como «--», «----» o «COBRE», y las
#    sumas, como «0,00». Se vacían para escribir encima el dato de verdad: el
#    texto impreso no cambia, solo el valor por defecto de cada casilla.
#  - La nota «Ejemplar para el Servicio de Industria y Energía…» del margen
#    está dos veces, una casi encima de la otra, y tapa el borde del cuadro. Se
#    deja una y se lleva al margen.
#  - El «ID» de la cabecera del certificado pisa el título: se sube unos puntos.
#  - Memoria: la cabecera de la hoja 2 trae un «¡Error! No se encuentra el
#    origen de la referencia» de Word (una referencia rota del original) y se
#    quita; y al pie de esa hoja se le quitan espacios para que «Página 2 de 7»
#    quepa en un renglón, como en las demás.
#
# Pasos (LibreOffice 24.2):
#   soffice --headless --convert-to docx 28_15212_1.doc 26_15210_1.doc
#   python3 -I scripts/documentos/impresos-melilla.py 28_15212_1.docx certificado.docx
#   python3 -I scripts/documentos/impresos-melilla.py 26_15210_1.docx memoria.docx
#   soffice --headless --convert-to pdf certificado.docx memoria.docx
#   preparar-impreso.py y pdftoppm, como los demás (ver origen.ts)
#
# Los .doc son archivos descargados: se ejecuta con -I y desde otra carpeta, y
# solo se cambia texto del XML (no se ejecuta nada de dentro).
import re
import sys
import zipfile

SOURCE, TARGET = sys.argv[1], sys.argv[2]
MARGIN_NOTE = "Ejemplar para el Servicio de Industria"


def empty_defaults(text):
    """Vacía el valor de cada lista desplegable y de cada suma; el resto queda igual."""
    out, last, stack, count = [], 0, [], 0
    for match in re.finditer(r"<w:fldChar w:fldCharType=\"(begin|separate|end)\"|<w:instrText[^>]*>([^<]*)</w:instrText>|<w:t(?: [^>]*)?>([^<]*)</w:t>", text):
        kind, instruction, value = match.groups()
        if kind == "begin":
            stack.append({"code": "", "result": False})
        elif kind == "separate" and stack:
            stack[-1]["result"] = True
        elif kind == "end" and stack:
            stack.pop()
        elif instruction is not None and stack:
            stack[-1]["code"] += instruction
        elif value is not None and any(f["result"] and re.match(r"\s*=", f["code"]) for f in stack):
            out.append(text[last : match.start(3)])
            out.append(re.sub(r"\S", "", value))
            last = match.end(3)
            count += 1
    out.append(text[last:])
    # Las listas no llevan su valor escrito: sale el primero de sus valores
    text, lists = re.subn(r'(<w:ddList>(?:(?!<w:listEntry).)*<w:listEntry w:val=")[^"]*', "\\g<1>\u2002", "".join(out), flags=re.S)
    return text, count + lists


def one_margin_note(text):
    """Deja una sola nota del margen (las dos son iguales) y la lleva al borde de la hoja."""
    blocks = [m for m in re.finditer(r"<mc:AlternateContent>.*?</mc:AlternateContent>", text, re.S) if MARGIN_NOTE in m.group(0)]
    if not blocks:
        return text, 0
    if len(blocks) != 2:
        sys.exit(f"Esperaba 2 notas al margen y hay {len(blocks)}: ¿ha cambiado el impreso?")
    first, second = blocks
    # LibreOffice no gira el texto de un cuadro girado de .docx: se pone un cuadro
    # de pie, del mismo tamaño, con el texto de abajo arriba, a 5 puntos del filo
    note = first.group(0)
    for old, new in [
        (r'(<wp:positionH relativeFrom="page"><wp:posOffset>)-?\d+', rf"\g<1>{5 * 12700}"),
        (r'<wp:positionV relativeFrom="paragraph"><wp:posOffset>-?\d+', f'<wp:positionV relativeFrom="page"><wp:posOffset>{60 * 12700}'),
        (r'<wp:extent cx="(\d+)" cy="(\d+)"/>', r'<wp:extent cx="\2" cy="\1"/>'),
        (r'<a:xfrm rot="16200000">(<a:off [^>]*/>)<a:ext cx="(\d+)" cy="(\d+)"/>', r'<a:xfrm>\1<a:ext cx="\3" cy="\2"/>'),
        (r'<wps:bodyPr ', r'<wps:bodyPr vert="vert270" '),
        # En la última hoja, LibreOffice pinta el fondo blanco encima del texto
        (r'(<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>)<a:solidFill><a:srgbClr val="ffffff"/></a:solidFill>', r'\1<a:noFill/>'),
    ]:
        note, count = re.subn(old, new, note)
        if count != 1:
            sys.exit(f"No encuentro una sola vez {old!r} en la nota del margen")
    return text[: first.start()] + note + text[first.end() : second.start()] + text[second.end() :], 1


changes = {}
with zipfile.ZipFile(SOURCE) as source:
    whole = "".join(source.read(name).decode("utf-8") for name in source.namelist() if name.startswith("word/header") and name.endswith(".xml"))
with zipfile.ZipFile(SOURCE) as source, zipfile.ZipFile(TARGET, "w", zipfile.ZIP_DEFLATED) as target:
    for item in source.infolist():
        data = source.read(item.filename)
        if re.fullmatch(r"word/(document|header\d|footer\d)\.xml", item.filename):
            text = data.decode("utf-8")
            text, emptied = empty_defaults(text)
            text = re.sub(r"(<w:instrText[^>]*>)\s*=[^<]*", r"\1 FORMTEXT ", text)
            # El título «E Previsión de cargas» es la primera fila de la tabla de la hoja 2
            text, titles = re.subn(r"(<w:tr>(?:(?!</w:tr>).)*?<w:pPr><w:pStyle w:val=\"TableParagraph\"/>)((?:(?!</w:tr>).)*?<w:t>E</w:t>(?:(?!</w:tr>).)*?<w:t>PREVISIÓN DE CARGAS</w:t>)", r"\1<w:pageBreakBefore/>\2", text, flags=re.S)
            text, zeros = re.subn(r"(<w:t(?: [^>]*)?>)\s*0,00(</w:t>)", r"\1\2", text)
            text, notes = one_margin_note(text)
            errors = 0
            if item.filename.startswith("word/header"):
                text, raised = re.subn(r"(<wp:posOffset>)421005(</wp:posOffset>)", r"\g<1>300000\g<2>", text)
                text, errors = re.subn(r"¡Error! No se encuentra el origen de la referencia\.", "", text)
            if item.filename == "word/footer1.xml" and "ID: 0321" in whole:
                # Solo la hoja 2 de la memoria usa este pie
                text = re.sub(r" {20,}(?=Página)", " " * 28, text)
            changes[item.filename] = (emptied, notes, errors, titles, zeros)
            data = text.encode("utf-8")
        target.writestr(item, data)
print(changes)
