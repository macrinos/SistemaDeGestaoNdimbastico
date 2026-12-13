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
    // Evitar que "Ed. Física" seja confundida com a disciplina genérica Física.
    if(/^(?:ed )?fisica$|^educacao fisica$/.test(n)) return {code:'educacao_fisica',name:'Educação Física',applicable:learningPath!=='eja',variant:''};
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
    return !/^(nome|nome do aluno|aluno|aluna|total|media|media geral|pauta final|classificacao|classificacao final|situacao|observacao|disciplina)$/.test(n)
      && !/(total de alunos|media da turma|director|professor|disciplina)/.test(n);
  }
  function likelyProcess(value){
    const s=text(value);
    if(!s) return false;
    if(typeof value==='number') return Number.isInteger(value)&&value>=1;
    return /^[A-Z0-9][A-Z0-9 ./_-]{1,24}$/i.test(s) && /\d/.test(s);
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
    // Propagar apenas cabeçalhos mesclados; mantém a origem da célula principal.
    for(const m of sheet['!merges']||[]){
      const cell=sheet[XLSX.utils.encode_cell({r:m.s.r,c:m.s.c})];
      for(let rr=m.s.r;rr<=m.e.r;rr++) for(let cc=m.s.c;cc<=m.e.c;cc++){
        if(!rows[rr]) rows[rr]=[];
        if(!rows[rr][cc]) rows[rr][cc]=cell||null;
      }
    }
    return rows;
  }
  function findStudentRows(grid){
    const out=[];
    for(let r=0;r<grid.length;r++){
      const row=grid[r]||[];
      const candidates=[];
      for(let c=0;c<row.length;c++){
        const v=row[c]?.w??row[c]?.v;
        if(likelyStudentName(v)) candidates.push({name:text(v),nameCol:c});
      }
      if(!candidates.length) continue;
      // A primeira coluna nominal costuma ser a identificação do aluno.
      const chosen=candidates.sort((a,b)=>a.nameCol-b.nameCol)[0];
      let process='',processCol=-1;
      for(let c=Math.max(0,chosen.nameCol-5);c<chosen.nameCol;c++){
        const v=row[c]?.w??row[c]?.v;
        if(likelyProcess(v)){process=text(v);processCol=c;break;}
      }
      // Excluir linhas de cabeçalho e totais que por acaso contenham duas palavras.
      if(!chosen.name || norm(chosen.name).split(' ').length<2) continue;
      out.push({rowIndex:r,name:chosen.name,nameCol:chosen.nameCol,process,processCol});
    }
    return out;
  }
  function headerForColumn(grid,rowIndex,col,learningPath){
    let discipline=null,gradeType='',period='';
    const start=Math.max(0,rowIndex-120);
    for(let r=start;r<rowIndex;r++){
      const cell=grid[r]?.[col];
      const value=text(cell?.v);
      if(!value) continue;
      const d=classifyDiscipline(value,learningPath);
      if(d) discipline=d;
      const gt=classifyGradeType(value);
      if(gt) gradeType=gt;
      const p=value.match(/(?:tri(?:mestre)?\s*)?([123])(?:º|ª)?\s*(?:tri|trimestre)?/i);
      if(p) period='T'+p[1];
    }
    return {discipline,gradeType,period};
  }
  function extractGrades(grid,student,learningPath,sheetName,XLSX){
    const row=grid[student.rowIndex]||[], grades=[];
    const rowDiscipline=row.map(cell=>classifyDiscipline(cell?.v,learningPath)).find(Boolean)||null;
    const rowGradeType=row.map(cell=>classifyGradeType(cell?.v)).find(Boolean)||'';
    for(let c=0;c<row.length;c++){
      if(c===student.nameCol||c===student.processCol) continue;
      const cell=row[c];
      if(!cell) continue;
      const header=headerForColumn(grid,student.rowIndex,c,learningPath);
      if(!header.discipline&&rowDiscipline) header.discipline=rowDiscipline;
      if(!header.gradeType&&rowGradeType) header.gradeType=rowGradeType;
      if(!header.discipline||!header.gradeType) continue;
      const value=parseGradeValue(cell);
      const formula=cell.f?String(cell.f):null;
      const raw=cell.v==null?(formula?'='+formula:''):String(cell.v);
      if(value===null&&!formula&&raw==='') continue;
      const d=header.discipline;
      grades.push({
        discipline_code:d.code,discipline_name:d.name,
        discipline_variant:d.variant||'',grade_type:header.gradeType,
        assessment_period:header.period||'',
        grade_value:value,raw_value:raw,raw_formula:formula,
        is_applicable:d.applicable!==false,
        source_sheet:sheetName,
        source_cell:typeof XLSX!=='undefined'&&XLSX.utils?XLSX.utils.encode_cell({r:student.rowIndex,c}):null,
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
  function parseWorkbookBuffer(buffer,fileName,metadataOverride){
    const XLSX=typeof window!=='undefined'?window.XLSX:null;
    if(!XLSX) throw new Error('A biblioteca XLSX não carregou. Actualize a página.');
    const workbook=XLSX.read(buffer,{type:'array',cellFormula:true,cellDates:true,cellNF:true,raw:true});
    if(!workbook.SheetNames?.length) throw new Error('O ficheiro não contém folhas de cálculo legíveis.');
    const meta={...inferMetadata(fileName),...(metadataOverride||{})};
    const learningPath=['EJA1','EJA2'].includes(meta.source_class_code)?'eja':'regular';
    const candidates=[];
    for(const sheetName of workbook.SheetNames){
      const sn=norm(sheetName);
      // Folhas documentais não são fontes de importação de notas.
      if(/termo|certificado|boletim|cartao|lista|frequencia|ficha|estatistica|relatorio/.test(sn)) continue;
      const grid=readSheetGrid(workbook.Sheets[sheetName],XLSX);
      const students=findStudentRows(grid);
      if(!students.length) continue;
      let gradeCount=0;
      const extracted=students.map(student=>{
        const grades=extractGrades(grid,student,learningPath,sheetName,XLSX);
        gradeCount+=grades.length;
        return {...student,grades};
      });
      if(!gradeCount) continue;
      const priority=sn.includes('pauta final')?1000:
        sn.includes('mini pauta')||sn.includes('minipauta')?900:
        sn.includes('pauta geral')?800:sn.includes('pauta')?600:
        sn.includes('notas')||sn.includes('classificacao')?300:0;
      candidates.push({sheetName,grid,students:extracted,gradeCount,priority,
        score:priority+gradeCount*10+Math.min(extracted.length,300)*0.1});
    }
    if(!candidates.length) throw new Error('Não foi encontrada uma folha de pauta com classificações reconhecidas. Folhas disponíveis: '+workbook.SheetNames.join(' | ')+'.');
    candidates.sort((a,b)=>b.score-a.score);
    const best=candidates[0];
    const totalGradeCells=candidates.reduce((sum,item)=>sum+item.gradeCount,0);
    const grouped=new Map(), rows=[];
    for(const sheet of candidates){
      for(const s of sheet.students){
        const pn=norm(s.process).toUpperCase().replace(/\s+/g,'');
        const nn=norm(s.name).toUpperCase();
        const key=pn&&nn?pn+'|'+nn:'row:'+sheet.sheetName+':'+(s.rowIndex+1);
        let target=grouped.get(key);
        if(!target){
          const raw={
            name:s.name,process:s.process,grades:[],
            source_rows:[],
            foreign_language:'',
            final_status:/pauta final|pauta geral/.test(norm(sheet.sheetName))?extractFinalStatus(sheet.grid[s.rowIndex]||[]):'',
            final_observation:'',
            grade_conflicts:[],
            parser_sheet_candidates:candidates.slice(0,10).map(x=>({sheet:x.sheetName,students:x.students.length,grades:x.gradeCount}))
          };
          target={
            source_sheet:sheet.sheetName,source_row:s.rowIndex+1,
            source_process_number:s.process||'',
            source_process_normalized:s.process?String(s.process).normalize('NFKC').trim().toUpperCase().replace(/\s+/g,''):'',
            source_full_name:s.name,
            source_name_normalized:nn,
            source_birth_date:null,source_sex:null,
            raw_student_data:raw,
            parser_duplicate:false,
            gradeMap:new Map()
          };
          grouped.set(key,target);
          rows.push(target);
        }
        target.raw_student_data.source_rows.push({sheet:sheet.sheetName,row:s.rowIndex+1});
        const status=/pauta final|pauta geral/.test(norm(sheet.sheetName))?extractFinalStatus(sheet.grid[s.rowIndex]||[]):'';
        if(status) target.raw_student_data.final_status=status;
        let added=0;
        for(const grade of s.grades){
          const gradeKey=[grade.discipline_code,grade.discipline_variant,grade.grade_type,grade.assessment_period].join('|');
          const previous=target.gradeMap.get(gradeKey);
          if(!previous){
            target.gradeMap.set(gradeKey,grade);
            added++;
          }else if(previous.grade_value!==grade.grade_value || previous.raw_value!==grade.raw_value){
            target.parser_duplicate=true;
            target.raw_student_data.grade_conflicts.push({
              discipline_name:grade.discipline_name,grade_type:grade.grade_type,
              first_value:previous.raw_value,other_value:grade.raw_value,
              source_sheet:grade.source_sheet,source_row:grade.source_row,source_cell:grade.source_cell
            });
          }
        }
        if(target.raw_student_data.source_rows.length>1 && added===0 && !s.grades.length) target.parser_duplicate=true;
        const rowLanguage=(sheet.grid[s.rowIndex]||[]).map(cell=>norm(cell?.v)).find(value=>value==='frances'||value==='ingles')||'';
        const gradeLanguage=s.grades.find(g=>g.discipline_code==='lingua_estrangeira')?.discipline_variant||'';
        const language=gradeLanguage||rowLanguage;
        if(language){
          if(!target.raw_student_data.foreign_language) target.raw_student_data.foreign_language=language;
          target.gradeMap.forEach(grade=>{
            if(grade.discipline_code==='lingua_estrangeira'&&!grade.discipline_variant) grade.discipline_variant=language;
          });
        }
      }
    }
    rows.forEach(row=>{
      const languageGrades=Array.from(row.gradeMap.values()).filter(g=>g.discipline_code==='lingua_estrangeira');
      const variants=Array.from(new Set(languageGrades.map(g=>g.discipline_variant).filter(Boolean)));
      if(variants.length>1){
        row.parser_duplicate=true;
        row.raw_student_data.grade_conflicts.push({
          discipline_name:'Língua Estrangeira',grade_type:'VARIANTE',
          first_value:variants[0],other_value:variants[1],
          source_sheet:languageGrades.find(g=>g.discipline_variant===variants[1])?.source_sheet||row.source_sheet,
          source_row:languageGrades.find(g=>g.discipline_variant===variants[1])?.source_row||row.source_row,
          source_cell:languageGrades.find(g=>g.discipline_variant===variants[1])?.source_cell||''
        });
        row.raw_student_data.foreign_language=variants[0];
        for(const [key,grade] of row.gradeMap.entries()){
          if(grade.discipline_code==='lingua_estrangeira'&&grade.discipline_variant!==variants[0]) row.gradeMap.delete(key);
        }
      }
      row.raw_student_data.grades=Array.from(row.gradeMap.values());
      delete row.gradeMap;
    });
    return {metadata:meta,sheetName:best.sheetName,rows,diagnostics:{
      sheetCount:workbook.SheetNames.length,studentRows:rows.length,gradeCells:totalGradeCells,
      selectedSheet:best.sheetName,
      availableCandidateSheets:candidates.slice(0,10).map(x=>({name:x.sheetName,students:x.students.length,grades:x.gradeCount}))
    }};
  }
  return Object.freeze({inferMetadata,classifyDiscipline,classifyGradeType,likelyStudentName,likelyProcess,findStudentRows,headerForColumn,extractFinalStatus,parseWorkbookBuffer});
});
