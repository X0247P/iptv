'use strict';
const path = require('node:path');
const { fileURLToPath, pathToFileURL } = require('node:url');

const UI = path.join(__dirname, '..', 'ui');

/** Adresse einer eigenen Seite. Nicht loadFile: das maskiert ein % im Ordnernamen nicht. */
const pageUrl = (name) => pathToFileURL(path.join(UI, name)).href;

/** Nur die eigenen Seiten dürfen Funktionen des Hauptprozesses aufrufen. */
function isOwnPage(url) {
  try {
    return path.dirname(fileURLToPath(url)) === UI;
  } catch {
    return false;
  }
}

module.exports = { pageUrl, isOwnPage };
