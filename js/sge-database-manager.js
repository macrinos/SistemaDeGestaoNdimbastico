/* SGE — Gestor local de projectos Supabase.
 * Não guarda tokens de gestão, service_role nem passwords.
 * O provisionamento e a transferência selectiva dependem do Control Plane seguro.
 */
(function () {
  'use strict';

  const ROOT_ID = 'sge-database-manager-root';
  const VIP_EMAIL = 'macrinondimba@gmail.com';

  function isVip() {
    const user = window.currentUser;
    return !!user && user.role === 'admin' && user.isVip === true &&
      String(user.email || '').trim().toLowerCase() === VIP_EMAIL;
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function status(root, message, kind) {
    const box = root.querySelector('#sge-db-manager-status');
    if (!box) return;
    box.textContent = message || '';
    box.className = 'alert ' + (kind === 'error' ? 'a-er' : kind === 'success' ? 'a-ok' : 'a-in');
    box.style.display = message ? 'block' : 'none';
  }

  function projectRow(project, activeId, root) {
    const row = el('div', 'card');
    row.style.cssText = 'margin:10px 0;padding:12px;border:1px solid var(--bd,#334155)';
    const head = el('div', 'flex aic jb wrap gap');
    const title = el('strong', '', project.label || project.projectId);
    head.appendChild(title);
    const stateLabel = project.projectId === activeId
      ? (project.validationLevel === 'authenticated' ? 'ACTIVO' : 'ACTIVO · RPC')
      : project.status === 'ready'
        ? (project.validationLevel === 'authenticated' ? 'VALIDADO' : 'RPC OK · LOGIN VIP')
        : 'POR VALIDAR';
    const badge = el('span', 'badge ' + (project.projectId === activeId ? 'badge-success' : 'badge-secondary'), stateLabel);
    head.appendChild(badge);
    row.appendChild(head);
    row.appendChild(el('div', 'mt', project.projectId + ' · ' + project.supabaseUrl));
    const actions = el('div', 'flex wrap gap mt');
    const validate = el('button', 'btn btn-s btn-sm', '🔎 Validar ligação');
    validate.type = 'button';
      validate.addEventListener('click', async () => {
      validate.disabled = true;
      validate.textContent = 'A validar…';
      try {
        const validation = await window.SGEProjectRegistry.validate(project.projectId);
        render();
        status(root, validation.validationLevel === 'authenticated'
          ? 'Sessão VIP e tabela cfg confirmadas: ' + project.label
          : 'RPC base validada. Inicia sessão VIP neste projecto e volta a validar a tabela cfg: ' + project.label, 'success');
      } catch (error) {
        status(root, 'Validação falhou em ' + project.label + ': ' + (error.message || error), 'error');
        validate.disabled = false;
        validate.textContent = '🔎 Validar ligação';
      }
    });
    actions.appendChild(validate);

    if (project.projectId !== activeId && project.status === 'ready') {
      const activate = el('button', 'btn btn-p btn-sm', '↔️ Alternar para este projecto');
      activate.type = 'button';
      activate.addEventListener('click', () => switchProject(project, root));
      actions.appendChild(activate);
    }

    if (project.projectId !== activeId && project.projectId !== 'rqmkhnzuovpcgrsbbcdm') {
      const remove = el('button', 'btn btn-d btn-sm', 'Remover ligação');
      remove.type = 'button';
      remove.addEventListener('click', () => {
        if (!confirm('Remover a ligação local a ' + project.label + '?\n\nOs dados locais e a base Supabase não serão apagados.')) return;
        try {
          window.SGEProjectRegistry.remove(project.projectId);
          render();
          status(root, 'Ligação removida. Os dados locais do projecto foram preservados.', 'success');
        } catch (error) {
          status(root, error.message || String(error), 'error');
        }
      });
      actions.appendChild(remove);
    }
    row.appendChild(actions);
    return row;
  }

  async function switchProject(project, root) {
    if (!confirm(
      'Alternar para "' + project.label + '"?\n\n' +
      'A sessão Supabase de cada projecto é independente. A IndexedDB, as filas offline e as caches ficam separadas por projecto.\n\n' +
      'As alterações pendentes da origem permanecem guardadas na origem e não serão enviadas para o destino.\n\n' +
      'Fecha os outros separadores do SGE antes de continuar para evitar perder formulários ainda não guardados.'
    )) return;

    try {
      const pending = window.SGESync && typeof window.SGESync.temAlteracoesPendentes === 'function'
        ? await window.SGESync.temAlteracoesPendentes()
        : false;
      if (pending && !confirm(
        'Existem alterações ou eliminações pendentes na base actual.\n\n' +
        'Serão mantidas na IndexedDB da origem e só poderão ser sincronizadas quando regressares a esse projecto.\n\n' +
        'Continuar sem enviar a fila?'
      )) return;

      if (window.SGESync && typeof window.SGESync.parar === 'function') {
        await Promise.resolve(window.SGESync.parar());
      }
      window.SGEProjectRegistry.activate(project.projectId);
      try {
        localStorage.setItem('sge_database_switch_signal', String(Date.now()) + ':' + project.projectId);
      } catch (_) {}
      status(root, 'Projecto seleccionado. A reiniciar o SGE…', 'success');
      window.location.reload();
    } catch (error) {
      status(root, 'Não foi possível alternar: ' + (error.message || error), 'error');
    }
  }

  function render() {
    const root = document.getElementById(ROOT_ID);
    if (!root) return;
    if (!isVip()) {
      root.textContent = 'Gestão de bases de dados disponível apenas para o Administrador VIP.';
      return;
    }
    const registry = window.SGEProjectRegistry;
    if (!registry) {
      root.textContent = 'O registo de projectos Supabase não foi inicializado.';
      return;
    }
    const active = registry.getActive();
    const projects = registry.list();
    root.replaceChildren();

    const intro = el('div', 'alert a-in');
    intro.textContent = 'Esta etapa permite registar e alternar entre projectos Supabase com a RPC base do SGE. Sem sessão, valida-se a RPC; com sessão VIP, também se confirma o perfil e a tabela cfg. Cada projecto mantém a sua própria sessão, IndexedDB e fila offline. Não introduzas aqui chaves service_role, secret keys, tokens de gestão ou passwords.';
    root.appendChild(intro);

    const activeBox = el('div', 'card');
    activeBox.style.cssText = 'padding:12px;margin:10px 0';
    activeBox.appendChild(el('strong', '', 'Base de dados activa'));
    activeBox.appendChild(el('div', 'mt', active ? active.label + ' · ' + active.projectId : 'Não identificada'));
    root.appendChild(activeBox);

    root.appendChild(el('h4', 'mt', 'Projectos registados neste dispositivo'));
    const list = el('div');
    if (!projects.length) list.appendChild(el('p', 'text-muted', 'Ainda não existem projectos registados.'));
    projects.forEach(project => list.appendChild(projectRow(project, active && active.projectId, root)));
    root.appendChild(list);

    root.appendChild(el('h4', 'mt', 'Registar um projecto Supabase existente'));
    const form = el('form', 'card');
    form.style.cssText = 'padding:12px;margin:10px 0';
    const fields = [
      ['sge-db-label','Nome a apresentar','SGE — outra escola','text'],
      ['sge-db-url','URL do projecto','https://xxxxxxxxxxxxxxxxxxxx.supabase.co','url'],
      ['sge-db-key','Chave pública (publishable/anon)','sb_publishable_…','text']
    ];
    fields.forEach(([id,label,placeholder,type]) => {
      const group = el('div','fg');
      const caption = el('label','fl',label);
      caption.htmlFor = id;
      const input = el('input','fc');
      input.id = id;
      input.type = type;
      input.placeholder = placeholder;
      input.autocomplete = 'off';
      input.spellcheck = false;
      if (id === 'sge-db-key') input.autocapitalize = 'off';
      group.append(caption,input);
      form.appendChild(group);
    });
    const register = el('button','btn btn-p mt','＋ Registar projecto');
    register.type = 'submit';
    form.appendChild(register);
    form.addEventListener('submit', event => {
      event.preventDefault();
      try {
        const label = form.querySelector('#sge-db-label').value.trim();
        const supabaseUrl = form.querySelector('#sge-db-url').value.trim();
        const supabaseAnonKey = form.querySelector('#sge-db-key').value.trim();
        const parsed = new URL(supabaseUrl);
        const projectId = parsed.hostname.split('.')[0];
        const result = registry.register({ label, projectId, supabaseUrl, supabaseAnonKey });
        form.reset();
        render();
        status(root, 'Projecto registado: ' + result.label + '. Valida a ligação antes de alternar.', 'success');
      } catch (error) {
        status(root, error.message || String(error), 'error');
      }
    });
    root.appendChild(form);

    const transferRoot = el('div');
    transferRoot.id = 'sge-db-transfer-root';
    root.appendChild(transferRoot);
    window.dispatchEvent(new CustomEvent('sge-db-manager-rendered'));

    const roadmap = el('div','alert a-wa');
    roadmap.textContent = 'O registo e a alternância entre projectos existentes estão disponíveis. A transferência selectiva já está disponível para as categorias apresentadas abaixo, usando sessões VIP e RLS. O provisionamento automático de novos projectos ainda depende da integração OAuth segura com a Supabase Management API; a instalação automática do esquema SGE também está pendente.';
    root.appendChild(roadmap);

    const message = el('div','alert a-in');
    message.id = 'sge-db-manager-status';
    message.style.display = 'none';
    root.appendChild(message);
  }

  function init() {
    render();
    window.addEventListener('sge-login-ok', render);
    window.addEventListener('storage', event => {
      if (event.key === 'sge_database_switch_signal' || event.key === 'sge_active_database_project_id') {
        if (window.SGESync && typeof window.SGESync.parar === 'function') window.SGESync.parar();
        window.location.reload();
      }
    });
  }

  window.SGEDatabaseManager = { refresh: render };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
