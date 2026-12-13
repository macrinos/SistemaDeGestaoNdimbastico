#!/usr/bin/env python3
"""Read-only deep inspection of the two exam XLSM templates."""
from __future__ import annotations
import hashlib, json, subprocess, zipfile
from pathlib import Path
from datetime import date, datetime, time
from markitdown import MarkItDown
from openpyxl import load_workbook

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/"reports"/"exam-models"
OUT.mkdir(parents=True, exist_ok=True)
FILES=[
 "2º_Ano_EJA_C_-_2025_a_2026_LIMPO.xlsm",
 "9ª_Classe_A_-_Tarde_2025_a_2026_LIMPO.xlsm",
]
def val(v):
    if isinstance(v,(datetime,date,time)): return v.isoformat()
    return v if isinstance(v,(str,int,float,bool)) or v is None else str(v)
def inspect(path):
    result={"file":path.name,"size":path.stat().st_size,
            "sha256":hashlib.sha256(path.read_bytes()).hexdigest()}
    with zipfile.ZipFile(path) as z:
        names=z.namelist()
        result["package"]={"zip_test":"ok" if z.testzip() is None else "failed",
          "vba_parts":[{"path":n,"size":z.getinfo(n).file_size,
            "sha256":hashlib.sha256(z.read(n)).hexdigest()}
            for n in names if "vbaproject" in n.lower()],
          "external_links":[n for n in names if n.startswith("xl/externalLinks/")],
          "connections":[n for n in names if n.startswith("xl/connections")],
          "drawings":[n for n in names if n.startswith("xl/drawings/")],
          "activex":[n for n in names if n.startswith(("xl/activeX/","xl/ctrlProps/"))]}
    wb=load_workbook(path,data_only=False,keep_vba=True,keep_links=True)
    sheets=[]
    for ws in wb.worksheets:
        cells=[]; formulas=[]
        for row in ws.iter_rows():
            for c in row:
                if c.value is None and not c.has_style: continue
                rec={"cell":c.coordinate,"value":val(c.value),"type":c.data_type,
                     "style":c.style_id,"number_format":c.number_format}
                if c.value is not None: cells.append(rec)
                if c.data_type=="f": formulas.append({"cell":c.coordinate,"formula":str(c.value)})
        sheets.append({"name":ws.title,"state":ws.sheet_state,
          "dimension":ws.calculate_dimension(),"max_row":ws.max_row,"max_column":ws.max_column,
          "merged_ranges":[str(x) for x in ws.merged_cells.ranges],
          "freeze_panes":str(ws.freeze_panes) if ws.freeze_panes else None,
          "print_area":str(ws.print_area) if ws.print_area else None,
          "print_title_rows":ws.print_title_rows,"print_title_cols":ws.print_title_cols,
          "cells":cells,"formulas":formulas,
          "row_dimensions":{str(k):{"height":d.height,"hidden":d.hidden}
            for k,d in ws.row_dimensions.items() if d.height is not None or d.hidden},
          "column_dimensions":{k:{"width":d.width,"hidden":d.hidden,"min":d.min,"max":d.max}
            for k,d in ws.column_dimensions.items() if d.width is not None or d.hidden}})
    result["sheets"]=sheets
    result["defined_names"]=[{"name":k,"ref":getattr(v,"attr_text",None)}
      for k,v in wb.defined_names.items()]
    wb.close()
    # Extract all VBA streams/procedures as text; do not execute macros.
    proc=subprocess.run(["olevba","-c",str(path)],capture_output=True,text=True)
    (OUT/(path.stem+"-vba.txt")).write_text(proc.stdout+"\n"+proc.stderr,encoding="utf-8")
    result["vba_extraction"]={"exit_code":proc.returncode,
      "output_file":path.stem+"-vba.txt","output_chars":len(proc.stdout),
      "stderr":proc.stderr[-2000:]}
    # Required MarkItDown conversion; retain output as a separate report.
    converted=MarkItDown().convert(str(path))
    md=OUT/(path.stem+"-markitdown.md")
    md.write_text(converted.text_content or "",encoding="utf-8")
    result["markitdown"]={"output_file":md.name,"characters":len(converted.text_content or "")}
    return result

all_results=[]
for name in FILES:
    p=ROOT/name
    if not p.exists(): all_results.append({"file":name,"error":"Ficheiro não encontrado"}); continue
    try: all_results.append(inspect(p))
    except Exception as e: all_results.append({"file":name,"error":type(e).__name__+": "+str(e)})
(OUT/"relatorio-tecnico.json").write_text(json.dumps(all_results,ensure_ascii=False,indent=2),encoding="utf-8")
lines=["# Relatório técnico — modelos de exame XLSM","","Análise em modo de leitura. Nenhum XLSM é gravado ou alterado.",""]
for r in all_results:
    lines += ["## "+r["file"],""]
    if "error" in r: lines += ["**ERRO:** "+r["error"],""]; continue
    lines += [f"- Tamanho: {r['size']} bytes",f"- SHA-256: `{r['sha256']}`",
      f"- VBA: {len(r['package']['vba_parts'])} componente(s)",
      f"- Conversão MarkItDown: {r['markitdown']['characters']} caracteres",
      f"- Extracção VBA: {r['vba_extraction']['output_chars']} caracteres",
      f"- Folhas: {len(r['sheets'])}",""]
    for s in r["sheets"]:
        lines += [f"### {s['name']}","",
          f"- Dimensão: {s['dimension']} ({s['max_row']} × {s['max_column']})",
          f"- Células com conteúdo: {len(s['cells'])}; fórmulas: {len(s['formulas'])}",
          f"- Mesclagens: {', '.join(s['merged_ranges']) or 'nenhuma'}","",
          "**Fórmulas:**","",
          "```json",json.dumps(s["formulas"],ensure_ascii=False,indent=2),"```",""]
(OUT/"relatorio-tecnico.md").write_text("\n".join(lines),encoding="utf-8")
if any("error" in r for r in all_results): raise SystemExit(1)
print("Modelos analisados:",len(all_results))
