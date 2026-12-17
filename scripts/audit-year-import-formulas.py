#!/usr/bin/env python3
"""Read-only XLSM formula inventory. Never outputs student names, grades or personal data."""
from pathlib import Path
from openpyxl import load_workbook
import json, re

ROOT=Path("modelos-historico-escolar")
out=[]
files=sorted(ROOT.glob("*.xlsm"))
if len(files)<8:
    raise SystemExit(f"Expected the academic workbook set; found {len(files)}")
for path in files:
    wb=load_workbook(path, data_only=False, read_only=False, keep_vba=True)
    book={"file":path.name,"sheets":[]}
    for ws in wb.worksheets:
        by_col={}
        for row in ws.iter_rows():
            for cell in row:
                if isinstance(cell.value,str) and cell.value.startswith("="):
                    # Aggregate formulas by column and formula text; omit row numbers
                    # so that student-specific row locations and values are never exposed.
                    key=(cell.column_letter,cell.value)
                    by_col[key]=by_col.get(key,0)+1
        formulas=[{"column":col,"formula":formula,"occurrences":count}
                  for (col,formula),count in sorted(by_col.items())]
        # Only report whether known academic labels exist, not arbitrary cell text.
        labels={}
        for row in ws.iter_rows():
            for cell in row:
                if isinstance(cell.value,str):
                    value=cell.value.strip().upper()
                    if re.fullmatch(r"(MAC|NPT|MT1|MT2|MT3|MFD|MF|NE|REC|M\.F\.|M\.F\.D\.)",value):
                        labels.setdefault(value,[]).append(cell.column_letter)
        book["sheets"].append({"sheet":ws.title,"formula_count":sum(x["occurrences"] for x in formulas),
                               "formula_columns":formulas,"academic_labels":labels})
    out.append(book)
    wb.close()
print(json.dumps(out,ensure_ascii=False,indent=2))
