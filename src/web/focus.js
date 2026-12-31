// Steuerkreuz der Fernbedienung: springt zum nächstgelegenen Element in Pfeilrichtung.

const TARGETS = 'button:not([disabled]):not([tabindex="-1"]), input:not([tabindex="-1"]), select, .vgrid';
const TEXT = 'input[type="text"], input[type="password"]';
const DIRECTIONS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

const visible = (el) => {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && el.checkVisibility?.({ visibilityProperty: true }) !== false;
};

export function moveFocus(doc, key, scope = doc) {
  const [dx, dy] = DIRECTIONS[key];
  const all = [...scope.querySelectorAll(TARGETS)].filter(visible);
  const from = doc.activeElement;
  if (!from || from === doc.body || !all.includes(from)) {
    all[0]?.focus();
    return Boolean(all[0]);
  }
  const a = from.getBoundingClientRect();
  let best = null;
  let bestScore = Infinity;
  let bestAligned = false;
  for (const el of all) {
    if (el === from || (dx && el.closest('#bar') && !from.closest('#bar'))) continue;
    const b = el.getBoundingClientRect();
    // Abstand in Pfeilrichtung und seitlicher Versatz, jeweils von Kante zu Kante
    const ahead = dx ? (dx > 0 ? b.left - a.right : a.left - b.right) : (dy > 0 ? b.top - a.bottom : a.top - b.bottom);
    if (ahead < -4) continue;
    const aside = dx ? Math.max(0, b.top - a.bottom, a.top - b.bottom) : Math.max(0, b.left - a.right, a.left - b.right);
    const center = dx ? Math.abs(b.top + b.height / 2 - a.top - a.height / 2) : Math.abs(b.left + b.width / 2 - a.left - a.width / 2);
    // Was in derselben Zeile oder Spalte liegt, geht vor, auch wenn etwas schräg daneben näher ist.
    const overlap = dx ? Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) : Math.min(a.right, b.right) - Math.max(a.left, b.left);
    const aligned = overlap > 2;
    const score = Math.max(0, ahead) + aside * 4 + center * 0.25;
    if (aligned === bestAligned ? score < bestScore : aligned) {
      bestScore = score;
      bestAligned = aligned;
      best = el;
    }
  }
  // Von unten in die Leiste: auf den Bereich, in dem man gerade ist oder den die Kachel zeigt.
  const bar = dy < 0 && !from.closest('#bar') && best?.closest('#bar');
  if (bar) best = bar.querySelector('[aria-current="page"]') ?? bar.querySelector(`[data-area="${from.dataset.area}"]`) ?? best;
  best?.focus();
  best?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  return Boolean(best);
}

/** Hängt die Navigation an eine Seite. Wer eine Pfeiltaste selbst verarbeitet, ruft preventDefault. */
export function enableRemote(doc) {
  doc.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || !DIRECTIONS[e.key]) return;
    const typing = e.target.matches?.(TEXT) && !e.target.readOnly;
    if (typing && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && e.target.value) return;
    if (moveFocus(doc, e.key)) e.preventDefault();
  });
}

/**
 * Am Fernseher öffnet erst OK die Bildschirmtastatur. Sonst springt sie auf, sobald man über ein
 * Textfeld wandert, und fängt die Pfeiltasten ab.
 */
export function typeOnDemand(doc, showKeyboard) {
  let editing = false;
  doc.addEventListener('keydown', (e) => {
    if (DIRECTIONS[e.key]) {
      if (!e.target.value || e.key === 'ArrowUp' || e.key === 'ArrowDown') editing = false;
    } else if (e.key === 'Enter' && e.target.matches?.(TEXT) && e.target.readOnly) {
      e.preventDefault();
      e.stopPropagation();
      editing = true;
      e.target.readOnly = false;
      e.target.blur();
      e.target.focus();
      showKeyboard();
    } else if (e.key === 'Enter' && e.target.matches?.(TEXT) && !e.target.form) {
      editing = false; // fertig getippt, etwa in der Suche: Tastatur schließen
      e.target.blur();
      e.target.focus();
    }
  }, true);
  doc.addEventListener('focusin', ({ target }) => {
    if (!target.matches(TEXT)) editing = false;
    else target.readOnly = !editing; // „Weiter“ auf der Tastatur führt schreibbereit ins nächste Feld
  });
}

/**
 * Am Fernseher muss immer etwas ausgewählt sein, sonst reagiert OK nicht. Baut sich eine Ansicht
 * neu auf, geht der Fokus zurück an dieselbe Stelle, in einer neuen Ansicht an die Hauptaktion.
 */
export function holdFocus(stage) {
  const doc = stage.ownerDocument;
  const view = () => stage.firstElementChild;
  const targets = () => [...stage.querySelectorAll(TARGETS)].filter(visible);
  let last = null;
  let guessed = false; // Fokus stammt von hier und nicht von der Fernbedienung

  stage.addEventListener('focusin', ({ target }) => {
    const alike = targets().filter((el) => el.className === target.className);
    last = { view: view(), type: target.className, text: target.textContent, index: alike.indexOf(target) };
    guessed = false;
  });

  function restore() {
    const free = !doc.activeElement || doc.activeElement === doc.body;
    const waiting = guessed && doc.activeElement?.matches('.back');
    if (!free && !waiting) return;
    const all = targets();
    const main = all.find((el) => el.matches('.button.primary'));
    let next = null;
    if (free && !guessed && last?.view === view()) {
      const alike = all.filter((el) => el.className === last.type);
      next = alike.find((el) => el.textContent === last.text) ?? alike[last.index];
    }
    next ??= main ?? (waiting ? null : all[0]);
    if (!next) return;
    const own = !last || last.view !== view() || guessed;
    next.focus();
    guessed = own;
  }

  new MutationObserver(restore).observe(stage, { childList: true, subtree: true });
  return restore;
}
