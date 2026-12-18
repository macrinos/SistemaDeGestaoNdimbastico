/* Parser operacional de livros XLSM.
 * Apenas leitura: não grava em IndexedDB, Supabase ou ficheiros de origem.
 * Não executa macros VBA. Retorna dados normalizados, proveniência e propostas
 * de reconciliação para revisão/preview antes de qualquer operação de escrita.
 */
(function(root,factory){
  const api=factory();
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  if(root)root.AcademicOperationalXLSM=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';

  const norm=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'')
    .toLocaleLowerCase('pt-PT').replace(/[^a-z0-9]+/g,' ').trim().replace(/\s+/g,' ');
  const text=value=>value==null?'':String(value).trim();
  const CLASS_CODES=['7','8','9','EJA1','EJA2'];
  const DISCIPLINES=[
    ['lingua_portuguesa','Língua Portuguesa',['lingua portuguesa','portugues','l port','l.port']],
    ['lingua_estrangeira','Língua Estrangeira',['lingua estrangeira','ingles','frances']],
    ['matematica','Matemática',['matematica','mat.']],
    ['biologia','Biologia',['biologia','bio.']],
    ['fisica','Física',['fisica','fis.']],
    ['quimica','Química',['quimica','qui.']],
    ['geografia','Geografia',['geografia','geo.']],
    ['historia','História',['historia','hist.']],
    ['educacao_fisica','Educação Física',['educacao fisica','ed. fisica']],
    ['educacao_moral_civica','Educação Moral e Cívica',['educacao moral','moral e civica','e.m.c','emc']],
    ['educacao_visual_plastica','Educação Visual e Plástica',['educacao visual','visual e plastica','e.v.p','evp']],
    ['educacao_laboral','Educação Laboral',['educacao laboral','ed. laboral']],
    ['empreendedorismo','Empreendedorismo',['empreendedorismo']]
  ];
  const FORMULA_PROFILES={
    '2024/2025':{
      '7':'AY2425_REG7','8':'AY2425_REG8','EJA1':'AY2425_EJA1','9':'AY2425_REG9','EJA2':'AY2425_EJA2'
    },
    '2025/2026':{
      '7':'AY2526_REG7','8':'AY2526_REG8','EJA1':'AY2526_EJA1','9':'AY2526_REG9','EJA2':'AY2526_EJA2'
    }
  };
  const normalizeClass=value=>{
    const n=norm(value);
    if(/eja/.test(n))return /2/.test(n)?'EJA2':'EJA1';
    const m=n.match(/(?:^|\s)(7|8|9)(?:a|o)?(?:\s|$)/);
    return m?m[1]:'';
  };
  function inferMetadata(fileName){
    const n=String(fileName||'');
    const source_class_code=/\bEJA\s*1\b|1[ºo]?\s*Ano\s*EJA/i.test(n)?'EJA1':
      /\bEJA\s*2\b|2[ºo]?\s*Ano\s*EJA/i.test(n)?'EJA2':
      /\b7\s*[ªaº]?\s*(?:Classe)?/i.test(n)?'7':
      /\b8\s*[ªaº]?\s*(?:Classe)?/i.test(n)?'8':
      /\b9\s*[ªaº]?\s*(?:Classe)?/i.test(n)?'9':'';
    const year=n.match(/(20\d{2})\s*(?:a|até|[-_/])\s*(20\d{2})/i);
    const group=(n.match(/\b([A-R])\s*[-_]/i)||[])[1]||'';
    const shift=/manha|manhã/i.test(n)?'Manhã':/tarde/i.test(n)?'Tarde':/noite/i.test(n)?'Noite':'';
    return {source_class_code,source_school_year:year?year[1]+'/'+year[2]:'',source_group:group.toUpperCase(),source_shift:shift};
  }
  function classifyDiscipline(value,learningPath){
    const n=norm(value);
    if(!n)return null;
    if(n==='fisica')return {code:'fisica',name:'Física',variant:'',applicable:true};
    if(n==='ed fisica'||n==='educacao fisica')return {code:'educacao_fisica',name:'Educação Física',variant:'',applicable:learningPath!=='eja'};
    for(const [code,name,aliases] of DISCIPLINES){
      if(!aliases.some(alias=>n===norm(alias)||n.includes(norm(alias))))continue;
      if(code==='lingua_estrangeira'){
        const variant=/frances/.test(n)?'frances':/ingles/.test(n)?'ingles':'';
        return {code,name:variant==='frances'?'Língua Francesa':variant==='ingles'?'Língua Inglesa':name,variant,applicable:true};
      }
      if(code==='empreendedorismo'&&learningPath!=='eja')return null;
      if(learningPath==='eja'&&(code==='educacao_laboral'||code==='empreendedorismo'))return {code:'educacao_laboral_empreendedorismo',name:'Educação Laboral e Empreendedorismo',variant:'',applicable:true};
      return {code,name,variant:'',applicable:!(code==='educacao_fisica'&&learningPath==='eja')};
    }
    return null;
  }
  function classifyGradeType(value){
    const n=norm(String(value??'').replace(/[₁]/g,'1').replace(/[₂]/g,'2').replace(/[₃]/g,'3')).replace(/\s/g,'');
    const m=n.match(/^(mac|npt|npp|np|mt|mfd|mf|ne|rec|final)([123])?$/);
    if(m)return m[1].toUpperCase()+(m[2]||'');
    if(/mediafinaldisciplina|mediafinaldoano|^mf$/.test(n))return 'MFD';
    if(/notadeexame|notaexame|^exame$/.test(n))return 'NE';
    if(/recuperacao/.test(n))return 'REC';
    if(/media.*1.*tri|^1.*trimestre$/.test(n))return 'MT1';
    if(/media.*2.*tri|^2.*trimestre$/.test(n))return 'MT2';
    if(/media.*3.*tri|^3.*trimestre$/.test(n))return 'MT3';
    return '';
  }
  function roundSystemGrade(value){const n=Number(value);return Number.isFinite(n)?Math.max(0,Math.min(20,Math.floor(n+0.5))):null;}
  function parseGradeValue(cell){
    if(!cell)return null;
    const v=cell.v;
    if(typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=20)return v;
    if(typeof v==='string'){
      const s=v.trim().replace(',','.');
      if(s!==''&&/^\d+(?:\.\d+)?$/.test(s)){const n=Number(s);return n>=0&&n<=20?n:null;}
    }
    return null;
  }
  function decodeCell(address){
    const m=String(address||'').match(/^([A-Z]+)(\d+)$/i);
    if(!m)return null;
    let c=0;for(const ch of m[1].toUpperCase())c=c*26+ch.charCodeAt(0)-64;
    return {r:Number(m[2])-1,c:c-1};
  }
  function encodeCell(point){
    let n=point.c+1,s='';
    while(n){const r=(n-1)%26;s=String.fromCharCode(65+r)+s;n=Math.floor((n-1)/26);}
    return s+(point.r+1);
  }
  function gridFor(sheet){
    const cells=Object.keys(sheet||{}).filter(k=>k[0]!=='!'),points=cells.map(decodeCell).filter(Boolean);
    if(!points.length)return [];
    const max=Math.max(...points.map(p=>p.r)),rows=Array.from({length:max+1},()=>[]);
    for(const address of cells){const p=decodeCell(address);if(p&&sheet[address]&&(sheet[address].v!=null||sheet[address].f||sheet[address].w!=null))rows[p.r][p.c]=sheet[address];}
    return rows;
  }
  function cellText(cell){return text(cell?.w??cell?.v);}
  function isStudentName(value){
    const s=text(value),n=norm(s);
    if(s.length<5||s.length>120||/\d/.test(s))return false;
    if(s.split(/\s+/).filter(Boolean).length<2)return false;
    if(/^(nome|nome completo|nome do aluno|aluno|aluna|total|media|pauta final|lista dos alunos|classificacao|situacao|observacao)$/.test(n))return false;
    if(/\b(colegio|escola|republica|governo|ministerio|direccao|direcao|ano lectivo|pauta|turma|classe|director|professor|assinatura|conselho de notas)\b/.test(n))return false;
    if(/^(aprovado|reprovado|transita|nao transita|apto|nao apto|desistente)$/.test(n))return false;
    return true;
  }
  function sheetHeaderRows(grid,learningPath,sheet){
    let bestName=-1,bestScore=0;
    for(let r=0;r<Math.min(grid.length,45);r++){
      const row=grid[r]||[];let score=0;
      row.forEach(c=>{if(classifyDiscipline(cellText(c),learningPath))score++;});
      if(score>bestScore){bestScore=score;bestName=r;}
    }
    let bestGrade=-1,gradeScore=0;
    for(let r=0;r<Math.min(grid.length,45);r++){
      let score=0;(grid[r]||[]).forEach(c=>{if(classifyGradeType(cellText(c)))score++;});
      if(score>gradeScore){gradeScore=score;bestGrade=r;}
    }
    return {disciplineRow:bestName,gradeRow:bestGrade};
  }
  function mergedHeader(sheet,row,col){
    const direct=sheet[encodeCell({r:row,c:col})];
    if(direct&&(direct.v!=null||direct.w!=null))return direct;
    const merge=(sheet['!merges']||[]).find(m=>row>=m.s.r&&row<=m.e.r&&col>=m.s.c&&col<=m.e.c);
    return merge?sheet[encodeCell({r:merge.s.r,c:merge.s.c})]:null;
  }
  function findHeaderColumn(grid,aliases){
    for(let r=0;r<Math.min(grid.length,45);r++){
      const row=grid[r]||[];
      for(let c=0;c<row.length;c++){
        const n=norm(cellText(row[c]));
        if(aliases.some(a=>n===norm(a)||n.startsWith(norm(a))))return {row:r,col:c};
      }
    }
    return null;
  }
  function normalizeBirthDate(value,displayValue){
    if(value instanceof Date&&!Number.isNaN(value.getTime()))return value.toISOString().slice(0,10);
    if(typeof value==='number'&&Number.isFinite(value)){
      const date=new Date(Date.UTC(1899,11,30)+value*86400000);
      return Number.isNaN(date.getTime())?'':date.toISOString().slice(0,10);
    }
    const raw=text(displayValue||value);
    let m=raw.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/);
    if(m)return m[3]+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0');
    m=raw.match(/^(\d{4})-(\d{2})-(\d{2})/);return m?m[1]+'-'+m[2]+'-'+m[3]:'';
  }
  function extractRosterSheet(sheetName,sheet,metadata){
    const grid=gridFor(sheet),learningPath=/EJA/.test(metadata.source_class_code)?'eja':'regular';
    const nameHeader=findHeaderColumn(grid,['Nome completo','Nome do aluno','Nome']);
    const rows=[];
    if(nameHeader){
      const headerRow=nameHeader.row,nameCol=nameHeader.col;
      const orderHeader=findHeaderColumn(grid,['N.º','Nº','Número','Ord.','Ordem']);
      const enrollmentHeader=findHeaderColumn(grid,['Matrícula','N.º matrícula','Nº matrícula','Número de matrícula']);
      const processHeader=findHeaderColumn(grid,['Nº processo','N.º processo','Número de processo','Processo']);
      const ageHeader=findHeaderColumn(grid,['Idade']);
      const sexHeader=findHeaderColumn(grid,['Género','Genero','Sexo']);
      const languageHeader=findHeaderColumn(grid,['Opção de língua','Língua estrangeira','Língua']);
      const birthHeader=findHeaderColumn(grid,['Data de nascimento','Nascimento']);
      const inferredEnrollmentCol=orderHeader&&orderHeader.col+1!==nameCol&&orderHeader.col+1!==processHeader?.col?orderHeader.col+1:-1;
      const enrollmentCol=enrollmentHeader?.col??inferredEnrollmentCol;
      const processCol=processHeader?.col??-1;
      for(let r=headerRow+1;r<grid.length;r++){
        const row=grid[r]||[],name=cellText(row[nameCol]);
        if(!isStudentName(name))continue;
        const age=ageHeader?Number(cellText(row[ageHeader.col]).replace(',','.')):null;
        const birth=birthHeader?row[birthHeader.col]?.v:null;
        const sex=sexHeader?cellText(row[sexHeader.col]):'';
        const language=languageHeader?cellText(row[languageHeader.col]):'';
        const statusHeader=findHeaderColumn(grid,['Situação','Situacao','Estado']);
        const statusText=(statusHeader?cellText(row[statusHeader.col]):'')||row.map(cellText).find(value=>/desist/i.test(norm(value)))||'';
        const sourceStatus=/desist/i.test(norm(statusText))?'desistente':'';
        rows.push({
          source_full_name:name,source_name_normalized:norm(name).toUpperCase(),
          source_status:sourceStatus,
          source_order_number:orderHeader?cellText(row[orderHeader.col]):'',
          source_process_number:processCol>=0?cellText(row[processCol]):'',
          source_enrollment_number:enrollmentCol>=0?cellText(row[enrollmentCol]):'',
          source_age:Number.isFinite(age)&&age>0?age:null,
          source_birth_date:normalizeBirthDate(birth,cellText(row[birthHeader?.col])),
          source_sex:/^f/i.test(sex)?'F':/^m/i.test(sex)?'M':'',
          foreign_language:/fran/i.test(language)?'frances':/ingl/i.test(language)?'ingles':'',
          source_sheet:sheetName,source_row:r+1,
          source_cells:{name:encodeCell({r,c:nameCol}),process:processCol>=0?encodeCell({r,c:processCol}):'',enrollment:enrollmentCol>=0?encodeCell({r,c:enrollmentCol}):'',age:ageHeader?encodeCell({r,c:ageHeader.col}):'',sex:sexHeader?encodeCell({r,c:sexHeader.col}):''},
          raw_nominal_data:{name,age:Number.isFinite(age)?age:null,sex,language,status:statusText,process:processCol>=0?cellText(row[processCol]):'',enrollment:enrollmentCol>=0?cellText(row[enrollmentCol]):''}
        });
      }
    }
    return rows;
  }
  function getNameColumns(grid){
    const hits=[];
    for(let r=0;r<Math.min(grid.length,45);r++)(grid[r]||[]).forEach((cell,c)=>{
      const n=norm(cellText(cell));
      if(['nome','nome do aluno','nome completo','aluno'].includes(n))hits.push({row:r,col:c});
    });
    return hits;
  }
  function detectPeriodForColumn(sheet,col,firstDataRow){
    for(let r=Math.max(0,firstDataRow-12);r<firstDataRow;r++){
      const n=norm(cellText(mergedHeader(sheet,r,col)));
      if(!n)continue;
      if(/(?:^|\s)1(?:o|a)?\s*(?:tri|trimestre)|primeiro trimestre/.test(n))return '1';
      if(/(?:^|\s)2(?:o|a)?\s*(?:tri|trimestre)|segundo trimestre/.test(n))return '2';
      if(/(?:^|\s)3(?:o|a)?\s*(?:tri|trimestre)|terceiro trimestre/.test(n))return '3';
    }
    return '';
  }
  function extractGradeRows(sheetName,sheet,metadata,kind){
    const grid=gridFor(sheet),learningPath=/EJA/.test(metadata.source_class_code)?'eja':'regular';
    const disciplineFromSheet=classifyDiscipline(sheetName,learningPath);
    const header=sheetHeaderRows(grid,learningPath,sheet);
    const nameHeaders=getNameColumns(grid);
    const nameHeader=nameHeaders.sort((a,b)=>a.row-b.row)[0];
    let nameCol=nameHeader?.col??2,firstDataRow=nameHeader?nameHeader.row+1:15;
    if(nameHeader&&nameHeader.row>25)firstDataRow=16;
    const hasExplicitMFD=grid.slice(0,Math.min(grid.length,Math.max(1,firstDataRow+1))).some(row=>(row||[]).some(cell=>classifyGradeType(cellText(cell))==='MFD'));
    const rows=[];
    const maxColumns=Math.max(0,...grid.slice(0,firstDataRow+1).map(row=>row.length));
    for(let r=firstDataRow;r<grid.length;r++){
      const row=grid[r]||[],name=cellText(row[nameCol]);
      if(!isStudentName(name))continue;
      const grades=[];
      for(let c=0;c<maxColumns;c++){
        const cell=row[c]||null;
        let discipline=disciplineFromSheet;
        if(header.disciplineRow>=0&&!disciplineFromSheet)discipline=classifyDiscipline(cellText(mergedHeader(sheet,header.disciplineRow,c)),learningPath)||discipline;
        if(!discipline)continue;
        let type='';
        if(header.gradeRow>=0)type=classifyGradeType(cellText(mergedHeader(sheet,header.gradeRow,c)));
        const period=detectPeriodForColumn(sheet,c,firstDataRow);
        if(period&&/^(MAC|NPT|NPP|NP|MT)[123]?$/.test(type))type=type.replace(/[123]$/,'')+period;
        if(type==='MF'&&kind!=='final'&&!hasExplicitMFD)type='MFD';
        if(!type){
          // Rótulos de componentes podem estar em linhas diferentes do cabeçalho curricular.
          for(let hr=Math.max(0,firstDataRow-8);hr<firstDataRow;hr++){
            type=classifyGradeType(cellText(mergedHeader(sheet,hr,c)));
            if(type)break;
          }
        }
        if(type==='MF'&&kind!=='final'&&!hasExplicitMFD)type='MFD';
        if(!type)continue;
        const value=cell?parseGradeValue(cell):null;
        if(value===null&&cell&&cell.v!=null&&cell.v!=='')continue;
        const formula=cell?.f?String(cell.f):'';
        grades.push({
          discipline_code:discipline.code,discipline_name:discipline.name,discipline_variant:discipline.variant||'',
          grade_type:type,grade_value:value===null?null:roundSystemGrade(value),source_grade_value:value,raw_value:cell?.v??null,raw_formula:formula,
          is_blank:value===null,source_sheet:sheetName,source_row:r+1,source_cell:encodeCell({r,c}),
          is_applicable:discipline.applicable!==false
        });
      }
      if(grades.length)rows.push({source_full_name:name,source_name_normalized:norm(name).toUpperCase(),source_order_number:cellText(row[nameCol-1]),source_sheet:sheetName,source_row:r+1,grades});
    }
    // Alguns livros antigos têm a primeira linha de alunos preenchida manualmente,
    // enquanto as linhas seguintes usam fórmulas. Inferimos apenas fórmulas
    // relativas à mesma linha quando o mesmo padrão aparece repetidamente.
    const templates=new Map();
    const firstStudentRow=rows.length?Math.min(...rows.map(row=>Number(row.source_row)||Infinity)):null;
    for(const row of rows)for(const grade of row.grades){
      if(!grade.raw_formula||!grade.source_cell)continue;
      const sourceRow=Number(grade.source_row),refs=formulaRefs(grade.raw_formula);
      if(!refs.length||!refs.every(ref=>Number(ref.match(/\d+$/)?.[0])===sourceRow))continue;
      const column=String(grade.source_cell).replace(/\d+$/,'');
      const key=[grade.discipline_code,grade.discipline_variant||'',grade.grade_type,column].join('|');
      const pattern=grade.raw_formula.replace(/(\$?[A-Z]{1,3}\$?)\d+/g,(_,prefix)=>prefix+'{ROW}');
      const current=templates.get(key);
      if(!current)templates.set(key,{pattern,count:1});
      else if(current.pattern===pattern)current.count++;
    }
    for(const row of rows)for(const grade of row.grades){
      if(grade.raw_formula||!grade.source_cell||Number(grade.source_row)!==firstStudentRow)continue;
      const column=String(grade.source_cell).replace(/\d+$/,'');
      const key=[grade.discipline_code,grade.discipline_variant||'',grade.grade_type,column].join('|');
      const template=templates.get(key);
      if(template?.count>=2){
        grade.raw_formula=template.pattern.replace(/\{ROW\}/g,String(grade.source_row));
        grade.formula_inferred=true;
      }
    }
    return rows;
  }
  function extractFinalRows(buffer,fileName,metadata,XLSX,workbook){
    const finalClass=['9','EJA2'].includes(metadata.source_class_code);
    const history=finalClass?null:(typeof window!=='undefined'?window.AcademicHistoryXLSM:null);
    if(history&&typeof history.parseWorkbookBuffer==='function'){
      const parsed=history.parseWorkbookBuffer(buffer,fileName,metadata);
      return parsed.rows.map(row=>({
        source_full_name:row.source_full_name,source_name_normalized:row.source_name_normalized,
        source_order_number:row.source_order_number||'',source_sheet:row.source_sheet,source_row:row.source_row,
        final_status:row.raw_student_data?.final_status||'',foreign_language:row.raw_student_data?.foreign_language||'',
        grades:(row.raw_student_data?.grades||[]).map(g=>({...g,source_grade_value:g.grade_value,grade_value:roundSystemGrade(g.grade_value),raw_formula:g.raw_formula||''})),
        raw_final_data:row.raw_student_data||{}
      }));
    }
    const name=workbook.SheetNames.find(s=>norm(s).replace(/[^a-z]/g,'')==='pautafinal');
    if(!name)throw new Error('O livro não contém uma folha Pauta Final reconhecível.');
    const sheet=workbook.Sheets[name],grid=gridFor(sheet),learningPath=/EJA/.test(metadata.source_class_code)?'eja':'regular';
    const headers=sheetHeaderRows(grid,learningPath,sheet);
    if(headers.disciplineRow<0||headers.gradeRow<0)throw new Error('Cabeçalhos de disciplina/classificação não reconhecidos na Pauta Final.');
    const names=getNameColumns(grid),nameHeader=names.sort((a,b)=>a.row-b.row)[0];
    if(!nameHeader)throw new Error('Coluna de nomes não encontrada na Pauta Final.');
    const rows=[];
    for(let r=nameHeader.row+1;r<grid.length;r++){
      const row=grid[r]||[],studentName=cellText(row[nameHeader.col]);if(!isStudentName(studentName))continue;
      const grades=[];
      for(let c=0;c<row.length;c++){
        const d=classifyDiscipline(cellText(mergedHeader(sheet,headers.disciplineRow,c)),learningPath);
        const t=classifyGradeType(cellText(mergedHeader(sheet,headers.gradeRow,c)));
        const v=parseGradeValue(row[c]);if(!d||!t||v===null)continue;
        grades.push({discipline_code:d.code,discipline_name:d.name,discipline_variant:d.variant||'',grade_type:t,grade_value:roundSystemGrade(v),source_grade_value:v,raw_value:row[c].v,raw_formula:row[c].f||'',source_sheet:name,source_row:r+1,source_cell:encodeCell({r,c}),is_applicable:d.applicable!==false});
      }
      const status=norm(row.map(cellText).join(' '));
      rows.push({source_full_name:studentName,source_name_normalized:norm(studentName).toUpperCase(),source_order_number:cellText(row[nameHeader.col-1]),source_sheet:name,source_row:r+1,grades,final_status:/nao transita|nao apto|nao aprovado|reprovado/.test(status)?'reprovado':/transita|aprovado|apto/.test(status)?'aprovado':''});
    }
    return rows;
  }
  function matchStudents(sourceRows,currentStudents,priorStudents){
    const matching=typeof window!=='undefined'?window.AcademicHistoryMatching:null;
    if(!matching||typeof matching.evaluateMatch!=='function')throw new Error('O módulo de correspondência AcademicHistoryMatching não foi carregado.');
    const rawCandidates=[...(Array.isArray(currentStudents)?currentStudents:[]),...(Array.isArray(priorStudents)?priorStudents:[])];
    const candidateMap=new Map();
    for(const raw of rawCandidates){
      if(!raw)continue;
      const payload=raw.data&&typeof raw.data==='object'&&!Array.isArray(raw.data)?{...raw.data,...raw}:raw;
      const identityId=String(payload.academic_student_id||payload.masterId||payload.id||'');
      const candidate={...payload,id:payload.id||identityId,identity_id:identityId,name:payload.name||payload.full_name||payload.nome||payload.data?.nome||'',
        process_number:payload.process_number||payload.processo||'',birth_date:payload.birth_date||payload.dnasc||'',sex:payload.sex||payload.sexo||''};
      const key=identityId||[norm(candidate.name),String(candidate.class_code||candidate.classe||'')].join('|');
      if(key&&!candidateMap.has(key))candidateMap.set(key,candidate);
    }
    const candidates=[...candidateMap.values()];
    const previousYear=year=>{
      const match=String(year||'').match(/^(\d{4})\/(\d{4})$/);
      return match?String(Number(match[1])-1)+'/'+String(Number(match[2])-1):'';
    };
    const previousClasses={
      '7':['7'],'8':['7','8'],'9':['8','9'],'EJA1':['EJA1'],'EJA2':['EJA1','EJA2']
    };
    const isFailed=status=>/(reprov|nao apto|nao transita)/.test(norm(status||''));
    const isApproved=status=>/^(aprovado|apto|transita)$/.test(norm(status||''));
    const candidateSummary=c=>({id:c.student.id,name:c.student.name??c.student.full_name,score:c.score,reason:c.reason,
      class_code:c.student.class_code||c.student.classe||'',turma:c.student.turma||'',
      process_number:c.student.process_number||c.student.processo||'',enrollment_number:c.student.enrollment_number||c.student.matricula||'',
      birth_date:c.student.birth_date||c.student.dnasc||'',sex:c.student.sex||c.student.sexo||'',
      requires_transition_review:!!c.student.requires_transition_review,school_year:c.student.school_year||c.student.anoLectivo||'',match_scope:c.student.match_scope||'',previous_student_id:c.student.previous_student_id||''});
    return sourceRows.map(source=>{
      const sourceClass=normalizeClass(source.source_class_code||source.class_code||'');
      const sourceYear=text(source.source_school_year||source.school_year||'');
      const priorYear=previousYear(sourceYear);
      const allowedPrevious=previousClasses[sourceClass]||[];
      const scopedCandidates=candidates.filter(candidate=>{
        const candidateClass=normalizeClass(candidate.class_code||candidate.classe||candidate.class||'');
        const candidateYear=text(candidate.school_year||candidate.schoolYear||candidate.anoLectivo||'');
        if(!sourceClass||!candidateClass||!sourceYear||!candidateYear)return false;
        if(candidateYear===sourceYear)return candidateClass===sourceClass;
        if(candidateYear!==priorYear||!allowedPrevious.includes(candidateClass))return false;
        if(candidateClass!==sourceClass){
          const status=candidate.final_status||candidate.finalStatus||candidate.situation||'';
          if(!isApproved(status)&&!isFailed(status))return false;
        }
        return true;
      }).map(candidate=>{
        const candidateClass=normalizeClass(candidate.class_code||candidate.classe||candidate.class||'');
        const status=candidate.final_status||candidate.finalStatus||candidate.situation||'';
        return {...candidate,match_scope:candidateYearOf(candidate)===sourceYear?'current_year':'previous_year',
          requires_transition_review:(candidateYearOf(candidate)===priorYear&&candidateClass!==sourceClass&&isFailed(status))||
            (candidateYearOf(candidate)===sourceYear&&normalizeClass(candidate.previous_class_code||'')!==sourceClass&&isFailed(candidate.previous_final_status))};
      });
      const failedProgression=scopedCandidates.some(candidate=>candidate.requires_transition_review);
      const reviewSource={
        name:source.source_full_name,process_number:source.source_process_number,enrollment_number:source.source_enrollment_number,
        birth_date:source.source_birth_date,sex:source.source_sex
      };
      if(source.source_identity_status==='manual_review'){
        const ambiguous=matching.evaluateMatch(reviewSource,scopedCandidates);
        return {...source,match_status:'manual_review',requires_transition_review:false,
          match_candidates:(ambiguous.candidates||[]).map(candidateSummary),
          match_reason:'ambiguous_source_workbook_identity'};
      }
      const result=matching.evaluateMatch(reviewSource,scopedCandidates);
      if(result.decision==='auto_link'){
        if(result.student.requires_transition_review){
          return {...source,match_status:'manual_review',requires_transition_review:true,matched_scope:result.student.match_scope||'previous_year',
            match_candidates:[{student:{...result.student,match_scope:'previous_year'},score:1,reason:'failed_student_appears_promoted'}].map(candidateSummary),
            match_reason:'failed_student_appears_promoted'};
        }
        return {...source,match_status:'auto_matched',requires_transition_review:false,matched_student_id:result.student.id,
          matched_identity_id:result.student.identity_id||result.student.id,
          matched_scope:candidateYearOf(result.student)===sourceYear?'current_year':'previous_year',match_reason:result.reason};
      }
      if(result.decision==='manual_review'){
        const candidatesForReview=(result.candidates||[]);
        return {...source,match_status:'manual_review',requires_transition_review:false,
          match_candidates:candidatesForReview.map(candidateSummary),match_reason:result.reason};
      }
      return {...source,match_status:'new_student',requires_transition_review:false,match_reason:'no_exact_or_review_candidate'};
    });
    function candidateYearOf(candidate){
      return text(candidate.school_year||candidate.schoolYear||candidate.anoLectivo||'');
    }
  }
  function formulaRefs(formula){
    const refs=[];const re=/\$?([A-Z]{1,3})\$?(\d+)/gi;let m;
    while((m=re.exec(String(formula||'')))!==null){const ref=m[1].toUpperCase()+m[2];if(!refs.includes(ref))refs.push(ref);}
    return refs;
  }
  function evaluateFormulaWithValues(formula,valueResolver){
    // Avaliador restrito: aritmética, AVERAGE/SUM/ROUND e referências simples.
    // Não executa JavaScript, macros, funções arbitrárias ou intervalos Excel.
    let s=String(formula||'').replace(/^=/,'').replace(/(?:'[^']+'|[A-Za-z0-9_ ]+)!/g,'').replace(/;/g,',').trim();
    if(!s)return {supported:false,reason:'missing_formula'};
    s=s.replace(/\bAVERAGE\s*\(/gi,'AVG(').replace(/\bSUM\s*\(/gi,'SUM(').replace(/\bROUNDUP\s*\(/gi,'ROUNDUP(').replace(/\bROUNDDOWN\s*\(/gi,'ROUNDDOWN(').replace(/\bROUND\s*\(/gi,'ROUND(');
    if(/[A-Z]{1,3}\d+\s*:\s*[A-Z]{1,3}\d+/i.test(s))return {supported:false,reason:'formula_range_not_supported'};
    let missingRef='';
    s=s.replace(/\$?([A-Z]{1,3})\$?(\d+)/gi,(match,col,row)=>{
      const ref=col.toUpperCase()+row;
      const value=typeof valueResolver==='function'?valueResolver(ref):valueResolver?.[ref];
      if(value===null||value===undefined||!Number.isFinite(Number(value))){missingRef=ref;return '0';}
      return String(Number(value));
    });
    if(missingRef)return {supported:false,reason:'missing_formula_reference:'+missingRef};
    if(/[^0-9+\-*/().,A-Z\s]/i.test(s))return {supported:false,reason:'unsupported_formula_token'};
    const parse=input=>{
      let i=0;
      const skip=()=>{while(/\s/.test(input[i]||''))i++;};
      const expr=()=>{let v=term();skip();while(input[i]==='+'||input[i]==='-'){const op=input[i++],b=term();v=op==='+'?v+b:v-b;skip();}return v;};
      const term=()=>{let v=factor();skip();while(input[i]==='*'||input[i]==='/'){const op=input[i++],b=factor();if(op==='/'&&b===0)throw Error('division_by_zero');v=op==='*'?v*b:v/b;skip();}return v;};
      const factor=()=>{
        skip();
        if(input[i]==='+'){i++;return factor();}
        if(input[i]==='-'){i++;return -factor();}
        if(input[i]==='('){i++;const v=expr();skip();if(input[i++]!==')')throw Error('unclosed_parenthesis');return v;}
        const fn=input.slice(i).match(/^(AVG|SUM|ROUNDUP|ROUNDDOWN|ROUND)\s*\(/i);
        if(fn){
          i+=fn[0].length;const values=[expr()];skip();
          while(input[i]===','){i++;values.push(expr());skip();}
          if(input[i++]!==')')throw Error('unclosed_function');
          const kind=fn[1].toUpperCase();
          if(kind==='SUM')return values.reduce((a,b)=>a+b,0);
          if(kind==='ROUND'||kind==='ROUNDUP'||kind==='ROUNDDOWN'){
            const factor=Math.pow(10,Number(values[1]||0)),scaled=values[0]*factor;
            const rounded=kind==='ROUND'?Math.floor(scaled+0.5):kind==='ROUNDUP'?(scaled<0?Math.floor(scaled):Math.ceil(scaled)):Math.trunc(scaled);
            return rounded/factor;
          }
          return values.reduce((a,b)=>a+b,0)/values.length;
        }
        const num=input.slice(i).match(/^\d+(?:\.\d+)?/);
        if(!num)throw Error('invalid_formula');
        i+=num[0].length;return Number(num[0]);
      };
      const value=expr();skip();if(i<input.length)throw Error('unsupported_formula');return value;
    };
    try{const value=parse(s);return {supported:Number.isFinite(value),value,reason:Number.isFinite(value)?'':'non_finite'};}
    catch(error){return {supported:false,reason:error.message||'formula_error'};}
  }
  function evaluateFormulaAtTarget(formula,target){
    return evaluateFormulaWithValues(formula,()=>Number(target));
  }
  function proposeFormulaCorrection(miniRows,targetRecord,officialValue,options){
    const byCell=new Map();
    for(const grade of (miniRows||[]))if(grade.source_cell)byCell.set(String(grade.source_cell).replace(/\$/g,''),grade);
    const getLeaves=(cell,visited)=>{
      const ref=String(cell||'').replace(/\$/g,'');
      if(!ref||visited.has(ref))return [];
      const grade=byCell.get(ref);if(!grade)return [];
      if(!grade.raw_formula)return [ref];
      const next=new Set(visited);next.add(ref);
      return [...new Set(formulaRefs(grade.raw_formula).flatMap(child=>getLeaves(child,next)))];
    };
    let leaves=[];
    if(options?.period==='3'){
      const directThirdTermInputs=formulaRefs(targetRecord.raw_formula||'')
        .map(ref=>byCell.get(ref))
        .filter(grade=>grade&&['MAC3','NPT3','NPP3','NP3'].includes(grade.grade_type));
      if(directThirdTermInputs.length){
        leaves=[...new Set(directThirdTermInputs.flatMap(grade=>getLeaves(grade.source_cell,new Set())))];
      }else if(targetRecord.grade_type==='MFD'){
        const refs=formulaRefs(targetRecord.raw_formula||'').map(ref=>byCell.get(ref)).filter(Boolean);
        if(refs.some(grade=>/^MT[123]$/.test(grade.grade_type))){
          return {supported:false,reason:'no_independent_mfd_components',corrections:[]};
        }
      }else{
        const mt3=(miniRows||[]).find(g=>g.discipline_code===targetRecord.discipline_code&&
          (g.discipline_variant||'')===(targetRecord.discipline_variant||'')&&g.grade_type==='MT3');
        if(mt3?.source_cell)leaves=getLeaves(mt3.source_cell,new Set());
      }
    }
    if(!leaves.length&&targetRecord.source_cell&&!(options?.period==='3'&&targetRecord.grade_type==='MFD'))leaves=getLeaves(targetRecord.source_cell,new Set());
    leaves=[...new Set(leaves)];
    if(!targetRecord.raw_formula||!leaves.length)return {supported:false,reason:'no_editable_formula_inputs',corrections:[]};
    if(leaves.length>3)return {supported:false,reason:'too_many_formula_inputs',corrections:[]};
    const officialCellValues=options?.officialCellValues instanceof Map?options.officialCellValues:new Map(Object.entries(options?.officialCellValues||{}));
    const evaluateCell=(ref,overrides,stack)=>{
      const key=String(ref).replace(/\$/g,'');
      if(officialCellValues.has(key))return officialCellValues.get(key);
      if(overrides.has(key))return overrides.get(key);
      if(stack.includes(key))return null;
      const grade=byCell.get(key);if(!grade)return null;
      if(!grade.raw_formula)return Number(grade.reconciled_value??grade.source_grade_value??grade.grade_value??0);
      const evaluated=evaluateFormulaWithValues(grade.raw_formula,child=>evaluateCell(child,overrides,[...stack,key]));
      return evaluated.supported?evaluated.value:null;
    };
    const evaluateWithOverrides=overrides=>{
      const evaluated=evaluateFormulaWithValues(targetRecord.raw_formula,ref=>evaluateCell(ref,overrides,[String(targetRecord.source_cell||'')]));
      return evaluated.supported?evaluated.value:null;
    };
    const target=Number(officialValue);
    const targetRounded=roundSystemGrade(target);
    const equalTarget=new Map(leaves.map(ref=>[ref,target]));
    if(roundSystemGrade(evaluateWithOverrides(equalTarget))===targetRounded){
      return {supported:true,method:'equalize_to_official',corrections:leaves.map(ref=>({grade:byCell.get(ref),value:target}))};
    }
    const originals=leaves.map(ref=>Number(byCell.get(ref)?.reconciled_value??byCell.get(ref)?.source_grade_value??byCell.get(ref)?.grade_value??0));
    let best=null;
    const zeroOverrides=new Map(leaves.map(ref=>[ref,0]));
    const intercept=evaluateWithOverrides(zeroOverrides);
    const coefficients=leaves.map(ref=>{
      const overrides=new Map(zeroOverrides);overrides.set(ref,1);
      const value=evaluateWithOverrides(overrides);
      return value===null||intercept===null?null:value-intercept;
    });
    const allOneOverrides=new Map(leaves.map(ref=>[ref,1]));
    const allOne=evaluateWithOverrides(allOneOverrides);
    const linear=intercept!==null&&coefficients.every(Number.isFinite)&&allOne!==null&&
      Math.abs(allOne-(intercept+coefficients.reduce((sum,value)=>sum+value,0)))<1e-7;
    if(linear){
      const pivot=coefficients.reduce((bestIndex,value,index)=>Math.abs(value)>Math.abs(coefficients[bestIndex]??0)?index:bestIndex,0);
      if(Math.abs(coefficients[pivot])>1e-9){
        const otherIndexes=leaves.map((_,i)=>i).filter(i=>i!==pivot);
        const values=Array(leaves.length).fill(0);
        const consider=()=>{
          const remainder=target-intercept-otherIndexes.reduce((sum,i)=>sum+coefficients[i]*values[i],0);
          const exact=remainder/coefficients[pivot];
          const candidates=[Math.floor(exact*10)/10,Math.round(exact*10)/10,Math.ceil(exact*10)/10];
          for(const candidate of [...new Set(candidates)]){
            if(candidate<0||candidate>20)continue;
            values[pivot]=candidate;
            const overrides=new Map(leaves.map((ref,i)=>[ref,values[i]]));
            const evaluated=evaluateWithOverrides(overrides);
            if(evaluated===null||roundSystemGrade(evaluated)!==targetRounded)continue;
            const deltas=values.map((v,i)=>v-originals[i]);
            const score=deltas.reduce((sum,d)=>sum+d*d,0);
            const absolute=deltas.reduce((sum,d)=>sum+Math.abs(d),0);
            if(!best||score<best.score||(score===best.score&&absolute<best.absolute)){
              best={score,absolute,values:[...values]};
            }
          }
        };
        const visit=(position)=>{
          if(position===otherIndexes.length){consider();return;}
          const index=otherIndexes[position];
          for(let step=0;step<=200;step++){values[index]=step/10;visit(position+1);}
        };
        visit(0);
      }
    }
    if(!best)return {supported:false,reason:'no_valid_solution_at_tenth_precision',debug:{leaves,equal_target_value:evaluateWithOverrides(equalTarget),official_target:target,linear},corrections:[]};
    return {supported:true,method:'minimum_change_solver_0_1',corrections:leaves.map((ref,i)=>({grade:byCell.get(ref),value:best.values[i]}))};
  }
  function calculatedCellValue(rows,cell,stack=[],officialCellValues=new Map()){
    const key=String(cell||'').replace(/\$/g,'');
    if(!key||stack.includes(key))return null;
    if(officialCellValues?.has(key))return officialCellValues.get(key);
    const grade=(rows||[]).find(item=>String(item.source_cell||'').replace(/\$/g,'')===key);
    if(!grade)return null;
    if(!grade.raw_formula)return Number(grade.reconciled_value??grade.source_grade_value??grade.grade_value??0);
    const evaluated=evaluateFormulaWithValues(grade.raw_formula,ref=>calculatedCellValue(rows,ref,[...stack,key],officialCellValues));
    return evaluated.supported?evaluated.value:null;
  }
  function reconcileStudentGrades(miniRows,finalRow,profileKey){
    const virtualRows=(miniRows||[]).map(g=>({...g}));
    const miniBySlot=new Map();
    virtualRows.forEach(g=>{
      const key=[g.discipline_code,g.discipline_variant||'',g.grade_type].join('|');
      if(!miniBySlot.has(key))miniBySlot.set(key,[]);
      miniBySlot.get(key).push(g);
    });
    const chooseMiniCandidate=candidates=>{
      if(!candidates?.length)return null;
      return [...candidates].sort((a,b)=>{
        const score=g=>(g.raw_formula?100:0)+(g.formula_inferred?10:0)+
          virtualRows.filter(x=>x.discipline_code===g.discipline_code&&(x.discipline_variant||'')===(g.discipline_variant||'')&&x.source_sheet===g.source_sheet&&/^(MAC|NPT|NPP|NP)[123]$/.test(x.grade_type)).length;
        return score(b)-score(a);
      })[0];
    };
    const official=(finalRow?.grades||[]).filter(g=>['MT1','MT2','MT3','MFD'].includes(g.grade_type))
      .sort((a,b)=>({MT1:1,MT2:2,MT3:3,MFD:4}[a.grade_type]-{MT1:1,MT2:2,MT3:3,MFD:4}[b.grade_type]));
    const results=[];
    const officialCellValuesBySheet=new Map();
    for(const officialGrade of official){
      const key=[officialGrade.discipline_code,officialGrade.discipline_variant||'',officialGrade.grade_type].join('|');
      let mini=chooseMiniCandidate(miniBySlot.get(key));
      if(!mini&&officialGrade.discipline_code==='lingua_estrangeira'){
        const languageCandidates=virtualRows.filter(g=>g.discipline_code==='lingua_estrangeira'&&g.grade_type===officialGrade.grade_type);
        if(languageCandidates.length===1)mini=languageCandidates[0];
      }
      if(!mini){
        results.push({discipline_code:officialGrade.discipline_code,grade_type:officialGrade.grade_type,
          official_value:officialGrade.grade_value,status:'missing_mini_grade',corrections:[]});
        continue;
      }
      if(!officialCellValuesBySheet.has(mini.source_sheet))officialCellValuesBySheet.set(mini.source_sheet,new Map());
      const officialCellValues=officialCellValuesBySheet.get(mini.source_sheet);
      const subjectRows=virtualRows.filter(g=>g.discipline_code===mini.discipline_code&&
        (g.discipline_variant||'')===(mini.discipline_variant||'')&&g.source_sheet===mini.source_sheet);
      const calculatedRaw=mini.raw_formula?calculatedCellValue(subjectRows,mini.source_cell,[],officialCellValues):
        Number(mini.reconciled_value??mini.source_grade_value??mini.grade_value??0);
      const officialRaw=Number(officialGrade.source_grade_value??officialGrade.grade_value);
      const officialRounded=roundSystemGrade(officialGrade.grade_value);
      const calculatedValue=calculatedRaw===null||calculatedRaw===undefined?mini.grade_value:roundSystemGrade(calculatedRaw);
      const rawMatches=Number.isFinite(calculatedRaw)&&Number.isFinite(officialRaw)&&Math.abs(calculatedRaw-officialRaw)<=0.05;
      if(rawMatches&&Number(calculatedValue)===Number(officialRounded)){
        const priorTrimesterCorrections=officialGrade.grade_type==='MFD'&&results.some(item=>
          item.discipline_code===officialGrade.discipline_code&&['MT1','MT2','MT3'].includes(item.grade_type)&&
          item.status==='reconciled_proposal');
        results.push({discipline_code:officialGrade.discipline_code,grade_type:officialGrade.grade_type,
          mini_value:mini.grade_value,calculated_raw:calculatedRaw,official_raw:officialRaw,
          calculated_value:calculatedValue,official_value:officialRounded,
          status:priorTrimesterCorrections?'reconciled_by_trimester_adjustments':'matched',corrections:[]});
        mini.grade_value=officialRounded;
        mini.reconciled_value=officialRaw;
        mini.is_blank=false;
        if(['MT1','MT2','MT3'].includes(officialGrade.grade_type)&&mini.source_cell)officialCellValues.set(mini.source_cell,officialRaw);
        continue;
      }
      if(!mini.raw_formula&&mini.source_cell){
        const originalBlank=!!mini.is_blank;
        const originalValue=originalBlank?null:(mini.source_grade_value??mini.grade_value);
        mini.grade_value=officialRounded;
        mini.reconciled_value=officialRaw;
        mini.is_blank=false;
        if(['MT1','MT2','MT3'].includes(officialGrade.grade_type))officialCellValues.set(mini.source_cell,officialRaw);
        results.push({discipline_code:officialGrade.discipline_code,grade_type:officialGrade.grade_type,
          mini_value:calculatedValue,calculated_raw:calculatedRaw,official_raw:officialRaw,
          official_value:officialRounded,status:'reconciled_proposal',reconciliation_method:'direct_grade_cell',
          corrections:[{grade_type:mini.grade_type,source_sheet:mini.source_sheet,source_cell:mini.source_cell,
            original_value:originalValue,original_blank:originalBlank,proposed_value:officialRaw}]});
        continue;
      }
      const period=officialGrade.grade_type==='MT1'?'1':officialGrade.grade_type==='MT2'?'2':'3';
      const proposal=proposeFormulaCorrection(subjectRows,mini,officialRaw,{period,officialCellValues});
      if(!proposal.supported){
        const status=proposal.reason==='no_editable_formula_inputs'?'review_required_no_components':'review_required_formula';
        results.push({discipline_code:officialGrade.discipline_code,grade_type:officialGrade.grade_type,
          mini_value:mini.grade_value,calculated_value:calculatedValue,calculated_raw:calculatedRaw,
          official_value:officialRounded,official_raw:officialRaw,status,formula:mini.raw_formula||'',
          formula_reason:proposal.reason,formula_debug:proposal.debug||null,corrections:[]});
        continue;
      }
      const corrections=proposal.corrections.map(item=>({grade_type:item.grade.grade_type,source_sheet:item.grade.source_sheet,
        source_cell:item.grade.source_cell,original_value:item.grade.is_blank?null:(item.grade.source_grade_value??item.grade.grade_value),
        original_blank:!!item.grade.is_blank,proposed_value:item.value}));
      for(const item of proposal.corrections){
        const virtual=virtualRows.find(g=>g.source_cell===item.grade.source_cell&&g.source_sheet===item.grade.source_sheet);
        if(virtual){virtual.grade_value=roundSystemGrade(item.value);virtual.reconciled_value=item.value;virtual.is_blank=false;}
      }
      mini.grade_value=officialRounded;
      mini.reconciled_value=officialRaw;
      mini.is_blank=false;
      if(['MT1','MT2','MT3'].includes(officialGrade.grade_type)&&mini.source_cell)officialCellValues.set(mini.source_cell,officialRaw);
      results.push({discipline_code:officialGrade.discipline_code,grade_type:officialGrade.grade_type,
        mini_value:calculatedValue,calculated_raw:calculatedRaw,official_raw:officialRaw,
        official_value:officialRounded,status:'reconciled_proposal',
        formula:mini.raw_formula||'',reconciliation_method:proposal.method,corrections});
    }
    const correctedMiniGrades=virtualRows.map(grade=>({
      ...grade,
      grade_value:grade.reconciled_value!==undefined?roundSystemGrade(grade.reconciled_value):grade.grade_value,
      original_grade_value:grade.source_grade_value??grade.grade_value,
      operational_value:grade.reconciled_value??grade.source_grade_value??grade.grade_value,
      is_reconciled:grade.reconciled_value!==undefined
    }));
    return {profile_key:profileKey,results,corrected_mini_grades:correctedMiniGrades,summary:{
      matched:results.filter(x=>x.status==='matched').length,
      proposals:results.filter(x=>x.status==='reconciled_proposal'||x.status==='reconciled_by_trimester_adjustments').length,
      review:results.filter(x=>x.status.startsWith('review')||x.status==='missing_mini_grade').length
    }};
  }
  function parseWorkbookBuffer(buffer,fileName,options){
    const XLSX=options?.XLSX||(typeof window!=='undefined'?window.XLSX:null);
    if(!XLSX)throw new Error('A biblioteca XLSX não está disponível.');
    const metadata={...inferMetadata(fileName),...(options?.metadata||{})};
    if(!CLASS_CODES.includes(metadata.source_class_code))throw new Error('Não foi possível identificar a classe no nome do livro.');
    if(!metadata.source_school_year)throw new Error('Não foi possível identificar o ano lectivo no nome do livro.');
    const workbook=XLSX.read(buffer,{type:'array',cellFormula:true,cellDates:true,cellNF:true,raw:true});
    const learningPath=metadata.source_class_code.startsWith('EJA')?'eja':'regular';
    let rosterRows=[];
    const nominalSheets=workbook.SheetNames.filter(name=>/lista.*alun|lista.*nominal|relacao.*nominal/i.test(norm(name)));
    const personalSheets=workbook.SheetNames.filter(name=>/dados.*pessoais|dados.*alun/i.test(norm(name)));
    const rosterSheets=nominalSheets.length?nominalSheets:personalSheets.slice(0,1);
    for(const name of rosterSheets)rosterRows.push(...extractRosterSheet(name,workbook.Sheets[name],metadata));
    // A folha de dados pessoais complementa a lista nominal; nunca é somada
    // como uma segunda lista de alunos, para evitar duplicações de identidade.
    if(nominalSheets.length&&personalSheets.length){
      const personalRows=personalSheets.flatMap(name=>extractRosterSheet(name,workbook.Sheets[name],metadata));
      const personalByName=new Map();
      for(const row of personalRows){const key=row.source_name_normalized;if(!personalByName.has(key))personalByName.set(key,[]);personalByName.get(key).push(row);}
      rosterRows=rosterRows.map(row=>{
        const matches=personalByName.get(row.source_name_normalized)||[];
        if(matches.length!==1)return row;
        const personal=matches[0];
        return {...row,source_age:row.source_age??personal.source_age,source_birth_date:row.source_birth_date||personal.source_birth_date,
          source_sex:row.source_sex||personal.source_sex,source_process_number:row.source_process_number||personal.source_process_number,
          foreign_language:row.foreign_language||personal.foreign_language,
          raw_nominal_data:{...(personal.raw_nominal_data||{}),...(row.raw_nominal_data||{})},
          personal_data_source:{sheet:personal.source_sheet,row:personal.source_row}};
      });
    }
    let finalRows=extractFinalRows(buffer,fileName,metadata,XLSX,workbook);
    if(!rosterRows.length){
      finalRows.forEach(row=>rosterRows.push({
        source_full_name:row.source_full_name,source_name_normalized:row.source_name_normalized,
        source_order_number:row.source_order_number||'',source_process_number:'',
        source_age:null,source_birth_date:null,source_sex:'',foreign_language:row.foreign_language||'',
        source_sheet:row.source_sheet,source_row:row.source_row,raw_nominal_data:{name:row.source_full_name}
      }));
    }
    const miniSheets=workbook.SheetNames.filter(name=>{
      const n=norm(name);
      return ![...rosterSheets,...personalSheets].includes(name)&&!/pauta final|pauta trimestral|termo|certificado|historico|resumo|estatistica|configuracao|menu principal|cartoes|usuarios|mensagens|^alunos$|^listas$|^nomear$|^matricula$|^base de dados$/.test(n);
    });
    const miniByStudent=new Map();
    let miniGradeCount=0;
    for(const sheetName of miniSheets){
      const sheet=workbook.Sheets[sheetName],rows=extractGradeRows(sheetName,sheet,metadata,/mini.*pauta/.test(norm(sheetName))?'central':'subject');
      for(const row of rows){
        const key=norm(row.source_full_name).toUpperCase();
        if(!miniByStudent.has(key))miniByStudent.set(key,[]);
        miniByStudent.get(key).push({source_order_number:String(row.source_order_number||'').trim(),source_sheet:row.source_sheet,source_row:row.source_row,grades:row.grades});
        miniGradeCount+=row.grades.length;
      }
    }
    const finalByStudent=new Map();
    for(const row of finalRows){
      const key=row.source_name_normalized;
      if(!finalByStudent.has(key))finalByStudent.set(key,[]);
      finalByStudent.get(key).push(row);
    }
    const rosterNameCounts=new Map();
    for(const row of rosterRows)rosterNameCounts.set(row.source_name_normalized,(rosterNameCounts.get(row.source_name_normalized)||0)+1);
    const students=rosterRows.map(roster=>{
      const key=roster.source_name_normalized;
      const duplicateName=(rosterNameCounts.get(key)||0)>1;
      const order=String(roster.source_order_number||'').trim();
      const finalCandidates=finalByStudent.get(key)||[];
      const finalByOrder=order?finalCandidates.filter(row=>String(row.source_order_number||'').trim()===order):[];
      const finalOrderCandidates=order?finalRows.filter(row=>String(row.source_order_number||'').trim()===order):[];
      const finalRow=duplicateName?(finalByOrder.length===1?finalByOrder[0]:null):(finalCandidates.length===1?finalCandidates[0]:finalByOrder.length===1?finalByOrder[0]:null);
      const miniCandidates=miniByStudent.get(key)||[];
      const miniCountsBySheet=new Map();for(const row of miniCandidates)miniCountsBySheet.set(row.source_sheet,(miniCountsBySheet.get(row.source_sheet)||0)+1);
      const hasDuplicateMiniRows=[...miniCountsBySheet.values()].some(count=>count>1);
      const miniByOrder=order?miniCandidates.filter(row=>row.source_order_number===order):[];
      const selectedMiniRows=(duplicateName||hasDuplicateMiniRows)?(miniByOrder.length?miniByOrder:[]):miniCandidates;
      const miniSheetCounts=new Map();for(const row of selectedMiniRows)miniSheetCounts.set(row.source_sheet,(miniSheetCounts.get(row.source_sheet)||0)+1);
      const duplicateMiniSheet=[...miniSheetCounts.values()].some(count=>count>1);
      const miniGrades=duplicateMiniSheet?[]:selectedMiniRows.flatMap(row=>row.grades||[]);
      const duplicateRosterOrder=duplicateName&&order&&rosterRows.filter(row=>row.source_name_normalized===key&&String(row.source_order_number||'').trim()===order).length!==1;
      const identityAmbiguous=(duplicateName&&(!order||duplicateRosterOrder||!miniByOrder.length||finalByOrder.length!==1))||
        (finalCandidates.length>1&&finalByOrder.length!==1)||(hasDuplicateMiniRows&&(!order||!miniByOrder.length||duplicateMiniSheet));
      const profileKey=FORMULA_PROFILES[metadata.source_school_year]?.[metadata.source_class_code]||'UNMAPPED_PROFILE';
      const reconciliation=finalRow?reconcileStudentGrades(miniGrades,finalRow,profileKey):{profile_key:profileKey,results:[],summary:{matched:0,proposals:0,review:0}};
      return {...roster,source_identity_status:identityAmbiguous?'manual_review':(duplicateName||finalCandidates.length>1||hasDuplicateMiniRows)?'matched_by_name_and_order':'unique_name',
        final_status:finalRow?.final_status||roster.source_status||'',final_grades:finalRow?.grades||[],mini_grades:miniGrades,reconciliation,
        diagnostics:{has_final:!!finalRow,has_mini:miniGrades.length>0,identity_ambiguous:identityAmbiguous,
          source_status:roster.source_status||'',
          final_grade_count:finalRow?.grades?.length||0,mini_grade_count:miniGrades.length,
          final_order_match_count:finalOrderCandidates.length,
          final_order_candidate_rows:finalOrderCandidates.map(row=>row.source_row)}};
    });
    const matchSourceRows=students.map(student=>({...student,source_class_code:metadata.source_class_code,source_school_year:metadata.source_school_year}));
    const matchResults=options?.matchStudents?matchStudents(matchSourceRows,options.currentStudents,options.priorYearStudents):matchSourceRows.map(s=>({...s,match_status:'not_evaluated'}));
    return {metadata,formula_profile_key:FORMULA_PROFILES[metadata.source_school_year]?.[metadata.source_class_code]||'UNMAPPED_PROFILE',
      students:matchResults,final_rows:finalRows,diagnostics:{
        workbook_sheets:workbook.SheetNames.length,roster_sheets:rosterSheets,roster_rows:rosterRows.length,
        final_rows:finalRows.length,mini_grade_cells:miniGradeCount,
        students_without_final:students.filter(s=>!s.diagnostics.has_final).length,
        students_without_mini:students.filter(s=>!s.diagnostics.has_mini).length,
        reconciliation_review:students.reduce((n,s)=>n+(s.reconciliation.summary.review||0),0),
        unmatched_students:matchResults.filter(s=>s.match_status==='new_student').length,
        manual_review_students:matchResults.filter(s=>s.match_status==='manual_review').length,
        ambiguous_source_identities:students.filter(s=>s.diagnostics.identity_ambiguous).length
      },read_only:true,ready_for_operational_write:false};
  }
  return Object.freeze({inferMetadata,classifyDiscipline,classifyGradeType,roundSystemGrade,extractRosterSheet,extractGradeRows,evaluateFormulaAtTarget,proposeFormulaCorrection,reconcileStudentGrades,matchStudents,parseWorkbookBuffer,FORMULA_PROFILES});
});
