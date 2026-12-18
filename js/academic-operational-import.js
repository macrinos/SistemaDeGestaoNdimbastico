/* Camada de importação operacional de anos lectivos.
 * A pré-visualização é pura (sem escrita). A confirmação e reversão só podem
 * ocorrer através das RPC transaccionais do servidor.
 */
(function(root,factory){
  const api=factory();
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  if(root)root.AcademicOperationalImport=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const norm=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'')
    .toLocaleLowerCase('pt-PT').replace(/[^a-z0-9]+/g,' ').trim() .replace(/\s+/g,' ');
  const text=value=>String(value??'').trim();
  const round=value=>{const n=Number(value);return Number.isFinite(n)?Math.floor(n+0.5):null;};
  const uid=()=>('imp_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,10));
  const stableFingerprint=value=>{
    const input=JSON.stringify(value);let h1=0x811c9dc5,h2=0x9e3779b9;
    for(let i=0;i<input.length;i++){const c=input.charCodeAt(i);h1=Math.imul(h1^c,0x01000193);h2=Math.imul(h2^(c+i),0x85ebca6b);}
    return [h1>>>0,h2>>>0,input.length].map(x=>x.toString(16).padStart(8,'0')).join('');
  };
  const gradeField=type=>{
    const t=String(type||'').toUpperCase();
    if(/^(MAC|NPT|NPP|NP|MT)[123]$/.test(t))return t.toLowerCase();
    if(t==='NE'||t==='REC')return t.toLowerCase();
    return null;
  };
  const canonicalDiscipline=name=>{
    const n=norm(name);
    const aliases={
      'ed fisica':'Ed. Física','educacao fisica':'Ed. Física','educacao moral e civica':'E.M.C',
      'emc':'E.M.C','e m c':'E.M.C','educacao visual e plastica':'E.V.P','evp':'E.V.P',
      'lingua portuguesa':'Língua Portuguesa','lingua inglesa':'Língua Inglesa','lingua francesa':'Língua Francesa',
      'educacao laboral':'Ed. Laboral'
    };
    return aliases[n]||text(name);
  };
  const noteId=(studentId,discipline,year)=>studentId+'__'+discipline+'__'+String(year||'').replaceAll('/','_');
  const unwrapStudent=raw=>{
    const data=raw?.data&&typeof raw.data==='object'&&!Array.isArray(raw.data)?raw.data:{};
    return {...data,...(raw||{}),nome:raw?.nome||raw?.name||raw?.full_name||data.nome||data.name||data.full_name||''};
  };
  const statusOf=row=>row.match_status|| (row.source_identity_status==='manual_review'?'manual_review':'new_student');
  function buildPreview({workbooks,existingStudents=[],schoolYear,existingYear=false,isFirstOperationalYear=!existingYear}={}){
    if(!Array.isArray(workbooks)||!workbooks.length)throw new Error('Adicione pelo menos um livro XLSM.');
    const errors=[],warnings=[],students=[],ignoredStudents=[],seen=new Set();
    if(existingYear)errors.push({code:'year_already_imported',message:'Este ano lectivo já tem uma importação operacional. Reverta o lote anterior antes de o substituir.'});
    for(const book of workbooks){
      const parsed=book.parsed||book;
      const meta=parsed.metadata||{};
      const year=text(meta.source_school_year||schoolYear);
      const classCode=text(meta.source_class_code);
      if(!year||year!==text(schoolYear))errors.push({code:'year_mismatch',file:book.fileName||meta.file_name||'',message:'O ano lectivo do livro não coincide com o ano seleccionado.'});
      if(!classCode)errors.push({code:'class_missing',file:book.fileName||'',message:'Classe não identificada no livro.'});
      if(parsed.read_only!==true)errors.push({code:'parser_contract',file:book.fileName||'',message:'O parser não declarou o resultado como leitura apenas.'});
      if(!Array.isArray(parsed.students))errors.push({code:'students_missing',file:book.fileName||'',message:'O livro não contém uma lista de alunos interpretável.'});
      for(const row of parsed.students||[]){
        const sourceKey=[year,classCode,norm(row.source_full_name),text(row.source_order_number)].join('|');
        if(seen.has(sourceKey)){errors.push({code:'duplicate_source_row',student:row.source_full_name,file:book.fileName||''});continue;}
        seen.add(sourceKey);
        const officialGrades=row.final_grades||[];
        const gradeValues=[...(row.mini_grades||[]),...officialGrades];
        const hasAnyGrade=gradeValues.some(g=>g.grade_value!==null&&g.grade_value!==undefined&&g.grade_value!==''&&Number.isFinite(Number(g.grade_value)));
        const sourceStatus=norm(row.diagnostics?.has_final?row.final_status:(row.source_status||row.final_status||''));
        const ignoredReason=/desist/.test(sourceStatus)?'desistente':(!hasAnyGrade?'sem_classificacoes':'');
        if(ignoredReason){
          const ignored={student:row.source_full_name,file:book.fileName||meta.file_name||'',
            source_sheet:row.source_sheet||'',source_row:row.source_row||null,
            order_number:row.source_order_number||'',source_status:row.source_status||row.final_status||'',
            reason:ignoredReason,mini_grade_count:(row.mini_grades||[]).length,final_grade_count:officialGrades.length};
          ignoredStudents.push(ignored);
          warnings.push({code:ignoredReason==='desistente'?'desistente_ignored':'student_without_grades_ignored',
            student:row.source_full_name,file:book.fileName||meta.file_name||'',
            message:ignoredReason==='desistente'?'Aluno identificado como desistente; excluído da importação operacional e mantido no relatório.':'Aluno sem classificações numéricas nas Mini-Pautas e na Pauta Final; excluído e mantido no relatório.'});
          continue;
        }
        const match=statusOf(row);
        const rowAdminReviewReasons=[];
        if(match==='manual_review'){
          rowAdminReviewReasons.push({code:'identity_review',message:'Identidade ambígua: exige associação ou confirmação administrativa.'});
          warnings.push({code:'identity_pending_review',student:row.source_full_name,file:book.fileName||'',
            message:'Este aluno ficará pendente de revisão administrativa; os restantes alunos da turma podem ser importados.'});
        }
        if(row.requires_transition_review){
          rowAdminReviewReasons.push({code:'failed_student_appears_promoted',message:'O registo anterior indica reprovação e a lista actual coloca o aluno numa classe superior. Exige confirmação administrativa.'});
          warnings.push({code:'failed_student_appears_promoted',student:row.source_full_name,file:book.fileName||'',
            message:'Este aluno ficará pendente de confirmação administrativa da progressão; os restantes alunos da turma podem ser importados.'});
        }
        const rec=row.reconciliation||{};
        const officialBySlot=new Map(officialGrades.map(g=>[[g.discipline_code,g.discipline_variant||'',g.grade_type].join('|'),g]));
        const reviewResults=(rec.results||[]).filter(result=>String(result.status||'').startsWith('review')||result.status==='missing_mini_grade');
        const unresolvedReviews=reviewResults.filter(result=>{
          const official=officialBySlot.get([result.discipline_code,result.discipline_variant||'',result.grade_type].join('|'));
          return !official||official.grade_value===null||official.grade_value===undefined||!Number.isFinite(Number(official.grade_value));
        });
        if(unresolvedReviews.length)rowAdminReviewReasons.push({code:'grade_reconciliation_review',message:'Existem classificações sem reconciliação segura.',count:unresolvedReviews.length,details:unresolvedReviews});
        const overriddenReviews=reviewResults.filter(result=>{
          const official=officialBySlot.get([result.discipline_code,result.discipline_variant||'',result.grade_type].join('|'));
          return !!official&&official.grade_value!==null&&official.grade_value!==undefined&&Number.isFinite(Number(official.grade_value));
        });
        if(overriddenReviews.length)warnings.push({code:'official_final_authoritative',student:row.source_full_name,file:book.fileName||'',count:overriddenReviews.length,
          details:overriddenReviews.map(result=>{
            const official=officialBySlot.get([result.discipline_code,result.discipline_variant||'',result.grade_type].join('|'));
            return {...result,official_value:official.source_grade_value??official.grade_value,official_source_sheet:official.source_sheet||'',official_source_cell:official.source_cell||''};
          })});
        if(!row.diagnostics?.has_final)warnings.push({code:'missing_final_row_included',student:row.source_full_name,file:book.fileName||'',message:'Aluno incluído com as classificações disponíveis nas Mini-Pautas. A ausência de linha na Pauta Final fica registada; nenhum valor oficial em falta foi inventado.'});
        if(!row.diagnostics?.has_mini&&!officialGrades.some(g=>g.grade_value!==null&&g.grade_value!==undefined&&Number.isFinite(Number(g.grade_value)))){
          rowAdminReviewReasons.push({code:'mini_pauta_missing',message:'Sem Mini-Pauta e sem classificações oficiais utilizáveis na Pauta Final.'});
        }else if(!row.diagnostics?.has_mini){
          warnings.push({code:'official_final_only',student:row.source_full_name,file:book.fileName||'',count:officialGrades.length,
            message:'Mini-Pauta ausente; foram preparadas apenas as classificações existentes na Pauta Final.'});
        }
        const matched=['auto_matched','reviewed_candidate'].includes(match)?existingStudents.map(unwrapStudent).find(s=>String(s.id)===String(row.matched_student_id)||String(s.masterId||'')===String(row.matched_identity_id||'')):null;
        if(['auto_matched','reviewed_candidate'].includes(match)&&!matched)errors.push({code:'matched_student_not_found',student:row.source_full_name});
        const source=matched||{};
        const studentId=uid();
        const masterId=matched?(source.masterId||source.id):studentId;
        const student={
          id:studentId,masterId,nome:text(row.source_full_name),processo:text(row.source_process_number||source.processo),matricula:text(row.source_enrollment_number||source.matricula),
          sexo:text(row.source_sex||source.sexo),dnasc:text(row.source_birth_date||source.dnasc),
          idadeFicheiro:row.source_age??source.idadeFicheiro??0,
          classe:classCode,turma:text(meta.source_group),periodo:text(meta.source_shift),
          anoLectivo:year,lingua:text(row.foreign_language||source.lingua),
          vez:source.vez||'1ª',repetente:source.repetente||false,
          ...(row.requires_transition_review?{academicRosterReview:'VERIFICAR ALUNO'}:{}),
          _operationalImport:{source_file:book.fileName||meta.file_name||'',source_sheet:row.source_sheet||'',source_row:row.source_row||null,
            matched_existing:!!matched,source_identity_status:row.source_identity_status||'',match_reason:row.match_reason||''}
        };
        const byDiscipline=new Map();
        const ensureNote=(discipline,g)=>{
          if(!byDiscipline.has(discipline))byDiscipline.set(discipline,{id:noteId(studentId,discipline,year),alunoId:studentId,nome:text(row.source_full_name),disciplina:discipline,
            discipline_code:g.discipline_code||norm(discipline).replace(/ /g,'_'),discipline_variant:g.discipline_variant||'',anoLectivo:year,
            mac1:null,npt1:null,npp1:null,np1:null,mt1:null,mac2:null,npt2:null,npp2:null,np2:null,mt2:null,
            mac3:null,npt3:null,npp3:null,np3:null,mt3:null,ne:null,rec:null});
          return byDiscipline.get(discipline);
        };
        const mini=(rec.corrected_mini_grades?.length?rec.corrected_mini_grades:row.mini_grades)||[];
        for(const g of mini){
          const discipline=canonicalDiscipline(g.discipline_name||g.discipline_code);
          const note=ensureNote(discipline,g);
          const field=gradeField(g.grade_type);
          if(field)byDiscipline.get(discipline)[field]=g.operational_value!==undefined?Number(g.operational_value):g.reconciled_value!==undefined?Number(g.reconciled_value):g.source_grade_value!==undefined?Number(g.source_grade_value):g.grade_value===null?null:Number(g.grade_value);
          if(g.original_grade_value!==undefined||g.is_reconciled){
            if(!byDiscipline.get(discipline)._importAudit)byDiscipline.get(discipline)._importAudit=[];
            byDiscipline.get(discipline)._importAudit.push({type:g.grade_type,original:g.original_grade_value??null,operational:g.operational_value??g.reconciled_value??g.grade_value,source_sheet:g.source_sheet,source_cell:g.source_cell});
          }
        }
        for(const [discipline,note] of byDiscipline){
          note._sourceGrades=(rec.corrected_mini_grades?.length?rec.corrected_mini_grades:row.mini_grades||[])
            .filter(g=>canonicalDiscipline(g.discipline_name||g.discipline_code)===discipline)
            .map(g=>({discipline_code:g.discipline_code||note.discipline_code,discipline_name:g.discipline_name||discipline,discipline_variant:g.discipline_variant||'',grade_type:g.grade_type,grade_value:g.operational_value!==undefined?Number(g.operational_value):g.reconciled_value!==undefined?Number(g.reconciled_value):g.source_grade_value!==undefined?Number(g.source_grade_value):g.grade_value,raw_value:g.raw_value??g.original_grade_value??g.source_grade_value??null,raw_formula:g.raw_formula||'',original_grade_value:g.original_grade_value??g.source_grade_value??null,is_reconciled:!!g.is_reconciled,source_sheet:g.source_sheet||'',source_cell:g.source_cell||'',source_row:g.source_row||null,is_applicable:g.is_applicable!==false}));
        }
        for(const official of officialGrades){
          const discipline=canonicalDiscipline(official.discipline_name||official.discipline_code);
          const note=ensureNote(discipline,official);
          const field=gradeField(official.grade_type);
          if(field&&/^MT[123]$/.test(official.grade_type)){
            const originalGrade=(note._sourceGrades||[]).find(g=>g.grade_type===official.grade_type&&(g.discipline_variant||'')===(official.discipline_variant||''));
            const original=originalGrade?{value:originalGrade.original_grade_value??originalGrade.raw_value??originalGrade.grade_value,raw_value:originalGrade.raw_value,raw_formula:originalGrade.raw_formula,
              source_sheet:originalGrade.source_sheet,source_cell:originalGrade.source_cell,source_row:originalGrade.source_row}:null;
            note[field]=round(official.grade_value);
            if(!note._sourceGrades)note._sourceGrades=[];
            const officialRecord={discipline_code:official.discipline_code||note.discipline_code,discipline_name:official.discipline_name||discipline,
              discipline_variant:official.discipline_variant||'',grade_type:official.grade_type,grade_value:Number(official.source_grade_value??official.grade_value),
              raw_value:original?.raw_value??null,raw_formula:original?.raw_formula||'',original_mini_value:original?.value??null,
              source_sheet:original?.source_sheet||'',source_cell:original?.source_cell||'',source_row:original?.source_row??null,
              official_source_sheet:official.source_sheet||'',official_source_cell:official.source_cell||'',
              official_value:Number(official.source_grade_value??official.grade_value),is_applicable:official.is_applicable!==false,authority:'final_pauta'};
            const index=note._sourceGrades.findIndex(g=>g.grade_type===official.grade_type&&(g.discipline_variant||'')===(official.discipline_variant||''));
            if(index>=0)note._sourceGrades[index]=officialRecord;else note._sourceGrades.push(officialRecord);
            if(original&&Number(original.value)!==Number(official.grade_value)){
              if(!note._importAudit)note._importAudit=[];
              note._importAudit.push({kind:'official_final_override',discipline_code:note.discipline_code,discipline,grade_type:official.grade_type,
                mini_original_value:original.value,official_value:official.source_grade_value??official.grade_value,
                mini_source_sheet:original.source_sheet,mini_source_cell:original.source_cell,
                official_source_sheet:official.source_sheet||'',official_source_cell:official.source_cell||''});
            }else if(!original){
              if(!note._importAudit)note._importAudit=[];
              note._importAudit.push({kind:'official_final_fills_missing_mini',discipline_code:note.discipline_code,discipline,grade_type:official.grade_type,
                mini_original_value:null,official_value:official.source_grade_value??official.grade_value,
                official_source_sheet:official.source_sheet||'',official_source_cell:official.source_cell||''});
            }
          }
          if(official.grade_type==='NE')note.ne=round(official.grade_value);
          if(official.grade_type==='MF')note.mf=round(official.grade_value);
          if(official.grade_type==='REC')note.rec=round(official.grade_value);
        }
        for(const [discipline,note] of byDiscipline){
          note.mt1=note.mt1===null?null:round(note.mt1);note.mt2=note.mt2===null?null:round(note.mt2);note.mt3=note.mt3===null?null:round(note.mt3);
        }
        const finalMfd=new Map(officialGrades.filter(g=>g.grade_type==='MFD').map(g=>[canonicalDiscipline(g.discipline_name||g.discipline_code),round(g.grade_value)]));
        for(const [discipline,note] of byDiscipline){
          if(finalMfd.has(discipline)){
            const official=officialGrades.find(g=>g.grade_type==='MFD'&&canonicalDiscipline(g.discipline_name||g.discipline_code)===discipline);
            note._officialMfd=finalMfd.get(discipline);
            note._officialMfdRaw=Number(official?.source_grade_value??official?.grade_value??finalMfd.get(discipline));
            const originalMfd=(note._sourceGrades||[]).find(g=>g.grade_type==='MFD');
            const originalMfdValue=originalMfd?(originalMfd.original_grade_value??originalMfd.raw_value??originalMfd.grade_value):null;
            if(originalMfd){
              originalMfd.original_mini_value=originalMfdValue;
              originalMfd.grade_value=note._officialMfdRaw;
              originalMfd.official_value=note._officialMfdRaw;
              originalMfd.official_source_sheet=official?.source_sheet||'';
              originalMfd.official_source_cell=official?.source_cell||'';
              originalMfd.authority='final_pauta';
            }
            if(!note._importAudit)note._importAudit=[];
            note._importAudit.push({kind:originalMfd&&Number(originalMfdValue)!==Number(note._officialMfdRaw)?'official_final_override':(originalMfd?'official_final_authority':'official_final_fills_missing_mini'),
              discipline_code:note.discipline_code,discipline,grade_type:'MFD',mini_original_value:originalMfdValue,
              official_value:official?.source_grade_value??official?.grade_value,
              mini_source_sheet:originalMfd?.source_sheet||'',mini_source_cell:originalMfd?.source_cell||'',
              official_source_sheet:official?.source_sheet||'',official_source_cell:official?.source_cell||''});
          }
        }
        students.push({source:row,student,notes:[...byDiscipline.values()],match_status:match,matched_existing_id:matched?.id||null,
          admin_review_reasons:rowAdminReviewReasons,fileName:book.fileName||meta.file_name||''});
      }
    }
    const importableStudents=students.filter(x=>!(x.admin_review_reasons||[]).length);
    const pendingReviewStudents=students.filter(x=>(x.admin_review_reasons||[]).length);
    if(!students.length)errors.push({code:'no_operational_students',message:'Não existem alunos válidos nem situações pendentes para registar neste ano lectivo.'});
    const allYears=new Set(workbooks.map(b=>(b.parsed||b).metadata?.source_school_year||schoolYear));
    if(allYears.size>1)errors.push({code:'multiple_school_years'});
    const classes=new Set(workbooks.map(b=>(b.parsed||b).metadata?.source_class_code||''));
    const groups=new Set(workbooks.map(b=>{const m=(b.parsed||b).metadata||{};return [m.source_class_code,m.source_group,m.source_shift].join('|');}));
    const fingerprintSource=students.map(x=>({file:x.fileName,name:norm(x.source.source_full_name),order:x.source.source_order_number||'',class:x.student.classe,group:x.student.turma,match_status:x.match_status,matched_existing_id:x.matched_existing_id||'',requires_transition_review:!!x.source.requires_transition_review,final_status:x.source.final_status||'',final_row_present:x.source.diagnostics?.has_final!==false,mini_row_present:x.source.diagnostics?.has_mini===true,grades:x.notes.map(n=>({discipline:n.discipline_code,fields:['mac1','npt1','npp1','np1','mt1','mac2','npt2','npp2','np2','mt2','mac3','npt3','np3','mt3','ne','mf','rec','_officialMfd','_officialMfdRaw'].map(k=>n[k])}))}));
    const toPayloadItem=x=>({student:x.student,notes:x.notes,source:{file:x.fileName,sheet:x.source.source_sheet,row:x.source.source_row,order_number:x.source.source_order_number||'',final_status:x.source.final_status||'',final_row_present:x.source.diagnostics?.has_final!==false,mini_row_present:x.source.diagnostics?.has_mini===true,
        grade_audit:x.notes.flatMap(note=>note._importAudit||[])},matched_existing_id:x.matched_existing_id,match_status:x.match_status,requires_transition_review:!!x.source.requires_transition_review});
    const pendingItems=pendingReviewStudents.map(x=>({review_id:'review_'+stableFingerprint({year:text(schoolYear),file:x.fileName,class:x.student.classe,group:x.student.turma,name:norm(x.source.source_full_name),order:x.source.source_order_number||'',process:x.source.source_process_number||'',enrollment:x.source.source_enrollment_number||''}),
      student_name:x.student.nome,class_code:x.student.classe,group_name:x.student.turma,file_name:x.fileName||'',
      reasons:x.admin_review_reasons||[],candidates:x.source.match_candidates||[],item:toPayloadItem(x)}));
    const payload={id:uid(),fingerprint:stableFingerprint({school_year:text(schoolYear),rows:fingerprintSource,ignored:ignoredStudents,pending:pendingItems.map(x=>x.review_id)}),school_year:text(schoolYear),is_first_operational_year:!!isFirstOperationalYear,created_at:new Date().toISOString(),
      students:importableStudents.map(toPayloadItem),pending_review_students:pendingItems,
      ignored_students:ignoredStudents,
      diagnostics:{student_count:students.length,importable_count:importableStudents.length,pending_review_count:pendingItems.length,ignored_count:ignoredStudents.length,note_count:importableStudents.reduce((n,x)=>n+x.notes.length,0),class_count:classes.size,group_count:groups.size}};
    return {payload,students,ignored_students:ignoredStudents,errors,warnings,can_commit:errors.length===0&&(importableStudents.length>0||pendingItems.length>0),summary:{students:students.length,importable_students:importableStudents.length,pending_review:pendingItems.length,new_students:importableStudents.filter(x=>x.match_status==='new_student').length,matched_students:importableStudents.filter(x=>['auto_matched','reviewed_candidate'].includes(x.match_status)).length,needs_transition_review:students.filter(x=>x.source.requires_transition_review).length,ignored_students:ignoredStudents.length,notes:payload.diagnostics.note_count,errors:errors.length,warnings:warnings.length}};
  }
  function previousSchoolYear(year){
    const match=String(year||'').match(/^(\d{4})\/(\d{4})$/);
    return match?String(Number(match[1])-1)+'/'+String(Number(match[1])):'';
  }
  function buildRosterPreview({workbooks,existingStudents=[],schoolYear,isFirstOperationalYear=false}={}){
    if(!Array.isArray(workbooks)||!workbooks.length)throw new Error('Adicione pelo menos uma lista nominal XLSM/XLSX.');
    const year=text(schoolYear),priorYear=previousSchoolYear(year);
    const errors=[],warnings=[],students=[],ignoredStudents=[],seenRows=new Set(),seenIdentities=new Set(),seenNumbers=new Set();
    if(!/^\d{4}\/\d{4}$/.test(year))errors.push({code:'year_invalid',message:'O ano lectivo seleccionado não é válido.'});
    for(const book of workbooks){
      const parsed=book.parsed||book,meta=parsed.metadata||{};
      if(parsed.read_only!==true)errors.push({code:'parser_contract',file:book.fileName||'',message:'O parser não declarou o resultado como leitura apenas.'});
      if(text(meta.source_school_year)!==year)errors.push({code:'year_mismatch',file:book.fileName||'',message:'O ano lectivo do ficheiro não coincide com o ano seleccionado.'});
      const classCode=text(meta.source_class_code),group=text(meta.source_group),shift=text(meta.source_shift);
      if(!classCode)errors.push({code:'class_missing',file:book.fileName||'',message:'Classe não identificada no nome do ficheiro.'});
      if(!group)errors.push({code:'group_missing',file:book.fileName||'',message:'Turma não identificada no nome do ficheiro.'});
      if(!shift)errors.push({code:'shift_missing',file:book.fileName||'',message:'Turno não identificado no nome do ficheiro.'});
      if(!Array.isArray(parsed.students))errors.push({code:'students_missing',file:book.fileName||'',message:'A lista nominal não contém alunos interpretáveis.'});
      for(const row of parsed.students||[]){
        const name=text(row.source_full_name),order=text(row.source_order_number);
        const rowKey=[year,classCode,group,norm(name),order].join('|');
        if(seenRows.has(rowKey)){errors.push({code:'duplicate_source_row',student:name,file:book.fileName||''});continue;}
        seenRows.add(rowKey);
        if(!name){errors.push({code:'name_missing',file:book.fileName||''});continue;}
        if(norm(row.source_status)==='desistente'){
          ignoredStudents.push({student:name,file:book.fileName||'',row:row.source_row,reason:'desistente'});
          warnings.push({code:'desistente_ignored',student:name,file:book.fileName||'',message:'Aluno desistente excluído do roster operacional; permanece no relatório.'});
          continue;
        }
        const match=text(row.match_status||'new_student');
        if(match==='manual_review'){
          warnings.push({code:'identity_pending_review',student:name,file:book.fileName||'',candidates:row.match_candidates||[],reason:row.match_reason||'Identidade ambígua',message:'Este aluno ficará pendente de revisão administrativa; os restantes alunos podem ser reconciliados.'});
          // Manter a linha visível na grelha para o administrador poder escolher
          // um candidato ou confirmar explicitamente que se trata de um aluno novo.
          const reviewId='review_'+stableFingerprint({year,classCode,group,name:norm(name),
            process:text(row.source_process_number),enrollment:text(row.source_enrollment_number),
            birth:text(row.source_birth_date),sex:text(row.source_sex),order});
          const reviewStudent={
            id:reviewId,masterId:reviewId,nome:name,processo:text(row.source_process_number),
            sexo:text(row.source_sex),dnasc:text(row.source_birth_date),
            idadeFicheiro:row.source_age??0,classe:classCode,turma:group,periodo:shift,
            lingua:row.foreign_language==='frances'?'Francês':row.foreign_language==='ingles'?'Inglês':'',
            anoLectivo:year,matricula:text(row.source_enrollment_number),vez:'1ª',
            _operationalImport:{mode:'roster_reconcile',source_file:book.fileName||'',
              source_sheet:row.source_sheet||'',source_row:row.source_row||null,
              matched_scope:'manual_review',match_reason:row.match_reason||''}
          };
          students.push({source:row,student:reviewStudent,notes:[],match_status:'manual_review',
            admin_review_reason:'IDENTITY_REVIEW_REQUIRED: '+(row.match_reason||'Identidade ambígua.'),
            matched_previous_student_id:null,existing_current_student_id:null,
            requires_transition_review:!!row.requires_transition_review,fileName:book.fileName||''});
          continue;
        }
        const candidateId=text(row.matched_student_id);
        const candidate=match==='auto_matched'||match==='reviewed_candidate'
          ?existingStudents.map(unwrapStudent).find(s=>String(s.id)===candidateId):null;
        let forceManualReview=false,reviewReason='';
        if((match==='auto_matched'||match==='reviewed_candidate')&&!candidate){
          forceManualReview=true;reviewReason='O candidato automático já não foi encontrado no roster operacional.';
        }
        const scope=text(row.matched_scope||candidate?.match_scope||
          (candidate&&text(candidate.anoLectivo||candidate.school_year)===year?'current_year':'previous_year'));
        if(candidate&&scope==='previous_year'){
          if(isFirstOperationalYear){forceManualReview=true;reviewReason='No ano operacional inicial não são permitidas associações a anos anteriores; confirme a identidade manualmente.';}
          if(text(candidate.anoLectivo||candidate.school_year)!==priorYear){
            forceManualReview=true;reviewReason='O candidato não pertence ao ano operacional imediatamente anterior.';
          }
        }
        if(candidate&&scope==='current_year'&&text(candidate.anoLectivo||candidate.school_year)!==year){
          forceManualReview=true;reviewReason='O candidato não pertence ao ano de destino seleccionado.';
        }
        const candidateClass=text(candidate?.class_code||candidate?.classe).toUpperCase().replace(/\s+/g,'');
        const targetClass=classCode.toUpperCase().replace(/\s+/g,'');
        const allowedPreviousClasses={'7':['7'],'8':['7','8'],'9':['8','9'],'EJA1':['EJA1'],'EJA2':['EJA1','EJA2']};
        if(candidate&&scope==='current_year'&&candidateClass!==targetClass){
          forceManualReview=true;reviewReason='O candidato do ano de destino pertence a outra classe.';
        }
        if(candidate&&scope==='previous_year'){
          const allowed=allowedPreviousClasses[targetClass]||[];
          if(!allowed.includes(candidateClass)){
            forceManualReview=true;reviewReason='A classe do candidato não é compatível com a transição do ano anterior.';
          }
          if(candidateClass!==targetClass){
            const status=norm(candidate.final_status||candidate.finalStatus||candidate.situation||'');
            if(!/^(aprovado|apto|transita)$/.test(status)&&!/reprov|nao apto|nao transita/.test(status)){
              forceManualReview=true;reviewReason='A situação do candidato do ano anterior não está resolvida.';
            }
          }
        }
        if(candidate&&scope!=='current_year'&&scope!=='previous_year'){
          forceManualReview=true;reviewReason='O âmbito da associação não foi identificado com segurança.';
        }
        if(forceManualReview){
          const reviewId='review_'+stableFingerprint({year,classCode,group,name:norm(name),
            process:text(row.source_process_number),enrollment:text(row.source_enrollment_number),
            birth:text(row.source_birth_date),sex:text(row.source_sex),order});
          const reviewStudent={
            id:reviewId,masterId:reviewId,nome:name,processo:text(row.source_process_number),
            sexo:text(row.source_sex),dnasc:text(row.source_birth_date),
            idadeFicheiro:row.source_age??0,classe:classCode,turma:group,periodo:shift,
            lingua:row.foreign_language==='frances'?'Francês':row.foreign_language==='ingles'?'Inglês':'',
            anoLectivo:year,matricula:text(row.source_enrollment_number),vez:'1ª',
            _operationalImport:{mode:'roster_reconcile',source_file:book.fileName||'',
              source_sheet:row.source_sheet||'',source_row:row.source_row||null,
              matched_scope:'manual_review',match_reason:row.match_reason||''}
          };
          const matchCandidates=row.match_candidates?.length?row.match_candidates:(candidate?[{
            id:candidate.id,name:candidate.nome||candidate.name||candidate.full_name||'',
            class_code:candidate.classe||candidate.class_code||'',turma:candidate.turma||'',
            match_scope:scope,masterId:candidate.masterId||candidate.academic_student_id||null
          }]:[]);
          students.push({source:{...row,match_candidates:matchCandidates},student:reviewStudent,notes:[],
            match_status:'manual_review',admin_review_reason:'ROSTER_REVIEW_REQUIRED: '+(reviewReason||'Associação insegura.'),
            matched_previous_student_id:null,existing_current_student_id:null,
            requires_transition_review:!!row.requires_transition_review,fileName:book.fileName||''});
          warnings.push({code:'identity_pending_review',student:name,file:book.fileName||'',
            candidates:matchCandidates,reason:reviewReason,message:reviewReason+' Este aluno ficará pendente; os restantes podem ser reconciliados.'});
          continue;
        }
        const currentMatch=!!candidate&&scope==='current_year';
        const previousMatch=!!candidate&&scope==='previous_year';
        const identityKey=previousMatch?text(candidate.academic_student_id||candidate.masterId||candidate.id):
          currentMatch?text(candidate.academic_student_id||candidate.masterId||candidate.id):'';
        if(identityKey){
          if(seenIdentities.has(identityKey))errors.push({code:'identity_in_multiple_target_classes',student:name,file:book.fileName||'',message:'A mesma identidade aparece em mais de uma lista/classe deste ano.'});
          seenIdentities.add(identityKey);
        }
        const enrollment=text(row.source_enrollment_number||candidate?.matricula||'');
        const process=text(row.source_process_number||candidate?.processo||'');
        const uniqueNumber=process?('P:'+process.toLowerCase()):enrollment?('M:'+enrollment.toLowerCase()):'';
        if(uniqueNumber){
          if(seenNumbers.has(uniqueNumber))errors.push({code:'duplicate_identity_number',student:name,file:book.fileName||'',message:'Número de processo/matrícula repetido em mais de uma lista.'});
          seenNumbers.add(uniqueNumber);
        }
        const identitySeed=previousMatch
          ?{year,previous_student_id:String(candidate.id)}
          :{year,classCode,group,process:process||'',enrollment:enrollment||'',
            name:norm(name),birth_date:text(row.source_birth_date||candidate?.dnasc||''),
            sex:text(row.source_sex||candidate?.sexo||''),order:process||enrollment?'':order};
        const studentId=currentMatch?String(candidate.id):'roster_'+stableFingerprint(identitySeed);
        const masterId=candidate?String(candidate.masterId||''):studentId;
        const language=row.foreign_language==='frances'?'Francês':row.foreign_language==='ingles'?'Inglês':text(candidate?.lingua||'');
        const priorClassRaw=previousMatch?(candidate?.class_code||candidate?.classe||''):(candidate?.previous_class_code||'');
        const priorClassMatch=String(priorClassRaw).toUpperCase().match(/EJA\s*[12]|[789]/);
        const priorClass=priorClassMatch?priorClassMatch[0].replace(/\s/g,''):'';
        const priorStatus=norm(previousMatch?candidate?.final_status:(candidate?.previous_final_status||''));
        const isRepeater=!!candidate&&priorClass===classCode&&/reprov/.test(priorStatus);
        const priorAttempt=Number(previousMatch?candidate?.attempt_number:candidate?.previous_attempt_number)||1;
        const currentAttempt=Number(String(candidate?.vez||'').match(/\d+/)?.[0])||1;
        const attemptNumber=isRepeater?priorAttempt+1:currentAttempt;
        const requiresReview=!!row.requires_transition_review;
        const student={
          id:studentId,masterId,nome:name,processo:process,
          sexo:text(row.source_sex||candidate?.sexo||''),dnasc:text(row.source_birth_date||candidate?.dnasc||''),
          idadeFicheiro:row.source_age??candidate?.idadeFicheiro??0,
          classe:classCode,turma:group,periodo:shift,lingua:language,anoLectivo:year,
          matricula:enrollment,vez:attemptNumber+'ª',
          repetente:isRepeater,
          ...(requiresReview?{academicRosterReview:'VERIFICAR ALUNO'}:{}),
          _operationalImport:{mode:'roster_reconcile',source_file:book.fileName||meta.file_name||'',
            source_sheet:row.source_sheet||'',source_row:row.source_row||null,
            matched_scope:scope,match_reason:row.match_reason||'',requires_transition_review:requiresReview}
        };
        if(requiresReview)warnings.push({code:'failed_student_appears_promoted',student:name,file:book.fileName||'',
          message:'O ano anterior indica reprovação e a lista actual coloca o aluno numa classe superior. Verificar a progressão antes de validar.'});
        row.requires_transition_review=requiresReview;
        students.push({source:row,student,notes:[],match_status:match,
          matched_previous_student_id:previousMatch?candidate.id:(currentMatch?candidate.previous_student_id||null:null),
          existing_current_student_id:currentMatch?candidate.id:null,
          requires_transition_review:requiresReview,fileName:book.fileName||meta.file_name||''});
      }
    }
    if(!students.length)errors.push({code:'no_roster_students',message:'Não existem alunos válidos para reconciliar.'});
    const fingerprintRows=students.map(x=>({id:x.student.id,name:norm(x.student.nome),class:x.student.classe,group:x.student.turma,
      order:x.source.source_order_number||'',previous_id:x.matched_previous_student_id||'',
      requires_transition_review:x.requires_transition_review,matricula:x.student.matricula,processo:x.student.processo,
      shift:x.student.periodo,language:x.student.lingua,birth_date:x.student.dnasc,sex:x.student.sexo,vez:x.student.vez}));
    const payload={mode:'roster_reconcile',batch_id:uid(),school_year:year,previous_school_year:priorYear,
      fingerprint:stableFingerprint({school_year:year,rows:fingerprintRows,ignored:ignoredStudents}),
      created_at:new Date().toISOString(),
      students:students.map(x=>({student:x.student,source:{file:x.fileName,sheet:x.source.source_sheet||'',
        row:x.source.source_row||null,order_number:x.source.source_order_number||'',
        match_candidates:x.source.match_candidates||[]},
        matched_previous_student_id:x.matched_previous_student_id,
        existing_current_student_id:x.existing_current_student_id,
        match_status:x.match_status,admin_review_reason:x.admin_review_reason||null,
        requires_transition_review:x.requires_transition_review})),
      ignored_students:ignoredStudents};
    return {payload,students,ignored_students:ignoredStudents,warnings,errors,can_commit:errors.length===0,
      summary:{students:students.length,new_students:students.filter(x=>!x.matched_previous_student_id&&!x.existing_current_student_id).length,
        previous_matches:students.filter(x=>x.matched_previous_student_id).length,
        current_updates:students.filter(x=>x.existing_current_student_id).length,
        needs_transition_review:students.filter(x=>x.requires_transition_review).length,
        pending_review:students.filter(x=>x.match_status==='manual_review').length,
        ignored_students:ignoredStudents.length,errors:errors.length,warnings:warnings.length}};
  }
  async function commitRosterPreview(client,preview){
    if(!client||typeof client.rpc!=='function')throw new Error('Cliente Supabase inválido.');
    if(!preview?.can_commit||preview.payload?.mode!=='roster_reconcile')throw new Error('A pré-visualização do roster contém bloqueios.');
    const payload=JSON.parse(JSON.stringify(preview.payload));
    for(const item of payload.students||[]){
      if(item.requires_transition_review===true)item.transition_review_approved=true;
    }
    const {data,error}=await client.rpc('sge_reconcile_operational_year_roster',{p_payload:payload});
    if(error)throw error;
    let localCacheSynced=null;
    if(['committed','already_reconciled'].includes(data?.status)&&Array.isArray(data.students)&&typeof window!=='undefined'&&typeof window.dbPut==='function'){
      const previous=window.__SGE_SUPPRESS_AUTO_SYNC;
      window.__SGE_SUPPRESS_AUTO_SYNC=true;
      try{for(const student of data.students)await window.dbPut('alunos',student);localCacheSynced=true;}
      catch(cacheError){localCacheSynced=false;console.warn('[Roster reconcile] Servidor confirmou; cache local aguarda sincronização.',cacheError);}
      finally{window.__SGE_SUPPRESS_AUTO_SYNC=previous||false;}
    }
    return {...(data||{}),local_cache_synced:localCacheSynced};
  }
  async function resolveRosterReview(client,batchId,reviewId,resolution){
    if(!client||typeof client.rpc!=='function')throw new Error('Cliente Supabase inválido.');
    const {data,error}=await client.rpc('sge_resolve_operational_year_roster_review',{
      p_batch_id:String(batchId||''),p_review_id:String(reviewId||''),p_resolution:resolution||{}
    });
    if(error)throw error;
    let localCacheSynced=null;
    if(data?.status==='resolved'&&Array.isArray(data.students)&&typeof window!=='undefined'&&typeof window.dbPut==='function'){
      const previous=window.__SGE_SUPPRESS_AUTO_SYNC;window.__SGE_SUPPRESS_AUTO_SYNC=true;
      try{for(const student of data.students)await window.dbPut('alunos',student);localCacheSynced=true;}
      catch(cacheError){localCacheSynced=false;console.warn('[Roster review] Servidor confirmou; cache local aguarda sincronização.',cacheError);}
      finally{window.__SGE_SUPPRESS_AUTO_SYNC=previous||false;}
    }
    return {...(data||{}),local_cache_synced:localCacheSynced};
  }
  async function rollbackRosterReconcile(client,batchId){
    if(!client||typeof client.rpc!=='function')throw new Error('Cliente Supabase inválido.');
    const {data,error}=await client.rpc('sge_rollback_operational_year_roster_reconcile',{p_batch_id:String(batchId||'')});
    if(error)throw error;
    let localCacheSynced=null;
    if(data?.status==='rolled_back'&&typeof window!=='undefined'){
      const previous=window.__SGE_SUPPRESS_REMOTE_APPLY;
      window.__SGE_SUPPRESS_REMOTE_APPLY=true;
      try{
        for(const id of data.deleted_student_ids||[])await window.dbDel('alunos',id);
        for(const student of data.restored_students||[])await window.dbPut('alunos',student);
        localCacheSynced=true;
      }catch(cacheError){localCacheSynced=false;console.warn('[Roster reconcile] Reversão remota concluída; cache local aguarda sincronização.',cacheError);}
      finally{window.__SGE_SUPPRESS_REMOTE_APPLY=previous||false;}
    }
    return {...(data||{}),local_cache_synced:localCacheSynced};
  }
  async function commitPreview(client,preview){
    if(!client||typeof client.rpc!=='function')throw new Error('Cliente Supabase inválido.');
    if(!preview?.can_commit)throw new Error('A pré-visualização contém erros que impedem a importação.');
    const {data,error}=await client.rpc('sge_commit_operational_year_import',{p_payload:preview.payload});
    if(error)throw error;
    let localCacheSynced=null;
    if(data?.status==='committed'&&typeof window!=='undefined'&&typeof window.dbPut==='function'){
      const previous=window.__SGE_SUPPRESS_AUTO_SYNC;
      window.__SGE_SUPPRESS_AUTO_SYNC=true;
      try{
        for(const item of preview.payload.students||[]){
          await window.dbPut('alunos',item.student);
          for(const note of item.notes||[])await window.dbPut('notas',note);
        }
        localCacheSynced=true;
      }catch(cacheError){
        localCacheSynced=false;
        console.warn('[Importação operacional] Servidor confirmou; cache local será recuperada na sincronização.',cacheError);
      }finally{window.__SGE_SUPPRESS_AUTO_SYNC=previous||false;}
    }
    return {...(data||{}),local_cache_synced:localCacheSynced};
  }
  async function rollbackImport(client,batchId){
    if(!client||typeof client.rpc!=='function')throw new Error('Cliente Supabase inválido.');
    if(!text(batchId))throw new Error('Identificador da importação em falta.');
    const {data,error}=await client.rpc('sge_rollback_operational_year_import',{p_batch_id:batchId});
    if(error)throw error;
    let localCacheSynced=null;
    if(data?.status==='rolled_back'&&typeof window!=='undefined'&&typeof window.dbDel==='function'){
      const previous=window.__SGE_SUPPRESS_REMOTE_APPLY;
      window.__SGE_SUPPRESS_REMOTE_APPLY=true;
      try{
        for(const id of data.student_ids||[])await window.dbDel('alunos',id);
        for(const id of data.note_ids||[])await window.dbDel('notas',id);
        localCacheSynced=true;
      }catch(cacheError){
        localCacheSynced=false;
        console.warn('[Importação operacional] Reversão no servidor concluída; cache local requer sincronização.',cacheError);
      }finally{window.__SGE_SUPPRESS_REMOTE_APPLY=previous||false;}
    }
    return {...(data||{}),local_cache_synced:localCacheSynced};
  }
  return Object.freeze({buildPreview,buildRosterPreview,commitPreview,commitRosterPreview,resolveRosterReview,rollbackRosterReconcile,rollbackImport,canonicalDiscipline,gradeField,noteId,round,stableFingerprint});
});
