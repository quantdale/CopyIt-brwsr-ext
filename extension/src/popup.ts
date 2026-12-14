import { NativeClient, UNLOCK_TIMEOUT_MS } from "./native-client.js";
import type { SnippetMeta, CategoryInfo } from "./protocol.js";
import { AppState, initialState } from "./state.js";
import { Tooltip } from "./tooltip.js";
import { writeText } from "./clipboard.js";
import { clearChildren, createSnippetRow, el, setHidden, truncateUtf8 } from "./dom.js";
import { showCopySuccess } from "./copy-feedback.js";
import {
  applyTheme,
  CLIP_QUIPS,
  filterDemoDeck,
  getCategoryAccent,
  getDemoCategories,
  getDemoSnippetBody,
  getSoundEnabled,
  getStoredTheme,
  isThemeId,
  launchSparkBurst,
  playDeckSound,
  setSoundEnabled,
  type ThemeId,
} from "./rebootFx.js";

const PAGE_SIZE = 100;
const SEARCH_DEBOUNCE_MS = 120;

const state: AppState = initialState();
let generation = 0;
let previewMode = false;
let clipQuipIndex = 0;
let mascotBubbleTimer: number | null = null;
const livePreviewCache = new Map<number, string>();

type PendingCopy = {
  id: number;
  button: HTMLButtonElement;
  originalText: string;
};

let pendingCopy: PendingCopy | null = null;
let overlayReturnFocus: HTMLElement | null = null;
let client: NativeClient;
let tooltip: Tooltip;

const els = {
  search: null as unknown as HTMLInputElement,
  searchClear: null as HTMLButtonElement | null,
  category: null as unknown as HTMLSelectElement,
  categoryPills: null as HTMLElement | null,
  list: null as unknown as HTMLElement,
  status: null as unknown as HTMLElement,
  vaultState: null as unknown as HTMLElement,
  lockBtn: null as unknown as HTMLButtonElement,
  overlay: null as unknown as HTMLElement,
  overlayTitle: null as unknown as HTMLElement,
  overlayMessage: null as unknown as HTMLElement,
  vaultPassword: null as unknown as HTMLInputElement,
  vaultError: null as unknown as HTMLElement,
  vaultCancel: null as unknown as HTMLButtonElement,
  vaultUnlock: null as unknown as HTMLButtonElement,
  tooltipEl: null as unknown as HTMLElement,
  modeBadge: null as HTMLElement | null,
  themeSwitcher: null as HTMLElement | null,
  soundToggle: null as HTMLButtonElement | null,
  mascotBtn: null as HTMLButtonElement | null,
  mascotBubble: null as HTMLElement | null,
};

function setStatus(text: string, isError = false): void {
  els.status.textContent = text;
  els.status.classList.toggle("error", isError);
}

function updateModeBadge(): void {
  if (!els.modeBadge) return;
  const label = els.modeBadge.querySelector(".mode-label");
  els.modeBadge.classList.toggle("mode-preview", previewMode);
  els.modeBadge.classList.toggle("mode-live", !previewMode);
  if (label) {
    label.textContent = previewMode ? "Preview Deck" : "Live Vault";
  } else {
    els.modeBadge.textContent = previewMode ? "Preview Deck" : "Live Vault";
  }
  els.modeBadge.title = previewMode
    ? "Native host offline — playing with the interactive Preview Deck"
    : "Connected to your local CopyIt Live Vault";
}

function updateThemeButtons(activeTheme: ThemeId): void {
  if (!els.themeSwitcher) return;
  const buttons = els.themeSwitcher.querySelectorAll<HTMLButtonElement>(".theme-dot");
  buttons.forEach((btn) => {
    const isSelected = btn.dataset.themeId === activeTheme;
    btn.classList.toggle("is-active", isSelected);
    btn.setAttribute("aria-pressed", isSelected ? "true" : "false");
  });
}

function updateSoundButton(enabled: boolean): void {
  if (!els.soundToggle) return;
  els.soundToggle.classList.toggle("is-muted", !enabled);
  els.soundToggle.setAttribute("aria-pressed", enabled ? "true" : "false");
  els.soundToggle.title = enabled ? "Synth sound on" : "Synth sound muted";
  const icon = els.soundToggle.querySelector(".sound-icon");
  if (icon) icon.textContent = enabled ? "♪" : "✕";
}

function triggerMascotBoop(): void {
  if (!els.mascotBtn) return;
  playDeckSound("pop");
  launchSparkBurst(els.mascotBtn, "#FFB703");
  els.mascotBtn.classList.remove("is-bouncing");
  void els.mascotBtn.offsetWidth;
  els.mascotBtn.classList.add("is-bouncing");

  if (els.mascotBubble) {
    const quip = CLIP_QUIPS[clipQuipIndex % CLIP_QUIPS.length];
    clipQuipIndex += 1;
    els.mascotBubble.textContent = quip;
    setHidden(els.mascotBubble, false);
    if (mascotBubbleTimer !== null) clearTimeout(mascotBubbleTimer);
    mascotBubbleTimer = window.setTimeout(() => {
      if (els.mascotBubble) setHidden(els.mascotBubble, true);
      mascotBubbleTimer = null;
    }, 2600);
  }
}

function renderCategoryPills(cats: CategoryInfo[]): void {
  if (!els.categoryPills) return;
  clearChildren(els.categoryPills);

  const allPill = el("button", "cat-pill", "All") as HTMLButtonElement;
  allPill.type = "button";
  const isAll = state.category === "";
  allPill.classList.toggle("is-active", isAll);
  allPill.setAttribute("aria-pressed", isAll ? "true" : "false");
  allPill.addEventListener("click", () => {
    if (state.category === "") return;
    playDeckSound("pop");
    state.category = "";
    els.category.value = "";
    renderCategoryPills(state.categories);
    void loadSnippets(true);
  });
  els.categoryPills.appendChild(allPill);

  for (const c of cats) {
    const accent = getCategoryAccent(c.name);
    const pill = el("button", "cat-pill") as HTMLButtonElement;
    pill.type = "button";
    const active = state.category === c.name;
    pill.classList.toggle("is-active", active);
    pill.setAttribute("aria-pressed", active ? "true" : "false");
    pill.style.setProperty("--pill-accent", accent.color);
    pill.style.setProperty("--pill-soft", accent.soft);

    const glyph = el("span", "cat-pill-glyph", accent.glyph);
    glyph.setAttribute("aria-hidden", "true");
    const name = el("span", "cat-pill-name", c.name);
    const count = el("span", "cat-pill-count", String(c.count));
    pill.appendChild(glyph);
    pill.appendChild(name);
    pill.appendChild(count);

    pill.addEventListener("click", () => {
      playDeckSound("pop");
      state.category = active ? "" : c.name;
      els.category.value = state.category;
      renderCategoryPills(state.categories);
      void loadSnippets(true);
    });
    els.categoryPills.appendChild(pill);
  }
}

function renderCategories(cats: CategoryInfo[]): void {
  const sel = els.category;
  const current = state.category;
  sel.innerHTML = '<option value="">All categories</option>';
  for (const c of cats) {
    const opt = document.createElement("option");
    opt.value = c.name;
    opt.textContent = `${c.name} (${c.count})`;
    sel.appendChild(opt);
  }
  sel.value = current;
  renderCategoryPills(cats);
}

function activatePreviewDeck(): void {
  previewMode = true;
  state.hostUnavailable = true;
  state.error = null;
  state.loading = false;
  state.categories = getDemoCategories();
  if (state.category && !state.categories.some((c) => c.name === state.category)) {
    state.category = "";
    els.category.value = "";
  }
  updateModeBadge();
  updateVaultUI();
  renderCategories(state.categories);
  const filtered = filterDemoDeck(state.query, state.category);
  state.items = filtered.map((it) => ({
    id: it.id,
    title: it.title,
    description: it.description,
    category: it.category,
    protected: it.protected,
  }));
  state.total = filtered.length;
  state.hasMore = false;
  state.offset = filtered.length;
  renderList();
}

function triggerCopiedRibbon(btn: HTMLButtonElement, category: string): void {
  const accent = getCategoryAccent(category || "General");
  playDeckSound("copy");
  launchSparkBurst(btn, accent.color);
  const card = btn.closest(".prompt-card");
  if (card) {
    card.classList.remove("just-copied");
    void (card as HTMLElement).offsetWidth;
    card.classList.add("just-copied");
    window.setTimeout(() => card.classList.remove("just-copied"), 950);
  }
}

function renderList(): void {
  clearChildren(els.list);
  tooltip.hideImmediately();
  if (state.items.length === 0) {
    if (state.loading) setStatus("Tuning deck…");
    else if (state.error) setStatus(state.error, true);
    else if (state.query || state.category) setStatus("No cards match that filter.");
    else if (state.hostUnavailable && !previewMode) setStatus("CopyIt native host is not installed or registered. See docs/installation.md", true);
    else setStatus(state.total === 0 ? "No prompts yet. Add some in the desktop app." : "");
    return;
  }

  const modeHint = previewMode ? " · Interactive Preview" : "";
  setStatus(`${state.total} card${state.total === 1 ? "" : "s"}${state.hasMore ? " — scroll for more" : ""}${modeHint}`);

  state.items.forEach((item, index) => {
    const previewBody = previewMode
      ? getDemoSnippetBody(item.id)
      : (livePreviewCache.get(item.id) ?? null);

    const row = createSnippetRow(
      item,
      (button) => {
        void handleCopy(item.id, button);
      },
      {
        index,
        previewBody,
        onPreviewToggle: (expanded, drawerTextEl) => {
          if (!expanded) return;
          playDeckSound("pop");
          if (previewMode || item.protected || livePreviewCache.has(item.id)) return;
          drawerTextEl.textContent = "Loading prompt preview…";
          void client
            .request("getSnippetBody", { id: item.id })
            .then((res) => {
              const body = String((res as { body?: string }).body ?? "");
              if (body) {
                livePreviewCache.set(item.id, body);
                drawerTextEl.textContent = body;
              } else {
                drawerTextEl.textContent = item.description || "Empty prompt.";
              }
            })
            .catch(() => {
              drawerTextEl.textContent = item.description || "Click Copy to fetch this prompt.";
            });
        },
      },
    );

    const title = row.querySelector(".row-title");
    if (item.description) {
      tooltip.attach(row, item.description);
      if (title instanceof HTMLElement) tooltip.attach(title, item.description);
    }
    els.list.appendChild(row);
  });

  if (state.hasMore) {
    const more = el("button", "btn btn-load-more") as HTMLButtonElement;
    more.textContent = "Load more cards";
    more.addEventListener("click", () => loadMore());
    els.list.appendChild(more);
  }
}

async function refreshCategories(): Promise<void> {
  if (previewMode) {
    state.categories = getDemoCategories();
    renderCategories(state.categories);
    return;
  }
  try {
    const res = (await client.request("listCategories")) as { categories: CategoryInfo[] };
    state.categories = res.categories ?? [];
    renderCategories(state.categories);
  } catch {
    // categories are not critical; keep existing
  }
}

async function loadSnippets(reset = true): Promise<void> {
  if (previewMode) {
    const filtered = filterDemoDeck(state.query, state.category);
    state.items = filtered.map((it) => ({
      id: it.id,
      title: it.title,
      description: it.description,
      category: it.category,
      protected: it.protected,
    }));
    state.total = filtered.length;
    state.hasMore = false;
    state.offset = filtered.length;
    state.loading = false;
    state.error = null;
    renderList();
    return;
  }

  if (reset) {
    state.items = [];
    state.offset = 0;
    state.hasMore = false;
  }
  const gen = ++generation;
  state.loading = true;
  state.error = null;
  renderList();
  const query = state.query.trim() || undefined;
  const category = state.category || undefined;
  try {
    const res = (await client.request("listSnippets", {
      query,
      category,
      offset: state.offset,
      limit: PAGE_SIZE,
    } as unknown as Record<string, unknown>)) as { items: SnippetMeta[]; total: number; offset: number; pageSize: number; hasMore: boolean };
    if (gen !== generation) return;
    const items: SnippetMeta[] = (res.items ?? []).map((it) => ({
      id: it.id,
      title: truncateUtf8(String(it.title ?? ""), 500),
      description: truncateUtf8(String(it.description ?? ""), 2000),
      category: String(it.category ?? ""),
      protected: Boolean(it.protected),
    }));
    if (reset) state.items = items;
    else state.items.push(...items);
    state.total = res.total ?? items.length;
    state.hasMore = Boolean(res.hasMore);
    state.offset = (res.offset ?? state.offset) + items.length;
    state.loading = false;
    state.hostUnavailable = false;
    previewMode = false;
    updateModeBadge();
  } catch (e) {
    if (gen !== generation) return;
    const err = e as Error & { code?: string };
    state.loading = false;
    if (err.message?.includes("not installed") || err.code === "database_unavailable") {
      activatePreviewDeck();
      return;
    } else if (err.code === "unsupported_schema_version") {
      state.error = "Database schema is newer than this extension supports. Update the extension and desktop app.";
    } else if (err.code === "database_busy") {
      state.error = "Database is busy — try again in a moment.";
    } else {
      state.error = err.message || "Failed to load prompts.";
    }
  }
  renderList();
}

function loadMore(): void {
  if (!state.hasMore || state.loading) return;
  void loadSnippets(false);
}

let searchTimer: number | null = null;
function onSearchInput(): void {
  state.query = els.search.value;
  if (els.searchClear) setHidden(els.searchClear, state.query.length === 0);
  if (searchTimer) clearTimeout(searchTimer);
  searchTimer = window.setTimeout(() => void loadSnippets(true), SEARCH_DEBOUNCE_MS);
}

function onCategoryChange(): void {
  state.category = els.category.value;
  renderCategoryPills(state.categories);
  void loadSnippets(true);
}

function showOverlay(title: string, message: string, returnFocus?: HTMLElement): void {
  overlayReturnFocus = returnFocus ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
  els.overlayTitle.textContent = title;
  els.overlayMessage.textContent = message;
  els.vaultError.classList.add("hidden");
  els.vaultError.textContent = "";
  els.vaultPassword.value = "";
  setHidden(els.overlay, false);
  els.vaultPassword.focus();
}

function hideOverlay(): void {
  setHidden(els.overlay, true);
  els.vaultPassword.value = "";
  const returnFocus = overlayReturnFocus;
  overlayReturnFocus = null;
  if (returnFocus?.isConnected && !returnFocus.matches(":disabled")) returnFocus.focus();
}

async function handleCopy(id: number, btn: HTMLButtonElement): Promise<void> {
  if (pendingCopy !== null) return;
  const item = state.items.find((it) => it.id === id);
  const operation: PendingCopy = {
    id,
    button: btn,
    originalText: btn.textContent ?? "Copy",
  };
  pendingCopy = operation;
  btn.disabled = true;
  try {
    let body: string;
    if (previewMode) {
      body = getDemoSnippetBody(id) ?? item?.description ?? "";
    } else {
      try {
        const res = (await client.request("getSnippetBody", { id })) as { body: string };
        body = res.body ?? "";
      } catch (e) {
        const err = e as Error & { code?: string };
        if (err.code === "vault_locked" || err.message?.includes("vault_locked")) {
          showOverlay("Unlock vault", "Enter password to copy this protected prompt.", btn);
          btn.disabled = false;
          return;
        }
        throw e;
      }
    }
    await writeText(body);
    body = "";
    triggerCopiedRibbon(btn, item?.category ?? "General");
    showCopySuccess(btn, operation.originalText, () => {
      if (pendingCopy !== operation) return;
      pendingCopy = null;
    });
  } catch (e) {
    const err = e as Error;
    setStatus(err.message || "Copy failed", true);
    btn.disabled = false;
    if (pendingCopy === operation) pendingCopy = null;
  }
}

async function finishUnlock(): Promise<void> {
  els.vaultPassword.value = "";
  state.vaultState = "unlocked";
  updateVaultUI();
  playDeckSound("unlock");
  const pending = pendingCopy;
  pendingCopy = null;
  hideOverlay();
  if (pending) {
    await handleCopy(pending.id, pending.button);
  }
}

async function reconcileVaultAfterTimeout(): Promise<boolean> {
  try {
    const hello = (await client.request("hello")) as { vaultState?: string };
    if (hello.vaultState !== "unlocked") return false;
    await finishUnlock();
    return true;
  } catch {
    return false;
  }
}

async function handleUnlock(): Promise<void> {
  if (els.vaultUnlock.disabled) return;
  let password = els.vaultPassword.value;
  if (!password) {
    els.vaultError.textContent = "Password required";
    els.vaultError.classList.remove("hidden");
    return;
  }
  els.vaultUnlock.disabled = true;
  try {
    await client.request("unlockVault", { password }, UNLOCK_TIMEOUT_MS);
    await finishUnlock();
  } catch (e) {
    const err = e as Error & { code?: string };
    if (err.code === "native_host_timeout" && await reconcileVaultAfterTimeout()) return;
    const message = err.code === "native_host_timeout"
      ? "Unlock timed out. Check the vault state and try again."
      : err.message || "Unlock failed";
    els.vaultError.textContent = err.code === "invalid_password" ? "Wrong password. Try again." : message;
    els.vaultError.classList.remove("hidden");
    els.vaultPassword.focus();
    els.vaultPassword.select();
  } finally {
    els.vaultUnlock.disabled = false;
    password = "";
  }
}

function updateVaultUI(): void {
  const s = state.vaultState;
  els.vaultState.classList.remove("is-unlocked", "is-locked", "is-preview");
  if (previewMode) {
    els.vaultState.textContent = "Demo deck active";
    els.vaultState.classList.add("is-preview");
    els.lockBtn.classList.add("hidden");
  } else if (s === "unlocked") {
    els.vaultState.textContent = "Vault unlocked";
    els.vaultState.classList.add("is-unlocked");
    els.lockBtn.classList.remove("hidden");
  } else if (s === "locked") {
    els.vaultState.textContent = "Vault locked";
    els.vaultState.classList.add("is-locked");
    els.lockBtn.classList.add("hidden");
  } else {
    els.vaultState.textContent = "Vault ready";
    els.lockBtn.classList.add("hidden");
  }
}

async function handleLock(): Promise<void> {
  if (els.lockBtn.disabled) return;
  els.lockBtn.disabled = true;
  try {
    await client.request("lockVault");
    state.vaultState = "locked";
    playDeckSound("pop");
    updateVaultUI();
  } catch {
    setStatus("Could not lock the vault. Try again.", true);
  } finally {
    els.lockBtn.disabled = false;
  }
}

async function init(): Promise<void> {
  els.search = document.getElementById("search") as HTMLInputElement;
  els.searchClear = document.getElementById("search-clear") as HTMLButtonElement | null;
  els.category = document.getElementById("category-filter") as HTMLSelectElement;
  els.categoryPills = document.getElementById("category-pills");
  els.list = document.getElementById("list") as HTMLElement;
  els.status = document.getElementById("status") as HTMLElement;
  els.vaultState = document.getElementById("vault-state") as HTMLElement;
  els.lockBtn = document.getElementById("lock-vault") as HTMLButtonElement;
  els.overlay = document.getElementById("overlay") as HTMLElement;
  els.overlayTitle = document.getElementById("overlay-title") as HTMLElement;
  els.overlayMessage = document.getElementById("overlay-message") as HTMLElement;
  els.vaultPassword = document.getElementById("vault-password") as HTMLInputElement;
  els.vaultError = document.getElementById("vault-error") as HTMLElement;
  els.vaultCancel = document.getElementById("vault-cancel") as HTMLButtonElement;
  els.vaultUnlock = document.getElementById("vault-unlock") as HTMLButtonElement;
  els.tooltipEl = document.getElementById("tooltip") as HTMLElement;
  els.modeBadge = document.getElementById("deck-mode-badge");
  els.themeSwitcher = document.getElementById("theme-switcher");
  els.soundToggle = document.getElementById("sound-toggle") as HTMLButtonElement | null;
  els.mascotBtn = document.getElementById("mascot-btn") as HTMLButtonElement | null;
  els.mascotBubble = document.getElementById("mascot-bubble");

  const initialTheme = applyTheme(getStoredTheme());
  updateThemeButtons(initialTheme);
  updateSoundButton(getSoundEnabled());

  if (els.themeSwitcher) {
    els.themeSwitcher.addEventListener("click", (e) => {
      const target = (e.target as HTMLElement).closest<HTMLButtonElement>(".theme-dot");
      if (!target) return;
      const nextTheme = target.dataset.themeId ?? null;
      if (!isThemeId(nextTheme)) return;
      applyTheme(nextTheme);
      updateThemeButtons(nextTheme);
      playDeckSound("theme");
      launchSparkBurst(target);
    });
  }

  if (els.soundToggle) {
    els.soundToggle.addEventListener("click", () => {
      const next = setSoundEnabled(!getSoundEnabled());
      updateSoundButton(next);
      if (next) playDeckSound("pop");
    });
  }

  if (els.mascotBtn) {
    els.mascotBtn.addEventListener("click", triggerMascotBoop);
  }

  if (els.searchClear) {
    els.searchClear.addEventListener("click", () => {
      els.search.value = "";
      state.query = "";
      if (els.searchClear) setHidden(els.searchClear, true);
      playDeckSound("pop");
      void loadSnippets(true);
      els.search.focus();
    });
  }

  tooltip = new Tooltip(els.tooltipEl);
  client = new NativeClient();
  client.onDisconnect(() => {
    if (state.vaultState === "unlocked") {
      state.vaultState = "locked";
    }
    activatePreviewDeck();
  });

  window.addEventListener("pagehide", () => {
    if (searchTimer !== null) {
      clearTimeout(searchTimer);
      searchTimer = null;
    }
    if (mascotBubbleTimer !== null) {
      clearTimeout(mascotBubbleTimer);
      mascotBubbleTimer = null;
    }
    livePreviewCache.clear();
    pendingCopy = null;
    els.vaultPassword.value = "";
    tooltip.destroy();
    client.disconnect();
  });

  els.search.addEventListener("input", onSearchInput);
  els.category.addEventListener("change", onCategoryChange);
  els.lockBtn.addEventListener("click", () => void handleLock());
  els.vaultCancel.addEventListener("click", () => {
    hideOverlay();
    pendingCopy = null;
  });
  els.vaultUnlock.addEventListener("click", () => void handleUnlock());
  els.vaultPassword.addEventListener("keydown", (e) => {
    if (e.key === "Enter") void handleUnlock();
  });
  els.overlay.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      hideOverlay();
      pendingCopy = null;
      return;
    }
    if (e.key !== "Tab") return;
    const focusables: Array<HTMLInputElement | HTMLButtonElement> = [els.vaultPassword, els.vaultCancel, els.vaultUnlock]
      .filter((element) => !element.disabled);
    if (focusables.length === 0) return;
    const current = focusables.indexOf(document.activeElement as HTMLInputElement | HTMLButtonElement);
    const next = e.shiftKey
      ? (current <= 0 ? focusables.length - 1 : current - 1)
      : (current === focusables.length - 1 ? 0 : current + 1);
    e.preventDefault();
    focusables[next].focus();
  });
  els.overlay.addEventListener("click", (e) => {
    if (e.target === els.overlay) {
      hideOverlay();
      pendingCopy = null;
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") tooltip.hideImmediately();
  });
  els.list.addEventListener("scroll", () => {
    if (els.list.scrollTop + els.list.clientHeight >= els.list.scrollHeight - 80) loadMore();
  });

  try {
    els.search.focus();
  } catch {
    // Focus is optional in restricted popup contexts.
  }

  // Initial hello + load (gracefully falls back to interactive Preview Deck when native host is absent)
  try {
    const hello = (await client.request("hello")) as { vaultState?: string; hostVersion?: string; dbReady?: boolean };
    previewMode = false;
    state.hostUnavailable = false;
    state.vaultState = (hello.vaultState as typeof state.vaultState) ?? "not_configured";
    state.hostVersion = hello.hostVersion ?? null;
    if (hello.dbReady === false) state.error = "Database not ready — migration required. Restart the desktop app.";
    updateModeBadge();
    updateVaultUI();
  } catch {
    activatePreviewDeck();
    return;
  }
  await refreshCategories();
  await loadSnippets(true);
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => void init());
else void init();

// Export for tests
export { handleCopy, handleLock, handleUnlock, loadSnippets, setStatus };
