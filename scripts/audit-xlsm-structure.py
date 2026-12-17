from pathlib import Path
from openpyxl import load_workbook
import json

ROOT = Path(".")
files = sorted(list(ROOT.glob("*.xlsm")) + list((ROOT / "modelos-historico-escolar").glob("*.xlsm")))
report = []
def safe_value(value, row):
    if row >= 16 and isinstance(value, str) and not value.startswith("="):
        return "<texto de aluno ocultado>"
    return value[:100] if isinstance(value, str) else value

for path in files:
    item = {"file": str(path), "size": path.stat().st_size, "sheets": []}
    try:
        wf = load_workbook(path, read_only=True, data_only=False, keep_vba=True)
        wv = load_workbook(path, read_only=True, data_only=True, keep_vba=True)
        item["defined_names"] = list(wf.defined_names.keys())[:40]
        for ws in wf.worksheets:
            vs = wv[ws.title]
            samples, formulas = [], []
            max_row, max_col = ws.max_row or 0, ws.max_column or 0
            scan_rows, scan_cols = min(max_row, 350), min(max_col, 45)
            for row_idx, row in enumerate(ws.iter_rows(min_row=1, max_row=scan_rows, min_col=1, max_col=scan_cols), 1):
                cells = []
                for cell in row:
                    if cell.value is not None:
                        cells.append([cell.coordinate, safe_value(cell.value, row_idx)])
                    if isinstance(cell.value, str) and cell.value.startswith("=") and len(formulas) < 35:
                        cached = vs[cell.coordinate].value
                        formulas.append({"cell": cell.coordinate, "formula": cell.value[:180], "cached": safe_value(cached, row_idx)})
                if cells and len(samples) < 45:
                    samples.append(cells)
            item["sheets"].append({
                "name": ws.title, "state": ws.sheet_state,
                "max_row": max_row, "max_column": max_col,
                "scan_limit": [scan_rows, scan_cols],
                "sample_rows": samples,
                "formula_examples_first_350_rows": formulas,
                "formula_scan_truncated": max_row > scan_rows or max_col > scan_cols,
            })
        wf.close(); wv.close()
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
