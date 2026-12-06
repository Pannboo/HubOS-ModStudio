import { modKinds } from './mod-kinds.js';
import { installReceipts, saveInstallReceipt } from './storage.js';

const hasErrorName = (error, name) => error?.name === name;

async function optionalDirectory(parent, name) {
  try {
    return await parent.getDirectoryHandle(name);
  } catch (error) {
    if (hasErrorName(error, 'NotFoundError')) return undefined;
    if (hasErrorName(error, 'TypeMismatchError')) throw new Error('A file already uses the folder name ' + name + '.');
    throw error;
  }
}

async function signature(bytes) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(hash, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function fileSignatures(files) {
  const entries = await Promise.all(Object.entries(files).map(async ([path, bytes]) =>
    [path, { size: bytes.byteLength, sha256: await signature(bytes) }],
  ));
  return Object.fromEntries(entries);
}

function folderPaths(filePaths) {
  const paths = new Set();
  for (const path of filePaths) {
    const parts = path.split('/');
    parts.pop();
    for (let length = 1; length <= parts.length; length++) paths.add(parts.slice(0, length).join('/'));
  }
  return paths;
}

async function readInstalledFiles(directory, expected) {
  const backup = new Map();
  const folders = folderPaths(Object.keys(expected));
  const changed = () => new Error('This mod folder was changed outside the Studio. Choose a new package ID to install alongside it.');
  async function visit(parent, prefix) {
    for await (const [name, handle] of parent.entries()) {
      const path = prefix + name;
      if (handle.kind === 'directory') {
        if (!folders.has(path)) throw changed();
        await visit(handle, path + '/');
      } else {
        if (!Object.hasOwn(expected, path)) throw changed();
        const file = await handle.getFile();
        if (file.size !== expected[path].size) throw changed();
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (await signature(bytes) !== expected[path].sha256) throw changed();
        backup.set(path, bytes);
      }
    }
  }
  await visit(directory, '');
  if (backup.size !== Object.keys(expected).length) throw changed();
  return backup;
}

async function parentOf(root, path, create) {
  const parts = path.split('/');
  const name = parts.pop();
  let parent = root;
  for (const part of parts) {
    parent = create ? await parent.getDirectoryHandle(part, { create: true }) : await optionalDirectory(parent, part);
    if (!parent) return undefined;
  }
  return { parent, name };
}

async function writeFile(root, path, bytes) {
  const { parent, name } = await parentOf(root, path, true);
  const handle = await parent.getFileHandle(name, { create: true });
  const stream = await handle.createWritable();
  try {
    await stream.write(bytes);
    await stream.close();
  } catch (error) {
    await stream.abort().catch(() => {});
    throw error;
  }
}

async function removeFile(root, path) {
  const location = await parentOf(root, path, false);
  if (!location) return;
  try {
    // Only remove files so an unexpected directory is never removed here.
    await location.parent.getFileHandle(location.name);
    await location.parent.removeEntry(location.name);
  } catch (error) {
    if (!hasErrorName(error, 'NotFoundError')) throw error;
  }
}

async function removeEmptyDirectory(parent, name) {
  try {
    await parent.removeEntry(name);
  } catch (error) {
    // The path was already removed, or still contains files.
    if (!hasErrorName(error, 'NotFoundError') && !hasErrorName(error, 'InvalidModificationError')) throw error;
  }
}

async function prune(root, paths) {
  for (const path of [...folderPaths(paths)].sort((a, b) => b.length - a.length)) {
    const { parent, name } = await parentOf(root, path, false) ?? {};
    if (parent && await optionalDirectory(parent, name)) await removeEmptyDirectory(parent, name);
  }
}

async function findReceipt(folder, records) {
  for (const record of records) {
    if (await record.folder.isSameEntry(folder)) return record;
  }
}

export function installMod(mods, project, files, {
  confirmUpdate, isCurrent, readReceipts = installReceipts, writeReceipt = saveInstallReceipt,
}) {
  if (mods.name.toLowerCase() !== 'mods') {
    throw new Error('Choose the mods folder opened by HubOS, then try again.');
  }
  const category = modKinds[project.kind].folder;
  const destination = category + '/' + project.id;
  return navigator.locks.request('hubos-mod-install:' + destination.toLowerCase(), async () => {
    let categoryFolder = await optionalDirectory(mods, category);
    let folder = categoryFolder && await optionalDirectory(categoryFolder, project.id);
    const receipt = folder && await findReceipt(folder, await readReceipts(destination));
    if (folder && !receipt) {
      throw new Error('A mod already uses this package ID. Choose a different ID to install alongside it.');
    }

    const built = await fileSignatures(files);
    let backup = folder ? await readInstalledFiles(folder, receipt.files) : new Map();
    const obsolete = [...backup.keys()].filter((path) => !Object.hasOwn(files, path));
    const changes = Object.keys(files).filter((path) => built[path].sha256 !== receipt?.files[path]?.sha256);
    if (folder && !obsolete.length && !changes.length) return 'current';
    if (!isCurrent() || (folder && !confirmUpdate(destination))) return 'cancelled';
    if (folder) backup = await readInstalledFiles(folder, receipt.files);
    if (!isCurrent()) return 'cancelled';

    const isNew = !folder;
    const removed = [];
    const written = [];
    try {
      if (!categoryFolder) categoryFolder = await mods.getDirectoryHandle(category, { create: true });
      if (isNew) {
        if (await optionalDirectory(categoryFolder, project.id)) throw new Error('A mod now uses this package ID. Choose a different ID.');
        folder = await categoryFolder.getDirectoryHandle(project.id, { create: true });
        for await (const _entry of folder.entries()) {
          throw new Error('A mod now uses this package ID. Choose a different ID.');
        }
      }
      for (const path of obsolete) {
        removed.push(path);
        await removeFile(folder, path);
      }
      await prune(folder, obsolete);
      // Write the manifest last so a new mod is discoverable after its files exist.
      const sorted = changes.filter((path) => path !== 'package.toml');
      if (changes.includes('package.toml')) sorted.push('package.toml');
      for (const path of sorted) {
        written.push(path);
        await writeFile(folder, path, files[path]);
      }
      await writeReceipt(receipt?.key ?? crypto.randomUUID(), destination, folder, built);
      return isNew ? 'installed' : 'updated';
    } catch (error) {
      if ((removed.length || written.length) && folder) {
        try {
          const added = written.filter((path) => !backup.has(path));
          for (const path of added) await removeFile(folder, path);
          await prune(folder, added);
          for (const path of new Set([...removed, ...written.filter((path) => backup.has(path))])) {
            await writeFile(folder, path, backup.get(path));
          }
          if (isNew) await removeEmptyDirectory(categoryFolder, project.id);
        } catch {
          throw new Error('Installation stopped and the previous files could not be fully restored. Check the folder at mods/' + destination + '.');
        }
      }
      throw error;
    }
  });
}
