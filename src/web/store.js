// Schlüssel-Wert-Speicher auf IndexedDB. Zugangsdaten liegen nie hier, sondern beim Gerät.
const open = new Promise((resolve, reject) => {
  const request = indexedDB.open('iptv', 1);
  request.onupgradeneeded = () => request.result.createObjectStore('kv');
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

async function run(mode, action) {
  const db = await open;
  return new Promise((resolve, reject) => {
    const tx = db.transaction('kv', mode);
    const request = action(tx.objectStore('kv'));
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

export const read = (key) => run('readonly', (kv) => kv.get(key));
export const write = (key, value) => run('readwrite', (kv) => kv.put(value, key));
export const clear = () => run('readwrite', (kv) => kv.clear());
