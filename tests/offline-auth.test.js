import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const auth = fs.readFileSync(new URL('../js/sge-auth.js', import.meta.url), 'utf8');
const init = fs.readFileSync(new URL('../js/supabase-init.js', import.meta.url), 'utf8');
const sync = fs.readFileSync(new URL('../js/sge-sync.js', import.meta.url), 'utf8');

test('o dispositivo guarda apenas um verificador PBKDF2, nunca a palavra-passe', () => {
  assert.match(auth, /PBKDF2_ITERATIONS\s*=\s*600000/);
  assert.match(auth, /name:\s*'PBKDF2'[\s\S]*hash:\s*'SHA-256'/);
  assert.match(auth, /deriveBits\([\s\S]*256\)/);
  assert.match(auth, /verifier:\s*bytesToBase64\(verifier\)/);
  assert.doesNotMatch(auth, /localStorage\.setItem\([^\n]*(?:password|senha)\s*,/i);
});

test('o login offline exige email, palavra-passe correcta e perfil activo ainda válido', () => {
  assert.match(auth, /async function enterWithOfflineCredentials\(email, password\)/);
  assert.match(auth, /verifyOfflineCredential\(email, password\)/);
  assert.match(auth, /readOfflineProfile\(credential\.userId\)/);
  assert.match(auth, /cached\.profile\.status !== 'active'/);
  assert.match(auth, /OFFLINE_PROFILE_MAX_AGE\s*=\s*7 \* 24 \* 60 \* 60 \* 1000/);
  assert.match(auth, /if \(!navigator\.onLine\)[\s\S]*?enterWithOfflineCredentials\(email, password\)/);
  assert.match(auth, /if \(!client\)[\s\S]*?enterWithOfflineCredentials\(email, password\)/);
});

test('terminar sessão não apaga a credencial offline previamente validada', () => {
  const signedOut = auth.slice(auth.indexOf("if (event === 'SIGNED_OUT')"), auth.indexOf("window.addEventListener('offline'"));
  assert.doesNotMatch(signedOut, /removeItem\(['"]sge_offline_profile['"]\)/);
  assert.doesNotMatch(signedOut, /clearOfflineCredential/);
});

test('o arranque e as verificações de rede têm limites de espera', () => {
  assert.match(auth, /withTimeout\(client\.auth\.getSession\(\), 5000/);
  assert.match(auth, /withTimeout\(client\.auth\.getUser\(\), 7000/);
  assert.match(auth, /signInWithPassword\(\{ email, password \}\)[\s\S]*?9000/);
  assert.match(init, /sge_get_reset_generation[\s\S]*?5000/);
  assert.match(sync, /sge_get_reset_generation[\s\S]*?5000/);
});

test('a indisponibilidade temporária da geração não impede publicar o cliente local', () => {
  const transientCatch = init.slice(init.indexOf('} catch (eGeneration) {'), init.indexOf('// 3. Escritas'));
  assert.match(transientCatch, /const transient =/);
  assert.match(transientCatch, /window\._SGE_GENERATION_PENDING = true/);
  assert.match(transientCatch, /if \(!transient\)[\s\S]*?window\._SB_CONFIG_MISSING = true/);
  assert.match(init, /window\.dispatchEvent\(new Event\('supabase-ready'\)\)/);
});

test('a autenticação valida a geração antes de aceder ao perfil remoto', () => {
  assert.match(sync, /window\._sgeEnsureResetGeneration = _ensureResetGeneration/);
  const enter = auth.slice(auth.indexOf('async function enterWithSession'), auth.indexOf('async function signIn'));
  assert.ok(enter.indexOf('_sgeEnsureResetGeneration') < enter.indexOf('client.auth.getUser'));
  assert.match(sync, /window\.__SGE_RESET_GENERATION_BLOCKED = true/);
  assert.match(auth, /if \(!window\.__SGE_RESET_GENERATION_BLOCKED\)/);
});

test('o dispositivo pode manter credenciais e perfis offline de várias contas', () => {
  assert.match(auth, /OFFLINE_CREDENTIALS_KEY/);
  assert.match(auth, /OFFLINE_PROFILES_KEY/);
  assert.ok(auth.includes('records[record.email] = record'));
  assert.ok(auth.includes('profiles[String(userId)] = cached'));
  assert.ok(auth.includes('delete profiles[String(userId)]'));
});

test('a reconexão não activa a sincronização sem uma sessão Supabase autenticada', () => {
  const onlineStart = auth.indexOf("window.addEventListener('online'");
  const onlineEnd = auth.indexOf("console.info('[SGE-AUTH] Autenticação inicializada", onlineStart);
  const online = auth.slice(onlineStart, onlineEnd);
  assert.match(online, /if \(data && data\.session\)/);
  assert.match(online, /else if \(window\.currentUser\)/);
  assert.match(online, /window\.__SGE_OFFLINE_MODE = true/);
});

test('o formulário continua funcional offline quando o SDK Supabase não está em cache', () => {
  assert.match(auth, /Sem a biblioteca Supabase em cache/);
  assert.match(auth, /client = clientReady\(\) \? window\._SB\._client : null/);
  assert.match(auth, /if \(client\) \{/);
  assert.match(auth, /if \(client\) client\.auth\.signOut\(\)/);
  assert.match(auth, /if \(!window\._SB_INIT_ERROR \|\| navigator\.onLine === false\) install\(\)/);
});

test('as consultas auxiliares de administrador e professor não bloqueiam indefinidamente o login', () => {
  assert.match(auth, /Tempo limite ao carregar o perfil no servidor/);
  assert.match(auth, /Tempo limite ao actualizar o espelho do perfil/);
  assert.match(auth, /Tempo limite ao carregar as permissões do professor/);
  assert.match(auth, /data\.isVip = data\.role === 'admin'[\s\S]*?session\.user\.email/);
  assert.doesNotMatch(auth, /check_admin_vip|Tempo limite ao validar o estatuto VIP|Tempo limite ao ler o espelho de utilizador/);
});
