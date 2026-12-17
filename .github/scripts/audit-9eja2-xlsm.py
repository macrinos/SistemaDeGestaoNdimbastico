from pathlib import Path
from zipfile import ZipFile
from openpyxl import load_workbook
import json, re, hashlib

ROOT = Path(".")
FILES = [
 "modelos-historico-escolar/2º Ano EJA A - Noite 2024 a 2025.xlsm",
 "modelos-historico-escolar/2º Ano EJA A - 2025 a 2026.xlsm",
 "modelos-historico-escolar/9ª Classe A - Tarde 2024 a 2025.xlsm",
 "modelos-historico-escolar/9ª Classe A - Tarde 2025 a 2026.xlsm",
]
def clean(v):
    if v is None: return None
    s=str(v).replace("\n"," ").strip()
    # Do not expose student names or personal data in the logs.
    if isinstance(v,str) and len(s)>2 and not re.search(r'(MAC|NPT|MT[123]|MFD|MF|PAUTA|TURMA|CLASSE|DISCIPLINA|ALUNO|NOME|SEXO|IDADE|PROCESSO|CERTIFICADO|TERMO|FREQUENCIA|EXAME|NOTA|MEDIA|SITUA|APTO|TRANSITA|DESIST)',s,re.I):
        return "[texto omitido]"
    return s[:180]
for rel in FILES:
    p=ROOT/rel
    print("\n"+"="*110+"\nFILE:",rel,"exists=",p.exists())
    if not p.exists(): continue
    print("SIZE",p.stat().st_size,"SHA256",hashlib.sha256(p.read_bytes()).hexdigest())
    wb=load_workbook(p, data_only=False, keep_vba=True, read_only=False)
    print("SHEETS",json.dumps(wb.sheetnames,ensure_ascii=False))
    print("DEFINED_NAMES",list(wb.defined_names.keys())[:80])
    for ws in wb.worksheets:
        print("\n-- SHEET",repr(ws.title),"DIM",ws.max_row,ws.max_column,"STATE",ws.sheet_state)
        print("MERGES", [str(x) for x in list(ws.merged_cells.ranges)[:100]])
        # Print non-empty header region, masking personal data rows.
        for row in range(1,min(ws.max_row,18)+1):
            vals=[]
            for col in range(1,min(ws.max_column,35)+1):
                v=ws.cell(row,col).value
                if v is not None:
                    vals.append(f"{ws.cell(row,col).coordinate}={clean(v)!r}")
            if vals: print("HEADER", " | ".join(vals)[:2500])
        # All formula cells with cached value, exact coordinates.
        formulas=[]
        for row in ws.iter_rows():
            for c in row:
                if isinstance(c.value,str) and c.value.startswith("="):
                    formulas.append((c.coordinate,c.value))
        print("FORMULA_COUNT",len(formulas))
        for item in formulas[:160]: print("FORMULA",item[0],item[1][:300])
        if len(formulas)>160: print("FORMULA_REMAINDER",len(formulas)-160)
    wb.close()
    # XLSX package sheet relationships and calculation properties
    with ZipFile(p) as z:
        names=z.namelist()
        print("VBA",any(n.endswith("vbaProject.bin") for n in names),"SHEET_XML",len([n for n in names if re.fullmatch(r'xl/worksheets/sheet\\d+\\.xml',n)]))
