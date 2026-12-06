import assert from 'node:assert/strict';
import { test } from 'node:test';
import { installMod } from '../src/install.js';

const player = { kind: 'player', id: 'test.player.sample' };
const chip = { kind: 'card', id: 'test.card.sample' };
const augment = { kind: 'augment', id: 'test.augment.sample' };
const bytes = (text) => new TextEncoder().encode(text);
const text = (data) => new TextDecoder().decode(data);

function fakeMods(name = 'mods') {
  const receipts = new Map();
  let failNext = () => false;

  class Folder {
    kind = 'directory';
    children = new Map();

    constructor(name) {
      this.name = name;
    }

    #access(name, kind, create) {
      if (!this.children.has(name)) {
        if (!create) throw new DOMException(name, 'NotFoundError');
        this.children.set(name, kind === 'directory' ? new Folder(name) : new Asset(name));
      }
      const child = this.children.get(name);
      if (child.kind !== kind) throw new DOMException(name, 'TypeMismatchError');
      return child;
    }

    async getDirectoryHandle(name, { create } = {}) {
      return this.#access(name, 'directory', create);
    }

    async getFileHandle(name, { create } = {}) {
      return this.#access(name, 'file', create);
    }

    async isSameEntry(other) {
      return this === other;
    }

    async *entries() {
      yield* this.children;
    }

    async removeEntry(name) {
      const child = this.children.get(name);
      if (!child) throw new DOMException(name, 'NotFoundError');
      if (child.children?.size) throw new DOMException(name, 'InvalidModificationError');
      this.children.delete(name);
    }
  }

  class Asset {
    kind = 'file';
    content = bytes('');

    constructor(name) {
      this.name = name;
    }

    async createWritable() {
      let staged;
      return {
        write: async (data) => {
          if (failNext(this.name)) {
            failNext = () => false;
            throw new Error('Injected file write error');
          }
          staged = data.slice();
        },
        close: async () => { this.content = staged; },
        abort: async () => {},
      };
    }

    async getFile() {
      return new File([this.content], this.name);
    }
  }

  const mods = new Folder(name);
  const options = {
    confirmUpdate: () => true,
    isCurrent: () => true,
    readReceipts: async (destination) => [...receipts.values()].filter((record) => record.destination === destination),
    writeReceipt: async (key, destination, folder, files) => { receipts.set(key, { key, destination, folder, files }); },
  };

  return {
    mods, options,
    failNext: (predicate) => { failNext = predicate; },
    async folder(project) {
      const categories = { player: 'players', card: 'cards', augment: 'augments' };
      return (await mods.getDirectoryHandle(categories[project.kind])).getDirectoryHandle(project.id);
    },
  };
}

async function read(folder, path) {
  const parts = path.split('/');
  const filename = parts.pop();
  for (const part of parts) folder = await folder.getDirectoryHandle(part);
  return text(new Uint8Array(await (await (await folder.getFileHandle(filename)).getFile()).arrayBuffer()));
}

test('installs each package type in a separate folder and updates matching files', async () => {
  const game = fakeMods();
  const initial = {
    'entry.lua': bytes('old script'),
    'package.toml': bytes('initial manifest'),
    'custom/effects/old.png': bytes('old effect'),
  };
  assert.equal(await installMod(game.mods, player, initial, game.options), 'installed');
  assert.equal(await installMod(game.mods, chip, initial, game.options), 'installed');
  assert.equal(await installMod(game.mods, augment, initial, game.options), 'installed');
  assert.equal(await read(await game.folder(augment), 'package.toml'), 'initial manifest');
  assert.equal(await installMod(game.mods, player, initial, game.options), 'current');
  const edited = { 'entry.lua': bytes('new script'), 'package.toml': bytes('edited manifest') };
  const options = { ...game.options, confirmUpdate: () => false };
  assert.equal(await installMod(game.mods, player, edited, options), 'cancelled');
  assert.equal(await read(await game.folder(player), 'entry.lua'), 'old script');
  assert.equal(await installMod(game.mods, player, edited, game.options), 'updated');
  assert.equal(await read(await game.folder(player), 'entry.lua'), 'new script');
  await assert.rejects(game.folder(player).then((folder) => folder.getDirectoryHandle('custom')), { name: 'NotFoundError' });
  assert.equal(await read(await game.folder(chip), 'custom/effects/old.png'), 'old effect');
});

test('rejects the wrong folder, unmanaged mods and files edited outside the Studio', async () => {
  const wrong = fakeMods('other');
  const initial = { 'entry.lua': bytes('original'), 'package.toml': bytes('manifest') };
  assert.throws(() => installMod(wrong.mods, player, initial, wrong.options), /Choose the mods folder/);
  const game = fakeMods();
  const folder = await (await game.mods.getDirectoryHandle('players', { create: true }))
    .getDirectoryHandle(chip.id, { create: true });
  const other = { ...player, id: chip.id };
  await assert.rejects(installMod(game.mods, other, initial, game.options), /already uses this package ID/);
  assert.equal(folder.children.size, 0);
  await installMod(game.mods, player, initial, game.options);
  const installed = await game.folder(player);
  const external = await (await installed.getFileHandle('entry.lua')).createWritable();
  await external.write(bytes('changed!'));
  await external.close();
  await assert.rejects(installMod(game.mods, player, initial, game.options), /changed outside the Studio/);
  assert.equal(await read(installed, 'entry.lua'), 'changed!');
});

test('rolls back a failed update and allows a safe retry', async () => {
  const game = fakeMods();
  const initial = {
    'entry.lua': bytes('old'),
    'package.toml': bytes('original'),
    'custom/old.lua': bytes('old helper'),
  };
  const edited = {
    'entry.lua': bytes('new'),
    'package.toml': bytes('edited manifest'),
    'custom/new.lua': bytes('new helper'),
  };
  await installMod(game.mods, player, initial, game.options);
  game.failNext((name) => name === 'package.toml');
  await assert.rejects(installMod(game.mods, player, edited, game.options), /Injected file write error/);
  const installed = await game.folder(player);
  assert.equal(await read(installed, 'entry.lua'), 'old');
  assert.equal(await read(installed, 'custom/old.lua'), 'old helper');
  await assert.rejects(read(installed, 'custom/new.lua'), { name: 'NotFoundError' });
  assert.equal(await installMod(game.mods, player, edited, game.options), 'updated');
});
