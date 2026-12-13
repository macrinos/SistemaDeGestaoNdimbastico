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
    if(classifyDiscipline(s,'regular')) return false;
    if(/colegio|escola|republica|governo|administracao|ministerio|direccao|direcao|ano lectivo|pauta|turma|classe/.test(norm(s))) return false;
    const words=s.split(/\s+/).filter(Boolean);
    if(words.length<2) return false;
    const n=norm(s);
    return !/^(nome|nome completo|nome do aluno|aluno|aluna|total|media|media geral|pauta final|classificacao|classificacao final|situacao|observacao|disciplina|n de negativas|numero de negativas|alunos matriculados|alunos avaliados|alunos desistidos)$/.test(n)
      // Cabeçalhos de identificação nunca são nomes, incluindo variantes como
      // «N.º Processo», «Nº de Processo» e «Número do Processo».
      && !/(total de alunos|media da turma|director|professor|disciplina|^(?:n(?:\s+o)?|no|numero)(?:\s+(?:de|do))?\s+processo$|^n ordem$|^numero ordem$|^ordem$)/.test(n);
  }
  function readSheetGrid(sheet,XLSX){
    if(!sheet||!sheet['!ref']) return [];
    const range=XLSX.utils.decode_range(sheet['!ref']);
    const rows=[];
    for(let r=range.s.r;r<=range.e.r;r++){
      const row=[];
      for(let c=range.s.c;c<=range.e.c;c++) row[c]=sheet[XLSX.utils.encode_cell({r,c})]||null;
      rows[r]=row;
    }
    // Não propagar merges para linhas de alunos: isso inventava células de nota
    // que não existem fisicamente no XLSM. Cabeçalhos mesclados são resolvidos
    // apenas no lookup das linhas de cabeçalho.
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
    // Identificar o cabeçalho da coluna de ordem na mesma linha do cabeçalho
    // do nome. Não confundir "Nº de Negativas" ou outros indicadores estatísticos.
    const orderHeaderColumns=new Set();
    for(let hr=0;hr<grid.length;hr++){
      const headerRow=grid[hr]||[];
      const nameHeaderCols=[];
      for(let col=0;col<headerRow.length;col++){
        const label=norm(headerRow[col]?.v);
        if(/^(?:nome|nome completo|nome do aluno|aluno)$/.test(label))nameHeaderCols.push(col);
      }
      if(!nameHeaderCols.length)continue;
      const firstNameCol=Math.min(...nameHeaderCols);
      for(let col=0;col<firstNameCol;col++){
        const label=norm(headerRow[col]?.v);
        const isOrderHeader=['n','no','num','numero','n ordem','n de ordem','numero de ordem','numero ordem','n aluno','n de aluno'].includes(label)||(/ordem/.test(label)&&!/processo/.test(label));
        if(isOrderHeader)orderHeaderColumns.add(col);
      }
    }
    const orderColumns=[...orderHeaderColumns].sort((a,b)=>a-b);
    for(let r=0;r<grid.length;r++){
      const row=grid[r]||[];
      const candidates=[];
      for(let c=0;c<row.length;c++){
        const address=XLSX.utils.encode_cell({r,c});
        const physicalCell=sheet[address];
        // Não transformar o valor propagado de uma célula mesclada numa nova linha de aluno.
        const v=physicalCell?.w??physicalCell?.v;
        if(physicalCell&&likelyStudentName(v))candidates.push({name:text(v),nameCol:c,nameCellAddress:address});
      }
      if(!candidates.length)continue;
      // A primeira coluna nominal costuma ser a identificação do aluno.
      const chosen=candidates.sort((a,b)=>a.nameCol-b.nameCol)[0];
      // Regra oficial dos seis modelos auditados: número de ordem na coluna B,
      // com a primeira linha de alunos na linha 16. Não depender do texto do cabeçalho.
      // Mantém-se o reconhecimento por cabeçalho apenas para fixtures/formatos antigos
      // anteriores à linha 16; nunca se calcula uma sequência artificial.
      const fixedOrderColumn = r >= 15 ? 1 : -1;
      const orderCol=fixedOrderColumn>=0?fixedOrderColumn:(orderColumns.find(col=>col<chosen.nameCol)??-1);
      const orderCellAddress=orderCol>=0?XLSX.utils.encode_cell({r,c:orderCol}):'';
      let headerRowIndex=-1;
      for(let hr=r-1;hr>=Math.max(0,r-60);hr--){
        const hasNameHeader=(grid[hr]||[]).some(cell=>/^(?:nome|nome completo|nome do aluno|aluno)$/.test(norm(cell?.v)));
        if(hasNameHeader){headerRowIndex=hr;break;}
      }
      // O número de processo só é lido se existir cabeçalho explícito na
      // própria Pauta Final. Nunca confundir Nº/ordem com número de processo.
      const processHeaders=new Set(['processo','n processo','n de processo','numero processo','numero de processo','numero do processo']);
      let processCol=-1;
      if(headerRowIndex>=0){
        const header=grid[headerRowIndex]||[];
        for(let col=0;col<header.length;col++){
          if(processHeaders.has(norm(header[col]?.v))){processCol=col;break;}
        }
      }
      const processCellAddress=processCol>=0?XLSX.utils.encode_cell({r,c:processCol}):'';
      const rawProcessCell=processCellAddress?sheet[processCellAddress]:null;
      const processNumber=text(rawProcessCell?.w??rawProcessCell?.v);
      const processNormalized=processNumber.normalize('NFKC').trim().toLocaleUpperCase('pt-PT').replace(/\\s+/g,'');
      // Ler a célula original, nunca o valor propagado artificialmente por uma mesclagem.
      const rawOrderCell=orderCellAddress?sheet[orderCellAddress]:null;
      const rawOrderNumber=rawOrderCell?text(rawOrderCell.w??rawOrderCell.v):'';
      // Só valores inteiros são números de ordem válidos.
      const numericOrderValue=Number(rawOrderNumber.replace(',','.'));
      const orderNumber=rawOrderNumber!==''&&Number.isFinite(numericOrderValue)&&Number.isInteger(numericOrderValue)&&numericOrderValue>=0?rawOrderNumber:'';
      // Excluir linhas de cabeçalho e totais que por acaso contenham duas palavras.
      if(!chosen.name||norm(chosen.name).split(' ').length<2)continue;
      out.push({rowIndex:r,name:chosen.name,nameCol:chosen.nameCol,nameCellAddress:chosen.nameCellAddress,processNumber,processNormalized,processCol,processCellAddress,orderNumber,orderCol,orderCellAddress,orderNumberSource:orderNumber?(fixedOrderColumn>=0?'fixed_column_B':'column_header'):'',headerRowIndex});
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
  function headerForColumn(grid,headerRows,col,learningPath,sheet,XLSX){
    const disciplineCell=headerRows.disciplineRow>=0?headerCell(sheet,headerRows.disciplineRow,col,XLSX):null;
    const gradeCell=headerRows.gradeTypeRow>=0?headerCell(sheet,headerRows.gradeTypeRow,col,XLSX):null;
    const discipline=classifyDiscipline(disciplineCell?.v,learningPath);
    const gradeType=classifyGradeType(gradeCell?.v);
    const period=gradeType==='MT1'?'T1':gradeType==='MT2'?'T2':gradeType==='MT3'?'T3':'';
    return {discipline,gradeType,period};
  }
  function extractGrades(grid,student,learningPath,sheetName,XLSX,sheet){
    const row=grid[student.rowIndex]||[],grades=[];
    const headerRows=detectHeaderRows(grid,student,learningPath,sheet,XLSX);
    for(let col=0;col<row.length;col++){
      if(col===student.nameCol||col===student.orderCol)continue;
      const cell=row[col];
      if(!cell)continue;
      const header=headerForColumn(grid,headerRows,col,learningPath,sheet,XLSX);
      if(!header.discipline||!header.gradeType)continue;
      const value=parseGradeValue(cell);
      const formula=cell.f?String(cell.f):null;
      const raw=cell.v==null?(formula?'='+formula:''):String(cell.v);
      if(value===null&&!formula&&raw==='')continue;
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
    if(values.some(v=>v.includes('nao aprovado')||v.includes('reprovado')||v.includes('nao transita'))) return 'reprovado';
    if(values.some(v=>v.includes('recurso')||v.includes('exame de recurso'))) return 'recurso';
    if(values.some(v=>v.includes('transferido'))) return 'transferido';
    if(values.some(v=>v.includes('desistente')||v.includes('desistencia'))) return 'desistente';
    if(values.some(v=>v.includes('anulado'))) return 'anulado';
    if(values.some(v=>v.includes('por apurar'))) return 'por_apurar';
    if(values.some(v=>v.includes('aprovado')||v==='apto'||v==='transita')) return 'aprovado';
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
  function parseWorkbookBuffer(buffer,fileName,metadataOverride){
    const XLSX=typeof window!=='undefined'?window.XLSX:null;
    if(!XLSX) throw new Error('A biblioteca XLSX não carregou. Actualize a página.');
    const workbook=XLSX.read(buffer,{type:'array',cellFormula:true,cellDates:true,cellNF:true,raw:true});
    if(!workbook.SheetNames?.length) throw new Error('O ficheiro não contém folhas de cálculo legíveis.');
    const meta={...inferMetadata(fileName),...(metadataOverride||{})};
    const finalSheets=workbook.SheetNames.filter(name=>norm(name).replace(/[^a-z]/g,'')==='pautafinal');
    if(finalSheets.length===0) throw new Error('O ficheiro não contém a folha oficial «Pauta Final». Nenhuma classificação foi importada.');
    if(finalSheets.length>1) throw new Error('Foram encontradas várias folhas «Pauta Final». Resolva a ambiguidade no ficheiro antes de importar.');
    const sheetName=finalSheets[0], sheet=workbook.Sheets[sheetName], grid=readSheetGrid(sheet,XLSX);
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
        source_process_number:student.processNumber||'',
        source_process_normalized:student.processNormalized||'',
        source_full_name:student.name,
        source_name_normalized:norm(student.name).toUpperCase(),
        source_birth_date:null,source_sex:null,
        raw_student_data:{
          name:student.name,
          source_name_cell:student.nameCellAddress||'',
          source_order_cell:student.orderCellAddress||'',
          source_process_cell:student.processCellAddress||'',
          process_number:student.processNumber||'',
          process_number_source:student.processCellAddress?'Pauta Final':'',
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
    const allValues=workbook.SheetNames.flatMap(name=>{
      const g=readSheetGrid(workbook.Sheets[name],XLSX);
      return g.flatMap(row=>(row||[]).map(cell=>text(cell?.v)).filter(Boolean));
    });
    const workbookText=norm(allValues.join(' '));
    const warnings=[];
    const filenameMeta=inferMetadata(fileName);
    if(filenameMeta.source_class_code&&!workbookText.includes(norm(filenameMeta.source_class_code))&&
       !workbookText.includes(norm(classNamesForMetadata(filenameMeta.source_class_code))))
      warnings.push('A classe indicada no nome do ficheiro não foi confirmada textualmente no conteúdo do livro.');
    if(filenameMeta.source_school_year){
      const years=filenameMeta.source_school_year.replace('/',' ');
      if(!workbookText.includes(norm(years))&&!workbookText.includes(norm(filenameMeta.source_school_year)))
        warnings.push('O ano lectivo indicado no nome do ficheiro não foi confirmado textualmente no conteúdo do livro.');
    }
    if(filenameMeta.source_group && !workbookText.includes(norm('turma '+filenameMeta.source_group)) && !workbookText.includes(norm('grupo '+filenameMeta.source_group)))
      warnings.push('A turma indicada no nome do ficheiro não foi confirmada textualmente no conteúdo do livro.');
    if(filenameMeta.source_shift && !workbookText.includes(norm(filenameMeta.source_shift)))
      warnings.push('O turno indicado no nome do ficheiro não foi confirmado textualmente no conteúdo do livro.');
    return {metadata:meta,sheetName,rows,diagnostics:{
      sheetCount:workbook.SheetNames.length,studentRows:rows.length,
      gradeCells:rows.reduce((n,r)=>n+r.raw_student_data.grades.length,0),
      duplicateGradeCells:rows.reduce((n,r)=>n+Number(r.raw_student_data.grade_duplicate_count||0),0),
      gradeConflicts:rows.reduce((n,r)=>n+r.raw_student_data.grade_conflicts.length,0),
      selectedSheet:sheetName,gradesSource:'Pauta Final',
      metadataWarnings:warnings,
      ignoredSheets:workbook.SheetNames.filter(name=>name!==sheetName)
    }};
  }
  function classNamesForMetadata(code){
    return ({'7':'7ª Classe','8':'8ª Classe','9':'9ª Classe',EJA1:'1º Ano EJA',EJA2:'2º Ano EJA'})[code]||code;
  }
  return Object.freeze({inferMetadata,classifyDiscipline,classifyGradeType,likelyStudentName,findStudentRows,headerForColumn,extractFinalStatus,reconcileGrades,parseWorkbookBuffer});
});
