// Rüstet nach, was älteren Webansichten auf TV-Sticks fehlt. Muss vor allem anderen laden.
Array.prototype.findLastIndex ??= function findLastIndex(test) {
  for (let i = this.length - 1; i >= 0; i--) if (test(this[i], i, this)) return i;
  return -1;
};
globalThis.structuredClone ??= (value) => JSON.parse(JSON.stringify(value));
AbortSignal.timeout ??= (ms) => {
  const controller = new AbortController();
  setTimeout(() => controller.abort(new DOMException('timeout', 'TimeoutError')), ms);
  return controller.signal;
};
