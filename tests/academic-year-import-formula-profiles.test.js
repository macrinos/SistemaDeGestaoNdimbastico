import test from 'node:test';
import assert from 'node:assert/strict';
import Profiles from '../js/academic-year-import-formula-profiles.js';

test('regista os dez perfis por ano e classe',()=>{
  const all=Profiles.listProfiles();
  assert.equal(all.length,10);
  assert.equal(all.filter(x=>x.schoolYear==='2024/2025').length,5);
  assert.equal(all.filter(x=>x.schoolYear==='2025/2026').length,5);
  assert.deepEqual(all.map(x=>x.key).sort(),[
    'AY2425_EJA1','AY2425_EJA2','AY2425_REG7','AY2425_REG8','AY2425_REG9',
    'AY2526_EJA1','AY2526_EJA2','AY2526_REG7','AY2526_REG8','AY2526_REG9'
  ].sort());
});

test('arredondamento oficial: .5 para cima e limites 0–20',()=>{
  assert.equal(Profiles.roundOfficialGrade(9.49),9);
  assert.equal(Profiles.roundOfficialGrade(9.5),10);
  assert.equal(Profiles.roundOfficialGrade(0.5),1);
  assert.equal(Profiles.roundOfficialGrade(20),20);
  assert.equal(Profiles.roundOfficialGrade(null),null);
  assert.throws(()=>Profiles.roundOfficialGrade(-0.1),RangeError);
  assert.throws(()=>Profiles.roundOfficialGrade(20.1),RangeError);
  assert.throws(()=>Profiles.roundOfficialGrade('não é nota'),RangeError);
});

test('2025/2026 regular: MT = média MAC/NPT e MFD = média dos três MT',()=>{
  const result=Profiles.calculate('AY2526_REG7',{
    mac1:6,npt1:8,mac2:9,npt2:10,mac3:12,npt3:13
  });
  assert.deepEqual(result,{mt1:7,mt2:10,mt3:13,mfd:10,mf:null,formulaProfile:'AY2526_REG7'});
});

test('o mesmo perfil regular aplica-se à 8.ª e ao 1.º Ano EJA',()=>{
  const input={mac1:10,npt1:11,mac2:12,npt2:13,mac3:14,npt3:15};
  for(const key of ['AY2526_REG8','AY2526_EJA1']){
    const r=Profiles.calculate(key,input);
    assert.deepEqual([r.mt1,r.mt2,r.mt3,r.mfd],[11,13,15,13]);
  }
});

test('2025/2026 exame: MT1/MT2 usam MAC+NPT e MT3 usa MAC3',()=>{
  const result=Profiles.calculate('AY2526_REG9',{
    mac1:8,npt1:10,mac2:10,npt2:12,mac3:15,npt3:3,ne:14
  });
  assert.deepEqual(result,{mt1:9,mt2:11,mt3:15,mfd:12,mf:13,formulaProfile:'AY2526_REG9'});
});

test('2.º Ano EJA usa o mesmo perfil de exame 2025/2026',()=>{
  const r=Profiles.calculate('AY2526_EJA2',{
    mac1:8,npt1:10,mac2:10,npt2:12,mac3:15,npt3:3,ne:14
  });
  assert.deepEqual([r.mt1,r.mt2,r.mt3,r.mfd,r.mf],[9,11,15,12,13]);
});

test('classificações oficiais vazias mantêm null sem fabricar zero',()=>{
  const r=Profiles.calculate('AY2526_REG7',{mac1:null,npt1:null,mac2:8,npt2:10,mac3:null,npt3:null});
  assert.equal(r.mt1,null);
  assert.equal(r.mt2,9);
  assert.equal(r.mt3,null);
  assert.equal(r.mfd,3);
});

test('perfis 2024/2025 não calculam até o mapa exacto do livro estar validado',()=>{
  for(const p of Profiles.listProfiles().filter(x=>x.schoolYear==='2024/2025')){
    assert.equal(p.status,'pending_formula_map');
    assert.throws(()=>Profiles.calculate(p.key,{mac1:10,npt1:10,ne:10}),/mapa de fórmulas integralmente verificado/);
  }
});

test('não aceita perfis desconhecidos nem operações arbitrárias',()=>{
  assert.throws(()=>Profiles.getProfile('inventado'),/desconhecido/);
});
