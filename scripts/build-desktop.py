"""Assemble an offline Electron distribution from an official release archive."""
import hashlib
import json
import shutil
import sys
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

VERSION = '45.8.2'
CHECKSUMS = {
    'win32': '995589212d0daceb6e37e828dcc565765c343aba9bf2b7acbc4f912c8b1be3b3',
    'linux': 'fac4e412c83c71d4fe78c098aba46486db84e76e7511bce28dfe914ee2c737a3',
}
if len(sys.argv) != 3 or sys.argv[1] not in CHECKSUMS:
    sys.exit('Usage: python scripts/build-desktop.py win32|linux PATH_TO_ELECTRON_ZIP')
platform, archive = sys.argv[1], Path(sys.argv[2])
if hashlib.sha256(archive.read_bytes()).hexdigest() != CHECKSUMS[platform]:
    sys.exit(f'Expected official electron-v{VERSION}-{platform}-x64.zip')
windows = platform == 'win32'
name = 'HubOS Mod Studio'
suffix = '.exe' if windows else ''
dest = Path('dist') / ('Windows' if windows else 'Linux')
dest.mkdir(parents=True, exist_ok=True)
source = Path('dist/HubOS-Mod-Studio-Portable.zip')
with ZipFile(archive) as runtime:
    for member in runtime.infolist():
        if member.is_dir() or member.filename == 'resources/default_app.asar':
            continue
        entry = member.filename
        if entry == 'electron' + suffix:
            entry = name + suffix
        target = dest / entry
        target.parent.mkdir(parents=True, exist_ok=True)
        with runtime.open(member) as inp, target.open('wb') as out:
            shutil.copyfileobj(inp, out)
        if not windows:
            target.chmod(0o755 if member.external_attr >> 16 & 0o111 else 0o644)

app = dest / 'resources/app'
app.mkdir(exist_ok=True, parents=True)
metadata = json.loads(Path('package.json').read_text())
(app / 'package.json').write_text(json.dumps(dict(name=metadata['name'], productName=name,
    version=metadata['version'], main='main.cjs', license='GPL-3.0')), encoding='utf8')
for script in ('main.cjs', 'session.cjs', 'preload.cjs', 'practice.ini'):
    shutil.copyfile(Path('desktop') / script, app / script)
with ZipFile(source) as bundle:
    (app / 'index.html').write_bytes(bundle.read(name + '.html'))
shutil.copyfile(source, dest / 'Source and browser version.zip')
game = 'hub_os' + suffix
(dest / 'Start Here.txt').write_text(f"""HubOS Mod Studio for {dest.name} x64

1. Extract the entire ZIP. Open {name}{suffix} in the extracted folder.
   Keep the other files alongside it. No Node.js or developer tools are needed.
2. Click Animate a drawing. Choose a full-body image or the built-in character.
   Line up the guides, try equipment, and choose powers and forms. Click
   Create animated Navi and follow the tips. Practice battle works offline.
   Import mod ZIP can open Kestrel, Ruby Pixel and Nova. Keep editable
   project backups for layers. To try walking, open Artwork and look for
   Overworld sprite sheet. Use Walking test map to move with WASD or the pad.
   Use Overworld wizard to make eight views from a drawing or a battle pose.
   Have a sprite sheet? Open Artwork and choose Smart Sprite Sheet Importer.
   Check the suggested moves and click Import into Workshop, then Apply artwork.
3. To test, get HubOS from https://github.com/Hub-OS/Hub-OS/releases/latest
   and extract the game separately. Click Choose game in the Studio and select
   {game} in that folder. Leave its resources folder next to it.
4. Click Test in HubOS. A game window opens with a temporary save and sound muted.
   Open Sim and choose Prism Drill or your own encounter. Press Enter and Space
   to start. Move with arrows, shoot with Shift and use Special with F.
   For chips and effects, press F to try them using a practice Navi.
5. Click Stop test or close the game. Edit artwork or moves and test again.
   Choose Apply artwork and Save project to keep your edits.
6. Review & export lets you download an editable backup or a playable mod ZIP.
   The backup keeps layers. Extract the mod ZIP using the folder shown in the app.

This is a local preview tested against HubOS 0.114.4. HubOS is a separate download.
Only test mods and game executables you trust. Tests load linked saved projects.
Source, licences and the browser edition are in Source and browser version.zip.
""", encoding='utf8')
# Only package runtime files and the explicit app files, never other local data.
with ZipFile(archive) as runtime, ZipFile('dist/HubOS-Mod-Studio-' + dest.name + '-x64.zip', 'w',
                                        compression=ZIP_DEFLATED, compresslevel=3) as out:
    include = [m.filename for m in runtime.infolist()
               if not m.is_dir() and m.filename not in ('resources/default_app.asar', 'electron' + suffix)]
    include += [name + suffix, 'Start Here.txt', 'Source and browser version.zip']
    include += ['resources/app/' + f for f in ('index.html', 'main.cjs', 'session.cjs', 'preload.cjs', 'practice.ini', 'package.json')]
    for item in include:
        out.write(dest / item, name + '/' + item)
print('Built', dest / (name + suffix))
