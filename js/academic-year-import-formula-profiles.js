/* Perfis versionados de fórmulas para a importação operacional de anos lectivos.
 * Módulo puro: não lê/escreve IndexedDB, Supabase ou estado global da aplicação.
 * Os perfis históricos sem mapeamento integral verificado falham em segurança.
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
    // Classificações são não negativas: .5 arredonda sempre para cima.
    return Math.floor(n+0.5);
  };
  const freeze=value=>{
    if(value&&typeof value==='object'&&!Object.isFrozen(value)){
      Object.freeze(value);
      Object.values(value).forEach(freeze);
    }
    return value;
  };
  const avg=(...fields)=>({op:'average',fields});
  const weighted=(fieldA,weightA,fieldB,weightB)=>({op:'weighted',terms:[[fieldA,weightA],[fieldB,weightB]]});
  const field=name=>({op:'field',name});
  const formula=(mt,mfd,mf=null)=>({mt,mfd,mf});
  const twoComponentTerms=()=>({T1:avg('mac1','npt1'),T2:avg('mac2','npt2'),T3:avg('mac3','npt3')});
  const unresolvedLegacy={
    status:'pending_formula_map',
    mode:'legacy_workbook_formula',
    reason:'O perfil antigo exige o mapa exacto das fórmulas físicas por folha e disciplina. Não inferir fórmulas nem substituir a metodologia histórica.',
    formulas:null
  };

  const profiles={
    AY2425_REG7:{key:'AY2425_REG7',schoolYear:'2024/2025',classCode:'7',learningPath:'regular',family:'legacy_2024_2025',...unresolvedLegacy},
    AY2425_REG8:{key:'AY2425_REG8',schoolYear:'2024/2025',classCode:'8',learningPath:'regular',family:'legacy_2024_2025',...unresolvedLegacy},
    AY2425_EJA1:{key:'AY2425_EJA1',schoolYear:'2024/2025',classCode:'EJA1',learningPath:'eja',family:'legacy_2024_2025',...unresolvedLegacy},
    AY2425_REG9:{key:'AY2425_REG9',schoolYear:'2024/2025',classCode:'9',learningPath:'regular',family:'legacy_2024_2025_exam',...unresolvedLegacy,examWeight:{mfd:0.4,ne:0.6}},
    AY2425_EJA2:{key:'AY2425_EJA2',schoolYear:'2024/2025',classCode:'EJA2',learningPath:'eja',family:'legacy_2024_2025_exam',...unresolvedLegacy,examWeight:{mfd:0.4,ne:0.6}},
    AY2526_REG7:{key:'AY2526_REG7',schoolYear:'2025/2026',classCode:'7',learningPath:'regular',family:'mac_npt_2_components',status:'verified',formulas:formula(twoComponentTerms(),avg('mt1','mt2','mt3'))},
    AY2526_REG8:{key:'AY2526_REG8',schoolYear:'2025/2026',classCode:'8',learningPath:'regular',family:'mac_npt_2_components',status:'verified',formulas:formula(avg('mac1','npt1'),avg('mt1','mt2','mt3'))},
    AY2526_EJA1:{key:'AY2526_EJA1',schoolYear:'2025/2026',classCode:'EJA1',learningPath:'eja',family:'mac_npt_2_components',status:'verified',formulas:formula(avg('mac1','npt1'),avg('mt1','mt2','mt3'))},
    AY2526_REG9:{key:'AY2526_REG9',schoolYear:'2025/2026',classCode:'9',learningPath:'regular',family:'exam_mac_npt_mt3_mac_only',status:'verified',formulas:formula({T1:avg('mac1','npt1'),T2:avg('mac2','npt2'),T3:field('mac3')},avg('mt1','mt2','mt3'),weighted('mfd',0.6,'ne',0.4)),examWeight:{mfd:0.6,ne:0.4}},
    AY2526_EJA2:{key:'AY2526_EJA2',schoolYear:'2025/2026',classCode:'EJA2',learningPath:'eja',family:'exam_mac_npt_mt3_mac_only',status:'verified',formulas:formula({T1:avg('mac1','npt1'),T2:avg('mac2','npt2'),T3:field('mac3')},avg('mt1','mt2','mt3'),weighted('mfd',0.6,'ne',0.4)),examWeight:{mfd:0.6,ne:0.4}}
  };

  function evaluate(node,values){
    if(!node||typeof node!=='object')throw new TypeError('Expressão de fórmula inválida.');
    if(node.op==='field'){
      const v=values[node.name];
      return v===null||v===undefined||v===''?null:Number(v);
    }
    if(node.op==='average'){
      const xs=node.fields.map(name=>values[name]===null||values[name]===undefined||values[name]===''?0:Number(values[name]));
      if(xs.every((_,i)=>values[node.fields[i]]===null||values[node.fields[i]]===undefined||values[node.fields[i]]===''))return null;
      return xs.reduce((a,b)=>a+b,0)/xs.length;
    }
    if(node.op==='weighted'){
      let total=0,weight=0;
      for(const [name,w] of node.terms){
        const raw=values[name];
        if(raw===null||raw===undefined||raw==='')continue;
        total+=Number(raw)*w;weight+=w;
      }
      return weight===0?null:total;
    }
    throw new TypeError('Operação de fórmula não autorizada: '+String(node.op));
  }
  function getProfile(key){
    const p=profiles[String(key||'').toUpperCase()];
    if(!p)throw new Error('Perfil de fórmulas desconhecido: '+String(key));
    return p;
  }
  function assertReady(profile){
    if(profile.status!=='verified'||!profile.formulas)throw new Error('Perfil '+profile.key+' ainda não tem mapa de fórmulas integralmente verificado; importação bloqueada.');
    return profile;
  }
  function calculate(profileKey,input){
    const p=assertReady(getProfile(profileKey));
    const source=input||{};
    const rawMT={};
    if(p.formulas.mt.T1 && typeof p.formulas.mt.T1==='object'){
      for(const [period,expr] of Object.entries(p.formulas.mt)){
        rawMT[period]=evaluate(expr,source);
      }
    }else{
      rawMT.T1=evaluate(p.formulas.mt,source);
      rawMT.T2=evaluate(p.formulas.mt,source);
      rawMT.T3=evaluate(p.formulas.mt,source);
    }
    const mt={};
    for(const [period,value] of Object.entries(rawMT))mt[period]=roundOfficialGrade(value);
    const mfdRaw=evaluate(p.formulas.mfd,{...source,mt1:mt.T1,mt2:mt.T2,mt3:mt.T3});
    const mfd=roundOfficialGrade(mfdRaw);
    let mf=null;
    if(p.formulas.mf){
      const mfRaw=evaluate(p.formulas.mf,{...source,mfd,ne:source.ne});
      mf=roundOfficialGrade(mfRaw);
    }
    return {mt1:mt.T1,mt2:mt.T2,mt3:mt.T3,mfd,mf,formulaProfile:p.key};
  }
  function listProfiles(){
    return Object.values(profiles).map(p=>({key:p.key,schoolYear:p.schoolYear,classCode:p.classCode,status:p.status,family:p.family}));
  }
  return freeze({MAX_GRADE,roundOfficialGrade,getProfile,listProfiles,calculate});
});
