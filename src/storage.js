let connection;

function database() {
  connection ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('hubos-mod-studio', 2);
    let blocked = false;
    request.onblocked = () => {
      blocked = true;
      reject(new Error('Close older Studio tabs so this version can open your local projects.'));
    };
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'key' });
      db.createObjectStore('installs', { keyPath: 'key' }).createIndex('destination', 'destination');
    };
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) {
        db.close();
        return;
      }
      db.onversionchange = () => {
        db.close();
        connection = undefined;
      };
      resolve(db);
    };
    request.onerror = () => reject(request.error);
  }).catch((error) => {
    connection = undefined;
    throw error;
  });
  return connection;
}

async function access(mode, operation, name = 'projects') {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(name, mode);
    const result = operation(tx.objectStore(name));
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

export function installReceipts(destination) {
  return access('readonly', (store) => store.index('destination').getAll(destination), 'installs');
}

export function saveInstallReceipt(key, destination, folder, files) {
  return access('readwrite', (store) => store.put({ key, destination, folder, files }), 'installs');
}
