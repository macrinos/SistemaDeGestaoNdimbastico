from pathlib import Path
import json, zipfile, hashlib
from openpyxl import load_workbook\nimport zipfile, shutil
p=Path("docs/modelos-exame/2º_Ano_EJA_C_-_2025_a_2026_LIMPO.xlsm")
media_dir=Path('eja-media'); media_dir.mkdir(exist_ok=True)\nwith zipfile.ZipFile(p) as z:\n for name in z.namelist():\n  if name.startswith('xl/media/') and not name.endswith('/'):\n   (media_dir/Path(name).name).write_bytes(z.read(name))\nwb=load_workbook(p,keep_vba=True,data_only=False)
ws=wb["Termos de Frequência"]
out={"file":p.name,"sha256":hashlib.sha256(p.read_bytes()).hexdigest(),"sheet":ws.title,
"dimension":ws.calculate_dimension(),"max_row":ws.max_row,"max_column":ws.max_column,
"merged":[str(x) for x in ws.merged_cells.ranges],"print_area":str(ws.print_area),
"orientation":ws.page_setup.orientation,"paperSize":ws.page_setup.paperSize,
"fitToWidth":ws.page_setup.fitToWidth,"fitToHeight":ws.page_setup.fitToHeight,
"scale":ws.page_setup.scale,"margins":{"left":ws.page_margins.left,"right":ws.page_margins.right,"top":ws.page_margins.top,"bottom":ws.page_margins.bottom,"header":ws.page_margins.header,"footer":ws.page_margins.footer},
"rows":{str(i):ws.row_dimensions[i].height for i in range(1,ws.max_row+1) if ws.row_dimensions[i].height is not None},
"cols":{k:{"width":v.width,"hidden":v.hidden,"min":v.min,"max":v.max} for k,v in ws.column_dimensions.items() if v.width is not None or v.hidden},
"cells":[]}
for row in ws.iter_rows():
 for c in row:
  if c.value is not None or c.has_style:
   f=c.fill; font=c.font; al=c.alignment; bd=c.border
   out["cells"].append({"cell":c.coordinate,"value":str(c.value) if c.value is not None else None,"style":c.style_id,
    "font":{"name":font.name,"size":font.sz,"bold":font.bold,"italic":font.italic,"color":font.color.type+":"+str(font.color.rgb or font.color.indexed or font.color.theme) if font.color and font.color.type else None},
    "fill":{"type":f.fill_type,"fg":f.fgColor.type+":"+str(f.fgColor.rgb or f.fgColor.indexed or f.fgColor.theme) if f.fgColor.type else None},
    "align":{"horizontal":al.horizontal,"vertical":al.vertical,"wrap":al.wrap_text,"rotation":al.text_rotation},
    "border":{"left":bd.left.style,"right":bd.right.style,"top":bd.top.style,"bottom":bd.bottom.style},
    "number_format":c.number_format})
Path("term-sheet.json").write_text(json.dumps(out,ensure_ascii=False,indent=2),encoding="utf-8")
print("=== TERMOS SHEET DIMENSIONS ===",out["dimension"],"merged",len(out["merged"]))
print("=== PRINT SETTINGS ===",json.dumps({k:out[k] for k in ["print_area","orientation","paperSize","fitToWidth","fitToHeight","scale","margins"]},ensure_ascii=False))
print("=== MERGES ===",json.dumps(out["merged"],ensure_ascii=False))
print("=== ROWS ===",json.dumps(out["rows"],ensure_ascii=False))
print("=== COLS ===",json.dumps(out["cols"],ensure_ascii=False))
print("=== CELLS ===")
for c in out["cells"]:
 if c["value"] is not None: print(c["cell"],repr(c["value"]),"style",c["style"])
print("=== STYLE COUNTS ===",json.dumps({str(i):sum(1 for c in out["cells"] if c["style"]==i) for i in sorted(set(c["style"] for c in out["cells"]))}))
