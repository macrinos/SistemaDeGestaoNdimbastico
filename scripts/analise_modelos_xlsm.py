#!/usr/bin/env python3
"""Inspecciona modelos XLSM sem modificar os originais."""
from pathlib import Path
import json, subprocess, sys, tempfile, zipfile, re
from openpyxl import load_workbook
from markitdown import MarkItDown

ROOT=Path("docs/modelos-exame")
OUT=Path("analise-gerada")
OUT.mkdir(parents=True, exist_ok=True)
FILES=[
 "2º_Ano_EJA_C_-_2025_a_2026_LIMPO.xlsm",
 "9ª_Classe_A_-_Tarde_2025_a_2026_LIMPO.xlsm",
]
md=MarkItDown()
overview=["# Relatório técnico — modelos de pautas de exame","",
 "Análise automatizada, em modo de leitura. Os ficheiros XLSM de origem não são modificados.",
 "A conversão MarkItDown é usada para produzir uma representação textual auxiliar; a extracção de fórmulas e VBA é feita separadamente, pois MarkItDown não substitui um analisador de VBA.",""]
for filename in FILES:
    path=ROOT/filename
    if not path.is_file():
        raise SystemExit(f"Ficheiro em falta: {path}")
    stem=path.stem
    wb=load_workbook(path, data_only=False, keep_vba=True)
    data={"file":filename,"sheets":[],"defined_names":[]}
    lines=[f"# {filename}","",f"- Tamanho: {path.stat().st_size} bytes",
           f"- Folhas: {len(wb.sheetnames)}",""]
    for name in wb.sheetnames:
        ws=wb[name]
        formulas=[]
        for row in ws.iter_rows():
            for c in row:
                if isinstance(c.value,str) and c.value.startswith("="):
                    formulas.append({"cell":c.coordinate,"formula":c.value})
        validations=[]
        for dv in ws.data_validations.dataValidation:
            validations.append({"sqref":str(dv.sqref),"type":dv.type,"formula1":dv.formula1,"formula2":dv.formula2,"allow_blank":dv.allow_blank})
        conditional=[]
        for rng in ws.conditional_formatting:
            conditional.append(str(rng))
        sheet={"name":name,"state":ws.sheet_state,"max_row":ws.max_row,"max_column":ws.max_column,
          "dimension":ws.calculate_dimension(),"freeze_panes":str(ws.freeze_panes) if ws.freeze_panes else None,
          "merged_cells":[str(x) for x in ws.merged_cells.ranges],
          "formula_count":len(formulas),"formulas":formulas,
          "data_validations":validations,"conditional_formatting_ranges":conditional,
          "print_area":str(ws.print_area) if ws.print_area else None,
          "print_title_rows":ws.print_title_rows,"print_title_cols":ws.print_title_cols}
        data["sheets"].append(sheet)
        lines += [f"## Folha: {name}","",
          f"- Estado: {ws.sheet_state}; dimensão: {ws.calculate_dimension()} ({ws.max_row} linhas × {ws.max_column} colunas)",
          f"- Congelamento: {sheet['freeze_panes'] or 'nenhum'}",
          f"- Células mescladas ({len(sheet['merged_cells'])}): "+(", ".join(sheet["merged_cells"]) or "nenhuma"),
          f"- Fórmulas: {len(formulas)}",
          f"- Validações de dados: {len(validations)}",
          f"- Intervalos com formatação condicional: {len(conditional)}",
          f"- Área de impressão: {sheet['print_area'] or 'não definida'}",""]
        if formulas:
            lines += ["### Inventário de fórmulas",""]
            lines += [f"- `{f['cell']}`: `{f['formula']}`" for f in formulas]
            lines.append("")
    try:
        names=[]
        for n in wb.defined_names.values():
            names.append({"name":n.name,"attr_text":n.attr_text,"localSheetId":n.localSheetId})
        data["defined_names"]=names
    except Exception as e:
        data["defined_names_error"]=str(e)
    lines += ["## Nomes definidos",""] + ([f"- `{n['name']}`: `{n['attr_text']}`" for n in data["defined_names"]] or ["- Nenhum nome definido visível."]) + [""]
    (OUT/f"{stem}-estrutura.json").write_text(json.dumps(data,ensure_ascii=False,indent=2),encoding="utf-8")
    (OUT/f"{stem}-estrutura.md").write_text("\n".join(lines),encoding="utf-8")
    # VBA: oletools reads the embedded VBA project without opening Excel.
    try:
        p=subprocess.run(["olevba","--decode",str(path)],capture_output=True,text=True,check=False)
        vba=p.stdout or p.stderr
        (OUT/f"{stem}-vba.txt").write_text(vba,encoding="utf-8",errors="replace")
        data["vba_extraction_returncode"]=p.returncode
        data["vba_output_file"]=f"{stem}-vba.txt"
        if p.returncode not in (0,1):
            overview.append(f"> Aviso: olevba devolveu código {p.returncode} para {filename}. Consultar o ficheiro VBA extraído.")
    except Exception as e:
        (OUT/f"{stem}-vba-ERRO.txt").write_text(str(e),encoding="utf-8")
        overview.append(f"> Não foi possível executar a extracção VBA de {filename}: {e}")
    # MarkItDown conversion: direct first; if XLSM is unsupported, convert a
    # temporary formula-preserving copy to XLSX and convert that representation.
    converted=False
    try:
        result=md.convert(str(path))
        text=result.text_content
        converted=True
    except Exception as direct_error:
        with tempfile.TemporaryDirectory() as td:
            tmp=Path(td)/f"{stem}.xlsx"
            wb2=load_workbook(path,data_only=False,keep_vba=False)
            wb2.save(tmp)
            result=md.convert(str(tmp))
            text=result.text_content
            (OUT/f"{stem}-markitdown-aviso.txt").write_text(
              "MarkItDown não processou directamente o XLSM; foi convertida uma cópia temporária XLSX, sem modificar o original. Erro inicial: "+repr(direct_error),
              encoding="utf-8")
    (OUT/f"{stem}-markitdown.md").write_text(text,encoding="utf-8")
    overview += [f"## {filename}","",
      f"- Folhas analisadas: {len(data['sheets'])}",
      f"- Fórmulas inventariadas: {sum(s['formula_count'] for s in data['sheets'])}",
      f"- Relatório estrutural: `{stem}-estrutura.md`",
      f"- Dados estruturais completos: `{stem}-estrutura.json`",
      f"- Código VBA: `{stem}-vba.txt`",
      f"- Representação MarkItDown: `{stem}-markitdown.md`",""]
    wb.close()
(OUT/"RELATORIO-INDEX.md").write_text("\n".join(overview),encoding="utf-8")
print("Análise concluída. Artefactos em analise-gerada/.")
