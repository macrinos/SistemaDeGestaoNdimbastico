import test from 'node:test';
import assert from 'node:assert/strict';
import Profiles from '../js/academic-year-import-formula-profiles.js';

test('regista os dez perfis auditados, cinco por ano',()=>{
  const all=Profiles.listProfiles();
  assert.equal(all.length,10);
  assert.equal(all.filter(x=>x.schoolYear==='2024/2025').length,5);
  assert.equal(all.filter(x=>x.schoolYear==='2025/2026').length,5);
  assert(all.every(x=>x.status==='verified'&&x.auditSource));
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

test('2024/2025 — 7.ª, 8.ª e 1.º EJA preservam as três médias de três componentes',()=>{
  const input={t1a:8,t1b:10,t1c:12,t2a:9,t2b:12,t2c:15,t3a:10,t3b:11,t3c:12};
  for(const key of ['AY2425_REG7','AY2425_REG8','AY2425_EJA1']){
    const r=Profiles.calculate(key,input);
    assert.deepEqual([r.mt1,r.mt2,r.mt3,r.mfd],[10,12,11,11]);
  }
});

test('2024/2025 — 9.ª Classe aplica a fórmula da linha e disciplina, sem uniformizar',()=>{
  const common={t1a:6,t1b:6,t1c:6,t2a:6,t2b:6,t2c:6,t3a:6,t3b:6,t3c:6,ne:18};
  const beforeBand=Profiles.calculate('AY2425_REG9',{...common,sourceRow:58,disciplineCode:'lingua_portuguesa'});
  const afterBand=Profiles.calculate('AY2425_REG9',{...common,sourceRow:59,disciplineCode:'lingua_portuguesa'});
  const fixedFormula=Profiles.calculate('AY2425_REG9',{...common,sourceRow:59,disciplineCode:'biologia'});
  assert.deepEqual([beforeBand.mt3,beforeBand.mfd],[9,7]);
  assert.deepEqual([afterBand.mt3,afterBand.mfd],[6,6]);
  assert.deepEqual([fixedFormula.mt3,fixedFormula.mfd],[9,7],'Biologia mantém divisor 2 em todas as linhas');
  assert.equal(afterBand.mf,13,'0,4*MFD + 0,6*NE arredondado');
});

test('2024/2025 — 2.º Ano EJA aplica intervalos específicos por disciplina',()=>{
  const common={t1a:9,t1b:9,t1c:9,t2a:9,t2b:9,t2c:9,t3a:6,t3b:6,t3c:6,ne:18};
  const lpBefore=Profiles.calculate('AY2425_EJA2',{...common,sourceRow:53,disciplineCode:'lingua_portuguesa'});
  const lpAfter=Profiles.calculate('AY2425_EJA2',{...common,sourceRow:54,disciplineCode:'lingua_portuguesa'});
  const mathBefore=Profiles.calculate('AY2425_EJA2',{...common,sourceRow:59,disciplineCode:'matematica'});
  const mathAfter=Profiles.calculate('AY2425_EJA2',{...common,sourceRow:60,disciplineCode:'matematica'});
  const chemistry=Profiles.calculate('AY2425_EJA2',{...common,sourceRow:70,disciplineCode:'quimica'});
  assert.deepEqual([lpBefore.mt3,lpAfter.mt3],[9,6]);
  assert.deepEqual([mathBefore.mt3,mathAfter.mt3],[9,6]);
  assert.equal(chemistry.mt3,9,'Química mantém divisor 2 em todas as linhas');
  assert.equal(lpAfter.mf,14,'0,4*MFD + 0,6*NE');
});

test('2025/2026 — 7.ª, 8.ª e 1.º EJA usam MAC/NPT em cada trimestre',()=>{
  const input={mac1:6,npt1:8,mac2:9,npt2:10,mac3:12,npt3:13};
  for(const key of ['AY2526_REG7','AY2526_REG8','AY2526_EJA1']){
    const r=Profiles.calculate(key,input);
    assert.deepEqual([r.mt1,r.mt2,r.mt3,r.mfd],[7,10,13,10]);
  }
});

test('2025/2026 — 9.ª e 2.º EJA usam MAC+NPT em T1/T2 e apenas MAC3 em T3',()=>{
  const input={mac1:8,npt1:10,mac2:10,npt2:12,mac3:15,npt3:3,ne:18};
  for(const key of ['AY2526_REG9','AY2526_EJA2']){
    const r=Profiles.calculate(key,input);
    assert.deepEqual([r.mt1,r.mt2,r.mt3,r.mfd,r.mf],[9,11,15,12,14]);
  }
});

test('classificações vazias permanecem nulas e componentes ausentes contam como zero na média parcial',()=>{
  const r=Profiles.calculate('AY2526_REG7',{mac1:null,npt1:null,mac2:8,npt2:10,mac3:null,npt3:null});
  assert.equal(r.mt1,null);
  assert.equal(r.mt2,9);
  assert.equal(r.mt3,null);
  assert.equal(r.mfd,3);
});

test('rejeita perfil desconhecido e componentes fora dos limites',()=>{
  assert.throws(()=>Profiles.getProfile('inventado'),/desconhecido/);
  assert.throws(()=>Profiles.calculate('AY2526_REG7',{mac1:21}),/intervalo 0–20/);
});
