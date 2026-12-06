let connection;

function database() {
  connection ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('hubos-mod-studio', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('projects', { keyPath: 'key' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch((error) => {
    connection = undefined;
    throw error;
  });
  return connection;
}

async function access(mode, operation) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('projects', mode);
    const result = operation(tx.objectStore('projects'));
    tx.oncomplete = () => resolve(result.result);
    tx.onabort = () => reject(tx.error ?? new Error('Project storage was interrupted.'));
    tx.onerror = () => reject(tx.error);
  });
}

export function savedProjects() {
  return access('readonly', (store) => store.getAll());
}

export function saveProject(project) {
  return access('readwrite', (store) => store.put({ ...project, savedAt: Date.now() }));
}
