/* Leitor XLSM do Histórico Escolar.
 * Lê valores em cache e fórmulas com SheetJS; nunca executa VBA/macros.
 * Não envia o ficheiro binário: apenas os dados extraídos e a sua proveniência.
 */
(function(root,factory){
  const api=factory();
  if(typeof module!=='undefined'&&module.exports) module.exports=api;
  if(root) root.AcademicHistoryXLSM=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const DISCIPLINES=[
    ['lingua_portuguesa','Língua Portuguesa',['lingua portuguesa','portugues','l port','l.port']],
    ['lingua_estrangeira','Língua Estrangeira',['lingua estrangeira','ingles','inglês','frances','francês']],
    ['matematica','Matemática',['matematica','mat.']],
    ['biologia','Biologia',['biologia','bio.']],
    ['fisica','Física',['fisica','fis.']],
    ['quimica','Química',['quimica','qui.']],
    ['geografia','Geografia',['geografia','geo.']],
    ['historia','História',['historia','hist.']],
    ['educacao_fisica','Educação Física',['educacao fisica','ed. fisica']],
    ['educacao_moral_civica','Educação Moral e Cívica',['educacao moral','moral e civica','e.m.c','emc']],
    ['educacao_visual_plastica','Educação Visual e Plástica',['educacao visual','visual e plastica','e.v.p','evp']],
    ['educacao_laboral_empreendedorismo','Educação Laboral e Empreendedorismo',['educacao laboral e empreendedorismo','educacao laboral','ed. laboral','empreendedorismo']]
  ];
  const norm=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-PT').replace(/[^a-z0-9]+/g,' ').trim().replace(/\s+/g,' ');
  const text=v=>v==null?'':String(v).trim();
  function inferMetadata(fileName){
    const n=String(fileName||'');
    const cls=/\bEJA\s*1\b|1[ºo]?\s*Ano\s*EJA/i.test(n)?'EJA1':
      /\bEJA\s*2\b|2[ºo]?\s*Ano\s*EJA/i.test(n)?'EJA2':
      /\b7\s*[ªaº]?\s*(?:Classe)?/i.test(n)?'7':
      /\b8\s*[ªaº]?\s*(?:Classe)?/i.test(n)?'8':
      /\b9\s*[ªaº]?\s*(?:Classe)?/i.test(n)?'9':'';
    const y=n.match(/(20\d{2})\s*(?:a|até|[-_/])\s*(20\d{2})/i);
    const group=(n.match(/\b([A-R])\s*[-_]/i)||[])[1]||'';
    const shift=/manha|manhã/i.test(n)?'Manhã':/tarde/i.test(n)?'Tarde':/noite/i.test(n)?'Noite':'';
    return {source_class_code:cls,source_school_year:y?y[1]+'/'+y[2]:'',source_group:group.toUpperCase(),source_shift:shift};
  }
  function classifyDiscipline(value,learningPath){
    const n=norm(value);
    if(!n) return null;
    // Física e Educação Física são disciplinas distintas.
    if(n==='ed fisica'||n==='educacao fisica') return {code:'educacao_fisica',name:'Educação Física',applicable:learningPath!=='eja',variant:''};
    if(n==='fisica') return {code:'fisica',name:'Física',applicable:true,variant:''};
    for(const [code,name,aliases] of DISCIPLINES){
      if(aliases.some(alias=>n===norm(alias)||n.includes(norm(alias)))) {
        if(code==='educacao_fisica'&&learningPath==='eja') return {code,name,applicable:false,variant:''};
        if(code==='lingua_estrangeira'){
          const variant=/frances/.test(n)?'frances':/ingles/.test(n)?'ingles':'';
          return {code,name:variant==='frances'?'Língua Francesa':variant==='ingles'?'Língua Inglesa':name,applicable:true,variant};
        }
        if(code==='educacao_laboral_empreendedorismo'){
          if(learningPath==='eja') return {code,name:'Educação Laboral e Empreendedorismo',applicable:true,variant:''};
          if(/empreendedorismo/.test(n)&&!/laboral/.test(n)) return null;
          return {code:'educacao_laboral',name:'Educação Laboral',applicable:true,variant:''};
        }
        return {code,name,applicable:true,variant:''};
      }
    }
    return null;
  }
  function classifyGradeType(value){
    const n=norm(value).replace(/\s/g,'');
    const m=n.match(/(?:^|\b)(mt[123]|mfd|mfed|ne|rec|final)(?:\b|$)/i);
    if(m) return m[1].toUpperCase();
    if(/mediafinaldisciplinar|mediafinaldoano|^mediafinal$|^mf$/.test(n)) return 'MFD';
    if(/notadeexame|notaexame|^exame$/.test(n)) return 'NE';
    if(/recuperacao|^rec$/.test(n)) return 'REC';
    if(/^(?:mt|m|t)?1(?:o|a)?(?:tri|trimestre)?$|^mediado1(?:o|a)?trimestre$|^mediatrimestral1$/.test(n)) return 'MT1';
    if(/^(?:mt|m|t)?2(?:o|a)?(?:tri|trimestre)?$|^mediado2(?:o|a)?trimestre$|^mediatrimestral2$/.test(n)) return 'MT2';
    if(/^(?:mt|m|t)?3(?:o|a)?(?:tri|trimestre)?$|^mediado3(?:o|a)?trimestre$|^mediatrimestral3$/.test(n)) return 'MT3';
    return '';
  }
  function parseGradeValue(cell){
    if(!cell) return null;
    const v=cell.v;
    if(typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=20) return v;
    if(typeof v==='string'){
      const s=v.trim().replace(',','.');
      if(s!==''&&/^-?\d+(?:\.\d+)?$/.test(s)){
        const n=Number(s); return n>=0&&n<=20?n:null;
      }
    }
    return null;
  }
  function likelyStudentName(value){
    const s=text(value);
    if(s.length<5||s.length>100||/[0-9]/.test(s)) return false;
    if(/^(lingua portuguesa|lingua estrangeira|matematica|biologia|fisica|quimica|geografia|historia|educacao fisica|educacao moral e civica|educacao visual e plastica|educacao laboral|ingles|frances)$/.test(norm(s))) return false;
    const n=norm(s);
    if(/^(nao transita|transita|nao aprovado|aprovado|nao apto|nao apto a|apto|apto a|nao apta|nao apta a|apta|inapto|total|media|media geral|pauta final|conselho de notas)$/.test(n)) return false;
    if(/\b(nao transita|nao aprovado|nao apto|nao apta|conselho de notas|media da turma|total de alunos)\b/.test(n)) return false;
    const words=s.split(/\s+/).filter(Boolean);
    if(words.length<2) return false;
    return !/^(nome|nome completo|nome do aluno|aluno|aluna|total|media|media geral|pauta final|classificacao|classificacao final|situacao|observacao|disciplina|n de negativas|numero de negativas|alunos matriculados|alunos avaliados|alunos desistidos)$/.test(n)
      && !/(colegio|escola|republica|governo|administracao|ministerio|direccao|direcao|ano lectivo|pauta|turma|classe|director|professor|assinatura|secretario|presidente|vogal|^(?:n|no|numero)\s+(?:de|do)?\s*processo$)/.test(n);
  }
  function readSheetGrid(sheet,XLSX){
    if(!sheet)return [];
    // Nunca usar o rectângulo de !ref como dimensão da grelha: o Excel pode
    // guardar formatação residual até à última linha/coluna, embora só existam
    // algumas dezenas de células com conteúdo. Percorrer apenas células reais.
    const rows=[];
    Object.keys(sheet).forEach(address=>{
      if(address[0]==='!')return;
      let point;
      try{
        if(typeof XLSX.utils.decode_cell==='function')point=XLSX.utils.decode_cell(address);
        else{
          const match=address.match(/^([A-Z]+)(\d+)$/i);
          if(!match)return;
          let col=0;for(const ch of match[1].toUpperCase())col=col*26+ch.charCodeAt(0)-64;
          point={r:Number(match[2])-1,c:col-1};
        }
      }catch(_){return;}
      const cell=sheet[address];
      if(!cell||!(cell.v!=null||cell.f||cell.w!=null))return;
      const row=rows[point.r]||(rows[point.r]=[]);
      row[point.c]=cell;
    });
    return rows;
  }
  function headerCell(sheet,row,col,XLSX){
    const address=XLSX.utils.encode_cell({r:row,c:col});
    const direct=sheet[address];
    if(direct&&(direct.v!=null||direct.f||direct.w!=null))return direct;
    const merge=(sheet['!merges']||[]).find(m=>row>=m.s.r&&row<=m.e.r&&col>=m.s.c&&col<=m.e.c);
    return merge?sheet[XLSX.utils.encode_cell({r:merge.s.r,c:merge.s.c})]||null:null;
  }
  function findStudentRows(grid,sheet,XLSX){
    const out=[];
    // Regra oficial dos ficheiros históricos: nome exclusivamente na coluna C,
    // a partir da linha 16. A coluna B contém o número de ordem.
    const NAME_COL=2, ORDER_COL=1, FIRST_STUDENT_ROW=15;
    for(let r=FIRST_STUDENT_ROW;r<grid.length;r++){
      const row=grid[r]||[];
      const nameAddress=XLSX.utils.encode_cell({r,c:NAME_COL});
      const nameCell=sheet[nameAddress];
      const name=text(nameCell?.w??nameCell?.v);
      if(!nameCell||!likelyStudentName(name))continue;
      const orderAddress=XLSX.utils.encode_cell({r,c:ORDER_COL});
      const orderCell=sheet[orderAddress];
      const rawOrder=orderCell?text(orderCell.w??orderCell.v):'';
      const numericOrder=Number(rawOrder.replace(',','.'));
      const orderNumber=rawOrder!==''&&Number.isFinite(numericOrder)&&Number.isInteger(numericOrder)&&numericOrder>=0?rawOrder:'';
      out.push({rowIndex:r,name,nameCol:NAME_COL,nameCellAddress:nameAddress,orderNumber,
        orderCol:ORDER_COL,orderCellAddress:orderAddress,
        orderNumberSource:orderNumber?'fixed_column_B':'',headerRowIndex:r-1});
    }
    return out;
  }
  function detectHeaderRows(grid,student,learningPath,sheet,XLSX){
    if(!Number.isInteger(student.headerRowIndex)||student.headerRowIndex<0)return {disciplineRow:-1,gradeTypeRow:-1};
    const start=Math.max(0,student.headerRowIndex-3);
    const end=Math.min(grid.length-1,student.headerRowIndex+3);
    let disciplineRow=-1,gradeTypeRow=-1,disciplineScore=0,gradeTypeScore=0;
    for(let r=start;r<=end;r++){
      const row=grid[r]||[];
      let dCount=0,gCount=0;
      for(let col=0;col<row.length;col++){
        const cell=headerCell(sheet,r,col,XLSX);
        if(classifyDiscipline(cell?.v,learningPath))dCount++;
        if(classifyGradeType(cell?.v))gCount++;
      }
      if(dCount>disciplineScore){disciplineScore=dCount;disciplineRow=r;}
      if(gCount>gradeTypeScore){gradeTypeScore=gCount;gradeTypeRow=r;}
    }
    return {disciplineRow,gradeTypeRow};
  }
  // Nos modelos 2025/2026, os cabeçalhos são fixos no topo da pauta.
  // Detectá-los relativamente a cada aluno fazia com que, a partir de poucas
  // linhas, a janela deixasse de incluir os cabeçalhos e todas as notas seguintes
  // fossem silenciosamente ignoradas. Detectar uma vez na zona de cabeçalho.
  function detectWorkbookHeaderRows(grid,learningPath,sheet,XLSX){
    let disciplineRow=-1,gradeTypeRow=-1,disciplineScore=0,gradeTypeScore=0;
    const limit=Math.min(grid.length,40);
    for(let r=0;r<limit;r++){
      const row=grid[r]||[];let dCount=0,gCount=0;
      for(let col=0;col<row.length;col++){
        const cell=headerCell(sheet,r,col,XLSX);
        if(classifyDiscipline(cell?.v??cell?.w,learningPath))dCount++;
        if(classifyGradeType(cell?.v??cell?.w))gCount++;
      }
      if(dCount>disciplineScore){disciplineScore=dCount;disciplineRow=r;}
      if(gCount>gradeTypeScore){gradeTypeScore=gCount;gradeTypeRow=r;}
    }
    if(disciplineRow<0||gradeTypeRow<0)throw new Error('Não foi possível identificar os cabeçalhos de disciplinas e classificações na «Pauta Final» 2025/2026.');
    return {disciplineRow,gradeTypeRow};
  }
  function headerForColumn(grid,headerRows,col,learningPath,sheet,XLSX){
    const disciplineCell=headerRows.disciplineRow>=0?headerCell(sheet,headerRows.disciplineRow,col,XLSX):null;
    const gradeCell=headerRows.gradeTypeRow>=0?headerCell(sheet,headerRows.gradeTypeRow,col,XLSX):null;
    const discipline=classifyDiscipline(disciplineCell?.v,learningPath);
    const gradeType=classifyGradeType(gradeCell?.v);
    const period=gradeType==='MT1'?'T1':gradeType==='MT2'?'T2':gradeType==='MT3'?'T3':'';
    return {discipline,gradeType,period};
  }
  function extractGrades(grid,student,learningPath,sheetName,XLSX,sheet,knownHeaderRows){
    const row=grid[student.rowIndex]||[],grades=[];
    const headerRows=knownHeaderRows||detectHeaderRows(grid,student,learningPath,sheet,XLSX);
    for(let col=0;col<row.length;col++){
      if(col===student.nameCol||col===student.orderCol)continue;
      const cell=row[col];
      if(!cell)continue;
      const header=headerForColumn(grid,headerRows,col,learningPath,sheet,XLSX);
      if(!header.discipline||!header.gradeType)continue;
      const value=parseGradeValue(cell);
      const formula=cell.f?String(cell.f):null;
      const raw=cell.v==null?(formula?'='+formula:''):String(cell.v);
      // Uma célula sob cabeçalho curricular válido só é classificação se
      // contiver um valor numérico entre 0 e 20 (incluindo fórmulas com resultado
      // numérico em cache). Texto de rodapé, cargos, assinaturas e traços são ignorados.
      if(value===null)continue;
      const discipline=header.discipline;
      grades.push({
        discipline_code:discipline.code,discipline_name:discipline.name,
        discipline_variant:discipline.variant||'',grade_type:header.gradeType,
        assessment_period:header.period||'',
        grade_value:value,raw_value:raw,raw_formula:formula,
        is_applicable:discipline.applicable!==false,
        source_sheet:sheetName,
        source_cell:typeof XLSX!=='undefined'&&XLSX.utils?XLSX.utils.encode_cell({r:student.rowIndex,c:col}):null,
        source_row:student.rowIndex+1
      });
    }
    return grades;
  }
  function extractFinalStatus(row){
    const values=(row||[]).map(cell=>norm(cell?.v)).filter(Boolean);
    if(values.some(v=>v.includes('nao aprovado')||v.includes('nao apto')||v.includes('reprovado')||v.includes('nao transita'))) return 'reprovado';
    if(values.some(v=>v.includes('recurso')||v.includes('exame de recurso'))) return 'recurso';
    if(values.some(v=>v.includes('transferido'))) return 'transferido';
    if(values.some(v=>v.includes('desistente')||v.includes('desistencia'))) return 'desistente';
    if(values.some(v=>v.includes('anulado'))) return 'anulado';
    if(values.some(v=>v.includes('por apurar'))) return 'por_apurar';
    if(values.some(v=>v.includes('aprovado')||v==='apto'||v==='apto a'||v==='apta'||v==='apta a'||v==='transita')) return 'aprovado';
    return '';
  }
  function reconcileGrades(grades){
    const firstBySlot=new Map(), uniqueGrades=[], conflicts=[];
    let duplicateCount=0;
    const comparable=value=>{
      if(value==null)return '';
      const n=Number(String(value).replace(',','.'));
      return Number.isFinite(n)?String(n):String(value).trim();
    };
    const sourceGrades=Array.isArray(grades)?grades:[];
    const languageGrades=sourceGrades.filter(grade=>grade.discipline_code==='lingua_estrangeira');
    const languageVariants=[...new Set(languageGrades.map(grade=>String(grade.discipline_variant||'').toLowerCase()).filter(Boolean))];
    let reconciledSource=sourceGrades;
    if(languageVariants.length>1){
      const chosenVariant=languageVariants[0];
      const first=languageGrades.find(grade=>String(grade.discipline_variant||'').toLowerCase()===chosenVariant);
      const other=languageGrades.find(grade=>String(grade.discipline_variant||'').toLowerCase()!==chosenVariant);
      conflicts.push({
        discipline_name:'Língua Estrangeira',grade_type:'VARIANTE',
        first_value:chosenVariant,other_value:String(other?.discipline_variant||''),
        first_source_sheet:first?.source_sheet||'',first_source_cell:first?.source_cell||'',
        source_sheet:other?.source_sheet||'',source_cell:other?.source_cell||'',
        first_period:first?.assessment_period||'',other_period:other?.assessment_period||''
      });
      const kept=sourceGrades.filter(grade=>grade.discipline_code!=='lingua_estrangeira'||!grade.discipline_variant||String(grade.discipline_variant).toLowerCase()===chosenVariant);
      duplicateCount+=sourceGrades.length-kept.length;
      reconciledSource=kept;
    }
    for(const grade of reconciledSource){
      const key=[grade.discipline_code,grade.discipline_variant||'',grade.grade_type].join('|');
      const first=firstBySlot.get(key);
      if(!first){
        firstBySlot.set(key,grade);
        uniqueGrades.push(grade);
        continue;
      }
      duplicateCount++;
      const firstValue=first.grade_value==null?first.raw_value:first.grade_value;
      const otherValue=grade.grade_value==null?grade.raw_value:grade.grade_value;
      if(comparable(firstValue)!==comparable(otherValue)){
        conflicts.push({
          discipline_name:grade.discipline_name||first.discipline_name,
          grade_type:grade.grade_type,
          first_value:firstValue??'',
          other_value:otherValue??'',
          first_source_sheet:first.source_sheet||'',
          first_source_cell:first.source_cell||'',
          source_sheet:grade.source_sheet||'',
          source_cell:grade.source_cell||'',
          first_period:first.assessment_period||'',
          other_period:grade.assessment_period||''
        });
      }
    }
    return {grades:uniqueGrades,conflicts,duplicateCount};
  }

  function findRosterRows2025(grid,sheet,XLSX){
    const NAME_COL=3,ORDER_COL=2,FIRST_STUDENT_ROW=15,LAST_STUDENT_ROW=74;
    const out=[];
    for(let r=FIRST_STUDENT_ROW;r<=Math.min(LAST_STUDENT_ROW,grid.length-1);r++){
      const nameAddress=XLSX.utils.encode_cell({r,c:NAME_COL});
      const nameCell=sheet[nameAddress];
      const name=text(nameCell?.w??nameCell?.v);
      // Linhas de capacidade vazias podem conter 0; não são alunos.
      if(!name||name==='0'||!likelyStudentName(name))continue;
      const orderAddress=XLSX.utils.encode_cell({r,c:ORDER_COL});
      const orderCell=sheet[orderAddress];
      const rawOrder=orderCell?text(orderCell.w??orderCell.v):'';
      const numericOrder=Number(rawOrder.replace(',','.'));
      const orderNumber=rawOrder!==''&&Number.isFinite(numericOrder)&&Number.isInteger(numericOrder)&&numericOrder>=0?rawOrder:'';
      out.push({rowIndex:r,name,nameCol:NAME_COL,nameCellAddress:nameAddress,orderNumber,
        orderCol:ORDER_COL,orderCellAddress:orderAddress,
        orderNumberSource:orderNumber?'fixed_column_C':'',headerRowIndex:r-1});
    }
    return out;
  }
  function parse2025Workbook(buffer,fileName,meta,index,XLSX){
    const rosterName=index.SheetNames.find(name=>norm(name).replace(/[^a-z]/g,'')==='listadosalunos');
    if(!rosterName)return null;
    const finalNames=index.SheetNames.filter(name=>norm(name).replace(/[^a-z]/g,'')==='pautafinal');
    if(finalNames.length!==1)throw new Error(finalNames.length?'O modelo 2025/2026 contém mais de uma folha «Pauta Final».':'O modelo 2025/2026 não contém a folha «Pauta Final».');
    const rosterBook=XLSX.read(buffer,{type:'array',sheets:[rosterName],cellFormula:true,cellDates:true,cellNF:true,raw:true});
    const rosterSheet=rosterBook.Sheets[rosterName],rosterGrid=readSheetGrid(rosterSheet,XLSX);
    const roster=findRosterRows2025(rosterGrid,rosterSheet,XLSX);
    if(!roster.length)throw new Error('A folha «Lista dos alunos» não contém nomes válidos na coluna D, a partir da linha 16.');
    const finalName=finalNames[0];
    const finalBook=XLSX.read(buffer,{type:'array',sheets:[finalName],cellFormula:true,cellDates:true,cellNF:true,raw:true});
    const finalSheet=finalBook.Sheets[finalName],finalGrid=readSheetGrid(finalSheet,XLSX);
    const learningPath=['EJA1','EJA2'].includes(meta.source_class_code)?'eja':'regular';
    const workbookHeaderRows=detectWorkbookHeaderRows(finalGrid,learningPath,finalSheet,XLSX);
    // A lista oficial define a identidade. A Pauta Final fornece as classificações.
    // Se a pauta também tiver nomes, validamos a posição física antes de associar notas.
    const nameColumnScores=new Map();
    roster.forEach(student=>{
      for(let col=0;col<Math.max(0,...finalGrid.map(row=>(row||[]).length));col++){
        const cell=finalSheet[XLSX.utils.encode_cell({r:student.rowIndex,c:col})];
        if(cell&&norm(cell.w??cell.v)===norm(student.name))nameColumnScores.set(col,(nameColumnScores.get(col)||0)+1);
      }
    });
    const detectedNameCol=[...nameColumnScores.entries()].sort((a,b)=>b[1]-a[1])[0];
    if(detectedNameCol&&detectedNameCol[1]!==roster.length){
      throw new Error('A lista oficial e a «Pauta Final» não apresentam os mesmos alunos nas mesmas linhas. Importação interrompida para evitar associar classificações ao aluno errado.');
    }
    const gradeNameCol=detectedNameCol?detectedNameCol[0]:-1;
    const gradeOrderCol=gradeNameCol>0?gradeNameCol-1:-1;
    const rows=roster.map(student=>{
      const gradeStudent={...student,nameCol:gradeNameCol,orderCol:gradeOrderCol};
      const extractedGrades=extractGrades(finalGrid,gradeStudent,learningPath,finalName,XLSX,finalSheet,workbookHeaderRows);
      const reconciled=reconcileGrades(extractedGrades);
      const grades=reconciled.grades;
      const rosterRow=rosterGrid[student.rowIndex]||[];
      const language=rosterRow.map(cell=>norm(cell?.v)).find(value=>value==='frances'||value==='ingles')||'';
      const gradeLanguage=grades.find(g=>g.discipline_code==='lingua_estrangeira')?.discipline_variant||'';
      const finalLanguage=gradeLanguage||language;
      grades.forEach(g=>{if(g.discipline_code==='lingua_estrangeira'&&!g.discipline_variant&&finalLanguage)g.discipline_variant=finalLanguage;});
      const finalRow=finalGrid[student.rowIndex]||[];
      return {
        source_sheet:finalName,source_row:student.rowIndex+1,
        source_order_number:student.orderNumber||'',
        source_full_name:student.name,
        source_name_normalized:norm(student.name).toUpperCase(),
        source_birth_date:null,source_sex:null,
        raw_student_data:{
          name:student.name,
          source_name_cell:student.nameCellAddress||'',
          source_order_cell:student.orderCellAddress||'',
          order_number:student.orderNumber||'',order_number_source:student.orderNumberSource||'',
          grades,source_rows:[{sheet:rosterName,row:student.rowIndex+1},{sheet:finalName,row:student.rowIndex+1}],
          foreign_language:finalLanguage,final_status:extractFinalStatus(finalRow),
          final_observation:'',grade_conflicts:reconciled.conflicts,grade_duplicate_count:reconciled.duplicateCount,
          grades_source:'Pauta Final',identity_source:'Lista dos alunos'
        },
        parser_duplicate:false
      };
    });
    const seenOrders=new Map(),seenNames=new Map();
    rows.forEach((row,i)=>{
      const name=norm(row.source_full_name).toUpperCase(),order=String(row.source_order_number||'').trim();
      const seen=order?seenOrders:seenNames,key=order||name;
      if(!key)return;
      if(seen.has(key)){row.parser_duplicate=true;rows[seen.get(key)].parser_duplicate=true;}
      else seen.set(key,i);
    });
    const requiredGradeTypes=['MT1','MT2','MT3','MFD'];
    const foundGradeTypes=new Set(rows.flatMap(row=>row.raw_student_data.grades.map(grade=>grade.grade_type)));
    const missingGradeTypes=requiredGradeTypes.filter(type=>!foundGradeTypes.has(type));
    if(missingGradeTypes.length)throw new Error('A folha «Pauta Final» do modelo 2025/2026 não contém todas as classificações obrigatórias: '+missingGradeTypes.join(', ')+'.');
    const warnings=[];
    const allText=rosterGrid.flat().map(cell=>norm(cell?.v)).filter(Boolean);
    if(allText.some(value=>value.includes('periodo tarde'))&&norm(meta.source_shift)==='manha')warnings.push('O nome do ficheiro indica Manhã, mas a folha «Lista dos alunos» indica Tarde. Foi preservado o turno do nome do ficheiro; confirme os metadados.');
    if(allText.some(value=>value.includes('periodo manha'))&&norm(meta.source_shift)==='tarde')warnings.push('O nome do ficheiro indica Tarde, mas a folha «Lista dos alunos» indica Manhã. Foi preservado o turno do nome do ficheiro; confirme os metadados.');
    return {metadata:meta,sheetName:finalName,rows,diagnostics:{
      sheetCount:index.SheetNames.length,studentRows:rows.length,
      gradeCells:rows.reduce((n,r)=>n+r.raw_student_data.grades.length,0),
      duplicateGradeCells:rows.reduce((n,r)=>n+Number(r.raw_student_data.grade_duplicate_count||0),0),
      gradeConflicts:rows.reduce((n,r)=>n+r.raw_student_data.grade_conflicts.length,0),
      selectedSheet:finalName,gradesSource:'Pauta Final',identitySource:rosterName,
      metadataWarnings:warnings,ignoredSheets:index.SheetNames.filter(name=>![rosterName,finalName].includes(name))
    }};
  }

  function parseWorkbookBuffer(buffer,fileName,metadataOverride){
    const XLSX=typeof window!=='undefined'?window.XLSX:null;
    if(!XLSX) throw new Error('A biblioteca XLSX não carregou. Actualize a página.');
    // Primeira passagem: ler apenas o índice de folhas do livro. Segunda passagem:
    // descodificar exclusivamente «Pauta Final»; não carregar nem percorrer as
    // folhas de termos, mini-pautas, listas ou fórmulas auxiliares.
    const index=XLSX.read(buffer,{type:'array',bookSheets:true});
    if(!index.SheetNames?.length) throw new Error('O ficheiro não contém folhas de cálculo legíveis.');
    const meta={...inferMetadata(fileName),...(metadataOverride||{})};
    const modern=parse2025Workbook(buffer,fileName,meta,index,XLSX);
    if(modern)return modern;
    const finalSheets=index.SheetNames.filter(name=>norm(name).replace(/[^a-z]/g,'')==='pautafinal');
    if(finalSheets.length===0) throw new Error('O ficheiro não contém a folha oficial «Pauta Final». Nenhuma classificação foi importada.');
    if(finalSheets.length>1) throw new Error('Foram encontradas várias folhas «Pauta Final». Resolva a ambiguidade no ficheiro antes de importar.');
    const sheetName=finalSheets[0];
    const workbook=XLSX.read(buffer,{type:'array',sheets:[sheetName],cellFormula:true,cellDates:true,cellNF:true,raw:true});
    const sheet=workbook.Sheets[sheetName], grid=readSheetGrid(sheet,XLSX);
    const learningPath=['EJA1','EJA2'].includes(meta.source_class_code)?'eja':'regular';
    const students=findStudentRows(grid,workbook.Sheets[sheetName],XLSX);
    if(!students.length) throw new Error('A folha «Pauta Final» não contém linhas de alunos reconhecíveis.');
    const rows=students.map(student=>{
      const extractedGrades=extractGrades(grid,student,learningPath,sheetName,XLSX,sheet);
      const reconciled=reconcileGrades(extractedGrades);
      const grades=reconciled.grades;
      const row=grid[student.rowIndex]||[];
      const language=(row.map(cell=>norm(cell?.v)).find(value=>value==='frances'||value==='ingles')||'');
      const gradeLanguage=grades.find(g=>g.discipline_code==='lingua_estrangeira')?.discipline_variant||'';
      const finalLanguage=gradeLanguage||language;
      grades.forEach(g=>{if(g.discipline_code==='lingua_estrangeira'&&!g.discipline_variant&&finalLanguage)g.discipline_variant=finalLanguage;});
      return {
        source_sheet:sheetName,source_row:student.rowIndex+1,
        source_order_number:student.orderNumber||'',
        source_full_name:student.name,
        source_name_normalized:norm(student.name).toUpperCase(),
        source_birth_date:null,source_sex:null,
        raw_student_data:{
          name:student.name,
          source_name_cell:student.nameCellAddress||'',
          source_order_cell:student.orderCellAddress||'',
          order_number:student.orderNumber||'',order_number_source:student.orderNumberSource||'',
          grades,source_rows:[{sheet:sheetName,row:student.rowIndex+1}],
          foreign_language:finalLanguage,final_status:extractFinalStatus(row),
          final_observation:'',grade_conflicts:reconciled.conflicts,grade_duplicate_count:reconciled.duplicateCount,grades_source:'Pauta Final'
        },
        parser_duplicate:false
      };
    });
    // Marcar colisões de número de ordem e repetições de nome sem ordem.
    // Não eliminar linhas: a Secretaria decide se são duplicados ou homónimos.
    const seenOrders=new Map(), seenUnnumberedNames=new Map();
    rows.forEach((row,index)=>{
      const name=norm(row.source_full_name).toUpperCase();
      const order=String(row.source_order_number||'').trim();
      const seen=order?seenOrders:seenUnnumberedNames;
      const key=order||name;
      if(!key)return;
      if(seen.has(key)){
        row.parser_duplicate=true;
        rows[seen.get(key)].parser_duplicate=true;
      }else seen.set(key,index);
    });
    const requiredGradeTypes=['MT1','MT2','MT3','MFD'];
    const foundGradeTypes=new Set(rows.flatMap(row=>row.raw_student_data.grades.map(grade=>grade.grade_type)));
    const missingGradeTypes=requiredGradeTypes.filter(type=>!foundGradeTypes.has(type));
    if(missingGradeTypes.length) throw new Error('A folha «Pauta Final» não contém todas as classificações obrigatórias: '+missingGradeTypes.join(', ')+'. Nenhuma nota foi importada.');
    // Não analisar as restantes folhas nem bloquear a cópia com avisos
    // meramente textuais: classe/ano/turma/turno vêm do nome do ficheiro.
    const warnings=[];
    return {metadata:meta,sheetName,rows,diagnostics:{
      sheetCount:index.SheetNames.length,studentRows:rows.length,
      gradeCells:rows.reduce((n,r)=>n+r.raw_student_data.grades.length,0),
      duplicateGradeCells:rows.reduce((n,r)=>n+Number(r.raw_student_data.grade_duplicate_count||0),0),
      gradeConflicts:rows.reduce((n,r)=>n+r.raw_student_data.grade_conflicts.length,0),
      selectedSheet:sheetName,gradesSource:'Pauta Final',
      metadataWarnings:warnings,
      ignoredSheets:index.SheetNames.filter(name=>name!==sheetName)
    }};
  }
  function classNamesForMetadata(code){
    return ({'7':'7ª Classe','8':'8ª Classe','9':'9ª Classe',EJA1:'1º Ano EJA',EJA2:'2º Ano EJA'})[code]||code;
  }
  return Object.freeze({inferMetadata,classifyDiscipline,classifyGradeType,likelyStudentName,findStudentRows,findRosterRows2025,headerForColumn,extractFinalStatus,reconcileGrades,detectWorkbookHeaderRows,parseWorkbookBuffer});
});
