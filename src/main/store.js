'use strict';
const fs = require('node:fs');
const path = require('node:path');

/** Kleine JSON-Datei mit atomarem Schreiben. */
class JsonFile {
  constructor(file, fallback) {
    this.file = file;
    this.fallback = fallback;
    this.data = this.read();
    this.timer = null;
  }

  read() {
    try {
      return { ...structuredClone(this.fallback), ...JSON.parse(fs.readFileSync(this.file, 'utf8')) };
    } catch {
      return structuredClone(this.fallback);
    }
  }

  save() {
    clearTimeout(this.timer);
    this.timer = null;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data));
    fs.renameSync(tmp, this.file);
  }

  saveSoon() {
    this.timer ??= setTimeout(() => this.save(), 1500);
  }

  flush() {
    if (this.timer) this.save();
  }

  reset() {
    clearTimeout(this.timer);
    this.timer = null;
    this.data = structuredClone(this.fallback);
    fs.rmSync(this.file, { force: true });
  }
}

/** Zugangsdaten liegen nur verschlüsselt auf der Platte (Windows-DPAPI über safeStorage). */
class CredentialStore {
  constructor(file, safeStorage) {
    this.file = file;
    this.safeStorage = safeStorage;
  }

  async load() {
    try {
      const { result } = await this.safeStorage.decryptStringAsync(fs.readFileSync(this.file));
      return JSON.parse(result);
    } catch {
      return null;
    }
  }

  async save(credentials) {
    if (!(await this.safeStorage.isAsyncEncryptionAvailable())) {
      throw new Error('Windows stellt gerade keine Verschlüsselung bereit, der Zugang wird nicht gespeichert.');
    }
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, await this.safeStorage.encryptStringAsync(JSON.stringify(credentials)));
  }

  clear() {
    fs.rmSync(this.file, { force: true });
  }
}

module.exports = { JsonFile, CredentialStore };
