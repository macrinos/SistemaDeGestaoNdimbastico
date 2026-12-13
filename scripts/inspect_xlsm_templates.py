#!/usr/bin/env python3
"""Read-only structural inventory of the five XLSM gradebook templates."""
from __future__ import annotations

import hashlib
import json
import zipfile
from datetime import date, datetime, time
from pathlib import Path

from openpyxl import load_workbook
from oletools.olevba import VBA_Parser

ROOT = Path(__file__).resolve().parents[1]
EXPECTED = [
    "2º_Ano_EJA_C_-_2025_a_2026_LIMPO.xlsm",
    "9ª_Classe_A_-_Tarde_2025_a_2026_LIMPO.xlsm",
    "Pauta_do_1º_Ano_-_EJA (4).xlsm",
    "Pautas_da_7ª Classe - A.xlsm",
    "Pautas_da_8ª Classe - A - Cópia.xlsm",
]
OUT = ROOT / "reports"
OUT.mkdir(exist_ok=True)


def json_value(value):
    if isinstance(value, (datetime, date, time)):
        return value.isoformat()
    if isinstance(value, (str, int, float, bool)) or value is None:
        return value
    return str(value)


def inspect(path: Path) -> dict:
    item = {
        "file": path.name,
        "file_size_bytes": path.stat().st_size,
        "file_sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
    }
    with zipfile.ZipFile(path) as archive:
        names = archive.namelist()
        vba = next((n for n in names if n.lower() == "xl/vbaproject.bin"), None)
        item["package"] = {
            "zip_test": "ok" if archive.testzip() is None else "failed",
            "vba_project_present": vba is not None,
            "vba_project_size_bytes": archive.getinfo(vba).file_size if vba else 0,
            "vba_project_sha256": hashlib.sha256(archive.read(vba)).hexdigest() if vba else None,
            "external_link_parts": [n for n in names if n.startswith("xl/externalLinks/")],
            "connections_parts": [n for n in names if n.startswith("xl/connections")],
            "custom_xml_parts": [n for n in names if n.startswith("customXml/")],
            "drawings": [n for n in names if n.startswith("xl/drawings/")],
            "controls_and_activex": [n for n in names if n.startswith(("xl/activeX/", "xl/ctrlProps/"))],
        }

    item["vba_modules"] = []
    parser = None
    try:
        parser = VBA_Parser(str(path))
        if parser.detect_vba_macros():
            for container, stream_path, vba_filename, vba_code in parser.extract_macros():
                code = vba_code.decode("utf-8", errors="replace") if isinstance(vba_code, bytes) else str(vba_code)
                item["vba_modules"].append({
                    "container": container,
                    "stream_path": stream_path,
                    "filename": vba_filename,
                    "code": code,
                })
    except Exception as exc:
        item["vba_extraction_error"] = f"{type(exc).__name__}: {exc}"
    finally:
        if parser is not None:
            try:
                parser.close()
            except Exception:
                pass

    wb = load_workbook(path, read_only=False, data_only=False, keep_vba=True, keep_links=True)
    values_wb = load_workbook(path, read_only=False, data_only=True, keep_vba=True, keep_links=True)
    item["workbook"] = {
        "sheet_names": wb.sheetnames,
        "defined_names": [],
        "sheets": [],
    }
    try:
        for name, defined in wb.defined_names.items():
            item["workbook"]["defined_names"].append({
                "name": name,
                "attr_text": getattr(defined, "attr_text", None),
                "hidden": getattr(defined, "hidden", None),
            })
    except Exception as exc:
        item["workbook"]["defined_names_error"] = str(exc)

    for ws in wb.worksheets:
        sheet = {
            "name": ws.title,
            "state": ws.sheet_state,
            "max_row": ws.max_row,
            "max_column": ws.max_column,
            "dimension": ws.calculate_dimension(),
            "freeze_panes": str(ws.freeze_panes) if ws.freeze_panes else None,
            "auto_filter_ref": ws.auto_filter.ref,
            "print_area": str(ws.print_area) if ws.print_area else None,
            "print_title_rows": ws.print_title_rows,
            "print_title_cols": ws.print_title_cols,
            "merged_ranges": [str(r) for r in ws.merged_cells.ranges],
            "row_dimensions": {},
            "column_dimensions": {},
            "non_empty_cells": [],
            "formula_count": 0,
            "formula_cells": [],
            "hyperlinks": [],
        }
        for idx, dim in ws.row_dimensions.items():
            if dim.height is not None or dim.hidden or dim.outlineLevel:
                sheet["row_dimensions"][str(idx)] = {
                    "height": dim.height, "hidden": dim.hidden,
                    "outline_level": dim.outlineLevel,
                }
        for key, dim in ws.column_dimensions.items():
            if dim.width is not None or dim.hidden or dim.outlineLevel:
                sheet["column_dimensions"][key] = {
                    "width": dim.width, "hidden": dim.hidden,
                    "min": dim.min, "max": dim.max,
                    "outline_level": dim.outlineLevel,
                }
        for row in ws.iter_rows():
            for cell in row:
                if cell.value is None and not cell.has_style and not cell.hyperlink:
                    continue
                record = {
                    "cell": cell.coordinate,
                    "value": json_value(cell.value) if (cell.row <= 15 or cell.data_type == "f") else "[valor de dados omitido]",
                    "data_type": cell.data_type,
                    "style_id": cell.style_id,
                    "number_format": cell.number_format,
                }
                if cell.value is not None:
                    sheet["non_empty_cells"].append(record)
                if cell.data_type == "f":
                    sheet["formula_count"] += 1
                    cached = values_wb[ws.title][cell.coordinate].value
                    sheet["formula_cells"].append({
                        "cell": cell.coordinate,
                        "formula": str(cell.value),
                        "cached_value": json_value(cached),
                        "style_id": cell.style_id,
                    })
                if cell.hyperlink:
                    sheet["hyperlinks"].append({
                        "cell": cell.coordinate,
                        "target": cell.hyperlink.target,
                        "display": cell.hyperlink.display,
                    })
        item["workbook"]["sheets"].append(sheet)
    wb.close()
    values_wb.close()
    return item


results = []
for filename in EXPECTED:
    path = ROOT / filename
    if not path.exists():
        results.append({"file": filename, "error": "File not found in repository checkout"})
        continue
    try:
        results.append(inspect(path))
    except Exception as exc:
        results.append({"file": filename, "error": f"{type(exc).__name__}: {exc}"})

json_path = OUT / "xlsm-structural-report.json"
json_path.write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding="utf-8")

lines = [
    "# Relatório estrutural dos modelos XLSM",
    "",
    "Inspecção em modo de leitura. Os ficheiros XLSM não são gravados nem modificados.",
    "",
]
for result in results:
    lines += [f"## {result['file']}", ""]
    if "error" in result:
        lines += [f"**ERRO:** {result['error']}", ""]
        continue
    pkg = result["package"]
    wb = result["workbook"]
    lines += [
        f"- Tamanho: {result['file_size_bytes']:,} bytes",
        f"- SHA-256 do ficheiro: `{result['file_sha256']}`",
        f"- VBA: {'presente' if pkg['vba_project_present'] else 'ausente'} ({pkg['vba_project_size_bytes']:,} bytes)",
        f"- SHA-256 do VBA: `{pkg['vba_project_sha256'] or 'n/a'}`",
        f"- Folhas: {', '.join(wb['sheet_names'])}",
        f"- Ligações externas: {len(pkg['external_link_parts'])} partes",
        f"- Elementos gráficos: {len(pkg['drawings'])} partes",
        "",
    ]
    for module in result.get("vba_modules", []):
        lines += [
            f"### Macro VBA: {module['filename']} ({module['stream_path']})",
            "",
            "\u0060\u0060\u0060vb",
            module["code"],
            "\u0060\u0060\u0060",
            "",
        ]
    if result.get("vba_extraction_error"):
        lines += [f"**Erro na extracção VBA:** {result['vba_extraction_error']}", ""]
    for sheet in wb["sheets"]:
        lines += [
            f"### Folha: {sheet['name']}",
            f"- Estado: {sheet['state']}; dimensão: {sheet['dimension']} ({sheet['max_row']} linhas × {sheet['max_column']} colunas)",
            f"- Células preenchidas: {len(sheet['non_empty_cells'])}; fórmulas: {sheet['formula_count']}",
            f"- Painéis fixos: {sheet['freeze_panes'] or 'nenhum'}",
            f"- Área de impressão: {sheet['print_area'] or 'não definida'}",
            f"- Intervalos fundidos: {', '.join(sheet['merged_ranges']) or 'nenhum'}",
            "",
            "| Célula | Conteúdo / fórmula | Tipo | Estilo | Formato numérico |",
            "|---|---|---|---:|---|",
        ]
        for cell in sheet["non_empty_cells"]:
            value = str(cell["value"]).replace("|", "\\|").replace("\n", "<br>")
            if len(value) > 180:
                value = value[:177] + "..."
            lines.append(f"| {cell['cell']} | {value} | {cell['data_type']} | {cell['style_id']} | {cell['number_format']} |")
        lines += ["", "**Dimensões de linhas/colunas:**", "", "```json", json.dumps({
            "rows": sheet["row_dimensions"], "columns": sheet["column_dimensions"]
        }, ensure_ascii=False, indent=2), "```", ""]
        if sheet["formula_cells"]:
            lines += ["**Inventário de fórmulas:**", "", "```json",
                      json.dumps(sheet["formula_cells"], ensure_ascii=False, indent=2),
                      "```", ""]
    lines += ["---", ""]

md_path = OUT / "xlsm-structural-report.md"
md_path.write_text("\n".join(lines), encoding="utf-8")
print(f"Inspeccionados: {sum('error' not in r for r in results)}/{len(EXPECTED)}")
print(f"Relatórios: {md_path} e {json_path}")
if any("error" in r for r in results):
    raise SystemExit(1)
