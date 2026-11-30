interface SearchItem {
  s: string;
  t: string;
  c: string;
  p: string;
  sub: string;
}

export interface ProState {
  active: boolean;
  tier: string;
  key: string;
}

export interface EngineBookmark {
  slug: string;
  shortTitle: string;
  policy: string;
  ts?: number;
}

const PRO_STORAGE_KEY = 'proteus_matrix_pro_v1';
const THEME_STORAGE_KEY = 'proteus_matrix_theme';
const RECENT_STORAGE_KEY = 'proteus_matrix_recent_v1';
const PINS_STORAGE_KEY = 'proteus_matrix_pins_v1';

function readBookmarkList(key: string): EngineBookmark[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is EngineBookmark =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as EngineBookmark).slug === 'string' &&
        typeof (item as EngineBookmark).shortTitle === 'string'
    );
  } catch {
    return [];
  }
}

function writeBookmarkList(key: string, items: EngineBookmark[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(items));
  } catch {
    // ignore storage quota errors
  }
}

export function readPinnedEngines(): EngineBookmark[] {
  return readBookmarkList(PINS_STORAGE_KEY);
}

export function isEnginePinned(slug: string): boolean {
  return readPinnedEngines().some((p) => p.slug === slug);
}

export function togglePinnedEngine(item: EngineBookmark): boolean {
  const current = readPinnedEngines();
  const exists = current.some((p) => p.slug === item.slug);
  const next = exists
    ? current.filter((p) => p.slug !== item.slug)
    : [{ slug: item.slug, shortTitle: item.shortTitle, policy: item.policy, ts: Date.now() }, ...current].slice(0, 24);
  writeBookmarkList(PINS_STORAGE_KEY, next);
  document.dispatchEvent(new CustomEvent('proteus:pins-changed', { detail: { pins: next } }));
  return !exists;
}

export function recordRecentEngine(item: EngineBookmark): void {
  const current = readBookmarkList(RECENT_STORAGE_KEY).filter((r) => r.slug !== item.slug);
  const next = [{ slug: item.slug, shortTitle: item.shortTitle, policy: item.policy, ts: Date.now() }, ...current].slice(0, 10);
  writeBookmarkList(RECENT_STORAGE_KEY, next);
  document.dispatchEvent(new CustomEvent('proteus:recent-changed', { detail: { recent: next } }));
}

export function readProState(): ProState {
  try {
    const raw = localStorage.getItem(PRO_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as ProState;
      if (parsed && parsed.active) return parsed;
    }
  } catch {
    // ignore storage failures
  }
  return { active: false, tier: 'free', key: '' };
}

function syncProHud(state: ProState): void {
  const hudText = document.getElementById('hud-compliance-text');
  const hudDot = document.getElementById('hud-compliance-dot');
  const headerProLabel = document.getElementById('header-pro-label');
  const stripBtn = document.getElementById('wb-privacy-toggle');
  const hudWrap = document.getElementById('hud-compliance-indicator');

  if (state.active) {
    if (hudText) hudText.textContent = 'ENGINE: CLIENT WORKER | TIER: PRO AIR-GAPPED';
    if (hudDot) hudDot.style.backgroundColor = 'var(--accent-emerald)';
    if (headerProLabel) headerProLabel.textContent = 'AIR-GAPPED PRO ✓';
    if (stripBtn) stripBtn.textContent = 'PRIVACY MODE: PRO AIR-GAPPED (ZERO EGRESS)';
  } else {
    const defLabel = hudWrap?.getAttribute('data-default-label');
    if (hudText && defLabel) hudText.textContent = defLabel;
    if (headerProLabel) headerProLabel.textContent = 'PRO AIR-GAP';
  }
}

function initShell(): void {
  const themeBtn = document.getElementById('btn-theme-toggle');
  themeBtn?.addEventListener('click', () => {
    const curr = document.documentElement.getAttribute('data-theme') || 'dark';
    const next = curr === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {}
  });

  // Search modal
  const searchModal = document.getElementById('matrix-search-modal');
  const searchInput = document.getElementById('matrix-search-input') as HTMLInputElement | null;
  const searchResults = document.getElementById('matrix-search-results');
  let indexCache: SearchItem[] | null = null;

  const renderResults = (query: string) => {
    if (!searchResults || !indexCache) return;
    const q = query.trim().toLowerCase();
    const matches = q
      ? indexCache.filter(
          (it) =>
            it.s.includes(q) ||
            it.t.toLowerCase().includes(q) ||
            it.sub.toLowerCase().includes(q)
        )
      : indexCache;

    const top = matches.slice(0, 40);
    searchResults.innerHTML = '';
    if (top.length === 0) {
      const li = document.createElement('li');
      li.className = 'px-4 py-3 font-mono text-xs';
      li.style.color = 'var(--ink-muted)';
      li.textContent = `No transmutation engine matched "${query}".`;
      searchResults.appendChild(li);
      return;
    }

    const frag = document.createDocumentFragment();
    for (const item of top) {
      const li = document.createElement('li');
      li.style.borderColor = 'var(--border-grid)';
      const a = document.createElement('a');
      a.href = `/${item.s}`;
      a.className = 'flex items-center justify-between px-4 py-2.5 no-underline hover:bg-[var(--bg-elevated)] font-mono text-xs';
      a.style.color = 'var(--ink-primary)';

      const left = document.createElement('span');
      left.textContent = `${item.t}  `;
      const slugSpan = document.createElement('span');
      slugSpan.style.color = 'var(--ink-muted)';
      slugSpan.textContent = `/${item.s}`;
      left.appendChild(slugSpan);

      const badge = document.createElement('span');
      badge.className = 'px-1.5 py-0.5 text-xs border';
      badge.style.borderColor = 'var(--border-grid)';
      badge.style.color =
        item.p === 'local_quarantine'
          ? 'var(--accent-emerald)'
          : item.p === 'schema_and_scrubbed_only'
            ? 'var(--accent-amber)'
            : 'var(--ink-spec)';
      badge.textContent =
        item.p === 'local_quarantine'
          ? 'QUARANTINE'
          : item.p === 'schema_and_scrubbed_only'
            ? 'SCHEMA-ONLY'
            : 'COMMUNITY';

      a.appendChild(left);
      a.appendChild(badge);
      li.appendChild(a);
      frag.appendChild(li);
    }
    searchResults.appendChild(frag);
  };

  const openSearch = async () => {
    if (!searchModal) return;
    searchModal.hidden = false;
    searchInput?.focus();
    if (!indexCache) {
      try {
        const res = await fetch('/api/search-index.json');
        if (res.ok) {
          indexCache = (await res.json()) as SearchItem[];
        }
      } catch {
        indexCache = [];
      }
    }
    renderResults(searchInput?.value ?? '');
  };

  const closeSearch = () => {
    if (searchModal) searchModal.hidden = true;
  };

  document.getElementById('btn-open-search')?.addEventListener('click', openSearch);
  document.getElementById('btn-close-search')?.addEventListener('click', closeSearch);
  searchModal?.addEventListener('click', (e) => {
    if (e.target === searchModal) closeSearch();
  });
  searchInput?.addEventListener('input', () => renderResults(searchInput.value));

  // Pro License Modal
  const proModal = document.getElementById('pro-license-modal');
  const proForm = document.getElementById('pro-license-form');
  const proInput = document.getElementById('pro-license-input') as HTMLInputElement | null;
  const proFeedback = document.getElementById('pro-license-feedback');

  const openPro = () => {
    if (!proModal) return;
    const st = readProState();
    if (proInput && st.key) proInput.value = st.key;
    proModal.hidden = false;
    proInput?.focus();
  };

  const closePro = () => {
    if (proModal) proModal.hidden = true;
  };

  document.getElementById('btn-open-pro-modal')?.addEventListener('click', openPro);
  document.getElementById('btn-close-pro')?.addEventListener('click', closePro);
  document.addEventListener('proteus:open-pro', openPro);

  proModal?.addEventListener('click', (e) => {
    if (e.target === proModal) closePro();
  });

  proForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const key = proInput?.value.trim() ?? '';
    if (proFeedback) {
      proFeedback.style.color = 'var(--accent-amber)';
      proFeedback.textContent = 'Verifying license signature...';
    }
    try {
      const resp = await fetch('/api/verify-license', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ licenseKey: key }),
      });
      const data = (await resp.json()) as {
        valid: boolean;
        tier?: string;
        reason?: string;
        expiresAt?: string;
      };
      if (resp.ok && data.valid) {
        const nextState: ProState = {
          active: true,
          tier: data.tier ?? 'pro_individual',
          key,
        };
        localStorage.setItem(PRO_STORAGE_KEY, JSON.stringify(nextState));
        syncProHud(nextState);
        document.dispatchEvent(new CustomEvent('proteus:pro-changed', { detail: nextState }));
        if (proFeedback) {
          proFeedback.style.color = 'var(--accent-emerald)';
          proFeedback.textContent = `VERIFIED (${nextState.tier.toUpperCase()}, EXP ${data.expiresAt ?? 'ACTIVE'}). Egress disabled.`;
        }
      } else if (proFeedback) {
        proFeedback.style.color = 'var(--accent-orange)';
        proFeedback.textContent = `INVALID LICENSE: ${data.reason ?? 'UNVERIFIED_SIGNATURE'}`;
      }
    } catch {
      if (proFeedback) {
        proFeedback.style.color = 'var(--accent-orange)';
        proFeedback.textContent = 'NETWORK ERROR VERIFYING LICENSE KEY.';
      }
    }
  });

  document.getElementById('btn-clear-pro')?.addEventListener('click', () => {
    try {
      localStorage.removeItem(PRO_STORAGE_KEY);
    } catch {}
    const cleared: ProState = { active: false, tier: 'free', key: '' };
    syncProHud(cleared);
    document.dispatchEvent(new CustomEvent('proteus:pro-changed', { detail: cleared }));
    if (proFeedback) {
      proFeedback.style.color = 'var(--ink-muted)';
      proFeedback.textContent = 'Reverted to Community Indexed tier.';
    }
  });

  // Navigable Header Click-Menus (ENGINES, RECENT/PINS)
  const headerMenus = [
    { btn: document.getElementById('btn-menu-engines'), panel: document.getElementById('menu-engines') },
    { btn: document.getElementById('btn-menu-recent'), panel: document.getElementById('menu-recent') },
  ];

  const closeAllHeaderMenus = (exceptPanel?: HTMLElement | null) => {
    for (const m of headerMenus) {
      if (!m.panel || !m.btn) continue;
      if (m.panel !== exceptPanel) {
        m.panel.hidden = true;
        m.btn.setAttribute('aria-expanded', 'false');
      }
    }
  };

  // Mega-menu subcategory switching
  const megaButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-mega-sub]'));
  const megaPanels = Array.from(document.querySelectorAll<HTMLElement>('[data-mega-panel]'));
  const activateMegaSub = (key: string) => {
    for (const btn of megaButtons) {
      const active = btn.dataset.megaSub === key;
      btn.setAttribute('aria-pressed', String(active));
      btn.style.borderLeftColor = active ? 'var(--accent-amber)' : 'transparent';
      btn.style.color = active ? 'var(--accent-amber)' : 'var(--ink-primary)';
      btn.style.backgroundColor = active ? 'var(--bg-elevated)' : 'transparent';
    }
    for (const panel of megaPanels) {
      panel.hidden = panel.dataset.megaPanel !== key;
    }
  };
  for (const btn of megaButtons) {
    const key = btn.dataset.megaSub ?? '';
    btn.addEventListener('click', () => activateMegaSub(key));
    btn.addEventListener('mouseenter', () => activateMegaSub(key));
    btn.addEventListener('focus', () => activateMegaSub(key));
  }

  // Recent & Pins menu rendering
  const pinsCountEl = document.getElementById('shell-pins-count');
  const pinsListEl = document.getElementById('shell-pins-list');
  const recentListEl = document.getElementById('shell-recent-list');

  const renderBookmarkSection = (
    listEl: HTMLElement | null,
    items: EngineBookmark[],
    emptyText: string,
    allowUnpin: boolean
  ) => {
    if (!listEl) return;
    listEl.innerHTML = '';
    if (items.length === 0) {
      const li = document.createElement('li');
      li.className = 'px-2.5 py-2 font-mono text-xs border';
      li.style.borderColor = 'var(--border-grid)';
      li.style.color = 'var(--ink-muted)';
      li.textContent = emptyText;
      listEl.appendChild(li);
      return;
    }
    const frag = document.createDocumentFragment();
    for (const item of items) {
      const li = document.createElement('li');
      li.className = 'flex items-center gap-1';

      const a = document.createElement('a');
      a.href = `/${item.slug}`;
      a.className =
        'flex-1 min-w-0 flex items-center justify-between gap-2 px-2.5 py-1.5 border font-mono text-xs no-underline hover:border-[var(--accent-amber)] min-h-[32px]';
      a.style.borderColor = 'var(--border-grid)';
      a.style.backgroundColor = 'var(--bg-well)';
      a.style.color = 'var(--ink-primary)';

      const titleSpan = document.createElement('span');
      titleSpan.className = 'truncate';
      titleSpan.textContent = item.shortTitle;

      const polSpan = document.createElement('span');
      polSpan.className = 'text-xs shrink-0';
      polSpan.style.color =
        item.policy === 'local_quarantine' ? 'var(--accent-emerald)' : 'var(--accent-amber)';
      polSpan.textContent =
        item.policy === 'local_quarantine'
          ? 'QUARANTINE'
          : item.policy === 'schema_and_scrubbed_only'
            ? 'SCHEMA'
            : 'INDEXED';

      a.appendChild(titleSpan);
      a.appendChild(polSpan);
      li.appendChild(a);

      if (allowUnpin) {
        const unpinBtn = document.createElement('button');
        unpinBtn.type = 'button';
        unpinBtn.className = 'btn-instrument px-2 py-1 font-mono text-xs shrink-0';
        unpinBtn.setAttribute('aria-label', `Unpin ${item.shortTitle}`);
        unpinBtn.textContent = '✕';
        unpinBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          togglePinnedEngine(item);
        });
        li.appendChild(unpinBtn);
      }
      frag.appendChild(li);
    }
    listEl.appendChild(frag);
  };

  const syncBookmarksUi = () => {
    const pins = readPinnedEngines();
    const recent = readBookmarkList(RECENT_STORAGE_KEY);
    if (pinsCountEl) pinsCountEl.textContent = `(${pins.length})`;
    renderBookmarkSection(pinsListEl, pins, 'No pinned engines yet. Click [★ PIN] on any workbench.', true);
    renderBookmarkSection(recentListEl, recent, 'No recent engines visited in this browser.', false);
  };

  document.addEventListener('proteus:pins-changed', syncBookmarksUi);
  document.addEventListener('proteus:recent-changed', syncBookmarksUi);
  syncBookmarksUi();

  document.getElementById('btn-clear-recent-pins')?.addEventListener('click', () => {
    try {
      localStorage.removeItem(RECENT_STORAGE_KEY);
      localStorage.removeItem(PINS_STORAGE_KEY);
    } catch {}
    syncBookmarksUi();
    document.dispatchEvent(new CustomEvent('proteus:pins-changed', { detail: { pins: [] } }));
  });

  for (const m of headerMenus) {
    m.btn?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (!m.panel || !m.btn) return;
      const willOpen = m.panel.hidden;
      closeAllHeaderMenus(willOpen ? m.panel : null);
      m.panel.hidden = !willOpen;
      m.btn.setAttribute('aria-expanded', String(willOpen));
      if (willOpen && m.panel.id === 'menu-recent') {
        syncBookmarksUi();
      }
    });
  }

  document.addEventListener('click', (ev) => {
    const target = ev.target;
    if (!(target instanceof Element) || !target.closest('.header-menu-wrap')) {
      closeAllHeaderMenus();
    }
  });

  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      closeAllHeaderMenus();
      if (searchModal?.hidden) openSearch();
      else closeSearch();
    } else if (e.key === 'Escape') {
      closeAllHeaderMenus();
      closeSearch();
      closePro();
    }
  });

  syncProHud(readProState());
}

initShell();
