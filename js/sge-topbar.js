/* SGE — Cabeçalho desktop. Só apresentação; a lógica de negócio permanece nos módulos originais. */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const cleanLabel = (value) => String(value || '').replace(/^[^\p{L}\p{N}]+/u, '').trim();

  function sgeAtualizarMigalhas(tabName) {
    const pageTitle = $('page-title');
    const sectionTarget = $('tb-section-crumb');
    const separator = $('tb-crumb-separator');
    if (!pageTitle || !sectionTarget || !separator) return;

    const navButton = document.querySelector('#s-nav .nav-btn[data-tab="' + String(tabName || '').replace(/["\\]/g, '') + '"]');
    const section = navButton ? navButton.closest('.nav-section[data-section]') : null;
    const heading = section ? section.querySelector('.nav-section-hd > span') : null;
    const sectionName = heading ? cleanLabel(heading.textContent).toLocaleLowerCase('pt-PT').replace(/^\p{L}/u, c => c.toLocaleUpperCase('pt-PT')) : '';

    sectionTarget.textContent = sectionName;
    sectionTarget.hidden = !sectionName;
    separator.hidden = !sectionName;
  }
  window.sgeAtualizarMigalhas = sgeAtualizarMigalhas;

  function init() {
    const topbar = $('topbar');
    if (!topbar || topbar.dataset.sgeTopbarReady === '1') return;
    topbar.dataset.sgeTopbarReady = '1';

    // Ocultar categorias do dashboard sem atalhos autorizados.
    // A visibilidade é lida exclusivamente do DOM; não depende do estado interno de app.js.
    const dashboard = $('tab-dashboard');
    if (dashboard) {
      const updateShortcutCategories = () => {
        dashboard.querySelectorAll('.dash-shortcut-category:not(.admin-only)').forEach((category) => {
          const shortcuts = category.querySelectorAll('.dash-shortcut');
          const hasVisibleShortcut = Array.from(shortcuts).some((shortcut) => {
            return !shortcut.hidden &&
              shortcut.style.display !== 'none' &&
              !shortcut.classList.contains('hidden') &&
              !shortcut.classList.contains('is-hidden') &&
              !shortcut.classList.contains('d-none');
          });
          category.hidden = !hasVisibleShortcut;
        });
      };
      updateShortcutCategories();
      new MutationObserver(updateShortcutCategories).observe(dashboard, {
        subtree: true,
        attributes: true,
        attributeFilter: ['style', 'class']
      });
    }

    // Menus reutilizáveis de acções secundárias (Lista dos Alunos e próximas abas).
    const moreActionsSelector = 'details.alunos-more-actions, details.mais-accoes';
    const isVisibleAction = (item, details) => {
      if (!item || item.hidden || item.disabled) return false;
      if (item.closest('summary')) return false;
      if (item.matches('.alunos-menu-divider,[aria-hidden="true"]')) return false;
      const hiddenAncestor = item.parentElement && item.parentElement.closest('[hidden]');
      if (hiddenAncestor && hiddenAncestor !== details) return false;
      if (item.classList.contains('hidden') || item.classList.contains('d-none') || item.classList.contains('is-hidden')) return false;
      if (item.style.display === 'none') return false;
      const style = window.getComputedStyle ? window.getComputedStyle(item) : null;
      if (style && (style.display === 'none' || style.visibility === 'hidden')) return false;
      return !!details.contains(item);
    };
    const closeMoreActions = (details, restoreFocus) => {
      if (!details || !details.open) return;
      details.open = false;
      const summary = details.querySelector(':scope > summary');
      if (restoreFocus && summary && !details.hidden) summary.focus();
    };
    const updateMoreActionsVisibility = () => {
      document.querySelectorAll(moreActionsSelector).forEach((details) => {
        const actions = details.querySelectorAll('button, a[href], input:not([type="hidden"]), [role="menuitem"]');
        const hasVisibleAction = Array.from(actions).some((item) => isVisibleAction(item, details));
        const shouldHide = !hasVisibleAction;
        if (details.hidden !== shouldHide) details.hidden = shouldHide;
        if (shouldHide) closeMoreActions(details, false);
      });
    };
    document.querySelectorAll(moreActionsSelector).forEach((details) => {
      details.addEventListener('click', (event) => {
        const target = event.target && event.target.closest ? event.target.closest('button, a[href], [role="menuitem"]') : null;
        if (!target || !details.contains(target) || target.closest('summary')) return;
        closeMoreActions(details, true);
      });
    });
    document.addEventListener('click', (event) => {
      document.querySelectorAll(moreActionsSelector + '[open]').forEach((details) => {
        if (!details.contains(event.target)) closeMoreActions(details, true);
      });
    });
    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      const openedMenus = [...document.querySelectorAll(moreActionsSelector + '[open]')];
      if (!openedMenus.length) return;
      openedMenus.forEach((details) => closeMoreActions(details, true));
    });
    updateMoreActionsVisibility();
    new MutationObserver(updateMoreActionsVisibility).observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['style', 'class', 'hidden']
    });

    const yearSource = $('s-year');
    const yearTarget = $('tb-year-label');
    if (yearSource && yearTarget) {
      const syncYear = () => { yearTarget.textContent = yearSource.textContent.trim(); };
      syncYear();
      new MutationObserver(syncYear).observe(yearSource, { childList: true, characterData: true, subtree: true });
    }

    const statusSource = $('sb-status');
    const statusText = $('sb-status-text');
    const syncPill = $('tb-sync-pill');
    const syncLabel = $('tb-sync-label');
    const syncButton = $('btn-sync-cloud');
    const syncState = () => {
      if (!syncSourceExists()) return;
      const classes = statusSource.classList;
      let state = 'offline';
      let label = statusText ? statusText.textContent.trim() : '';
      if (classes.contains('syncing')) { state = 'syncing'; label = 'A sincronizar'; }
      else if (classes.contains('online')) { state = 'online'; label = 'Online'; }
      else { state = 'offline'; label = label.toLowerCase().includes('offline') ? label : 'Offline'; }
      syncPill.dataset.state = state;
      syncLabel.textContent = label.replace(/\s*[·•].*$/, '') || (state === 'online' ? 'Online' : state === 'syncing' ? 'A sincronizar' : 'Offline');
      syncPill.disabled = !!(syncButton && syncButton.disabled);
      syncPill.title = syncButton && syncButton.title ? syncButton.title : 'Sincronizar';
    };
    function syncSourceExists() { return !!(statusSource && syncPill && syncLabel); }
    if (syncSourceExists()) {
      syncState();
      new MutationObserver(syncState).observe(statusSource, { attributes: true, childList: true, characterData: true, subtree: true });
    }
    if (syncPill) syncPill.addEventListener('click', () => { if (syncButton && !syncButton.disabled) syncButton.click(); });

    const sidebarName = $('user-name'), sidebarRole = $('user-role');
    const menuName = $('tb-user-name'), menuRole = $('tb-user-role');
    const sidebarAvatar = $('sidebar-avatar-img');
    const menuAvatar = $('tb-user-avatar-img'), avatarFallback = $('tb-user-avatar-fallback');
    const syncIdentity = () => {
      if (sidebarName && menuName) menuName.textContent = sidebarName.textContent.trim() || 'Utilizador';
      if (sidebarRole && menuRole) menuRole.textContent = sidebarRole.textContent.trim() || '---';
      if (sidebarAvatar && menuAvatar) {
        const src = sidebarAvatar.getAttribute('src');
        if (src && sidebarAvatar.style.display !== 'none') {
          menuAvatar.src = src; menuAvatar.hidden = false;
          if (avatarFallback) avatarFallback.hidden = true;
        } else {
          menuAvatar.removeAttribute('src'); menuAvatar.hidden = true;
          if (avatarFallback) avatarFallback.hidden = false;
        }
      }
    };
    syncIdentity();
    [sidebarName, sidebarRole, sidebarAvatar].filter(Boolean).forEach((el) => {
      new MutationObserver(syncIdentity).observe(el, { attributes: true, childList: true, characterData: true, subtree: true });
    });

    const userToggle = $('tb-user-menu-toggle'), userMenu = $('tb-user-menu');
    const setUserMenu = (open) => {
      if (!userToggle || !userMenu) return;
      userMenu.hidden = !open;
      userToggle.setAttribute('aria-expanded', String(open));
    };
    if (userToggle && userMenu) userToggle.addEventListener('click', () => setUserMenu(userMenu.hidden));
    const photoButton = $('tb-change-photo');
    if (photoButton) photoButton.addEventListener('click', () => { setUserMenu(false); const input = $('sidebar-foto-input'); if (input) input.click(); });
    const logoutButton = $('tb-user-logout');
    if (logoutButton) logoutButton.addEventListener('click', () => { setUserMenu(false); const original = $('logout-btn'); if (original) original.click(); });
    const backupButton = $('btn-backup');
    if (backupButton) backupButton.addEventListener('click', () => setUserMenu(false));

    document.querySelectorAll('#topbar .theme-dots .tdot[role="button"]').forEach((themeButton) => {
      themeButton.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        themeButton.click();
      });
    });

    const dateTarget = $('tb-date');
    if (dateTarget) {
      const updateDate = () => { dateTarget.textContent = new Date().toLocaleDateString('pt-AO', { day: '2-digit', month: 'short', year: 'numeric' }); };
      updateDate();
      window.setInterval(updateDate, 60000);
    }

    if (backupButton && !backupButton.getAttribute('aria-label')) backupButton.setAttribute('aria-label', 'Criar backup');

    const bell = $('btn-notif-bell'), panel = $('notif-panel');
    const updateBell = () => {
      if (!bell || !panel) return;
      const open = panel.style.display !== 'none';
      bell.setAttribute('aria-expanded', String(open));
      panel.setAttribute('aria-hidden', String(!open));
    };
    if (panel) new MutationObserver(updateBell).observe(panel, { attributes: true, attributeFilter: ['style'] });
    updateBell();

    document.addEventListener('click', (event) => {
      if (userMenu && !userMenu.hidden && !userMenu.contains(event.target) && userToggle && !userToggle.contains(event.target)) setUserMenu(false);
    });
    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      if (userMenu && !userMenu.hidden) { setUserMenu(false); userToggle && userToggle.focus(); }
      if (panel && panel.style.display !== 'none') {
        panel.style.display = 'none';
        updateBell();
        bell && bell.focus();
      }
    });

    const advancedSearch = $('btn-global-search');
    if (advancedSearch) {
      advancedSearch.setAttribute('aria-label', 'Pesquisa avançada');
      advancedSearch.title = 'Pesquisa avançada (Ctrl+K)';
    }
    const right = topbar.querySelector('.tb-right');
    if (right) {
      const observer = new MutationObserver(() => {
        const button = $('btn-global-search');
        if (button) { button.setAttribute('aria-label', 'Pesquisa avançada'); button.title = 'Pesquisa avançada (Ctrl+K)'; }
      });
      observer.observe(right, { childList: true, subtree: true });
    }
    const quickSearch = $('sge-global-search');
    if (quickSearch) quickSearch.setAttribute('aria-label', 'Pesquisa rápida');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();