/* Perfis versionados de fórmulas da importação operacional.
 * Módulo puro: sem acesso a IndexedDB, Supabase ou estado global.
 * Fórmulas antigas foram auditadas por livro, folha, disciplina e intervalo de linhas.
 */
(function(root,factory){
  const api=factory();
  if(typeof module!=='undefined'&&module.exports) module.exports=api;
  if(root) root.AcademicYearImportFormulaProfiles=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const MAX_GRADE=20;
  const roundOfficialGrade=value=>{
    if(value===null||value===undefined||value==='')return null;
    const n=Number(value);
    if(!Number.isFinite(n)||n<0||n>MAX_GRADE)throw new RangeError('Classificação fora do intervalo 0–20.');
    return Math.floor(n+0.5);
  };
  const freeze=value=>{
    if(value&&typeof value==='object'&&!Object.isFrozen(value)){
      Object.freeze(value);
      Object.values(value).forEach(freeze);
    }
    return value;
  };
  const avg=(...fields)=>({op:'average',fields,divisor:fields.length});
  const avgBy=(divisor,...fields)=>({op:'average',fields,divisor});
  const weighted=(fieldA,weightA,fieldB,weightB)=>({op:'weighted',terms:[[fieldA,weightA],[fieldB,weightB]]});
  const field=name=>({op:'field',name});
  const formula=(mt,mfd,mf=null)=>({mt,mfd,mf});
  const threeComponentTerms=prefix=>({
    T1:avg(prefix+'1a',prefix+'1b',prefix+'1c'),
    T2:avg(prefix+'2a',prefix+'2b',prefix+'2c'),
    T3:avg(prefix+'3a',prefix+'3b',prefix+'3c')
  });
  const twoComponentTerms=()=>({
    T1:avg('mac1','npt1'),
    T2:avg('mac2','npt2'),
    T3:avg('mac3','npt3')
  });
  const oldExamT3Rules={
    AY2425_REG9:[
      {fromRow:59,toRow:74,divisor:3,disciplines:[
        'lingua_portuguesa','lingua_estrangeira','matematica','fisica','quimica',
        'geografia','historia','educacao_fisica','educacao_visual_plastica'
      ]}
    ],
    AY2425_EJA2:[
      {fromRow:54,toRow:74,divisor:3,disciplines:['lingua_portuguesa']},
      {fromRow:60,toRow:74,divisor:3,disciplines:[
        'matematica','biologia','fisica','geografia','historia','educacao_fisica',
        'educacao_moral_civica','educacao_visual_plastica',
        'educacao_laboral','educacao_laboral_empreendedorismo'
      ]}
    ]
  };
  const oldExamDefaultDivisor={AY2425_REG9:2,AY2425_EJA2:2};
  const oldExamMFD=avg('mt1','mt2','mt3');
  const profiles={
    AY2425_REG7:{key:'AY2425_REG7',schoolYear:'2024/2025',classCode:'7',learningPath:'regular',family:'legacy_three_components',status:'verified',auditSource:'7.ª Classe A - Manhã 2024 a 2025.xlsm',formulas:formula(threeComponentTerms('t'),oldExamMFD)},
    AY2425_REG8:{key:'AY2425_REG8',schoolYear:'2024/2025',classCode:'8',learningPath:'regular',family:'legacy_three_components',status:'verified',auditSource:'8.ª Classe A - Tarde 2024 a 2025.xlsm',formulas:formula(threeComponentTerms('t'),oldExamMFD)},
    AY2425_EJA1:{key:'AY2425_EJA1',schoolYear:'2024/2025',classCode:'EJA1',learningPath:'eja',family:'legacy_three_components',status:'verified',auditSource:'1.º Ano EJA A - Noite 2024 a 2025.xlsm',formulas:formula(threeComponentTerms('t'),oldExamMFD)},
    AY2425_REG9:{key:'AY2425_REG9',schoolYear:'2024/2025',classCode:'9',learningPath:'regular',family:'legacy_three_components_row_banded',status:'verified',auditSource:'9.ª Classe A - Tarde 2024 a 2025.xlsm',rowBandRules:oldExamT3Rules.AY2425_REG9,defaultT3Divisor:oldExamDefaultDivisor.AY2425_REG9,formulas:formula(threeComponentTerms('t'),oldExamMFD,weighted('mfd',0.4,'ne',0.6))},
    AY2425_EJA2:{key:'AY2425_EJA2',schoolYear:'2024/2025',classCode:'EJA2',learningPath:'eja',family:'legacy_three_components_row_banded',status:'verified',auditSource:'2.º Ano EJA A - Noite 2024 a 2025.xlsm',rowBandRules:oldExamT3Rules.AY2425_EJA2,defaultT3Divisor:oldExamDefaultDivisor.AY2425_EJA2,formulas:formula(threeComponentTerms('t'),oldExamMFD,weighted('mfd',0.4,'ne',0.6))},
    AY2526_REG7:{key:'AY2526_REG7',schoolYear:'2025/2026',classCode:'7',learningPath:'regular',family:'mac_npt_two_components',status:'verified',auditSource:'7.ª Classe A - Manhã 2025 a 2026.xlsm',formulas:formula(twoComponentTerms(),avg('mt1','mt2','mt3'))},
    AY2526_REG8:{key:'AY2526_REG8',schoolYear:'2025/2026',classCode:'8',learningPath:'regular',family:'mac_npt_two_components',status:'verified',auditSource:'8.ª Classe A - Manhã 2025 a 2026.xlsm',formulas:formula(twoComponentTerms(),avg('mt1','mt2','mt3'))},
    AY2526_EJA1:{key:'AY2526_EJA1',schoolYear:'2025/2026',classCode:'EJA1',learningPath:'eja',family:'mac_npt_two_components',status:'verified',auditSource:'1.º Ano EJA A - Noite 2025 a 2026.xlsm',formulas:formula(twoComponentTerms(),avg('mt1','mt2','mt3'))},
    AY2526_REG9:{key:'AY2526_REG9',schoolYear:'2025/2026',classCode:'9',learningPath:'regular',family:'exam_mac_npt_mt3_mac_only',status:'verified',auditSource:'9.ª Classe A - Tarde 2025 a 2026.xlsm',formulas:formula({T1:avg('mac1','npt1'),T2:avg('mac2','npt2'),T3:field('mac3')},avg('mt1','mt2','mt3'),weighted('mfd',0.6,'ne',0.4))},
    AY2526_EJA2:{key:'AY2526_EJA2',schoolYear:'2025/2026',classCode:'EJA2',learningPath:'eja',family:'exam_mac_npt_mt3_mac_only',status:'verified',auditSource:'2.º Ano EJA A - 2025 a 2026.xlsm',formulas:formula({T1:avg('mac1','npt1'),T2:avg('mac2','npt2'),T3:field('mac3')},avg('mt1','mt2','mt3'),weighted('mfd',0.6,'ne',0.4))}
  };

  function numericInput(value,name){
    if(value===null||value===undefined||value==='')return null;
    const n=Number(value);
    if(!Number.isFinite(n)||n<0||n>MAX_GRADE)throw new RangeError('Componente '+name+' fora do intervalo 0–20.');
    return n;
  }
  function evaluate(node,values){
    if(!node||typeof node!=='object')throw new TypeError('Expressão de fórmula inválida.');
    if(node.op==='field')return numericInput(values[node.name],node.name);
    if(node.op==='average'){
      const xs=node.fields.map(name=>numericInput(values[name],name));
      if(xs.every(v=>v===null))return null;
      const divisor=Number(node.divisor);
      if(!Number.isFinite(divisor)||divisor<=0)throw new TypeError('Divisor de fórmula inválido.');
      return xs.reduce((sum,value)=>sum+(value===null?0:value),0)/divisor;
    }
    if(node.op==='weighted'){
      let total=0,hasValue=false;
      for(const [name,weight] of node.terms){
        const value=numericInput(values[name],name);
        if(value===null)continue;
        total+=value*weight;hasValue=true;
      }
      return hasValue?total:null;
    }
    throw new TypeError('Operação de fórmula não autorizada: '+String(node.op));
  }
  function getProfile(key){
    const p=profiles[String(key||'').toUpperCase()];
    if(!p)throw new Error('Perfil de fórmulas desconhecido: '+String(key));
    return p;
  }
  function assertReady(profile){
    if(profile.status!=='verified'||!profile.formulas)throw new Error('Perfil '+profile.key+' sem mapa de fórmulas validado; importação bloqueada.');
    return profile;
  }
  function expressionFor(profile,period,source){
    if(period!=='T3'||!profile.rowBandRules)return profile.formulas.mt[period];
    const row=Number(source.sourceRow);
    const discipline=String(source.disciplineCode||'').toLowerCase();
    for(const rule of profile.rowBandRules){
      if(row>=rule.fromRow&&row<=rule.toRow&&rule.disciplines.includes(discipline)){
        return avgBy(rule.divisor,'t3a','t3b','t3c');
      }
    }
    return avgBy(profile.defaultT3Divisor,'t3a','t3b','t3c');
  }
  function calculate(profileKey,input){
    const p=assertReady(getProfile(profileKey));
    const source=input||{};
    const mt={};
    for(const period of ['T1','T2','T3']){
      const expression=expressionFor(p,period,source);
      mt[period]=roundOfficialGrade(evaluate(expression,source));
    }
    const mfd=roundOfficialGrade(evaluate(p.formulas.mfd,{...source,mt1:mt.T1,mt2:mt.T2,mt3:mt.T3}));
    const mf=p.formulas.mf?roundOfficialGrade(evaluate(p.formulas.mf,{...source,mfd,ne:source.ne})):null;
    return {mt1:mt.T1,mt2:mt.T2,mt3:mt.T3,mfd,mf,formulaProfile:p.key};
  }
  function listProfiles(){
    return Object.values(profiles).map(p=>({
      key:p.key,schoolYear:p.schoolYear,classCode:p.classCode,status:p.status,
      family:p.family,auditSource:p.auditSource||null
    }));
  }
  return freeze({MAX_GRADE,roundOfficialGrade,getProfile,listProfiles,calculate});
});
