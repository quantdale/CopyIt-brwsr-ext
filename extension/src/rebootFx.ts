import type { CategoryInfo, SnippetMeta } from "./protocol.js";

export type ThemeId = "cream-pop" | "midnight-arcade" | "citrus-mint";
export type DeckSoundKind = "pop" | "copy" | "unlock" | "theme";

export interface ThemeMeta {
  id: ThemeId;
  label: string;
  swatch: string;
  accent: string;
}

export const THEMES: readonly ThemeMeta[] = [
  { id: "cream-pop", label: "Cream Pop", swatch: "#FF5A5F", accent: "#3B5BFF" },
  { id: "midnight-arcade", label: "Midnight Arcade", swatch: "#FF47A3", accent: "#22D3EE" },
  { id: "citrus-mint", label: "Citrus Mint", swatch: "#FF6B2B", accent: "#0D9488" },
] as const;

const THEME_STORAGE_KEY = "promptdeck_theme";
const SOUND_STORAGE_KEY = "promptdeck_sound";

function safeStorageGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeStorageSet(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota or sandbox restrictions.
  }
}

export function isThemeId(value: string | null): value is ThemeId {
  return value === "cream-pop" || value === "midnight-arcade" || value === "citrus-mint";
}

export function getStoredTheme(): ThemeId {
  const saved = safeStorageGet(THEME_STORAGE_KEY);
  return isThemeId(saved) ? saved : "cream-pop";
}

export function applyTheme(theme: ThemeId, root: HTMLElement = document.documentElement): ThemeId {
  root.setAttribute("data-theme", theme);
  safeStorageSet(THEME_STORAGE_KEY, theme);
  return theme;
}

export function getSoundEnabled(): boolean {
  const saved = safeStorageGet(SOUND_STORAGE_KEY);
  return saved !== "off";
}

export function setSoundEnabled(enabled: boolean): boolean {
  safeStorageSet(SOUND_STORAGE_KEY, enabled ? "on" : "off");
  return enabled;
}

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!audioCtx) {
    try {
      audioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  if (audioCtx.state === "suspended") {
    void audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(
  ctx: AudioContext,
  freqStart: number,
  freqEnd: number,
  startOffsetSec: number,
  durationSec: number,
  type: OscillatorType,
  peakGain: number,
): void {
  const now = ctx.currentTime + startOffsetSec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freqStart, now);
  if (freqEnd !== freqStart) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + durationSec);
  }
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(peakGain, now + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + durationSec + 0.02);
}

/** Plays a lightweight tactile pocket-synthesizer chime or pop. */
export function playDeckSound(kind: DeckSoundKind): void {
  if (!getSoundEnabled()) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    switch (kind) {
      case "pop":
        playTone(ctx, 420, 680, 0, 0.075, "triangle", 0.09);
        playTone(ctx, 840, 960, 0.015, 0.055, "sine", 0.04);
        break;
      case "copy":
        playTone(ctx, 587.33, 587.33, 0, 0.09, "triangle", 0.085);
        playTone(ctx, 880, 880, 0.055, 0.11, "triangle", 0.085);
        playTone(ctx, 1174.66, 1220, 0.11, 0.14, "sine", 0.065);
        break;
      case "unlock":
        playTone(ctx, 523.25, 523.25, 0, 0.12, "triangle", 0.08);
        playTone(ctx, 659.25, 659.25, 0.06, 0.14, "triangle", 0.08);
        playTone(ctx, 783.99, 783.99, 0.12, 0.16, "sine", 0.08);
        playTone(ctx, 1046.5, 1046.5, 0.18, 0.22, "sine", 0.07);
        break;
      case "theme":
        playTone(ctx, 340, 540, 0, 0.08, "sine", 0.08);
        playTone(ctx, 540, 720, 0.055, 0.09, "triangle", 0.065);
        break;
    }
  } catch {
    // Audio playback is best-effort only.
  }
}

const SPARK_PALETTE = ["#FF5A5F", "#FFB703", "#22D3EE", "#10B981", "#A855F7", "#FF6B2B"];

/** Launches a crisp starburst confetti explosion from an element's center. */
export function launchSparkBurst(originEl: HTMLElement, color?: string): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;

  const rect = originEl.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;

  let layer = document.getElementById("spark-layer");
  if (!layer) {
    layer = document.createElement("div");
    layer.id = "spark-layer";
    layer.className = "spark-layer";
    layer.setAttribute("aria-hidden", "true");
    document.body.appendChild(layer);
  }

  const count = 14;
  for (let i = 0; i < count; i += 1) {
    const spark = document.createElement("span");
    const isStar = i % 3 === 0;
    spark.className = isStar ? "spark-particle spark-star" : "spark-particle";
    const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
    const distance = 26 + Math.random() * 34;
    const dx = Math.cos(angle) * distance;
    const dy = Math.sin(angle) * distance - 8;
    const size = isStar ? 8 : 5 + Math.round(Math.random() * 3);
    const fill = i % 2 === 0 && color ? color : SPARK_PALETTE[i % SPARK_PALETTE.length];

    spark.style.left = `${cx}px`;
    spark.style.top = `${cy}px`;
    spark.style.width = `${size}px`;
    spark.style.height = `${size}px`;
    spark.style.background = fill;
    layer.appendChild(spark);

    const duration = 420 + Math.round(Math.random() * 180);
    if (typeof spark.animate === "function") {
      const anim = spark.animate(
        [
          { transform: "translate(-50%, -50%) scale(0.4) rotate(0deg)", opacity: 1 },
          { transform: `translate(calc(-50% + ${dx * 0.72}px), calc(-50% + ${dy * 0.72}px)) scale(1.15) rotate(${120 + i * 24}deg)`, opacity: 0.95, offset: 0.55 },
          { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy + 10}px)) scale(0.15) rotate(${240 + i * 32}deg)`, opacity: 0 },
        ],
        { duration, easing: "cubic-bezier(0.16, 1, 0.3, 1)", fill: "forwards" },
      );
      anim.onfinish = () => spark.remove();
    }
    window.setTimeout(() => spark.remove(), duration + 80);
  }
}

export interface CategoryAccent {
  color: string;
  soft: string;
  glyph: string;
}

const KNOWN_CATEGORY_ACCENTS: Record<string, CategoryAccent> = {
  writing: { color: "#FF5A5F", soft: "rgba(255, 90, 95, 0.14)", glyph: "✦" },
  coding: { color: "#3B5BFF", soft: "rgba(59, 91, 255, 0.14)", glyph: "⚡" },
  design: { color: "#D946EF", soft: "rgba(217, 70, 239, 0.14)", glyph: "◈" },
  strategy: { color: "#F59E0B", soft: "rgba(245, 158, 11, 0.16)", glyph: "▲" },
};

const FALLBACK_ACCENTS: readonly CategoryAccent[] = [
  { color: "#10B981", soft: "rgba(16, 185, 129, 0.15)", glyph: "●" },
  { color: "#0EA5E9", soft: "rgba(14, 165, 233, 0.15)", glyph: "◆" },
  { color: "#F97316", soft: "rgba(249, 115, 22, 0.15)", glyph: "★" },
  { color: "#8B5CF6", soft: "rgba(139, 92, 246, 0.15)", glyph: "❖" },
];

export function getCategoryAccent(category: string): CategoryAccent {
  const key = category.trim().toLowerCase();
  if (key && KNOWN_CATEGORY_ACCENTS[key]) {
    return KNOWN_CATEGORY_ACCENTS[key];
  }
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return FALLBACK_ACCENTS[hash % FALLBACK_ACCENTS.length];
}

export const CLIP_QUIPS: readonly string[] = [
  "Boop! Deck is tuned & ready.",
  "Click any card to peek or copy!",
  "Fresh synth vibes unlocked!",
  "Clip keeps your best prompts warm.",
  "Pro tip: try the 3 studio themes!",
  "1-click copy = instant spark burst!",
];

export interface DemoSnippet extends SnippetMeta {
  body: string;
}

export const DEMO_DECK_ITEMS: readonly DemoSnippet[] = [
  {
    id: 101,
    title: "Executive TL;DR Distiller",
    description: "Turn messy threads into a 3-bullet decision brief with owners & deadlines.",
    category: "Writing",
    protected: false,
    body: "Distill the notes below into an executive brief:\n1. Decision / Core Signal (1 sentence)\n2. Key Trade-offs (max 3 bullets)\n3. Next Action, Owner, and Target Date\nKeep the tone crisp, direct, and free of filler.",
  },
  {
    id: 102,
    title: "Storyteller Hook Forge",
    description: "Generate 5 magnetic opening hooks tuned for launches, newsletters, or talks.",
    category: "Writing",
    protected: false,
    body: "Write 5 distinct opening hooks for the topic below:\n- 1 contrarian insight\n- 1 vivid micro-story\n- 1 surprising metric\n- 1 crisp question\n- 1 bold one-liner\nKeep each hook under 22 words and avoid cliches.",
  },
  {
    id: 103,
    title: "Root-Cause Rubber Duck",
    description: "Rank top bug hypotheses, isolate a minimal repro, and suggest the smallest safe fix.",
    category: "Coding",
    protected: false,
    body: "Act as a staff debugging partner. Given the symptom and stack trace below:\n1. List the 3 most likely root causes ranked by probability.\n2. Propose the fastest falsifiable check for #1.\n3. Recommend the smallest reversible fix plus one regression test.",
  },
  {
    id: 104,
    title: "PR Architecture Reviewer",
    description: "Audit a diff for edge cases, race conditions, naming clarity, and test gaps.",
    category: "Coding",
    protected: false,
    body: "Review this diff like a thoughtful principal engineer:\n- Flag correctness bugs, race conditions, or unhandled error paths.\n- Call out any leaky abstractions or confusing names.\n- Suggest 2 high-leverage tests we should add before merge.",
  },
  {
    id: 105,
    title: "Tactile UI Polish Audit",
    description: "Upgrade flat layouts with clear hierarchy, spacing rhythm, motion, and contrast.",
    category: "Design",
    protected: false,
    body: "Critique the UI described below across 4 lenses:\n1. Visual hierarchy & focal point\n2. Tactile depth, radius, and spacing rhythm\n3. Micro-interaction feedback (hover, active, success)\n4. Accessibility contrast and keyboard focus\nReturn concrete CSS/layout upgrades.",
  },
  {
    id: 106,
    title: "Design System Token Spec",
    description: "Draft semantic color, radius, elevation, and motion tokens from a mood brief.",
    category: "Design",
    protected: false,
    body: "Create a compact CSS custom-property token sheet for the product mood below:\n- Surface, ink, border, and 3 semantic accents\n- 3 elevation levels (flat, raised, modal)\n- 2 motion curves (snappy tactile + gentle reveal)\nInclude light and dark pairings with WCAG AA contrast notes.",
  },
  {
    id: 107,
    title: "Pre-Mortem Risk Radar",
    description: "Imagine a launch failed 90 days out and map the top 5 failure modes + guardrails.",
    category: "Strategy",
    protected: false,
    body: "Run a sharp pre-mortem on the initiative below. Assume it is 90 days post-launch and the project missed its goal:\n1. Identify the top 5 plausible failure modes.\n2. Rate each by likelihood and blast radius.\n3. Give one concrete early-warning signal and mitigation we can ship this week.",
  },
  {
    id: 108,
    title: "First-Principles Pitch",
    description: "Frame problem, wedge, unfair advantage, and 30-day validation loop on one page.",
    category: "Strategy",
    protected: false,
    body: "Structure a 1-page first-principles product pitch for the idea below:\n- Painful status quo (who hurts & how often)\n- Sharpest wedge feature (why now)\n- Compounding advantage\n- 30-day validation experiment with a clear pass/fail metric.",
  },
];

export function getDemoCategories(): CategoryInfo[] {
  const counts = new Map<string, number>();
  for (const item of DEMO_DECK_ITEMS) {
    counts.set(item.category, (counts.get(item.category) ?? 0) + 1);
  }
  return Array.from(counts.entries()).map(([name, count]) => ({ name, count }));
}

export function filterDemoDeck(query: string, category: string): DemoSnippet[] {
  const q = query.trim().toLowerCase();
  const cat = category.trim().toLowerCase();
  return DEMO_DECK_ITEMS.filter((item) => {
    if (cat && item.category.toLowerCase() !== cat) return false;
    if (!q) return true;
    return (
      item.title.toLowerCase().includes(q)
      || item.description.toLowerCase().includes(q)
      || item.category.toLowerCase().includes(q)
      || item.body.toLowerCase().includes(q)
    );
  });
}

export function getDemoSnippetBody(id: number): string | null {
  const found = DEMO_DECK_ITEMS.find((item) => item.id === id);
  return found ? found.body : null;
}
