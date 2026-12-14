import { getCategoryAccent } from "./rebootFx.js";

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

export function clearChildren(parent: HTMLElement): void {
  while (parent.firstChild) parent.removeChild(parent.firstChild);
}

export function setHidden(e: HTMLElement, hidden: boolean): void {
  e.classList.toggle("hidden", hidden);
  e.setAttribute("aria-hidden", hidden ? "true" : "false");
}

/** Truncates at a UTF-8 byte boundary without splitting a Unicode scalar. */
export function truncateUtf8(value: string, maxBytes: number): string {
  if (value.length === 0 || maxBytes <= 0) return "";
  const encoder = new TextEncoder();
  if (encoder.encode(value).length <= maxBytes) return value;

  let bytes = 0;
  let result = "";
  for (const character of value) {
    const characterBytes = encoder.encode(character).length;
    if (bytes + characterBytes > maxBytes) break;
    result += character;
    bytes += characterBytes;
  }
  return result;
}

export interface SnippetRowData {
  id: number;
  title: string;
  description: string;
  category: string;
  protected: boolean;
}

export interface SnippetRowOptions {
  index?: number;
  previewBody?: string | null;
  onPreviewToggle?: (expanded: boolean, drawerTextEl: HTMLElement, cardEl: HTMLElement) => void;
}

export function createSnippetRow(
  data: SnippetRowData,
  onCopy?: (button: HTMLButtonElement) => void,
  options?: SnippetRowOptions,
): HTMLElement {
  const accent = getCategoryAccent(data.category || "General");
  const row = el("article", "row snippet-row prompt-card");
  row.tabIndex = 0;
  row.setAttribute("role", "listitem");
  row.setAttribute("aria-label", data.title);
  row.style.setProperty("--card-accent", accent.color);
  row.style.setProperty("--card-soft", accent.soft);

  const stripe = el("div", "card-stripe");
  stripe.setAttribute("aria-hidden", "true");
  row.appendChild(stripe);

  const ribbon = el("span", "copied-ribbon", "Copied!");
  ribbon.setAttribute("aria-hidden", "true");
  row.appendChild(ribbon);

  const body = el("div", "card-inner");

  const main = el("div", "card-main");
  const metaRow = el("div", "card-meta");

  const catName = data.category || "General";
  const catPill = el("span", "card-category", `${accent.glyph} ${catName}`);
  metaRow.appendChild(catPill);

  if (typeof options?.index === "number") {
    const serial = el("span", "card-serial", `#${String(options.index + 1).padStart(2, "0")}`);
    metaRow.appendChild(serial);
  }

  if (data.protected) {
    const lock = el("span", "badge-protected lock-mark", "Protected");
    lock.setAttribute("aria-label", "Protected prompt");
    metaRow.appendChild(lock);
  }

  main.appendChild(metaRow);

  const title = el("div", "row-title snippet-title", data.title);
  if (data.description) title.dataset.description = data.description;
  main.appendChild(title);

  if (data.description) {
    const desc = el("p", "card-desc", data.description);
    main.appendChild(desc);
  }

  const actions = el("div", "card-actions");

  const hasPreview = Boolean(options?.previewBody || data.description || data.protected);
  let drawer: HTMLElement | null = null;
  let drawerContent: HTMLElement | null = null;

  if (hasPreview) {
    const toggleBtn = el("button", "peek-btn", "▾") as HTMLButtonElement;
    toggleBtn.type = "button";
    toggleBtn.setAttribute("aria-expanded", "false");
    toggleBtn.setAttribute("aria-label", `Preview ${data.title}`);
    toggleBtn.title = "Toggle prompt preview";

    drawer = el("div", "card-drawer hidden");
    drawer.setAttribute("aria-hidden", "true");
    const drawerHeader = el("div", "drawer-label", options?.previewBody ? "Prompt Preview" : "Prompt Notes");
    drawerContent = el(
      "pre",
      "drawer-text",
      options?.previewBody
        ? options.previewBody
        : data.protected
          ? "Protected prompt — unlock the vault and click Copy to reveal in your clipboard."
          : data.description,
    );
    drawer.appendChild(drawerHeader);
    drawer.appendChild(drawerContent);

    const toggleDrawer = () => {
      if (!drawer || !drawerContent) return;
      const expanded = drawer.classList.contains("hidden");
      setHidden(drawer, !expanded);
      row.classList.toggle("is-expanded", expanded);
      toggleBtn.setAttribute("aria-expanded", expanded ? "true" : "false");
      toggleBtn.textContent = expanded ? "▴" : "▾";
      options?.onPreviewToggle?.(expanded, drawerContent, row);
    };

    toggleBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleDrawer();
    });

    main.addEventListener("click", () => {
      toggleDrawer();
    });

    actions.appendChild(toggleBtn);
  }

  const btn = el("button", "copy-btn") as HTMLButtonElement;
  btn.type = "button";
  btn.textContent = "Copy";
  btn.setAttribute("aria-label", `Copy ${data.title}`);
  if (onCopy) {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      onCopy(btn);
    });
  }
  actions.appendChild(btn);

  const top = el("div", "card-top");
  top.appendChild(main);
  top.appendChild(actions);
  body.appendChild(top);

  if (drawer) body.appendChild(drawer);
  row.appendChild(body);

  return row;
}
