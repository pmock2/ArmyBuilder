/**
 * "It's Dark in Here" Easter Egg trigger & non-destructive DOM corruption manager.
 *
 * Replaces all visible unit names, rules, abilities, weapons, detachments, and labels
 * across the entire app with "It's Dark in Here" without modifying saved localStorage rosters.
 * Originals are stored in a WeakMap so turning the lights back on restores everything cleanly.
 */

export const BACKROOMS_PHRASE = "It's Dark in Here";
const SESSION_KEY = 'wh40k_11e_its_dark_in_here_active';

export function isBackroomsTriggerName(name: string | null | undefined): boolean {
  if (!name) return false;
  const normalized = name
    .replace(/[\u2018\u2019\u02BC`]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  return normalized === "it's dark in here" || normalized === 'its dark in here';
}

export function loadBackroomsCorruptedState(): boolean {
  try {
    return sessionStorage.getItem(SESSION_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveBackroomsCorruptedState(active: boolean): void {
  try {
    if (active) sessionStorage.setItem(SESSION_KEY, '1');
    else sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // ignore storage errors
  }
}

const STAT_OR_NUMERIC_ONLY = /^[\s\d.,:/+\-–—×x*"'°%()[\]•·|?!]+$/i;
const SHORT_STAT_LABEL = /^(M|T|Sv|InSv|W|Ld|OC|A|BS|WS|S|AP|D|CP|DP|VP|pts|pt|N\/A|D3|D6|2D6|D6\+\d+|D3\+\d+|2D3|\d+["+]|\+\d+|\-\d+|\d+\s*pts|\d+\s*CP|\d+\s*DP|\d+\s*VP|R\d+|T\d+)$/i;

function buildCorruptedText(original: string): string {
  const trimmed = original.trim();
  if (!trimmed) return original;
  // Preserve numeric stats, points, dice expressions, and single-letter stat column headers
  // so datasheets still look unmistakably like haunted 40k sheets.
  if (STAT_OR_NUMERIC_ONLY.test(trimmed) || SHORT_STAT_LABEL.test(trimmed)) {
    return original;
  }
  if (trimmed.toLowerCase().includes("it's dark in here")) {
    return original;
  }

  const leading = original.match(/^\s*/)?.[0] || '';
  const trailing = original.match(/\s*$/)?.[0] || '';

  // For long rule paragraphs / descriptions, echo the phrase hauntingly to match visual rhythm
  if (trimmed.length >= 120) {
    return `${leading}It's Dark in Here. It's dark in here. It's dark in here... It's Dark in Here.${trailing}`;
  }
  if (trimmed.length >= 55) {
    return `${leading}It's Dark in Here. It's dark in here.${trailing}`;
  }
  return `${leading}${BACKROOMS_PHRASE}${trailing}`;
}

function isExemptNode(node: Node): boolean {
  let el: HTMLElement | null = node.nodeType === Node.ELEMENT_NODE
    ? (node as HTMLElement)
    : node.parentElement;

  while (el) {
    const tag = el.tagName;
    if (
      tag === 'SCRIPT' ||
      tag === 'STYLE' ||
      tag === 'NOSCRIPT' ||
      tag === 'SVG' ||
      tag === 'INPUT' ||
      tag === 'TEXTAREA' ||
      tag === 'OPTION' ||
      tag === 'CODE'
    ) {
      return true;
    }
    if (el.getAttribute('data-backrooms-exempt') === 'true') {
      return true;
    }
    el = el.parentElement;
  }
  return false;
}

/**
 * Attaches a non-destructive DOM corruptor to the app root.
 * Returns a cleanup function that disconnects the observer and restores every original Text node.
 */
export function activateDarknessCorruption(rootEl: HTMLElement): () => void {
  const originals = new WeakMap<Text, string>();
  const touched = new Set<Text>();
  let isMutating = false;

  const corruptTextNode = (textNode: Text) => {
    if (isExemptNode(textNode)) return;
    const current = textNode.nodeValue ?? '';
    if (!current.trim()) return;

    const corrupted = buildCorruptedText(current);
    if (corrupted === current) return;

    if (!originals.has(textNode)) {
      originals.set(textNode, current);
      touched.add(textNode);
    }
    isMutating = true;
    textNode.nodeValue = corrupted;
    isMutating = false;
  };

  const walkAndCorrupt = (target: Node) => {
    if (target.nodeType === Node.TEXT_NODE) {
      corruptTextNode(target as Text);
      return;
    }
    if (isExemptNode(target)) return;
    const walker = document.createTreeWalker(target, NodeFilter.SHOW_TEXT);
    let current = walker.nextNode();
    while (current) {
      corruptTextNode(current as Text);
      current = walker.nextNode();
    }
  };

  // Initial pass
  walkAndCorrupt(rootEl);

  const observer = new MutationObserver((mutations) => {
    if (isMutating) return;
    for (const m of mutations) {
      if (m.type === 'characterData' && m.target.nodeType === Node.TEXT_NODE) {
        const tn = m.target as Text;
        const val = tn.nodeValue ?? '';
        // If React updated this text node to fresh uncorrupted content, record new original and re-corrupt
        if (!val.toLowerCase().includes("it's dark in here")) {
          originals.set(tn, val);
          touched.add(tn);
          corruptTextNode(tn);
        }
      } else if (m.type === 'childList') {
        m.addedNodes.forEach((n) => walkAndCorrupt(n));
      }
    }
  });

  observer.observe(rootEl, {
    childList: true,
    subtree: true,
    characterData: true
  });

  return () => {
    observer.disconnect();
    isMutating = true;
    touched.forEach((tn) => {
      const orig = originals.get(tn);
      if (orig !== undefined && tn.isConnected) {
        tn.nodeValue = orig;
      }
    });
    touched.clear();
    isMutating = false;
  };
}
