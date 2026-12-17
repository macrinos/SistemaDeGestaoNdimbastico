from pathlib import Path
from openpyxl import load_workbook
import json, re, sys

ROOT = Path(".")
files = sorted(list(ROOT.glob("*.xlsm")) + list((ROOT / "modelos-historico-escolar").glob("*.xlsm")))
report = []
for path in files:
    item = {"file": str(path), "size": path.stat().st_size, "sheets": []}
    try:
        wb_formula = load_workbook(path, read_only=False, data_only=False, keep_vba=True)
        wb_values = load_workbook(path, read_only=True, data_only=True, keep_vba=True)
        item["defined_names"] = list(wb_formula.defined_names.keys())[:40]
        for ws in wb_formula.worksheets:
            wsv = wb_values[ws.title]
            formulas = []
            for row in ws.iter_rows():
                for cell in row:
                    if isinstance(cell.value, str) and cell.value.startswith("="):
                        formulas.append({"cell": cell.coordinate, "formula": cell.value[:180], "cached": wsv[cell.coordinate].value})
            nonempty = []
            for row in ws.iter_rows():
                cells = []
                for cell in row:
                    if cell.value is not None:
                        val = cell.value
                        if isinstance(val, str):
                            val = val[:100]
                        cells.append([cell.coordinate, val])
                if cells:
                    nonempty.append(cells)
            sample = nonempty[:24]
            if len(nonempty) > 24:
                sample += nonempty[24:30]
            item["sheets"].append({
                "name": ws.title,
                "state": ws.sheet_state,
                "max_row": ws.max_row,
                "max_column": ws.max_column,
                "freeze_panes": str(ws.freeze_panes) if ws.freeze_panes else None,
                "merged_ranges": [str(x) for x in list(ws.merged_cells.ranges)[:25]],
                "nonempty_row_count": len(nonempty),
                "sample_rows": sample,
                "formula_count": len(formulas),
                "formula_examples": formulas[:18],
            })
        wb_formula.close()
        wb_values.close()
    except Exception as exc:
        item["error"] = repr(exc)
    report.append(item)

out = Path("xlsm-structure-audit.json")
out.write_text(json.dumps(report, ensure_ascii=False, indent=2, default=str), encoding="utf-8")
print("XLSM_AUDIT_BEGIN")
for item in report:
    print(json.dumps(item, ensure_ascii=False, default=str))
print("XLSM_AUDIT_END")
print(f"Ficheiros analisados: {len(report)}; relatório: {out}")
