(function () {
  'use strict';

  const TEMPLATE_URL = 'modelos/Modelo a Imprimir de Pauta Trimestral.xlsx';
  const TEMPLATE_NAME = 'Modelo a Imprimir de Pauta Trimestral.xlsx';
  const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  let templatePromise = null;
  let busy = false;

  const $ = id => document.getElementById(id);
  const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, ch => ({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  }[ch]));
  const colNumber = letters => {
    let n = 0;
    for (const ch of letters) n = n * 26 + ch.charCodeAt(0) - 64;
    return n;
  };
  const colLetters = n => {
    let out = '';
    while (n) { const r = (n - 1) % 26; out = String.fromCharCode(65 + r) + out; n = Math.floor((n - 1) / 26); }
    return out;
  };
  const cellParts = ref => {
    const m = /^([A-Z]+)(\d+)$/.exec(ref || '');
    return m ? { col: colNumber(m[1]), row: Number(m[2]) } : null;
  };
  const color = node => {
    if (!node) return '';
    const rgb = node.getAttribute('rgb');
    if (rgb) return '#' + rgb.slice(-6);
    const indexed = node.getAttribute('indexed');
    if (indexed === '64') return '#000000';
    if (indexed === '65') return '#ffffff';
    return '';
  };
  const borderStyle = value => ({
    hair:'0.3px solid', thin:'0.6px solid', medium:'1.2px solid',
    thick:'1.8px solid', double:'2px double', dashed:'0.7px dashed',
    dotted:'0.7px dotted', dashDot:'0.7px dashed', dashDotDot:'0.7px dashed',
    mediumDashed:'1.2px dashed', slantDashDot:'0.7px dashed'
  }[value] || '');
  function styleCss(stylesDoc) {
    const fonts = Array.from(stylesDoc.getElementsByTagName('fonts')[0]?.children || []);
    const fills = Array.from(stylesDoc.getElementsByTagName('fills')[0]?.children || []);
    const borders = Array.from(stylesDoc.getElementsByTagName('borders')[0]?.children || []);
    const xfs = Array.from(stylesDoc.getElementsByTagName('cellXfs')[0]?.children || []);
    const fontCss = font => {
      if (!font) return '';
      const get = name => font.getElementsByTagName(name)[0];
      const name = get('name')?.getAttribute('val');
      const size = get('sz')?.getAttribute('val');
      const col = color(get('color'));
      return [
        name ? 'font-family:' + JSON.stringify(name) : '',
        size ? 'font-size:' + size + 'pt' : '',
        get('b') ? 'font-weight:700' : 'font-weight:400',
        get('i') ? 'font-style:italic' : '',
        get('u') ? 'text-decoration:underline' : '',
        col ? 'color:' + col : ''
      ].filter(Boolean).join(';');
    };
    const fillCss = fill => {
      if (!fill) return '';
      const pf = fill.getElementsByTagName('patternFill')[0];
      const fg = pf?.getElementsByTagName('fgColor')[0];
      const bg = color(fg);
      return pf?.getAttribute('patternType') === 'solid' && bg ? 'background-color:' + bg : '';
    };
    const borderCss = border => {
      if (!border) return '';
      const out = [];
      for (const side of ['left','right','top','bottom']) {
        const node = border.getElementsByTagName(side)[0];
        if (!node) continue;
        const kind = borderStyle(node.getAttribute('style'));
        const c = color(node.getElementsByTagName('color')[0]) || '#333';
        if (kind) out.push('border-' + side + ':' + kind + ' ' + c);
      }
      return out.join(';');
    };
    return xfs.map(xf => {
      const f = fonts[Number(xf.getAttribute('fontId') || 0)];
      const fill = fills[Number(xf.getAttribute('fillId') || 0)];
      const border = borders[Number(xf.getAttribute('borderId') || 0)];
      const align = xf.getElementsByTagName('alignment')[0];
      const out = [fontCss(f), fillCss(fill), borderCss(border)];
      if (align) {
        const h = align.getAttribute('horizontal'), v = align.getAttribute('vertical');
        if (h) out.push('text-align:' + ({center:'center',right:'right',left:'left',distributed:'justify',justify:'justify'}[h] || h));
        if (v) out.push('vertical-align:' + ({center:'middle',top:'top',bottom:'bottom'}[v] || v));
        if (align.getAttribute('wrapText') === '1') out.push('white-space:normal;overflow-wrap:anywhere');
        if (align.getAttribute('textRotation')) out.push('writing-mode:vertical-rl');
      }
      return out.filter(Boolean).join(';');
    });
  }
  async function loadTemplate() {
    if (templatePromise) return templatePromise;
    templatePromise = (async () => {
      if (!window.JSZip) throw new Error('A biblioteca de leitura do modelo Excel não está disponível.');
      const response = await fetch(TEMPLATE_URL, { cache:'no-store' });
      if (!response.ok) throw new Error('Não foi possível carregar o modelo oficial (' + response.status + ').');
      const zip = await window.JSZip.loadAsync(await response.arrayBuffer());
      const sheetFile = zip.file('xl/worksheets/sheet1.xml');
      const stylesFile = zip.file('xl/styles.xml');
      if (!sheetFile || !stylesFile) throw new Error('O ficheiro do modelo não contém a folha ou os estilos esperados.');
      const parser = new DOMParser();
      const sheetDoc = parser.parseFromString(await sheetFile.async('text'), 'application/xml');
      const stylesDoc = parser.parseFromString(await stylesFile.async('text'), 'application/xml');
      if (sheetDoc.querySelector('parsererror') || stylesDoc.querySelector('parsererror')) throw new Error('O modelo Excel contém XML inválido.');
      const sharedFile = zip.file('xl/sharedStrings.xml');
      const shared = [];
      if (sharedFile) {
        const sharedDoc = parser.parseFromString(await sharedFile.async('text'), 'application/xml');
        Array.from(sharedDoc.getElementsByTagName('si')).forEach(si => {
          shared.push(Array.from(si.getElementsByTagName('t')).map(t => t.textContent).join(''));
        });
      }
      const images = {};
      for (const name of ['image1.png','image2.png']) {
        const file = zip.file('xl/media/' + name);
        if (file) images[name] = 'data:image/png;base64,' + await file.async('base64');
      }
      const rows = Array.from(sheetDoc.getElementsByTagName('sheetData')[0]?.getElementsByTagName('row') || []);
      const rowMap = new Map(rows.map(row => [Number(row.getAttribute('r')), row]));
      const cols = Array.from(sheetDoc.getElementsByTagName('cols')[0]?.children || []).map(c => ({
        min:Number(c.getAttribute('min')), max:Number(c.getAttribute('max')),
        width:Number(c.getAttribute('width') || 8.43), hidden:c.getAttribute('hidden') === '1'
      }));
      const merges = Array.from(sheetDoc.getElementsByTagName('mergeCell')).map(m => m.getAttribute('ref'));
      // A Direcção Municipal da Educação ocupa sempre A7:O7, independentemente
      // das mesclagens existentes no ficheiro-modelo.
      const normalizedMerges = merges.filter(ref => {
        const match = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(ref);
        if (!match) return true;
        const startCol = colNumber(match[1]), startRow = Number(match[2]);
        const endCol = colNumber(match[3]), endRow = Number(match[4]);
        return !(startRow <= 7 && endRow >= 7 && startCol <= 15 && endCol >= 1);
      });
      normalizedMerges.push('A7:O7');
      return { zip, sheetDoc, stylesDoc, rowMap, cols, merges:normalizedMerges, css:styleCss(stylesDoc), shared, images };
    })();
    try { return await templatePromise; } catch (e) { templatePromise = null; throw e; }
  }
  function colWidth(template, index) {
    const found = template.cols.find(c => index >= c.min && index <= c.max);
    return found ? found.width : 8.43;
  }
  function mergedAt(template, row, col) {
    for (const ref of template.merges) {
      const m = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(ref);
      if (!m) continue;
      const c1=colNumber(m[1]),r1=Number(m[2]),c2=colNumber(m[3]),r2=Number(m[4]);
      if (row===r1 && col===c1) return { rows:r2-r1+1, cols:c2-c1+1 };
      if (row>=r1 && row<=r2 && col>=c1 && col<=c2) return false;
    }
    return { rows:1, cols:1 };
  }
  function originalCellValue(cell, template) {
    if (!cell) return '';
    const type = cell.getAttribute('t');
    if (type === 's') {
      const v = cell.getElementsByTagName('v')[0];
      return v ? (template.shared[Number(v.textContent)] || '') : '';
    }
    if (type === 'inlineStr') return Array.from(cell.getElementsByTagName('t')).map(t=>t.textContent).join('');
    const v = cell.getElementsByTagName('v')[0];
    return v ? v.textContent : '';
  }
  function buildRows(template, start, end, overrides, centerCells = []) {
    const rows = [];
    for (let r=start; r<=end; r++) {
      const row = template.rowMap.get(r);
      const height = Number(row?.getAttribute('ht') || 23.25) * 25.4 / 72;
      const cells = new Map(Array.from(row?.getElementsByTagName('c') || []).map(c=>[c.getAttribute('r'),c]));
      const html = [];
      for (let c=1;c<=17;c++) {
        const ref=colLetters(c)+r, merge=mergedAt(template,r,c);
        if (merge === false) continue;
        const cell=cells.get(ref), override=Object.prototype.hasOwnProperty.call(overrides,ref);
        const value=override ? overrides[ref] : originalCellValue(cell,template);
        const styleId=Number(cell?.getAttribute('s') || 0);
        const style=template.css[styleId] || '';
        const span=merge || {rows:1,cols:1};
        const hidden=template.cols.some(x=>x.hidden&&c>=x.min&&c<=x.max);
        const centered = centerCells.includes(ref);
        html.push('<td' + (span.cols>1?' colspan="'+span.cols+'"':'') + (span.rows>1?' rowspan="'+span.rows+'"':'') +
          ' style="' + style + (centered?';text-align:center':'') + (hidden?';display:none':'') + '">' + esc(value) + '</td>');
      }
      rows.push('<tr style="height:'+height.toFixed(2)+'mm">' + html.join('') + '</tr>');
    }
    return rows.join('');
  }
  function headerOverrides(group, tri, year, school, footerRow=80) {
    const classLabel = typeof window.cls === 'function' ? window.cls(group.classe) : group.classe + 'ª Classe';
    const dt = (window.S?.directores || []).find(x=>x.classe===group.classe && x.turma===group.turma) || {};
    const period = dt.periodo || '';
    const course = group.alunos[0]?.curso || 'Regular';
    const roman = ({1:'Iº',2:'IIº',3:'IIIº'})[tri] || tri + 'º';
    const names = group.disciplinas.slice(0,12);
    const out = {
      B12:classLabel + (period ? '            Período ' + period : ''),
      C12:'Turma - ' + group.turma,
      E12:'      Curso: ' + course + '              Trimestre: ' + roman,
      M12:'Ano Lectivo: ' + year,
      A4:school.country || 'REPÚBLICA DE ANGOLA',
      A5:school.province || 'GOVERNO PROVINCIAL DE BENGUELA',
      A6:school.administration || 'ADMINISTRAÇÃO MUNICIPAL DA CATUMBELA',
      A7:school.education || 'DIRECÇÃO MUNICIPAL DA EDUCAÇÃO',
      A10:school.name || ''
    };
    if(dt.nome) out['B'+footerRow]=dt.nome;
    if(window.S?.sped) out['K'+footerRow]=window.S.sped;
    for (let i=0;i<12;i++) out[colLetters(3+i)+'14']=names[i] || '';
    return out;
  }
  function quarterlyStatusFromNegatives(count, negativePortuguese, negativeMathematics) {
    return count >= 3 || (negativePortuguese && negativeMathematics) ? 'Não Apto/a' : 'Apto/a';
  }
  function groupOverrides(group, tri, notes, offset, includeSignatures, school, blockedStudentIds) {
    const out=headerOverrides(group,tri,window.S?.ano||'',school);
    const disciplines=group.disciplinas.slice(0,12);
    const divisor=['EJA1','EJA2'].includes(group.classe)?Math.max(1,disciplines.length):12;
    for(let i=0;i<60;i++)for(let c=1;c<=17;c++)out[colLetters(c)+(18+i)]='';
    group.alunos.slice(offset,offset+60).forEach((student,i)=>{
      const row=18+i,isDrop=typeof window._sgeAlunoDesistidoPorNotas==='function'&&window._sgeAlunoDesistidoPorNotas(student,disciplines,notes,window.S.ano,false,tri);
      const blocked=blockedStudentIds&&blockedStudentIds.has(String(student.id));out['A'+row]=offset+i+1;out['B'+row]=(student.nome||'')+(blocked?' — Contactar a Secretaria':'');
      let sum=0,hasMark=false,negativeCount=0,negativePortuguese=false,negativeMathematics=false;
      for(let d=0;d<12;d++){
        const col=colLetters(3+d),disc=disciplines[d];let value=disc?'--':'';
        if(!blocked&&disc&&!isDrop){
          const note=window.getN(notes,student.id,disc,window.S.ano)||{},raw=note['mt'+tri];
          const hasRaw=raw!==null&&raw!==undefined&&raw!=='';
          const n=hasRaw?Number(raw):NaN;
          if(Number.isFinite(n)){
            value=new Intl.NumberFormat('pt-PT',{minimumFractionDigits:1,maximumFractionDigits:1}).format(n);sum+=n;hasMark=true;
            if(n<10){negativeCount++;if(disc==='Língua Portuguesa')negativePortuguese=true;if(disc==='Matemática')negativeMathematics=true;}
          }else{negativeCount++;if(disc==='Língua Portuguesa')negativePortuguese=true;if(disc==='Matemática')negativeMathematics=true;}
        }else if(disc){negativeCount++;if(disc==='Língua Portuguesa')negativePortuguese=true;if(disc==='Matemática')negativeMathematics=true;}
        out[col+row]=value;if(disc&&value==='--'&&boldRefs)boldRefs.push(col+row);
      }
      const status=blocked?'Contactar a Secretaria':(isDrop?(String(student.genero||student.sexo||student.sex||'').trim().toLowerCase().startsWith('f')?'Desistida':'Desistido'):quarterlyStatusFromNegatives(negativeCount,negativePortuguese,negativeMathematics));
      out['O'+row]=status;
      out['P'+row]=student.genero||student.sexo||student.sex||'';
      out['Q'+row]=!blocked&&hasMark?new Intl.NumberFormat('pt-PT',{minimumFractionDigits:2,maximumFractionDigits:2}).format(sum/divisor):'';
    });
    if(!includeSignatures){out.A80='';out.K80='';}
    return out;
  }
  function groupOverridesExport(group, tri, notes, includeSignatures, school, negativeRefs, positiveRefs, statusBlueRefs, statusRedRefs, mftBlueRefs, mftRedRefs, blockedStudentIds, boldRefs) {
    const extraRows=Math.max(0,group.alunos.length-60),footerRow=80+extraRows;
    const out=headerOverrides(group,tri,window.S?.ano||'',school,footerRow);
    const disciplines=group.disciplinas.slice(0,12);
    const divisor=['EJA1','EJA2'].includes(group.classe)?Math.max(1,disciplines.length):12;
    for(let i=0;i<group.alunos.length;i++)for(let c=1;c<=17;c++)out[colLetters(c)+(18+i)]='';
    group.alunos.forEach((student,i)=>{
      const row=18+i,isDrop=typeof window._sgeAlunoDesistidoPorNotas==='function'&&window._sgeAlunoDesistidoPorNotas(student,disciplines,notes,window.S.ano,false,tri);
      const blocked=blockedStudentIds&&blockedStudentIds.has(String(student.id));out['A'+row]=i+1;out['B'+row]=(student.nome||'')+(blocked?' — Contactar a Secretaria':'');
      let sum=0,hasMark=false,negativeCount=0,negativePortuguese=false,negativeMathematics=false;
      for(let d=0;d<12;d++){
        const col=colLetters(3+d),disc=disciplines[d];let value=isDrop&&disc?'--':'';
        if(!blocked&&disc&&!isDrop){
          const note=window.getN(notes,student.id,disc,window.S.ano)||{},raw=note['mt'+tri];
          const hasRaw=raw!==null&&raw!==undefined&&raw!=='';
          const n=hasRaw?Number(raw):NaN;
          if(Number.isFinite(n)){
            value=new Intl.NumberFormat('pt-PT',{minimumFractionDigits:1,maximumFractionDigits:1}).format(n);
            sum+=n;hasMark=true;
            if(n<10){negativeCount++;if(disc==='Língua Portuguesa')negativePortuguese=true;if(disc==='Matemática')negativeMathematics=true;if(negativeRefs)negativeRefs.push(col+row);}
            else if(positiveRefs)positiveRefs.push(col+row);
          }else{negativeCount++;if(disc==='Língua Portuguesa')negativePortuguese=true;if(disc==='Matemática')negativeMathematics=true;}
        }else if(disc){negativeCount++;if(disc==='Língua Portuguesa')negativePortuguese=true;if(disc==='Matemática')negativeMathematics=true;}
        out[col+row]=value;
      }
      const status=blocked?'Contactar a Secretaria':(isDrop?(String(student.genero||student.sexo||student.sex||'').trim().toLowerCase().startsWith('f')?'Desistida':'Desistido'):quarterlyStatusFromNegatives(negativeCount,negativePortuguese,negativeMathematics));
      out['O'+row]=status;if(isDrop&&boldRefs)boldRefs.push('O'+row);if(!isDrop)(status==='Não Apto/a'?statusRedRefs:statusBlueRefs)?.push('O'+row);
      out['P'+row]=student.genero||student.sexo||student.sex||'';
      const roundedMft=hasMark?Math.round(sum/divisor):null;out['Q'+row]=!blocked&&hasMark?String(roundedMft):'';if(!blocked&&hasMark)(roundedMft<10?mftRedRefs:mftBlueRefs)?.push('Q'+row);
    });
    if(!includeSignatures){out['A'+footerRow]='';out['K'+footerRow]='';}
    return out;
  }
  function imageLayer(images) {
    let html='';
    if(images['image1.png']) html+='<img class="model-img img-one" src="'+images['image1.png']+'" alt="">';
    if(images['image2.png']) html+='<img class="model-img img-two" src="'+images['image2.png']+'" alt="">';
    return html;
  }
  function renderPage(template, group, tri, notes, school, offset, last, blockedStudentIds) {
    const overrides=groupOverrides(group,tri,notes,offset,last,school,blockedStudentIds);
    const rows=buildRows(template,1,17,overrides,['A7'])+buildRows(template,18,77,overrides)+(last?buildRows(template,78,80,overrides,['B80']):'');
    const totalWidth=Array.from({length:17},(_,i)=>colWidth(template,i+1)).reduce((a,b)=>a+b,0);
    const cols=Array.from({length:17},(_,i)=>{
      const width=colWidth(template,i+1);
      const hidden=template.cols.some(x=>x.hidden&&i+1>=x.min&&i+1<=x.max);
      return '<col style="width:'+(hidden?0:(width/totalWidth*100)).toFixed(4)+'%">';
    }).join('');
    return '<section class="print-page"><div class="model-sheet">'+imageLayer(template.images)+'<table class="model-table"><colgroup>'+cols+'</colgroup><tbody>'+rows+'</tbody></table></div></section>';
  }
  function schoolInfo() {
    const s=window.S||{};
    return {
      country:s.cab1 || 'REPÚBLICA DE ANGOLA',
      province:s.cab2 || 'GOVERNO PROVINCIAL DE BENGUELA',
      administration:s.cab3 || 'ADMINISTRAÇÃO MUNICIPAL DA CATUMBELA',
      education:s.cab4 || 'DIRECÇÃO MUNICIPAL DA EDUCAÇÃO',
      name:s.escola || ''
    };
  }
  function css() {
    return '@page{size:A4 portrait;margin:0}' +
      '*{box-sizing:border-box}html,body{margin:0;padding:0;background:#fff;color:#111}' +
      'body{font-family:"Times New Roman",serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}' +
      '.print-page{position:relative;width:210mm;height:297mm;page-break-after:always;break-after:page;overflow:hidden;background:#fff}' +
      '.print-page:last-child{page-break-after:auto;break-after:auto}' +
      '.model-sheet{position:relative;width:412.22mm;transform:scale(.42);transform-origin:top left;margin-left:18.43mm}' +
      '.model-table{position:relative;z-index:1;width:412.22mm;height:auto;border-collapse:collapse;table-layout:fixed;font-family:"Times New Roman",serif;font-size:8pt}' +
      '.model-table td{padding:0.4mm 0.35mm;overflow:hidden;line-height:1.05;vertical-align:middle}' +
      '.model-img{position:absolute;z-index:2;object-fit:contain;pointer-events:none}' +
      '.img-one{left:43.96%;top:8.2mm;width:30mm;height:15.45mm}' +
      '.img-two{left:12.73%;top:26.53mm;width:61.64mm;height:10.18mm}' +
      '@media screen{body{background:#e5e7eb;padding:12px}.print-page{margin:0 auto 14px;box-shadow:0 2px 12px #0002;padding:0;background:white}}' +
      '@media print{body{padding:0}.print-page{margin:0;box-shadow:none}}';
  }
  function makeGroupMap(students) {
    const map=new Map();
    students.forEach(a=>{
      const key=String(a.classe||'')+'\\u0000'+String(a.turma||'');
      if(!map.has(key)) map.set(key,{classe:String(a.classe||''),turma:String(a.turma||''),alunos:[]});
      map.get(key).alunos.push(a);
    });
    const collator=new Intl.Collator('pt',{numeric:true,sensitivity:'base'});
    return Array.from(map.values()).map(g=>{
      g.alunos=window.sgeOrdenarAlunosPorLista(g.alunos);
      g.disciplinas=window.discs(g.alunos[0]) || [];
      if (['EJA1','EJA2'].includes(g.classe)) {
        g.disciplinas=g.disciplinas.filter(d=>!/^(?:ed\.?\s*f[ií]sica|educ\.?\s*f[ií]sica|educa[cç][aã]o\s*f[ií]sica)$/i.test(String(d||'').trim()));
      }
      return g;
    }).sort((a,b)=>collator.compare(a.classe,b.classe)||collator.compare(a.turma,b.turma));
  }
  async function printGroups(win, groups, tri, notes, blockedStudentIds) {
    if(!groups.length) throw new Error('Não existem turmas com alunos para imprimir.');
    const template=await loadTemplate(), school=schoolInfo();
    const pages=[];
    for(const group of groups){
      if(!group.disciplinas.length) throw new Error('A turma '+group.classe+' / '+group.turma+' não tem disciplinas configuradas.');
      if(group.disciplinas.length>12) throw new Error('A turma '+group.classe+' / '+group.turma+' tem mais de 12 disciplinas; o modelo oficial só comporta 12.');
      const pageCount=Math.ceil(group.alunos.length/60);
      for(let page=0;page<pageCount;page++) pages.push(renderPage(template,group,tri,notes,school,page*60,page===pageCount-1,blockedStudentIds));
    }
    const html='<!doctype html><html lang="pt"><head><meta charset="utf-8"><title>Pautas Trimestrais</title><style>'+css()+'</style></head><body>'+pages.join('')+
      '<script>window.addEventListener("load",function(){setTimeout(function(){window.focus();window.print();},350);});window.onafterprint=function(){window.close();};<\/script></body></html>';
    win.document.open();win.document.write(html);win.document.close();
  }

  function shiftRowReference(value, threshold, delta) {
    if(!value||!delta)return value;
    return String(value).replace(/(\$?[A-Z]{1,3}\$?)(\d+)/g,(match,column,rowText)=>{
      const row=Number(rowText);return column+(row>=threshold?row+delta:row);
    });
  }
  function expandWorksheetRows(sheetDoc, template, studentCount) {
    const extra=Math.max(0,studentCount-60);
    if(!extra)return 0;
    const sheetData=sheetDoc.getElementsByTagName('sheetData')[0];
    const source=Array.from(sheetData?.children||[]).find(row=>Number(row.getAttribute('r'))===77);
    if(!sheetData||!source)throw new Error('Não foi possível expandir as linhas de alunos do modelo oficial.');
    const clones=[];
    for(let i=0;i<extra;i++){
      const clone=source.cloneNode(true),newRow=78+i;
      clone.setAttribute('r',String(newRow));
      for(const cell of Array.from(clone.children).filter(node=>node.localName==='c')){
        const parts=cellParts(cell.getAttribute('r'));if(!parts)continue;
        cell.setAttribute('r',colLetters(parts.col)+newRow);
        while(cell.firstChild)cell.removeChild(cell.firstChild);
        cell.removeAttribute('t');
      }
      clones.push(clone);
    }
    const allRows=Array.from(sheetData.children).filter(node=>node.localName==='row');
    for(const row of allRows){
      const oldRow=Number(row.getAttribute('r'));
      if(oldRow>=78){
        row.setAttribute('r',String(oldRow+extra));
        for(const cell of Array.from(row.children).filter(node=>node.localName==='c')){
          const parts=cellParts(cell.getAttribute('r'));
          if(parts&&parts.row>=78)cell.setAttribute('r',colLetters(parts.col)+(parts.row+extra));
        }
      }
    }
    const firstFooter=Array.from(sheetData.children).find(node=>node.localName==='row'&&Number(node.getAttribute('r'))>77);
    for(const clone of clones)sheetData.insertBefore(clone,firstFooter||null);
    for(const node of Array.from(sheetDoc.getElementsByTagName('*'))){
      for(const attr of ['ref','sqref'])if(node.hasAttribute(attr))node.setAttribute(attr,shiftRowReference(node.getAttribute(attr),78,extra));
      if(node.localName==='brk'&&Number(node.getAttribute('id'))>=78)node.setAttribute('id',String(Number(node.getAttribute('id'))+extra));
    }
    for(const formula of Array.from(sheetDoc.getElementsByTagName('f')))formula.textContent=shiftRowReference(formula.textContent,78,extra);
    return extra;
  }
  function updateWorkbookPrintArea(workbookDoc, sheetIndex, sheetName, lastRow) {
    let definedNames=workbookDoc.getElementsByTagName('definedNames')[0];
    if(!definedNames){
      definedNames=workbookDoc.createElementNS(workbookDoc.documentElement.namespaceURI,'definedNames');
      const insertBefore=Array.from(workbookDoc.documentElement.children).find(node=>node.localName==='calcPr'||node.localName==='extLst');
      workbookDoc.documentElement.insertBefore(definedNames,insertBefore||null);
    }
    let area=Array.from(definedNames.children).find(node=>node.getAttribute('name')==='_xlnm.Print_Area'&&Number(node.getAttribute('localSheetId'))===sheetIndex);
    if(!area){
      area=workbookDoc.createElementNS(workbookDoc.documentElement.namespaceURI,'definedName');
      area.setAttribute('name','_xlnm.Print_Area');
      area.setAttribute('localSheetId',String(sheetIndex));
      definedNames.appendChild(area);
    }
    area.textContent="'"+String(sheetName).replace(/'/g,"''")+"'!$A$1:$Q$"+lastRow;
  }
  function addNoteFontStyles(stylesDoc, baseStyleIds, cache, rgb, bold=false) {
    const fonts=stylesDoc.getElementsByTagName('fonts')[0],xfs=stylesDoc.getElementsByTagName('cellXfs')[0];
    if(!fonts||!xfs)throw new Error('O modelo Excel não contém a estrutura de estilos esperada.');
    for(const baseId of new Set(baseStyleIds.map(Number))){
      const styleKey=baseId+':'+rgb+':'+(bold?'bold':'normal');if(cache.styles.has(styleKey))continue;
      const baseXf=xfs.children[baseId];if(!baseXf)throw new Error('Estilo base inválido na célula: '+baseId+'.');
      const originalFontId=Number(baseXf.getAttribute('fontId')||0),fontKey=originalFontId+':'+rgb+':'+(bold?'bold':'normal');
      let fontId=cache.fonts.get(fontKey);
      if(fontId===undefined){
        const originalFont=fonts.children[originalFontId];if(!originalFont)throw new Error('O modelo Excel contém uma fonte de célula inválida.');
        const nextFont=originalFont.cloneNode(true);
        let colorNode=Array.from(nextFont.children).find(node=>node.localName==='color');
        if(!colorNode){colorNode=stylesDoc.createElementNS(NS,'color');nextFont.appendChild(colorNode);}
        for(const attr of Array.from(colorNode.attributes))colorNode.removeAttribute(attr.name);
        colorNode.setAttribute('rgb',rgb);if(bold&&!Array.from(nextFont.children).some(node=>node.localName==='b')){const boldNode=stylesDoc.createElementNS(NS,'b'),before=Array.from(nextFont.children).find(node=>['i','strike','outline','shadow','condense','extend','color','sz','u','vertAlign','scheme'].includes(node.localName));nextFont.insertBefore(boldNode,before||null);}fontId=fonts.children.length;fonts.appendChild(nextFont);
        fonts.setAttribute('count',String(fonts.children.length));cache.fonts.set(fontKey,fontId);
      }
      const nextXf=baseXf.cloneNode(true);nextXf.setAttribute('fontId',String(fontId));nextXf.setAttribute('applyFont','1');
      const newId=xfs.children.length;xfs.appendChild(nextXf);xfs.setAttribute('count',String(xfs.children.length));cache.styles.set(styleKey,newId);
    }
    return cache.styles;
  }
  function applyNoteCellStyles(sheetDoc, stylesDoc, refs, template, cache, rgb, bold=false) {
    const getCell=ref=>{const parts=cellParts(ref);const row=Array.from(sheetDoc.getElementsByTagName('row')).find(node=>Number(node.getAttribute('r'))===parts?.row);return Array.from(row?.children||[]).find(node=>node.localName==='c'&&node.getAttribute('r')===ref);};
    const baseIds=refs.map(ref=>{const cell=getCell(ref);if(!cell)throw new Error('Não foi possível localizar a célula da nota '+ref+'.');return Number(cell.getAttribute('s')||0);});
    const styles=addNoteFontStyles(stylesDoc,baseIds,cache,rgb,bold);
    for(const ref of new Set(refs)){
      const cell=getCell(ref),baseId=Number(cell.getAttribute('s')||0),styleId=styles.get(baseId+':'+rgb+':'+(bold?'bold':'normal'));
      if(styleId===undefined)throw new Error('Não foi possível aplicar a cor à nota '+ref+'.');
      cell.setAttribute('s',String(styleId));
      const xf=stylesDoc.getElementsByTagName('cellXfs')[0]?.children[styleId],fontId=Number(xf?.getAttribute('fontId')||0);
      const font=stylesDoc.getElementsByTagName('fonts')[0]?.children[fontId],fontColor=Array.from(font?.children||[]).find(node=>node.localName==='color');
      if((fontColor?.getAttribute('rgb')||'').toUpperCase()!==rgb)throw new Error('A validação da cor da nota '+ref+' falhou.');if(bold&&!Array.from(font?.children||[]).some(node=>node.localName==='b'))throw new Error('A validação do negrito da célula '+ref+' falhou.');
    }
  }
  function applyCellBoldStyles(sheetDoc, stylesDoc, refs, cache) {
    const fonts=stylesDoc.getElementsByTagName('fonts')[0],xfs=stylesDoc.getElementsByTagName('cellXfs')[0];
    if(!fonts||!xfs)throw new Error('O modelo Excel não contém estilos de fonte para aplicar negrito.');
    const getCell=ref=>{const parts=cellParts(ref),row=Array.from(sheetDoc.getElementsByTagName('row')).find(node=>Number(node.getAttribute('r'))===parts?.row);return Array.from(row?.children||[]).find(node=>node.localName==='c'&&node.getAttribute('r')===ref);};
    for(const ref of new Set(refs)){
      const cell=getCell(ref);if(!cell)throw new Error('Não foi possível localizar a célula '+ref+' para aplicar negrito.');
      const baseId=Number(cell.getAttribute('s')||0),baseXf=xfs.children[baseId];if(!baseXf)throw new Error('Estilo base inválido na célula '+ref+'.');
      let styleId=cache.get(baseId);
      if(styleId===undefined){
        const fontId=Number(baseXf.getAttribute('fontId')||0),originalFont=fonts.children[fontId];if(!originalFont)throw new Error('Fonte base inválida na célula '+ref+'.');
        let boldFontId=fontId;
        if(!Array.from(originalFont.children).some(node=>node.localName==='b')){
          const fontKey=fontId+':bold';
          boldFontId=cache.fonts.get(fontKey);
          if(boldFontId===undefined){const nextFont=originalFont.cloneNode(true),boldNode=stylesDoc.createElementNS(NS,'b'),before=Array.from(nextFont.children).find(node=>['i','strike','outline','shadow','condense','extend','color','sz','u','vertAlign','scheme'].includes(node.localName));nextFont.insertBefore(boldNode,before||null);boldFontId=fonts.children.length;fonts.appendChild(nextFont);fonts.setAttribute('count',String(fonts.children.length));cache.fonts.set(fontKey,boldFontId);}
        }
        const nextXf=baseXf.cloneNode(true);nextXf.setAttribute('fontId',String(boldFontId));nextXf.setAttribute('applyFont','1');styleId=xfs.children.length;xfs.appendChild(nextXf);xfs.setAttribute('count',String(xfs.children.length));cache.set(baseId,styleId);
      }
      cell.setAttribute('s',String(styleId));
      const applied=xfs.children[styleId],appliedFont=fonts.children[Number(applied.getAttribute('fontId')||0)];
      if(!Array.from(appliedFont?.children||[]).some(node=>node.localName==='b'))throw new Error('A validação do negrito da célula '+ref+' falhou.');
    }
  }
  function stripConditionalFormatting(sheetDoc) {
    for(const node of Array.from(sheetDoc.getElementsByTagName('*')).reverse()){
      if(node.localName==='conditionalFormatting'||node.localName==='conditionalFormattings')node.parentNode?.removeChild(node);
      else if(node.localName==='ext'&&Array.from(node.getElementsByTagName('*')).some(child=>child.localName==='conditionalFormattings'))node.parentNode?.removeChild(node);
    }
    for(const extList of Array.from(sheetDoc.getElementsByTagName('*')).filter(node=>node.localName==='extLst'))if(!extList.children.length)extList.parentNode?.removeChild(extList);
  }
  function removeCalcChain(zip, workbookDoc, relsDoc, typesDoc) {
    if(zip.file('xl/calcChain.xml'))zip.remove('xl/calcChain.xml');
    for(const rel of Array.from(relsDoc.documentElement.children))if((rel.getAttribute('Type')||'').endsWith('/calcChain')||(rel.getAttribute('Target')||'').endsWith('calcChain.xml'))relsDoc.documentElement.removeChild(rel);
    for(const node of Array.from(typesDoc.documentElement.children))if(node.getAttribute('PartName')==='/xl/calcChain.xml')typesDoc.documentElement.removeChild(node);
    let calcPr=Array.from(workbookDoc.documentElement.children).find(node=>node.localName==='calcPr');
    if(!calcPr){calcPr=workbookDoc.createElementNS(workbookDoc.documentElement.namespaceURI,'calcPr');workbookDoc.documentElement.appendChild(calcPr);}
    calcPr.setAttribute('calcMode','auto');calcPr.setAttribute('fullCalcOnLoad','1');calcPr.setAttribute('forceFullCalc','1');
  }
  function setXlsxCell(sheetDoc, ref, value, template, styleId) {
    const parts = cellParts(ref);
    if (!parts) throw new Error('Referência de célula inválida: ' + ref);
    const sheetData = sheetDoc.getElementsByTagName('sheetData')[0];
    if (!sheetData) throw new Error('O modelo Excel não contém dados de folha.');
    let row = Array.from(sheetData.getElementsByTagName('row')).find(x => Number(x.getAttribute('r')) === parts.row);
    if (!row) {
      row = sheetDoc.createElementNS(NS, 'row');
      row.setAttribute('r', String(parts.row));
      const next = Array.from(sheetData.children).find(x => Number(x.getAttribute('r')) > parts.row);
      sheetData.insertBefore(row, next || null);
    }
    let cell = Array.from(row.children).find(x => x.localName === 'c' && x.getAttribute('r') === ref);
    if (!cell) {
      cell = sheetDoc.createElementNS(NS, 'c');
      cell.setAttribute('r', ref);
      const templateRow = template.rowMap.get(18);
      const sourceCell = Array.from(templateRow?.children || []).find(x => x.localName === 'c' && cellParts(x.getAttribute('r'))?.col === parts.col);
      if (sourceCell?.getAttribute('s')) cell.setAttribute('s', sourceCell.getAttribute('s'));
      const next = Array.from(row.children).find(x => x.localName === 'c' && (cellParts(x.getAttribute('r'))?.col || 0) > parts.col);
      row.insertBefore(cell, next || null);
    }
    if(styleId!==undefined&&styleId!==null)cell.setAttribute('s',String(styleId));
    while (cell.firstChild) cell.removeChild(cell.firstChild);
    cell.setAttribute('t', 'inlineStr');
    const inline = sheetDoc.createElementNS(NS, 'is');
    const textNode = sheetDoc.createElementNS(NS, 't');
    textNode.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve');
    textNode.textContent = value == null ? '' : String(value);
    inline.appendChild(textNode);
    cell.appendChild(inline);
  }
  function applyCellHorizontalAlignment(sheetDoc, stylesDoc, refs, cache) {
    const xfs=stylesDoc.getElementsByTagName('cellXfs')[0];
    if(!xfs)throw new Error('O modelo Excel não contém estilos de células.');
    for(const ref of refs){
      const parts=cellParts(ref);
      if(!parts)throw new Error('Referência de célula inválida: '+ref);
      const row=Array.from(sheetDoc.getElementsByTagName('row')).find(node=>Number(node.getAttribute('r'))===parts.row);
      const cell=Array.from(row?.children||[]).find(node=>node.localName==='c'&&node.getAttribute('r')===ref);
      if(!cell)continue;
      const baseId=Number(cell.getAttribute('s')||0);
      let styleId=cache.get(baseId);
      if(styleId===undefined){
        const base=xfs.children[baseId];
        if(!base)throw new Error('Estilo base inválido na célula '+ref+'.');
        const next=base.cloneNode(true);
        let alignment=Array.from(next.children).find(node=>node.localName==='alignment');
        if(!alignment){
          alignment=stylesDoc.createElementNS(NS,'alignment');
          const following=Array.from(next.children).find(node=>node.localName==='protection'||node.localName==='extLst');
          next.insertBefore(alignment,following||null);
        }
        alignment.setAttribute('horizontal','center');
        next.setAttribute('applyAlignment','1');
        styleId=xfs.children.length;xfs.appendChild(next);
        xfs.setAttribute('count',String(xfs.children.length));cache.set(baseId,styleId);
      }
      cell.setAttribute('s',String(styleId));
    }
  }
  function applyWorksheetMerges(sheetDoc, merges) {
    let mergeCells=sheetDoc.getElementsByTagName('mergeCells')[0];
    if(!mergeCells){
      mergeCells=sheetDoc.createElementNS(NS,'mergeCells');
      const sheetRoot=sheetDoc.documentElement;
      const sheetData=sheetDoc.getElementsByTagName('sheetData')[0];
      if(!sheetRoot||!sheetData)throw new Error('O modelo Excel não contém a estrutura necessária para aplicar as mesclagens.');
      // mergeCells tem uma posição própria na sequência de elementos da folha:
      // depois de autoFilter/sortState/customSheetViews e antes de phoneticPr,
      // conditionalFormatting, hyperlinks, page settings e extLst.
      const followingElements=new Set([
        'phoneticPr','conditionalFormatting','dataValidations','hyperlinks',
        'printOptions','pageMargins','pageSetup','headerFooter','rowBreaks',
        'colBreaks','customProperties','cellWatches','ignoredErrors','smartTags',
        'drawing','legacyDrawing','legacyDrawingHF','picture','oleObjects',
        'controls','webPublishItems','tableParts','extLst'
      ]);
      const nextElement=Array.from(sheetRoot.children).find(node=>followingElements.has(node.localName));
      sheetRoot.insertBefore(mergeCells,nextElement||null);
    }
    while(mergeCells.firstChild)mergeCells.removeChild(mergeCells.firstChild);
    if(merges.filter(ref=>ref==='A7:O7').length!==1)throw new Error('A mesclagem A7:O7 não está definida exactamente uma vez.');
    for(const ref of merges){
      const merge=sheetDoc.createElementNS(NS,'mergeCell');
      merge.setAttribute('ref',ref);
      mergeCells.appendChild(merge);
    }
    mergeCells.setAttribute('count',String(mergeCells.children.length));
    const savedMerges=Array.from(mergeCells.children).map(node=>node.getAttribute('ref'));
    if(savedMerges.filter(ref=>ref==='A7:O7').length!==1)throw new Error('Não foi possível gravar correctamente a mesclagem A7:O7.');
  }
  async function exportSelected(tri, paidOnly) {
    const [students, notes] = await Promise.all([window.getAllAlunosAno(), window.getAllNotasAno()]);
    const groups = makeGroupMap(students);
    const classe = $('pt-cls')?.value || '';
    const turma = $('pt-trm')?.value || '';
    if (!classe || !turma) throw new Error('Seleccione a classe e a turma antes de exportar.');
    const group = groups.find(g => g.classe === classe && g.turma === turma);
    if (!group) throw new Error('Não existem alunos nesta classe e turma.');
    let blockedStudentIds = new Set();
    if (paidOnly) {
      if (!window.SGEFinancialMap) throw new Error('O Mapa Financeiro não está disponível neste dispositivo.');
      const paidStudents = await window.SGEFinancialMap.filterPaidStudents(group.alunos, tri);
      const paidIds = new Set(paidStudents.map(student => String(student.id)));
      blockedStudentIds = new Set(group.alunos.filter(student => !paidIds.has(String(student.id))).map(student => String(student.id)));
    }
    if (!group.disciplinas.length) throw new Error('A turma seleccionada não tem disciplinas configuradas.');
    if (group.disciplinas.length > 12) throw new Error('A turma seleccionada tem mais de 12 disciplinas; o modelo oficial só comporta 12.');
    const template = await loadTemplate();
    const parser=new DOMParser();
    const workbookDoc=parser.parseFromString(await template.zip.file('xl/workbook.xml').async('text'),'application/xml');
    const relsDoc=parser.parseFromString(await template.zip.file('xl/_rels/workbook.xml.rels').async('text'),'application/xml');
    const typesDoc=parser.parseFromString(await template.zip.file('[Content_Types].xml').async('text'),'application/xml');
    removeCalcChain(template.zip,workbookDoc,relsDoc,typesDoc);
    const sheetName=workbookDoc.getElementsByTagName('sheets')[0]?.getElementsByTagName('sheet')[0]?.getAttribute('name')||'Pauta';
    const extraRows=expandWorksheetRows(template.sheetDoc,template,group.alunos.length);
    updateWorkbookPrintArea(workbookDoc,0,sheetName,80+extraRows);
    template.zip.file('xl/workbook.xml',new XMLSerializer().serializeToString(workbookDoc));
    template.zip.file('xl/_rels/workbook.xml.rels',new XMLSerializer().serializeToString(relsDoc));
    template.zip.file('[Content_Types].xml',new XMLSerializer().serializeToString(typesDoc));
    const negativeRefs=[],positiveRefs=[],statusBlueRefs=[],statusRedRefs=[],mftBlueRefs=[],mftRedRefs=[],boldRefs=[];
    const overrides=groupOverridesExport(group,tri,notes,true,schoolInfo(),negativeRefs,positiveRefs,statusBlueRefs,statusRedRefs,mftBlueRefs,mftRedRefs,blockedStudentIds,boldRefs);
    const styleCache={fonts:new Map(),styles:new Map()};
    Object.entries(overrides).forEach(([ref,value])=>setXlsxCell(template.sheetDoc,ref,value,template));
    stripConditionalFormatting(template.sheetDoc);
    applyNoteCellStyles(template.sheetDoc,template.stylesDoc,negativeRefs,template,styleCache,'FFFF0000',true);
    applyNoteCellStyles(template.sheetDoc,template.stylesDoc,positiveRefs,template,styleCache,'FF0000FF',true);applyCellBoldStyles(template.sheetDoc,template.stylesDoc,boldRefs, {fonts:styleCache.fonts, get:ref=>styleCache.styles.get(ref), set:(ref,value)=>styleCache.styles.set(ref,value)});applyNoteCellStyles(template.sheetDoc,template.stylesDoc,statusBlueRefs,template,styleCache,'FF0000FF',true);applyNoteCellStyles(template.sheetDoc,template.stylesDoc,statusRedRefs,template,styleCache,'FFFF0000',true);applyNoteCellStyles(template.sheetDoc,template.stylesDoc,mftBlueRefs,template,styleCache,'FF0000FF',true);applyNoteCellStyles(template.sheetDoc,template.stylesDoc,mftRedRefs,template,styleCache,'FFFF0000',true);
    applyCellHorizontalAlignment(template.sheetDoc,template.stylesDoc,['B'+(80+extraRows)],new Map());
    applyWorksheetMerges(template.sheetDoc,template.merges);
    applyCellHorizontalAlignment(template.sheetDoc,template.stylesDoc,['A7'],new Map());
    template.zip.file('xl/styles.xml',new XMLSerializer().serializeToString(template.stylesDoc));
    template.zip.file('xl/worksheets/sheet1.xml',new XMLSerializer().serializeToString(template.sheetDoc));
    const blob = await template.zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    const safe = value => String(value || '').replace(/[^a-z0-9_-]+/gi, '_').replace(/^_+|_+$/g, '');
    anchor.href = url;
    anchor.download = 'Pauta_Trimestral_' + safe(classe) + '_' + safe(turma) + '_' + tri + 'T_' + safe((typeof S !== 'undefined' ? S.ano : window.S?.ano) || '') + '.xlsx';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    if (typeof window.logAction === 'function') window.logAction('exportacao', 'pautastrim', 'Exportou modelo Excel da pauta trimestral' + (paidOnly ? ' vetada' : '') + ' · ' + tri + 'º trimestre', { trimestre: tri, turma: classe + ' / ' + turma, alunos: group.alunos.length, vetada: !!paidOnly });
    if (typeof window.toast === 'function') window.toast('Modelo Excel oficial ' + (paidOnly ? 'vetado' : 'normal') + ' exportado com ' + group.alunos.length + ' aluno(s).', 'success');
  }


  async function exportAllGroups(tri) {
    const [students, notes] = await Promise.all([window.getAllAlunosAno(), window.getAllNotasAno()]);
    const groups = makeGroupMap(students);
    if (!groups.length) throw new Error('Não existem turmas com alunos para exportar.');
    const template = await loadTemplate();
    const zip = await window.JSZip.loadAsync(await template.zip.generateAsync({type:'uint8array'}));
    const parser = new DOMParser();
    const originalSheet = await zip.file('xl/worksheets/sheet1.xml').async('text');
    const workbookDoc = parser.parseFromString(await zip.file('xl/workbook.xml').async('text'),'application/xml');
    const relsPath = 'xl/_rels/workbook.xml.rels';
    const relsDoc = parser.parseFromString(await zip.file(relsPath).async('text'),'application/xml');
    const typesDoc = parser.parseFromString(await zip.file('[Content_Types].xml').async('text'),'application/xml');
    removeCalcChain(zip,workbookDoc,relsDoc,typesDoc);
    if (workbookDoc.querySelector('parsererror') || relsDoc.querySelector('parsererror') || typesDoc.querySelector('parsererror')) {
      throw new Error('O modelo Excel contém XML inválido nas relações do livro.');
    }

    const sheets = workbookDoc.getElementsByTagName('sheets')[0];
    const relationships = relsDoc.documentElement;
    const overridesNode = typesDoc.documentElement;
    if (!sheets || !relationships || !overridesNode) {
      throw new Error('O modelo Excel não contém a estrutura necessária para criar as folhas.');
    }

    const PACKAGE_REL_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';
    const DOCUMENT_REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const CONTENT_TYPES_NS = 'http://schemas.openxmlformats.org/package/2006/content-types';
    const sheetRelType = DOCUMENT_REL_NS + '/worksheet';
    const sheetContentType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml';

    // Remover apenas as relações/declarações das folhas originais. Relações de
    // estilos, tema, propriedades e outros componentes do modelo são preservadas.
    for (const rel of Array.from(relationships.children)) {
      if ((rel.getAttribute('Type') || '') === sheetRelType) relationships.removeChild(rel);
    }
    for (const override of Array.from(overridesNode.children)) {
      if (/^\/xl\/worksheets\/sheet\d+\.xml$/i.test(override.getAttribute('PartName') || '')) {
        overridesNode.removeChild(override);
      }
    }
    while (sheets.firstChild) sheets.removeChild(sheets.firstChild);

    // Os rId das folhas têm de ser únicos no workbook.xml.rels e não podem
    // colidir com rId de styles.xml, theme, sharedStrings ou outros componentes.
    let nextRelationshipNumber = Array.from(relationships.children).reduce((max, rel) => {
      const match = /^rId(\d+)$/i.exec(rel.getAttribute('Id') || '');
      return match ? Math.max(max, Number(match[1])) : max;
    }, 0);

    let sheetIndex=0;
    const usedNames=new Set(),styleCache={fonts:new Map(),styles:new Map()};
    for(const group of groups){
      if(!group.disciplinas.length)continue;
      if(group.disciplinas.length>12)throw new Error('A turma '+group.classe+' / '+group.turma+' tem mais de 12 disciplinas.');
      sheetIndex++;
      const baseName=('P'+group.classe+group.turma).replace(/[^A-Za-z0-9_]/g,'').slice(0,31)||('Pauta'+sheetIndex);
      let sheetName=baseName,suffix=2;
      while(usedNames.has(sheetName)){const tail='_'+suffix++;sheetName=baseName.slice(0,31-tail.length)+tail;}
      usedNames.add(sheetName);
      const sheetDoc=parser.parseFromString(originalSheet,'application/xml'),sheetTemplate={...template,sheetDoc};
      if(sheetDoc.querySelector('parsererror'))throw new Error('A folha original do modelo Excel contém XML inválido.');
      const extraRows=expandWorksheetRows(sheetDoc,sheetTemplate,group.alunos.length);
      updateWorkbookPrintArea(workbookDoc,sheetIndex-1,sheetName,80+extraRows);
      const negativeRefs=[],positiveRefs=[],statusBlueRefs=[],statusRedRefs=[],mftBlueRefs=[],mftRedRefs=[],boldRefs=[],overrides=groupOverridesExport(group,tri,notes,true,schoolInfo(),negativeRefs,positiveRefs,statusBlueRefs,statusRedRefs,mftBlueRefs,mftRedRefs,null,boldRefs);
      Object.entries(overrides).forEach(([ref,value])=>setXlsxCell(sheetDoc,ref,value,sheetTemplate));
      stripConditionalFormatting(sheetDoc);
      applyNoteCellStyles(sheetDoc,template.stylesDoc,negativeRefs,sheetTemplate,styleCache,'FFFF0000',true);
      applyNoteCellStyles(sheetDoc,template.stylesDoc,positiveRefs,sheetTemplate,styleCache,'FF0000FF',true);applyCellBoldStyles(sheetDoc,template.stylesDoc,boldRefs, {fonts:styleCache.fonts, get:ref=>styleCache.styles.get(ref), set:(ref,value)=>styleCache.styles.set(ref,value)});applyNoteCellStyles(sheetDoc,template.stylesDoc,statusBlueRefs,sheetTemplate,styleCache,'FF0000FF',true);applyNoteCellStyles(sheetDoc,template.stylesDoc,statusRedRefs,sheetTemplate,styleCache,'FFFF0000',true);applyNoteCellStyles(sheetDoc,template.stylesDoc,mftBlueRefs,sheetTemplate,styleCache,'FF0000FF',true);applyNoteCellStyles(sheetDoc,template.stylesDoc,mftRedRefs,sheetTemplate,styleCache,'FFFF0000',true);
      applyCellHorizontalAlignment(sheetDoc,template.stylesDoc,['B'+(80+Math.max(0,group.alunos.length-60))],new Map());
      applyWorksheetMerges(sheetDoc,template.merges);
      applyCellHorizontalAlignment(sheetDoc,template.stylesDoc,['A7'],new Map());
      zip.file('xl/worksheets/sheet'+sheetIndex+'.xml',new XMLSerializer().serializeToString(sheetDoc));

      const relationshipId='rId'+(++nextRelationshipNumber);
      const relationship=relsDoc.createElementNS(PACKAGE_REL_NS,'Relationship');
      relationship.setAttribute('Id',relationshipId);
      relationship.setAttribute('Type',sheetRelType);
      relationship.setAttribute('Target','worksheets/sheet'+sheetIndex+'.xml');
      relationships.appendChild(relationship);

      const override=typesDoc.createElementNS(CONTENT_TYPES_NS,'Override');
      override.setAttribute('PartName','/xl/worksheets/sheet'+sheetIndex+'.xml');
      override.setAttribute('ContentType',sheetContentType);
      overridesNode.appendChild(override);

      const sheet=workbookDoc.createElementNS(NS,'sheet');
      sheet.setAttribute('name',sheetName);
      sheet.setAttribute('sheetId',String(sheetIndex));
      sheet.setAttributeNS(DOCUMENT_REL_NS,'r:id',relationshipId);
      sheets.appendChild(sheet);

      const templateRels=template.zip.file('xl/worksheets/_rels/sheet1.xml.rels');
      if(templateRels)zip.file('xl/worksheets/_rels/sheet'+sheetIndex+'.xml.rels',await templateRels.async('uint8array'));
    }
    if (!sheetIndex) throw new Error('Não existem pautas válidas para exportar.');

    // Verificação estrutural antes de entregar o ficheiro ao utilizador.
    const relationIds=new Set();
    for(const rel of Array.from(relationships.children)){
      const id=rel.getAttribute('Id');
      if(!id||relationIds.has(id))throw new Error('O modelo Excel contém identificadores de relação duplicados: '+(id||'(vazio)')+'.');
      relationIds.add(id);
    }
    const sheetNodes=Array.from(sheets.children);
    if(sheetNodes.length!==sheetIndex)throw new Error('A validação do livro Excel detectou uma quantidade inesperada de folhas.');
    for(const sheet of sheetNodes){
      const id=sheet.getAttributeNS(DOCUMENT_REL_NS,'id');
      if(!id||!relationIds.has(id))throw new Error('A folha '+sheet.getAttribute('name')+' não tem uma relação válida no livro Excel.');
    }

    zip.file('xl/styles.xml',new XMLSerializer().serializeToString(template.stylesDoc));
    zip.file('xl/workbook.xml',new XMLSerializer().serializeToString(workbookDoc));
    zip.file(relsPath,new XMLSerializer().serializeToString(relsDoc));
    zip.file('[Content_Types].xml',new XMLSerializer().serializeToString(typesDoc));
    const blob = await zip.generateAsync({type:'blob',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
    const url=URL.createObjectURL(blob), anchor=document.createElement('a');
    anchor.href=url;
    anchor.download='Todas_as_Pautas_Trimestrais_' + tri + 'T_' + String((typeof S!=='undefined'?S.ano:window.S?.ano)||'').replace(/[^a-z0-9_-]+/gi,'_') + '.xlsx';
    document.body.appendChild(anchor); anchor.click(); anchor.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1500);
    if(typeof window.toast==='function') window.toast(sheetIndex + ' pauta(s) exportada(s) para um único ficheiro Excel.','success');
  }

  async function run(all, paidOnly) {
    if(busy) return;
    const user=typeof currentUser!=='undefined'?currentUser:window.currentUser;
    const kind=paidOnly?'vetada':'normal';
    const aplicarVetacao = !!paidOnly && localStorage.getItem(window._sgeProjectStorageKey('sge_adm_vetacao_financeira')) !== 'false';
    if(!user || (user.role!=='admin' && !(user.role==='teacher' && window.SGEFinancialMap && window.SGEFinancialMap.canExport(kind)))) {
      if(typeof window.toast==='function') window.toast('A exportação desta pauta não está autorizada pelo Administrador VIP.','error');
      return;
    }
    const tri=Number($('pt-tri')?.value||1);
    if(![1,2,3].includes(tri)) throw new Error('O trimestre seleccionado não é válido.');
    if (!all) {
      busy = true;
      try { await exportSelected(tri, aplicarVetacao);
        if (paidOnly && !aplicarVetacao && typeof window.toast === 'function') window.toast('Vetação desactivada: pauta exportada sem restrições financeiras.','info'); }
      catch (err) { console.error('[Pauta Trimestral Modelo] Falha na exportação:', err); if (typeof window.toast === 'function') window.toast(err.message || 'Falha ao exportar o modelo Excel.', 'error'); }
      finally { busy = false; }
      return;
    }
    if (all) {
      busy = true;
      try { await exportAllGroups(tri); }
      catch (err) { console.error('[Pauta Trimestral Modelo] Falha na exportação de todas as pautas:', err); if (typeof window.toast === 'function') window.toast(err.message || 'Falha ao exportar todas as pautas.', 'error'); }
      finally { busy = false; }
      return;
    }
    const win=window.open('','_blank','width=1100,height=900');
    if(!win){if(typeof window.toast==='function')window.toast('Permita janelas pop-up para imprimir.','warning');return;}
    busy=true;
    try{
      win.document.write('<!doctype html><html lang="pt"><body style="font:14px Arial;padding:24px">A preparar o modelo oficial da pauta trimestral…</body></html>');
      const [students,notes]=await Promise.all([window.getAllAlunosAno(),window.getAllNotasAno()]);
      const groups=makeGroupMap(students);
      if(!all){
        const c=$('pt-cls')?.value||'',t=$('pt-trm')?.value||'';
        if(!c||!t) throw new Error('Seleccione a classe e a turma antes de imprimir.');
        const group=groups.find(g=>g.classe===c&&g.turma===t);
        if(!group) throw new Error('Não existem alunos nesta classe e turma.');
        await printGroups(win,[group],tri,notes,blockedStudentIds);
      }else{
        await printGroups(win,groups,tri,notes);
      }
      if(typeof window.logAction==='function') window.logAction('impressao','pautastrim',(all?'Imprimiu todas as pautas':'Imprimiu pauta trimestral')+' · '+tri+'º trimestre',{trimestre:tri,turmas:all?groups.length:1,alunos:all?groups.reduce((n,g)=>n+g.alunos.length,0):groups.find(g=>g.classe===$('pt-cls')?.value&&g.turma===$('pt-trm')?.value)?.alunos.length||0});
    }catch(err){
      try{win.close();}catch(_){}
      console.error('[Pauta Trimestral Modelo] Falha:',err);
      if(typeof window.toast==='function')window.toast(err.message||'Falha ao preparar as pautas.','error');
    }finally{busy=false;}
  }
  function bind() {
    const printButton=$('btn-print-pt'),allButton=$('btn-print-all-pt');
    if(!printButton||!allButton)return;
    document.addEventListener('click',function(event){
      const target=event.target?.closest?.('#btn-print-pt,#btn-print-all-pt,#btn-print-pt-vetado');
      if(!target)return;
      event.preventDefault();event.stopPropagation();event.stopImmediatePropagation();
      run(target.id==='btn-print-all-pt', target.id==='btn-print-pt-vetado').catch(err=>{
        console.error('[Pauta Trimestral Modelo]',err);
        if(typeof window.toast==='function')window.toast(err.message||'Falha ao imprimir.','error');
      });
    },true);
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',bind,{once:true});
  else bind();
  window.SGEPautaTrimestralPrint={exportar:()=>run(false,false),exportarVetada:()=>run(false,true),exportarTodas:()=>run(true,false)};
})();
