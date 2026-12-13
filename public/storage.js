// Keep large game histories off the synchronous move path.
let db;
function database() {
  return (db ??= new Promise((resolve, reject) => {
    const open = indexedDB.open('ChessCoach', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('profiles');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  }));
}
async function run(mode, action) {
  const conn = await database();
  return new Promise((resolve, reject) => {
    const tx = conn.transaction('profiles', mode);
    const req = action(tx.objectStore('profiles'));
    tx.oncomplete = () => resolve(req.result);
    tx.onabort = () => reject(tx.error);
  });
}
export async function loadCache(key) {
  const local = JSON.parse(localStorage.getItem(key) || 'null');
  const data = await run('readonly', (store) => store.get(key)).catch(() => null);
  return (data?.savedAt || 0) > (local?.savedAt || 0) ? data : local;
}
export function writeCache(key, state) {
  if (state.games.length < 12) {
    try {
      localStorage.setItem(key, JSON.stringify(state));
      return Promise.resolve();
    } catch {}
  }
  return run('readwrite', (store) => store.put(state, key));
}
export async function forgetCache(key) {
  localStorage.removeItem(key);
  await run('readwrite', (store) => store.delete(key)).catch(() => {});
}
