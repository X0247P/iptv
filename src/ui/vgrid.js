import { h } from './ui.js';

/**
 * Liste oder Raster, das nur sichtbare Einträge im Dokument hält. Anbieterlisten haben
 * gern 50.000 Einträge. Bedienbar mit Maus und Pfeiltasten.
 */
export class VGrid {
  constructor({ label, minColumn = 0, gap = 0, padding = 0, compact = null, rowHeight, render, onOpen, empty, skips = () => false }) {
    // compact: abweichende Maße für schmale Bildschirme, skips: Einträge, die nicht auswählbar sind
    Object.assign(this, { minColumn, gap, padding, compact, roomy: { minColumn, gap, padding }, rowHeight, render, onOpen, empty, skips });
    this.items = [];
    this.cells = new Map();
    this.cursor = -1;
    this.space = h('div', { class: 'space' });
    this.el = h('div', { class: 'vgrid', tabIndex: 0, role: 'listbox', 'aria-label': label, onscroll: () => this.#paint(), onkeydown: (e) => this.#key(e) }, this.space);
    new ResizeObserver(() => this.#measure()).observe(this.el);
    // Mit der Fernbedienung ist sofort ein Eintrag markiert, sonst hätte OK kein Ziel.
    if (window.tv.device === 'tv') this.el.addEventListener('focus', () => this.#start());
  }

  setItems(items, { cursor = -1 } = {}) {
    this.items = items;
    this.cursor = cursor;
    this.el.scrollTop = 0;
    this.#clear();
    this.space.replaceChildren(...(items.length ? [] : [h('p', { class: 'none' }, this.empty())]));
    this.#measure();
    if (cursor >= 0) this.reveal(cursor, 'center');
    else if (window.tv.device === 'tv' && document.activeElement === this.el) this.#start();
  }

  #start() {
    if (this.cursor < 0) this.setCursor(this.#next(0, 1));
  }

  /** Der erste auswählbare Eintrag ab `index` in Richtung `step`, sonst -1. */
  #next(index, step) {
    let i = Math.max(0, Math.min(this.items.length - 1, index));
    while (this.items[i] && this.skips(this.items[i])) i += step;
    return this.items[i] ? i : -1;
  }

  /** Zeichnet sichtbare Einträge neu, etwa wenn sich ein Favorit geändert hat. */
  refresh() {
    this.#clear();
    this.#paint();
  }

  setCursor(index) {
    if (index < 0 || index >= this.items.length) return;
    this.cursor = index;
    this.reveal(index);
    for (const [i, cell] of this.cells) cell.firstElementChild.classList.toggle('cursor', i === index);
  }

  reveal(index, where = 'near') {
    const top = Math.floor(index / this.columns) * this.step + this.padding;
    const height = this.el.clientHeight;
    if (where === 'center') this.el.scrollTop = top - height / 2 + this.step / 2;
    else if (top < this.el.scrollTop) this.el.scrollTop = top - this.padding;
    else if (top + this.step > this.el.scrollTop + height) this.el.scrollTop = top + this.step - height;
    this.#paint();
  }

  #clear() {
    for (const cell of this.cells.values()) cell.remove();
    this.cells.clear();
  }

  #measure() {
    const total = this.el.clientWidth;
    if (total <= 0) return;
    if (this.compact) Object.assign(this, total < 600 ? this.compact : this.roomy);
    const width = total - this.padding * 2;
    const columns = this.minColumn ? Math.max(1, Math.floor((width + this.gap) / (this.minColumn + this.gap))) : 1;
    const column = (width - this.gap * (columns - 1)) / columns;
    if (columns !== this.columns || column !== this.column) this.#clear();
    this.columns = columns;
    this.column = column;
    this.step = this.rowHeight(column) + this.gap;
    this.space.style.height = `${Math.ceil(this.items.length / columns) * this.step + this.padding * 2}px`;
    this.#paint();
  }

  #paint() {
    if (!this.columns || !this.items.length) return;
    const firstRow = Math.max(0, Math.floor((this.el.scrollTop - this.padding) / this.step) - 2);
    const lastRow = Math.ceil((this.el.scrollTop + this.el.clientHeight) / this.step) + 2;
    const from = firstRow * this.columns;
    const to = Math.min(this.items.length, lastRow * this.columns);
    for (const [i, cell] of this.cells) {
      if (i < from || i >= to) {
        cell.remove();
        this.cells.delete(i);
      }
    }
    for (let i = from; i < to; i++) {
      if (this.cells.has(i)) continue;
      const content = this.render(this.items[i], i);
      content.classList.toggle('cursor', i === this.cursor);
      const x = this.padding + (i % this.columns) * (this.column + this.gap);
      const y = this.padding + Math.floor(i / this.columns) * this.step;
      const cell = h('div', { class: 'cell', role: 'option', style: { width: `${this.column}px`, transform: `translate(${x}px, ${y}px)` }, onclick: () => { this.setCursor(i); this.onOpen(this.items[i], i); } }, content);
      this.cells.set(i, cell);
      this.space.append(cell);
    }
  }

  #key(e) {
    if (e.target !== this.el || e.ctrlKey || e.altKey || e.metaKey) return;
    const page = Math.max(1, Math.floor(this.el.clientHeight / this.step)) * this.columns;
    const move = { ArrowDown: this.columns, ArrowUp: -this.columns, ArrowRight: this.minColumn ? 1 : 0, ArrowLeft: this.minColumn ? -1 : 0, PageDown: page, PageUp: -page }[e.key];
    if (move) {
      // Am Rand geht es nicht weiter: Taste durchlassen, damit die Fernbedienung hinausfindet.
      const target = this.cursor < 0 ? this.#next(0, 1) : this.#next(this.cursor + move, Math.sign(move));
      if (target < 0 && move < 0) this.el.scrollTop = 0; // Überschrift am Anfang wieder zeigen
      if (target < 0 || target === this.cursor || (e.key === 'ArrowLeft' && this.cursor % this.columns === 0)) return;
      e.preventDefault();
      this.setCursor(target);
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      this.setCursor(e.key === 'Home' ? this.#next(0, 1) : this.#next(this.items.length - 1, -1));
    } else if (e.key === 'Enter' && this.cursor >= 0) {
      e.preventDefault();
      this.onOpen(this.items[this.cursor], this.cursor);
    }
  }
}
