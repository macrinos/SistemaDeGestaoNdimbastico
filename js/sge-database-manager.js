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

  function controlPlaneProjectId() {
    const config = window.SGEProjectRegistry && window.SGEProjectRegistry.getControlPlaneConfig
      ? window.SGEProjectRegistry.getControlPlaneConfig()
      : null;
    return String(config && config.projectId || 'tdqjtzimvnusdopnmjrs');
  }

  function isVipSetupComplete(project, managedProject) {
    return project.projectId === controlPlaneProjectId() ||
      managedProject?.health?.provisioning_status === 'ready';
  }

  function isSgeSchemaInstalled(managedProject) {
    const health = managedProject && managedProject.health ? managedProject.health : {};
    const schemaApplied = health.schema_install && Array.isArray(health.schema_install.applied)
      ? health.schema_install.applied : [];
    const schemaTotal = Number(health.schema_install && health.schema_install.total) || 0;
    return managedProject && managedProject.status === 'active' &&
      (health.schema_status === 'installed' ||
       (health.schema_install?.status === 'completed' && schemaTotal > 0 && schemaApplied.length === schemaTotal));
  }

  function areSgeFunctionsInstalled(managedProject) {
    const health = managedProject && managedProject.health ? managedProject.health : {};
    const deployed = health.functions_install && Array.isArray(health.functions_install.deployed)
      ? health.functions_install.deployed : [];
    return health.functions_status === 'installed' ||
      (health.functions_install?.status === 'completed' &&
       ['manage-users', 'reset-system'].every(name => deployed.includes(name)));
  }

  function isSgeInstallationComplete(managedProject) {
    return isSgeSchemaInstalled(managedProject) && areSgeFunctionsInstalled(managedProject);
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
      activate.addEventListener('click', async () => {
        if (activate.disabled) return;
        activate.disabled = true;
        activate.textContent = 'A preparar alternância…';
        status(root, 'A verificar a instalação e a ligação segura de ' + project.label + '…', 'info');
        try {
          await beginSwitch(project, root);
        } finally {
          if (activate.isConnected) {
            activate.disabled = false;
            activate.textContent = '↔️ Alternar para este projecto';
          }
        }
      });
      actions.appendChild(activate);
    }

    if (project.projectId !== activeId && project.projectId !== controlPlaneProjectId() && project.projectId !== 'rqmkhnzuovpcgrsbbcdm') {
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

  function openSwitchPanel(project, root, functionsReady) {
    const overlay = el('div');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:100000;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(2,6,23,.78);overflow:auto';
    const panel = el('section', 'card');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-labelledby', 'sge-db-switch-title');
    panel.style.cssText = 'width:min(100%,520px);max-height:calc(100vh - 32px);overflow:auto;padding:18px;border:1px solid var(--bd,#64748b);box-shadow:0 20px 60px rgba(0,0,0,.4)';
    const heading = el('h3', '', 'Configurar Administrador VIP');
    heading.id = 'sge-db-switch-title';
    panel.appendChild(heading);
    panel.appendChild(el('p', 'text-muted', 'Antes de mudar para "' + project.label + '", confirma as credenciais do Administrador VIP que será validado nesta base de dados.'));
    panel.appendChild(el('p', 'text-muted', 'Cada projecto mantém a sua própria sessão, IndexedDB, fila offline e cache. Fecha os outros separadores do SGE antes de continuar para evitar perder formulários ainda não guardados.'));
    panel.appendChild(el('div', 'alert a-in', 'O SGE reconhece actualmente como VIP apenas o endereço ' + VIP_EMAIL + '. A senha é enviada directamente ao provisionador para criar ou validar a conta; não é guardada pelo SGE. Se a conta já existir, introduz a senha actual.'));
    if (!functionsReady) {
      panel.appendChild(el('div', 'alert a-wa mt', 'O esquema SGE está instalado, mas as Edge Functions manage-users e reset-system ainda não estão prontas. Esta janela abre para informar que falta a configuração; a validação da senha e a alternância ficam bloqueadas até instalares as funções no painel «Provisionamento automático de projectos Supabase». Depois de instalar, volta a abrir esta janela.'));
    }

    const form = el('form');
    const emailGroup = el('div', 'fg mt');
    const emailLabel = el('label', 'fl', 'E-mail do Administrador VIP (definido pelo SGE)');
    emailLabel.htmlFor = 'sge-switch-vip-email';
    const email = el('input', 'fc');
    email.id = 'sge-switch-vip-email';
    email.type = 'email';
    email.required = true;
    email.autocomplete = 'username';
    email.value = VIP_EMAIL;
    email.readOnly = true;
    emailGroup.append(emailLabel, email);
    form.appendChild(emailGroup);

    const passwordGroup = el('div', 'fg mt');
    const passwordLabel = el('label', 'fl', 'Senha do Administrador VIP');
    passwordLabel.htmlFor = 'sge-switch-vip-password';
    const password = el('input', 'fc');
    password.id = 'sge-switch-vip-password';
    password.type = 'password';
    password.required = true;
    password.minLength = 12;
    password.maxLength = 128;
    password.autocomplete = 'new-password';
    password.placeholder = 'Mínimo de 12 caracteres';
    passwordGroup.append(passwordLabel, password);
    form.appendChild(passwordGroup);

    const confirmGroup = el('div', 'fg mt');
    const confirmLabel = el('label', 'fl', 'Confirmar senha');
    confirmLabel.htmlFor = 'sge-switch-vip-password-confirm';
    const passwordConfirm = el('input', 'fc');
    passwordConfirm.id = 'sge-switch-vip-password-confirm';
    passwordConfirm.type = 'password';
    passwordConfirm.required = true;
    passwordConfirm.minLength = 12;
    passwordConfirm.maxLength = 128;
    passwordConfirm.autocomplete = 'new-password';
    confirmGroup.append(confirmLabel, passwordConfirm);
    form.appendChild(confirmGroup);

    const message = el('div', 'alert a-in mt');
    message.style.display = 'none';
    const actions = el('div', 'flex wrap gap mt');
    const cancel = el('button', 'btn btn-s', 'Cancelar');
    cancel.type = 'button';
    cancel.addEventListener('click', () => overlay.remove());
    const submit = el('button', 'btn btn-p', functionsReady ? 'Validar VIP e alternar' : 'Instalar Edge Functions primeiro');
    submit.type = 'submit';
    submit.disabled = !functionsReady;
    actions.append(cancel, submit);
    form.append(message, actions);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (!functionsReady) {
        message.textContent = 'Instala primeiro as Edge Functions manage-users e reset-system no painel de provisionamento. A senha não foi enviada e a base actual mantém-se activa.';
        message.className = 'alert a-wa mt';
        message.style.display = 'block';
        return;
      }
      const credentials = { email: email.value.trim().toLowerCase(), password: password.value };
      if (credentials.password.length < 12 || credentials.password.length > 128) {
        message.textContent = 'A senha deve ter entre 12 e 128 caracteres.';
        message.className = 'alert a-er mt';
        message.style.display = 'block';
        return;
      }
      if (credentials.password !== passwordConfirm.value) {
        message.textContent = 'As senhas não coincidem.';
        message.className = 'alert a-er mt';
        message.style.display = 'block';
        return;
      }
      if (!confirm('Validar/criar a conta VIP nesta base e, apenas se todos os testes passarem, alternar para ela?')) return;
      submit.disabled = true;
      cancel.disabled = true;
      submit.textContent = 'A validar credenciais e permissões…';
      try {
        await switchProject(project, root, credentials);
      } catch (error) {
        message.textContent = error.message || String(error);
        message.className = 'alert a-er mt';
        message.style.display = 'block';
        submit.disabled = false;
        cancel.disabled = false;
        submit.textContent = 'Validar VIP e alternar';
      }
    });
    panel.appendChild(form);
    overlay.appendChild(panel);
    document.body.appendChild(overlay);
    email.focus();
  }

  async function ensureManagedProject(project, controlPlane) {
    let managedProject = (controlPlane.projects || []).find(item => item.project_ref === project.projectId);
    if (managedProject) {
      const connection = (controlPlane.connections || []).find(item =>
        item.id === managedProject.connection_id && !item.revoked_at
      );
      if (!connection) throw new Error('A ligação OAuth que gere este projecto não está disponível. Volta a ligar a conta Supabase.');
      return { controlPlane, managedProject, connection };
    }

    if (!controlPlane.configured) {
      throw new Error('O Control Plane MILCA ainda não tem OAuth configurado. Configura a OAuth App no painel de provisionamento antes de alternar.');
    }
    const connections = (controlPlane.connections || []).filter(item => !item.revoked_at);
    if (!connections.length) {
      throw new Error('Ainda não existe uma ligação OAuth activa na MILCA. Liga primeiro a conta Supabase que tem acesso ao projecto de destino.');
    }

    let lastError = null;
    for (const candidate of connections) {
      try {
        const available = await provisionerCall('list_existing_projects', { connection_id: candidate.id });
        if (!(available.projects || []).some(item => item.ref === project.projectId)) continue;

        await provisionerCall('register_existing_project', {
          connection_id: candidate.id,
          project_ref: project.projectId
        });
        const refreshed = await provisionerCall('status');
        managedProject = (refreshed.projects || []).find(item => item.project_ref === project.projectId);
        const connection = managedProject && (refreshed.connections || []).find(item =>
          item.id === managedProject.connection_id && !item.revoked_at
        );
        if (!managedProject || !connection) {
          throw new Error('O projecto foi registado, mas o Control Plane não devolveu a associação esperada. Actualiza o estado e tenta novamente.');
        }
        return { controlPlane: refreshed, managedProject, connection };
      } catch (error) {
        lastError = error;
      }
    }

    if (lastError) {
      throw new Error('Não foi possível registar automaticamente o projecto no Control Plane MILCA: ' + (lastError.message || lastError));
    }
    throw new Error('O projecto ' + project.projectId + ' não aparece em nenhuma ligação OAuth autorizada na MILCA. Confirma que a conta ligada tem acesso a este projecto.');
  }

  async function beginSwitch(project, root) {
    try {
      // A MILCA é o próprio Control Plane e não precisa de existir na lista
      // de projectos provisionados para poder ser destino da alternância.
      if (project.projectId === controlPlaneProjectId()) {
        await switchProject(project, root);
        return;
      }

      let controlPlane = await provisionerCall('status');
      const resolved = await ensureManagedProject(project, controlPlane);
      controlPlane = resolved.controlPlane;
      let managedProject = resolved.managedProject;
      let connection = resolved.connection;
      if (managedProject.status !== 'active') {
        throw new Error('O projecto Supabase não está ACTIVE_HEALTHY. Resolve o estado do projecto antes de alternar.');
      }

      if (!isSgeSchemaInstalled(managedProject)) {
        const verification = await provisionerCall('verify_manual_schema', {
          connection_id: connection.id,
          project_id: managedProject.id
        });
        if (!verification.verified) {
          throw new Error('O Control Plane não confirmou a instalação do esquema SGE neste projecto.');
        }
        controlPlane = await provisionerCall('status');
        managedProject = (controlPlane.projects || []).find(item => item.project_ref === project.projectId);
        connection = managedProject && (controlPlane.connections || []).find(item =>
          item.id === managedProject.connection_id && !item.revoked_at
        );
        if (!managedProject || !connection || !isSgeSchemaInstalled(managedProject)) {
          throw new Error('A verificação SQL terminou, mas o estado actualizado do projecto não confirmou o esquema SGE.');
        }
      }

      let functionsReady = areSgeFunctionsInstalled(managedProject);
      if (!functionsReady) {
        const installation = await provisionerCall('install_functions', {
          connection_id: connection.id,
          project_id: managedProject.id
        });
        if (!installation.progress?.done) {
          throw new Error(installation.progress?.last_error || 'A instalação das Edge Functions SGE não foi concluída.');
        }
        controlPlane = await provisionerCall('status');
        managedProject = (controlPlane.projects || []).find(item => item.project_ref === project.projectId);
        connection = managedProject && (controlPlane.connections || []).find(item =>
          item.id === managedProject.connection_id && !item.revoked_at
        );
        functionsReady = !!managedProject && areSgeFunctionsInstalled(managedProject);
        if (!managedProject || !connection || !functionsReady) {
          throw new Error('A instalação terminou, mas o Control Plane não confirmou manage-users e reset-system como instaladas.');
        }
      }

      if (isVipSetupComplete(project, managedProject)) {
        if (!functionsReady) {
          throw new Error('O Administrador VIP já está configurado, mas faltam as Edge Functions manage-users/reset-system. Instala-as no painel «Provisionamento automático de projectos Supabase» antes de alternar.');
        }
        await switchProject(project, root);
        return;
      }
      openSwitchPanel(project, root, functionsReady);
    } catch (error) {
      status(root, 'Não foi possível preparar a alternância: ' + (error.message || error), 'error');
    }
  }

  async function switchProject(project, root, credentials) {
    const pending = window.SGESync && typeof window.SGESync.temAlteracoesPendentes === 'function'
      ? await window.SGESync.temAlteracoesPendentes()
      : false;
    if (!confirm(
      'A base de dados activa será alterada GLOBALMENTE para todos os computadores e telemóveis ligados a este SGE.\n\n' +
      'As sessões serão revalidadas na nova base. Cada utilizador terá de iniciar sessão com uma conta existente nessa base.\n\n' +
      'Alterações ainda não sincronizadas noutros dispositivos permanecem guardadas localmente na base de origem; não serão copiadas para a nova base. ' +
      (pending ? 'Este dispositivo também tem alterações pendentes. ' : '') +
      '\n\nConfirmas a mudança global?'
    )) throw new Error('Alternância global cancelada. A base actual mantém-se activa.');

    let managedProject = null;
    let connection = null;
    if (project.projectId !== controlPlaneProjectId()) {
      const controlPlane = await provisionerCall('status');
      managedProject = (controlPlane.projects || []).find(item => item.project_ref === project.projectId);
      if (!managedProject) {
        throw new Error('Este projecto não está associado ao Control Plane do gestor. Regista-o e conclui o provisionamento antes de alternar.');
      }
      connection = (controlPlane.connections || []).find(item =>
        item.id === managedProject.connection_id && !item.revoked_at
      );
      if (!connection) throw new Error('A ligação OAuth que gere este projecto não está disponível. Volta a ligar a conta Supabase.');
      if (!isSgeInstallationComplete(managedProject)) {
        throw new Error('Antes de alternar, instala o esquema SGE e as Edge Functions manage-users/reset-system neste projecto.');
      }
    }

    if (!isVipSetupComplete(project, managedProject)) {
      if (!credentials || !credentials.email || !credentials.password) {
        throw new Error('Esta base ainda não tem o Administrador VIP provisionado. É necessário concluir a configuração inicial.');
      }
      const provisioned = await provisionerCall('install_auth_vip', {
        connection_id: connection.id,
        project_id: managedProject.id,
        vip_email: credentials.email,
        vip_password: credentials.password
      });
      if (!provisioned || provisioned.ready !== true) {
        throw new Error('O provisionamento do Administrador VIP não foi confirmado. A base de origem mantém-se activa.');
      }
    }
    if (credentials) credentials.password = '';

    const validation = await window.SGEProjectRegistry.validate(project.projectId);
    if (!validation || validation.status !== 'ready') {
      throw new Error('A validação da ligação à base de destino não foi concluída. A base de origem mantém-se activa.');
    }

    const globalSwitch = await provisionerCall('set_active_database', { project_ref: project.projectId });
    if (!globalSwitch || globalSwitch.active !== true || globalSwitch.project_ref !== project.projectId) {
      throw new Error('O servidor central não confirmou a mudança global. A base anterior mantém-se activa.');
    }

    if (window.SGESync && typeof window.SGESync.parar === 'function') {
      await Promise.resolve(window.SGESync.parar());
    }
    window.SGEProjectRegistry.activate(project.projectId);
    try {
      localStorage.setItem('sge_database_switch_signal', String(Date.now()) + ':' + project.projectId);
    } catch (_) {}
    try {
      if (window.SGEProjectRegistry && typeof window.SGEProjectRegistry.broadcastGlobalChange === 'function') {
        await window.SGEProjectRegistry.broadcastGlobalChange();
      }
    } catch (broadcastError) {
      console.warn('[SGE-DB] A base activa foi alterada no servidor, mas o aviso imediato falhou; os dispositivos actualizarão ao recuperar foco/ligação.', broadcastError);
    }
    status(root, 'Base de dados alterada globalmente para todos os dispositivos. A aplicação será reiniciada…', 'success');
    window.location.reload();
  }

  async function provisionerCall(action, payload) {
    const cfg = window.SGEProjectRegistry && window.SGEProjectRegistry.getControlPlaneConfig
      ? window.SGEProjectRegistry.getControlPlaneConfig()
      : null;
    if (!cfg || !cfg.projectId || !cfg.supabaseUrl || !cfg.supabaseAnonKey) {
      throw new Error('A ligação central do Control Plane ainda não está configurada.');
    }
    const client = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: false,
        detectSessionInUrl: false,
        storageKey: 'sb-' + cfg.projectId + '-auth-token'
      }
    });
    try {
      const sessionResult = await client.auth.getSession();
      let session = sessionResult.data && sessionResult.data.session;
      if (sessionResult.error || !session) throw new Error('Inicia sessão como Administrador VIP na base central MILCA.');
      if (session.expires_at && Number(session.expires_at) * 1000 <= Date.now() + 60_000) {
        const refreshed = await client.auth.refreshSession();
        if (refreshed.error || !refreshed.data || !refreshed.data.session) {
          throw new Error('A sessão VIP da MILCA expirou. Inicia sessão novamente na base central.');
        }
        session = refreshed.data.session;
      }
      const response = await fetch(cfg.supabaseUrl.replace(/\/+$/, '') + '/functions/v1/sge-database-provisioner', {
        method: 'POST',
        headers: {
          'apikey': cfg.supabaseAnonKey,
          'Authorization': 'Bearer ' + session.access_token,
          'Content-Type': 'application/json',
          'x-client-info': 'sge-database-manager/1'
        },
        body: JSON.stringify({ action, ...(payload || {}) }),
        signal: action === 'status' && typeof AbortSignal.timeout === 'function'
          ? AbortSignal.timeout(15000) : undefined
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || ('O provisionador respondeu HTTP ' + response.status + '.'));
      return data;
    } finally {
      try { client.auth.stopAutoRefresh(); } catch (_) {}
      try { client.removeAllChannels(); } catch (_) {}
    }
  }

  function renderProvisioning(root) {
    root.replaceChildren();
    const panel = el('section', 'card');
    panel.style.cssText = 'padding:14px;margin:12px 0;border:1px solid var(--bd,#334155)';
    panel.appendChild(el('h4', '', 'Provisionamento automático de projectos Supabase'));
    panel.appendChild(el('p', 'text-muted', 'Cria projectos dentro das organizações autorizadas na tua conta Supabase. O SGE usa OAuth 2.0 + PKCE; os tokens e passwords ficam no servidor, protegidos pelo Vault.'));

    const controlPlane = window.SGEProjectRegistry.getControlPlaneConfig();
    const callback = (controlPlane.supabaseUrl || '').replace(/\/+$/, '') +
      '/functions/v1/sge-database-provisioner';
    const callbackBox = el('div', 'alert a-in');
    callbackBox.appendChild(el('strong', '', 'URL de retorno OAuth (registar exactamente na Supabase)'));
    const callbackValue = el('div', 'mt', callback);
    callbackValue.style.cssText = 'word-break:break-all;font-family:monospace;font-size:12px';
    callbackBox.appendChild(callbackValue);
    panel.appendChild(callbackBox);

    const setupNote = el('p', 'text-muted', 'Na organização Supabase, publica uma OAuth App e activa Scoped access. Para importar um projecto existente, a autorização “Specific projects” tem de incluir expressamente esse projecto; para o SGE também poder criar projectos futuros, escolhe “All current and future projects”. Projectos fora da lista autorizada são rejeitados pela Management API com HTTP 403. Âmbitos OAuth: organizations:read, projects:read, projects:write, secrets:read, database:write, auth:write, edge_functions:write e storage:read. Permissões finas necessárias: organizations_read, organization_admin_read, organization_projects_create, project_admin_read, project_admin_write, api_gateway_keys_read, api_gateway_keys_secret_read, database_migrations_write, edge_functions_write, auth_config_write e storage_read. Não uses o âmbito global `all`. Scoped access está em Public Alpha; se as opções não aparecerem na OAuth App, pede activação à Supabase Support. A publicação da OAuth App é uma etapa manual.');
    panel.appendChild(setupNote);

    const message = el('div', 'alert a-in');
    message.style.display = 'none';
    const show = (value, kind) => {
      message.textContent = value || '';
      message.className = 'alert ' + (kind === 'error' ? 'a-er' : kind === 'success' ? 'a-ok' : 'a-in');
      message.style.display = value ? 'block' : 'none';
    };

    const configForm = el('form', 'card');
    configForm.style.cssText = 'padding:12px;margin:10px 0';
    configForm.appendChild(el('strong', '', 'Configurar OAuth App'));
    const clientIdGroup = el('div', 'fg mt');
    const clientIdLabel = el('label', 'fl', 'OAuth Client ID');
    clientIdLabel.htmlFor = 'sge-oauth-client-id';
    const clientId = el('input', 'fc');
    clientId.id = 'sge-oauth-client-id';
    clientId.type = 'text';
    clientId.autocomplete = 'off';
    clientId.placeholder = 'Client ID da OAuth App';
    clientIdGroup.append(clientIdLabel, clientId);
    configForm.appendChild(clientIdGroup);

    const clientSecretGroup = el('div', 'fg mt');
    const clientSecretLabel = el('label', 'fl', 'OAuth Client Secret');
    clientSecretLabel.htmlFor = 'sge-oauth-client-secret';
    const clientSecret = el('input', 'fc');
    clientSecret.id = 'sge-oauth-client-secret';
    clientSecret.type = 'password';
    clientSecret.autocomplete = 'new-password';
    clientSecret.placeholder = 'O segredo é enviado directamente ao servidor';
    clientSecretGroup.append(clientSecretLabel, clientSecret);
    configForm.appendChild(clientSecretGroup);

    const saveConfig = el('button', 'btn btn-p mt', 'Guardar configuração OAuth');
    saveConfig.type = 'submit';
    configForm.appendChild(saveConfig);
    configForm.addEventListener('submit', async event => {
      event.preventDefault();
      saveConfig.disabled = true;
      try {
        const result = await provisionerCall('configure', {
          client_id: clientId.value.trim(),
          client_secret: clientSecret.value
        });
        clientSecret.value = '';
        show('OAuth configurado. Confirma na Supabase que a URL de retorno registada é exactamente: ' + result.redirect_uri, 'success');
        await loadStatus();
      } catch (error) {
        show(error.message || String(error), 'error');
      } finally {
        saveConfig.disabled = false;
      }
    });
    panel.appendChild(configForm);

    const connect = el('button', 'btn btn-p mt', '🔗 Ligar conta Supabase');
    connect.type = 'button';
    connect.addEventListener('click', async () => {
      connect.disabled = true;
      try {
        const result = await provisionerCall('connect');
        window.location.assign(result.authorization_url);
      } catch (error) {
        show(error.message || String(error), 'error');
        connect.disabled = false;
      }
    });
    panel.appendChild(connect);

    const workspace = el('div');
    workspace.style.marginTop = '14px';
    panel.appendChild(workspace);
    panel.appendChild(message);
    root.appendChild(panel);

    let statusData = null;
    let organizations = [];
    let existingProjects = [];
    let existingProjectsLoaded = false;
    let selectedConnection = '';
    let selectedOrganization = '';
    let selectedOrganizationDetails = null;
    let selectedRegion = '';

    function field(labelText, id, control) {
      const group = el('div', 'fg mt');
      const label = el('label', 'fl', labelText);
      label.htmlFor = id;
      control.id = id;
      control.classList.add('fc');
      group.append(label, control);
      return group;
    }

    async function loadStatus() {
      const result = await provisionerCall('status');
      statusData = result;
      if (!result.configured) {
        show('Configura primeiro a OAuth App da Supabase. A URL de callback acima deve ser registada sem alterações.', 'info');
      } else {
        show('Configuração OAuth encontrada no Control Plane.', 'success');
      }
      renderWorkspace();
    }

    async function loadExistingProjects() {
      if (!selectedConnection) return;
      const result = await provisionerCall('list_existing_projects', { connection_id: selectedConnection });
      existingProjects = result.projects || [];
      existingProjectsLoaded = true;
      renderWorkspace();
    }

    async function loadOrganizations() {
      if (!selectedConnection) return;
      const result = await provisionerCall('organizations', { connection_id: selectedConnection });
      organizations = result.organizations || [];
      selectedOrganizationDetails = null;
      renderWorkspace();
    }

    async function loadRegions() {
      if (!selectedConnection || !selectedOrganization) return;
      const result = await provisionerCall('regions', {
        connection_id: selectedConnection,
        organization_slug: selectedOrganization
      });
      selectedOrganizationDetails = result.regions && result.regions.organization || null;
      renderWorkspace(result.regions || {});
    }

    function renderWorkspace(regionsData) {
      workspace.replaceChildren();
      if (!statusData) return;

      const callbackParams = new URLSearchParams(window.location.search);
      const callbackResult = callbackParams.get('sge_supabase_oauth');
      const callbackConnection = callbackParams.get('sge_supabase_connection');
      if (callbackConnection) selectedConnection = callbackConnection;
      if (callbackResult) {
        show(callbackResult === 'connected'
          ? 'Conta Supabase ligada com sucesso. Já podes escolher a organização.'
          : callbackResult === 'cancelled'
            ? 'A autorização OAuth foi cancelada.'
            : 'Não foi possível concluir a autorização OAuth.', callbackResult === 'connected' ? 'success' : 'error');
        const cleanUrl = new URL(window.location.href);
        cleanUrl.searchParams.delete('sge_supabase_oauth');
        cleanUrl.searchParams.delete('sge_supabase_connection');
        window.history.replaceState({}, '', cleanUrl.toString());
      }

      const connections = statusData.connections || [];
      if (connections.length) {
        const connectionSelect = document.createElement('select');
        connectionSelect.className = 'fc';
        connectionSelect.appendChild(new Option('Seleccionar conta Supabase…', ''));
        connections.forEach(item => connectionSelect.appendChild(new Option(
          item.label + ' · ' + (Array.isArray(item.granted_scopes) ? item.granted_scopes.length + ' permissões' : 'ligação'),
          item.id
        )));
        if (!selectedConnection || !connections.some(item => item.id === selectedConnection)) {
          selectedConnection = new URLSearchParams(window.location.search).get('sge_supabase_connection') || connections[0].id;
        }
        connectionSelect.value = selectedConnection;
        connectionSelect.addEventListener('change', async () => {
          selectedConnection = connectionSelect.value;
          selectedOrganization = '';
          selectedRegion = '';
          organizations = [];
          existingProjects = [];
          existingProjectsLoaded = false;
          try { await loadOrganizations(); } catch (error) { show(error.message || String(error), 'error'); }
        });
        workspace.appendChild(field('Conta autorizada', 'sge-oauth-connection', connectionSelect));
        if (!organizations.length) {
          const loadOrg = el('button', 'btn btn-s mt', 'Carregar organizações');
          loadOrg.type = 'button';
          loadOrg.addEventListener('click', async () => {
            loadOrg.disabled = true;
            try { await loadOrganizations(); } catch (error) { show(error.message || String(error), 'error'); }
            finally { loadOrg.disabled = false; }
          });
          workspace.appendChild(loadOrg);
        }
      }

      if (selectedConnection) {
        const existingBox = el('div', 'card');
        existingBox.style.cssText = 'padding:12px;margin-top:12px';
        existingBox.appendChild(el('strong', '', 'Importar projecto Supabase já existente'));
        existingBox.appendChild(el('p', 'text-muted mt', 'Lista apenas os projectos a que esta autorização OAuth tem acesso. Importar não cria nem altera o projecto remoto; apenas o regista no Control Plane para poderes preparar o esquema SGE.'));
        const listExisting = el('button', 'btn btn-s mt', existingProjectsLoaded ? '↻ Actualizar lista de projectos' : 'Carregar projectos existentes');
        listExisting.type = 'button';
        listExisting.addEventListener('click', async () => {
          listExisting.disabled = true;
          try { await loadExistingProjects(); }
          catch (error) { show(error.message || String(error), 'error'); }
          finally { listExisting.disabled = false; }
        });
        existingBox.appendChild(listExisting);
        if (existingProjectsLoaded) {
          const managedRefs = new Set((statusData.projects || []).map(project => project.project_ref));
          const availableProjects = existingProjects.filter(project => !managedRefs.has(project.ref));
          if (!availableProjects.length) {
            existingBox.appendChild(el('p', 'text-muted mt', 'Não há projectos por importar nesta autorização.'));
          }
          availableProjects.forEach(project => {
            const item = el('div', 'card');
            item.style.cssText = 'padding:10px;margin-top:8px';
            item.appendChild(el('strong', '', project.name));
            item.appendChild(el('div', 'text-muted mt', project.ref + ' · ' + project.organization_slug + ' · ' + project.region));
            item.appendChild(el('div', 'text-muted', 'Estado Supabase: ' + (project.status || 'não indicado')));
            const importButton = el('button', 'btn btn-p btn-sm mt', '＋ Registar este projecto no SGE');
            importButton.type = 'button';
            importButton.addEventListener('click', async () => {
              if (!confirm('Registar o projecto existente "' + project.name + '" (' + project.ref + ') no gestor SGE?\n\nEsta operação não cria, apaga nem altera dados no projecto Supabase. A instalação do esquema será uma etapa separada e exigirá confirmação própria.')) return;
              importButton.disabled = true;
              try {
                const result = await provisionerCall('register_existing_project', {
                  connection_id: selectedConnection,
                  project_ref: project.ref
                });
                show('Projecto existente registado: ' + project.ref + '. Estado: ' + result.project.status + '. A instalação do esquema continua separada.', 'success');
                await loadStatus();
              } catch (error) {
                show(error.message || String(error), 'error');
              } finally {
                importButton.disabled = false;
              }
            });
            item.appendChild(importButton);
            existingBox.appendChild(item);
          });
        }
        workspace.appendChild(existingBox);
      }

      if (organizations.length) {
        const orgSelect = document.createElement('select');
        orgSelect.appendChild(new Option('Seleccionar organização…', ''));
        organizations.forEach(org => orgSelect.appendChild(new Option(
          org.name,
          org.slug
        )));
        orgSelect.value = selectedOrganization;
        orgSelect.addEventListener('change', async () => {
          selectedOrganization = orgSelect.value;
          selectedOrganizationDetails = null;
          selectedRegion = '';
          try { await loadRegions(); } catch (error) { show(error.message || String(error), 'error'); }
        });
        workspace.appendChild(field('Organização Supabase (o plano é definido na organização)', 'sge-oauth-organization', orgSelect));
      }

      if (regionsData && Array.isArray(regionsData.specific)) {
        const regionSelect = document.createElement('select');
        regionSelect.appendChild(new Option('Seleccionar região…', ''));
        regionsData.specific.forEach(region => regionSelect.appendChild(new Option(region.name, region.code)));
        regionSelect.value = selectedRegion;
        regionSelect.addEventListener('change', () => { selectedRegion = regionSelect.value; });
        workspace.appendChild(field('Região', 'sge-oauth-region', regionSelect));
      }

      if (selectedConnection && selectedOrganization && regionsData && Array.isArray(regionsData.specific)) {
        const projectForm = el('form', 'card');
        projectForm.style.cssText = 'padding:12px;margin-top:12px';
        projectForm.appendChild(el('strong', '', 'Novo projecto Supabase'));
        const name = el('input', 'fc');
        name.type = 'text';
        name.placeholder = 'Nome do projecto';
        name.required = true;
        projectForm.appendChild(field('Nome', 'sge-new-project-name', name));

        const org = selectedOrganizationDetails || organizations.find(item => item.slug === selectedOrganization);
        const planKnown = !!(org && org.plan);
        const freePlan = /free/i.test(String(org && org.plan));
        const size = document.createElement('select');
        const sizes = freePlan
          ? [['', 'Automático (Nano/escala zero quando elegível)']]
          : [['micro', 'Micro'], ['small', 'Small'], ['medium', 'Medium'], ['large', 'Large'], ['xlarge', 'XLarge'], ['2xlarge', '2XLarge']];
        sizes.forEach(item => size.appendChild(new Option(item[1], item[0])));
        projectForm.appendChild(field('Computação (instância)', 'sge-new-project-size', size));
        projectForm.appendChild(el('p', 'text-muted', 'Plano Supabase: ' + (planKnown ? org.plan : 'não confirmado') + '. O plano de subscrição é aplicado à organização, não pode ser escolhido por projecto nesta API. O tamanho de computação é escolhido aqui e pode alterar os custos.'));
        if (!planKnown) projectForm.appendChild(el('p', 'text-muted', 'A Supabase não devolveu o plano desta organização; a criação fica bloqueada para evitar escolher uma dimensão de computação incompatível.'));

        const create = el('button', 'btn btn-p mt', '＋ Criar projecto Supabase');
        create.type = 'submit';
        create.disabled = !planKnown;
        projectForm.appendChild(create);
        projectForm.addEventListener('submit', async event => {
          event.preventDefault();
          if (!selectedRegion) {
            show('Selecciona primeiro uma região disponível.', 'error');
            return;
          }
          const selectedSize = size.value;
          const confirmation = 'Criar o projecto "' + name.value.trim() + '"?\n\nOrganização: ' + org.name +
            '\nPlano da organização: ' + org.plan + '\nRegião: ' + selectedRegion +
            '\nComputação: ' + selectedSize +
            '\n\nA operação cria um projecto remoto e pode gerar custos. Não será criada nenhuma base de dados sem esta confirmação.';
          if (!confirm(confirmation)) return;
          create.disabled = true;
          try {
            const result = await provisionerCall('create_project', {
              connection_id: selectedConnection,
              organization_slug: selectedOrganization,
              name: name.value.trim(),
              region: selectedRegion,
              desired_instance_size: selectedSize,
              confirm_create: true
            });
            show('Projecto criado na Supabase: ' + result.project.project_ref + '. Aguarda a activação e usa "Verificar estado" para continuar. O esquema SGE ainda precisa de ser instalado.', 'success');
            await loadStatus();
          } catch (error) {
            show(error.message || String(error), 'error');
          } finally {
            create.disabled = false;
          }
        });
        workspace.appendChild(projectForm);
      }

      const projects = statusData.projects || [];
      if (projects.length) {
        workspace.appendChild(el('h5', 'mt', 'Projectos geridos pelo SGE'));
        projects.forEach(project => {
          const card = el('div', 'card');
          card.style.cssText = 'padding:12px;margin:8px 0';
          card.appendChild(el('strong', '', project.project_name));
          card.appendChild(el('div', 'text-muted mt', project.project_ref + ' · ' + project.region + ' · Plano ' + (project.organization_plan || 'da organização')));
          card.appendChild(el('div', 'text-muted', 'Estado: ' + project.status + ' · Esquema SGE: ' + ((project.health && project.health.schema_status) || 'não instalado')));
          const refresh = el('button', 'btn btn-s btn-sm mt', '↻ Verificar estado');
          refresh.type = 'button';
          refresh.addEventListener('click', async () => {
            refresh.disabled = true;
            try {
              const result = await provisionerCall('refresh_project', {
                connection_id: project.connection_id,
                project_id: project.id
              });
              show('Estado actualizado: ' + result.project.status + '. A chave pública é obtida apenas quando a plataforma está pronta.', 'success');
              await loadStatus();
            } catch (error) {
              show(error.message || String(error), 'error');
            } finally {
              refresh.disabled = false;
            }
          });
          card.appendChild(refresh);
          const schemaMigrationTotal = Number(project.health && project.health.schema_install &&
            project.health.schema_install.total) || 95;
          const schemaAppliedCount = project.health && project.health.schema_install &&
            Array.isArray(project.health.schema_install.applied) ? project.health.schema_install.applied.length : 0;
          const schemaNeedsInstall = project.status === 'active' &&
            (!project.health || project.health.schema_status !== 'installed' || schemaAppliedCount < schemaMigrationTotal) &&
            !(project.health && project.health.schema_install && project.health.schema_install.status === 'ambiguous');
          if (schemaNeedsInstall) {
            const install = el('button', 'btn btn-p btn-sm mt', schemaAppliedCount > 0
              ? '▶ Continuar instalação do SGE'
              : '⚙ Instalar esquema SGE (' + schemaMigrationTotal + ' migrações)');
            install.type = 'button';
            install.addEventListener('click', async () => {
              const pendingMigrations = Math.max(0, schemaMigrationTotal - schemaAppliedCount);
              if (!confirm('Instalar/continuar a instalação do SGE: ' + pendingMigrations +
                ' migrações pendentes. A operação altera o esquema da base de dados e não deve ser interrompida.')) return;
              install.disabled = true;
              try {
                let complete = false;
                let attempts = 0;
                while (!complete && attempts < 32) {
                  attempts++;
                  const result = await provisionerCall('install_schema', {
                    connection_id: project.connection_id,
                    project_id: project.id
                  });
                  const progress = result.progress || {};
                  show('Instalação do esquema SGE: ' + (progress.applied || 0) + '/' + (progress.total || schemaMigrationTotal) +
                    ' migrações. Estado: ' + (progress.status || 'a processar') + '.', 'info');
                  if (progress.status === 'ambiguous') {
                    show('A Supabase não confirmou o resultado da última migração. Não repitas automaticamente. Verifica o histórico de migrações deste projecto no Dashboard antes de retomar. Detalhe: ' +
                      (progress.last_error || 'resultado incerto'), 'error');
                    break;
                  }
                  if (progress.status === 'failed') {
                    show('A instalação parou antes de confirmar a migração: ' + (progress.last_error || 'erro não identificado') +
                      '. Corrige a causa e podes retomar a partir do último lote confirmado.', 'error');
                    break;
                  }
                  complete = progress.done === true;
                  if (!progress.applied && progress.applied !== 0) break;
                }
                if (complete) {
                  show('As ' + schemaMigrationTotal + ' migrações foram aplicadas. Falta instalar as Edge Functions e concluir a configuração e validação de Auth, Administrador VIP, Storage e Realtime.', 'success');
                } else if (attempts >= 32) {
                  show('O lote terminou sem concluir todas as migrações. Volta a carregar em Continuar instalação.', 'info');
                }
                await loadStatus();
              } catch (error) {
                show(error.message || String(error), 'error');
                try { await loadStatus(); } catch (_) {}
              } finally {
                install.disabled = false;
              }
            });
            card.appendChild(install);
            if (schemaAppliedCount === 0 && (!project.health || project.health.schema_status !== 'installed')) {
            const manualNote = el('p', 'text-muted mt', 'Alternativa manual: descarrega o SQL oficial, executa-o no SQL Editor desta base nova e regressa aqui para validar. Não combines a instalação manual com a automática. O SQL também prepara os dois buckets Storage e as respectivas políticas.');
            card.appendChild(manualNote);
            const exportSql = el('button', 'btn btn-s btn-sm mt', '⬇ Descarregar SQL de preparação manual');
            exportSql.type = 'button';
            exportSql.addEventListener('click', async () => {
              exportSql.disabled = true;
              try {
                const bundle = await provisionerCall('export_manual_sql', {
                  connection_id: project.connection_id,
                  project_id: project.id
                });
                const exportedCount = Number(bundle && bundle.migration_count);
                const sqlText = typeof (bundle && bundle.sql) === 'string' ? bundle.sql : '';
                const declaredCount = sqlText.match(/^-- Migrações: (\d+)$/m);
                const migrationHeaders = (sqlText.match(/^-- [^\r\n]+\.sql$/gm) || []).length;
                if (!Number.isSafeInteger(exportedCount) || exportedCount < 1 ||
                    !sqlText.includes('BEGIN;') || !sqlText.includes('COMMIT;') ||
                    !sqlText.includes('sge_manual_installation_marker') ||
                    !declaredCount || Number(declaredCount[1]) !== exportedCount ||
                    migrationHeaders !== exportedCount) {
                  throw new Error('O SQL exportado está incompleto ou o manifesto não corresponde ao número de migrações declarado. Não executes este ficheiro.');
                }
                const blob = new Blob([bundle.sql], { type: 'application/sql;charset=utf-8' });
                const url = URL.createObjectURL(blob);
                const link = document.createElement('a');
                link.href = url;
                link.download = bundle.filename || 'PREPARAR_NOVA_BASE_SGE.sql';
                document.body.appendChild(link);
                link.click();
                link.remove();
                setTimeout(() => URL.revokeObjectURL(url), 1500);
                show('SQL oficial gerado: ' + exportedCount + ' migrações, versão ' + bundle.source_commit + '. Executa-o apenas na base nova e vazia.', 'success');
              } catch (error) {
                show(error.message || String(error), 'error');
              } finally {
                exportSql.disabled = false;
              }
            });
            card.appendChild(exportSql);
            const verifyManual = el('button', 'btn btn-s btn-sm mt', '✓ Já executei o SQL — verificar instalação');
            verifyManual.type = 'button';
            verifyManual.addEventListener('click', async () => {
              if (!confirm('Confirmas que executaste o ficheiro SQL completo nesta base nova? O SGE vai verificar o marcador e registar as ' + schemaMigrationTotal + ' migrações como instaladas.')) return;
              verifyManual.disabled = true;
              try {
                const result = await provisionerCall('verify_manual_schema', {
                  connection_id: project.connection_id,
                  project_id: project.id
                });
                if (!result.verified) throw new Error('A instalação SQL ainda não foi confirmada.');
                show('SQL manual validado: ' + result.migration_count + ' migrações oficiais reconhecidas. Podes avançar para instalar as Edge Functions.', 'success');
                await loadStatus();
              } catch (error) {
                show(error.message || String(error), 'error');
                try { await loadStatus(); } catch (_) {}
              } finally {
                verifyManual.disabled = false;
              }
            });
            card.appendChild(verifyManual);
            }
            const progress = project.health && project.health.schema_install;
            if (progress && Array.isArray(progress.applied)) {
              card.appendChild(el('p', 'text-muted mt', 'Progresso: ' + progress.applied.length + '/' + (progress.total || schemaMigrationTotal) + ' migrações.'));
            }
          } else if (project.status === 'active' && project.health && project.health.schema_install &&
                     project.health.schema_install.status === 'ambiguous') {
            card.appendChild(el('p', 'text-muted mt', 'Instalação suspensa por resultado incerto. Verifica manualmente o histórico de migrações no Dashboard antes de qualquer repetição.'));
          } else if (project.status === 'active' && project.health && project.health.schema_status === 'installed' &&
                     project.health.functions_status !== 'installed') {
            const deployFunctions = el('button', 'btn btn-p btn-sm mt', '⚙ Instalar Edge Functions SGE');
            deployFunctions.type = 'button';
            deployFunctions.addEventListener('click', async () => {
              if (!confirm('Instalar as Edge Functions oficiais manage-users e reset-system neste projecto? A função reset-system ficará protegida por JWT e só poderá ser usada pelo Administrador VIP.')) return;
              deployFunctions.disabled = true;
              show('Pedido aceite. A iniciar a publicação de manage-users e reset-system…', 'info');
              try {
                const installRequest = provisionerCall('install_functions', {
                  connection_id: project.connection_id,
                  project_id: project.id
                });
                let settled = false;
                installRequest.then(() => { settled = true; }, () => { settled = true; });
                const pollingStartedAt = Date.now();
                const pollingMaxMs = 5 * 60 * 1000;
                let pollingDelay = 2500;
                while (!settled && !document.hidden && Date.now() - pollingStartedAt < pollingMaxMs) {
                  await new Promise(resolve => setTimeout(resolve, pollingDelay));
                  if (settled || document.hidden) break;
                  try {
                    const snapshot = await provisionerCall('status');
                    const current = (snapshot.projects || []).find(item => item.id === project.id);
                    const installProgress = current && current.health && current.health.functions_install;
                    if (installProgress) {
                      const deployed = Array.isArray(installProgress.deployed) ? installProgress.deployed.length : 0;
                      const total = Number(installProgress.total) || 2;
                      const detail = installProgress.last_error ? ' · ' + installProgress.last_error : '';
                      show('Instalação das Edge Functions em curso: ' + deployed + '/' + total +
                        ' (' + (installProgress.status || 'a processar') + ').' + detail,
                        installProgress.status === 'failed' ? 'error' : 'info');
                    } else {
                      show('A Supabase está a preparar a publicação das Edge Functions. A operação continua em curso…', 'info');
                    }
                  } catch (_) {
                    show('O pedido de instalação foi enviado. A aguardar confirmação da Supabase…', 'info');
                  }
                  pollingDelay = Math.min(pollingDelay * 2, 10000);
                }
                if (!settled && document.hidden) {
                  show('A consulta automática foi suspensa porque o separador ficou oculto. A instalação continua; usa «Verificar estado» quando regressares.', 'info');
                } else if (!settled && Date.now() - pollingStartedAt >= pollingMaxMs) {
                  show('A consulta automática atingiu o limite de 5 minutos. A instalação continua; usa «Verificar estado» antes de repetir.', 'info');
                }
                const result = await installRequest;
                const progress = result.progress || {};
                if (progress.status === 'failed') {
                  show('A instalação das Edge Functions parou: ' + (progress.last_error || 'erro não identificado'), 'error');
                } else if (progress.done === true) {
                  show('Edge Functions SGE instaladas e activas: ' + (progress.deployed || 0) + '/' + (progress.total || 2) +
                    '. Falta configurar e validar Auth, Administrador VIP, Storage e Realtime.', 'success');
                } else {
                  show('A instalação terminou sem confirmação de conclusão. Usa «Verificar estado» antes de repetir.', 'error');
                }
                await loadStatus();
              } catch (error) {
                show(error.message || String(error), 'error');
                try { await loadStatus(); } catch (_) {}
              } finally {
                deployFunctions.disabled = false;
              }
            });
            card.appendChild(deployFunctions);
          } else if (project.status === 'active' && project.health && project.health.schema_status === 'installed' &&
                     project.health.functions_status === 'installed' && project.health.provisioning_status !== 'ready') {
            card.appendChild(el('p', 'text-muted mt', 'Esquema e Edge Functions SGE instalados. Configura Auth e valida a conta VIP para concluir o provisionamento.'));
            const authForm = el('form', 'card');
            authForm.style.cssText = 'padding:12px;margin-top:10px';
            authForm.appendChild(el('strong', '', 'Configurar Auth e Administrador VIP'));
            authForm.appendChild(el('p', 'text-muted mt', 'Se a conta VIP ainda não existir neste projecto, será criada com a palavra-passe indicada. Se já existir, a palavra-passe não será alterada: introduz a palavra-passe actual. O SGE não guarda esta palavra-passe.'));
            const vipPassword = el('input', 'fc');
            vipPassword.type = 'password';
            vipPassword.minLength = 12;
            vipPassword.maxLength = 128;
            vipPassword.autocomplete = 'new-password';
            vipPassword.required = true;
            vipPassword.placeholder = 'Palavra-passe VIP (mínimo 12 caracteres)';
            authForm.appendChild(field('Palavra-passe', 'sge-new-vip-password-' + project.id, vipPassword));
            const vipPasswordConfirm = el('input', 'fc');
            vipPasswordConfirm.type = 'password';
            vipPasswordConfirm.minLength = 12;
            vipPasswordConfirm.maxLength = 128;
            vipPasswordConfirm.autocomplete = 'new-password';
            vipPasswordConfirm.required = true;
            vipPasswordConfirm.placeholder = 'Confirmar palavra-passe';
            authForm.appendChild(field('Confirmar palavra-passe', 'sge-new-vip-password-confirm-' + project.id, vipPasswordConfirm));
            const setupAuth = el('button', 'btn btn-p btn-sm mt', 'Validar Auth e concluir provisionamento');
            setupAuth.type = 'submit';
            authForm.appendChild(setupAuth);
            authForm.addEventListener('submit', async event => {
              event.preventDefault();
              if (vipPassword.value.length < 12 || vipPassword.value !== vipPasswordConfirm.value) {
                show('Confirma que as duas palavras-passe coincidem e têm pelo menos 12 caracteres.', 'error');
                return;
              }
              if (!confirm('Configurar Auth, criar/verificar o Administrador VIP e testar o acesso a cfg e manage-users? A palavra-passe não será guardada pelo SGE.')) return;
              setupAuth.disabled = true;
              try {
                const result = await provisionerCall('install_auth_vip', {
                  connection_id: project.connection_id,
                  project_id: project.id,
                  vip_password: vipPassword.value
                });
                vipPassword.value = '';
                vipPasswordConfirm.value = '';
                show('Provisionamento concluído: perfil VIP activo, login, leitura de cfg, manage-users, RPC de transferência, Storage e Realtime verificados.', 'success');
                await loadStatus();
              } catch (error) {
                show(error.message || String(error), 'error');
                try { await loadStatus(); } catch (_) {}
              } finally {
                setupAuth.disabled = false;
              }
            });
            card.appendChild(authForm);
          } else if (project.status === 'active' && project.health && project.health.provisioning_status === 'ready' && project.publishable_key) {
            const register = el('button', 'btn btn-p btn-sm mt', 'Registar no SGE');
            register.type = 'button';
            register.addEventListener('click', async () => {
              try {
                const registered = window.SGEProjectRegistry.register({
                  label: project.project_name,
                  projectId: project.project_ref,
                  supabaseUrl: project.supabase_url || ('https://' + project.project_ref + '.supabase.co'),
                  supabaseAnonKey: project.publishable_key
                });
                await window.SGEProjectRegistry.validate(registered.projectId);
                render();
                status(root, 'Projecto provisionado, validado e registado localmente. Inicia sessão VIP no novo projecto antes de o activar.', 'success');
              } catch (error) {
                show(error.message || String(error), 'error');
              }
            });
            card.appendChild(register);
          }
          workspace.appendChild(card);
        });
      }
    }

    loadStatus().catch(error => {
      show(error.message || String(error), 'error');
      workspace.appendChild(el('p', 'text-muted', 'O Control Plane OAuth ainda não está disponível neste projecto SGE. Instala as migrações e a Edge Function do gestor neste projecto antes de activar o provisionamento.'));
    });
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
    intro.textContent = 'Esta etapa permite registar e alternar entre projectos Supabase. A validação apenas por RPC confirma a instalação base, não confirma a existência nem a palavra-passe do Administrador VIP. Antes de alternar, conclui e valida o provisionamento Auth/VIP no projecto de destino. Cada projecto mantém a sua própria sessão, IndexedDB e fila offline. Não introduzas aqui chaves service_role, secret keys, tokens de gestão ou passwords.';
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
    const provisioningRoot = el('div');
    provisioningRoot.id = 'sge-db-provisioning-root';
    root.appendChild(provisioningRoot);
    renderProvisioning(provisioningRoot);
    window.dispatchEvent(new CustomEvent('sge-db-manager-rendered'));

    const roadmap = el('div','alert a-wa');
    roadmap.textContent = 'A alternância e a transferência selectiva estão disponíveis. O provisionador automático permite ligar a conta Supabase, listar organizações/regiões e projectos existentes, importar projectos ou criar novos, aplicar o manifesto oficial de migrações, instalar as Edge Functions e configurar Auth. A conclusão exige ainda validar o Administrador VIP, Storage e Realtime; só depois o projecto pode ser registado como base SGE activa.';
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
