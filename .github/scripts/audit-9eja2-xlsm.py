from pathlib import Path
from openpyxl import load_workbook
import json, hashlib
FILES=[
"modelos-historico-escolar/2º Ano EJA A - Noite 2024 a 2025.xlsm",
"modelos-historico-escolar/2º Ano EJA A - 2025 a 2026.xlsm",
"modelos-historico-escolar/9ª Classe A - Tarde 2024 a 2025.xlsm",
"modelos-historico-escolar/9ª Classe A - Tarde 2025 a 2026.xlsm"]
for rel in FILES:
 p=Path(rel); print("\n###FILE",rel,"SIZE",p.stat().st_size,"SHA",hashlib.sha256(p.read_bytes()).hexdigest())
 wf=load_workbook(p,data_only=False,keep_vba=True)
 wd=load_workbook(p,data_only=True,keep_vba=True)
 print("SHEETS",json.dumps(wf.sheetnames,ensure_ascii=False))
 for ws in wf.worksheets:
  if ws.title in ("Usuarios","Menu Principal","Listas"): continue
  ds=wd[ws.title]
  print("\nSHEET",repr(ws.title),"DIM",ws.max_row,ws.max_column)
  if ws.title in ("Lista dos alunos","Dados dos Alunos"):
   for r in range(12,17):
    cells=[]
    for c in range(1,min(ws.max_column,20)+1):
     v=ws.cell(r,c).value
     if isinstance(v,str) and not v.startswith("="): cells.append(f"{ws.cell(r,c).coordinate}:{v[:80]}")
     elif v is not None and not isinstance(v,str): cells.append(f"{ws.cell(r,c).coordinate}:{v}")
    if cells: print("ROW",r," | ".join(cells))
  elif ws.title in ("Pauta Trimestral","Pauta Final","Termos de Frequência","Certificado"):
   for r in range(12,17):
    cells=[]
    for c in range(1,min(ws.max_column,80)+1):
     v=ws.cell(r,c).value
     if v is not None:
      if isinstance(v,str) and v.startswith("="): cells.append(f"{ws.cell(r,c).coordinate}:FORMULA")
      elif isinstance(v,str): cells.append(f"{ws.cell(r,c).coordinate}:{v[:70]}")
      elif isinstance(v,(int,float)): cells.append(f"{ws.cell(r,c).coordinate}:{v}")
    if cells: print("ROW",r," | ".join(cells)[:3500])
   if ws.title in ("Pauta Trimestral","Pauta Final"):
    for r in (16,17,18):
     fs=[f"{c.coordinate}={c.value}" for row in ws.iter_rows(min_row=r,max_row=r) for c in row if isinstance(c.value,str) and c.value.startswith("=")]
     if fs: print("FORMULAS_ROW",r," | ".join(fs)[:5000])
  else:
   # Subject sheet: expose only labels in rows 12-14, formulas and cached numeric results in first student row.
   for r in (12,13,14):
    cells=[]
    for c in range(1,min(ws.max_column,45)+1):
     v=ws.cell(r,c).value
     if isinstance(v,str) and not v.startswith("="): cells.append(f"{ws.cell(r,c).coordinate}:{v[:70]}")
    if cells: print("LABELS_ROW",r," | ".join(cells)[:3000])
   r=15
   fs=[]
   for c in ws[r]:
    if isinstance(c.value,str) and c.value.startswith("="):
     fs.append(f"{c.coordinate}={c.value} [cached={ds[c.coordinate].value}]")
   print("FORMULAS_ROW15"," | ".join(fs)[:3500])
 wf.close(); wd.close()
