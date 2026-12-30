# HubOS Mod Studio

Make a playable Navi, battle chip, augment, encounter, status, battle panel, menu background, shared library or mod pack. Use the desktop app to run practice battles, or use the standalone browser edition for editing and exports. Both keep your work on your device.

## Animate one drawing

1. Choose **Animate a drawing**. Give your Navi a name. Use the built-in character or a PNG, JPEG or WebP up to 2048 × 2048 pixels and 4 MiB. A full body with separate arms, visible feet and a transparent or plain background works best.
2. Pick one pose if the image is a sheet. Use **Mirror drawing** to face right. Try **48 px** and **Pixel art** first. Use **Edit drawing with pixel tools** to clean up edges or draw over the built-in character. Keep a separate copy of your original drawing.
3. Move the teal guides to the neck and hips. Put the yellow guides between the legs and just inside each arm. Watch the three pose samples change. If the torso breaks apart, narrow the arm width. If an arm barely moves, increase it.
4. Mix helmets, hair, armour and weapons. Use **Preview motion** to inspect each animation and click a thumbnail to pause. Reduce movement strength for a narrower stance. Choose an element, a charged attack and up to eight forms, then click **Try practice battle**.
5. **Create animated Navi** saves a new project. Follow **Next tip** to edit its artwork, moves, forms and export. Use **Guided tutorial** to return to the tips later.

The builder moves cutout parts around estimated joints. It creates idle, movement, shooting, swing, throwing and hit poses with attachment points, a selection picture, idle and talking portraits, and all 24 overworld states. New Navis get a small walking character with eight views, separate strides for walking and running, and a breathing idle. Hidden angles, crossed arms, capes and faces can need manual edits. In **Artwork → Draw battle sprite sheet**, edit the Body, Equipment and Effects layers. **Trace pose template** shows a reference over the canvas that stays out of exports. The generated frames are editable. Changing the original joint layout requires a new build from your drawing.

### Make an overworld character

Open a Navi and choose **Artwork → Overworld sprite sheet → Overworld wizard**. No Lua or extra downloads are required.

1. Choose **Battle idle**, the current down-facing pose, a practice character or **Upload a drawing**. Use one full-body PNG, JPEG or WebP with a transparent or plain background. Uncheck **Remove plain background** if it removes an intentional colour.
2. **Preserve original** moves parts of your drawing. Set **Drawing faces** to match the picture. Small sprites keep their pixel grid. The Studio fits large drawings within 76 × 56 pixels, enlarges drawings under eight pixels tall and shows the working size. The first standing frame in the chosen direction keeps that cleaned pose.
3. Choose **Check joints**. Drag dots onto the head, neck, chest, hips, shoulders, elbows, hands, knees and feet. Left and right mean the sides of the picture. Select a joint and use the arrow keys on the drawing for fine adjustments. **Show separate parts** colours the areas that move together. **Reset joints** resets the selected view.
4. Optionally choose another angle under **View to edit** and **Add drawing**. Use a full-body pose on a transparent background. The Studio fits it to the main drawing’s height. **Generate angles** labels views as Drawn, Mirrored or Estimated. Compare Stand, Walk and Run and adjust **Stride**. A single drawing cannot show hidden details. Add a front or rear view if the estimated face, hair or clothing looks wrong.
5. Choose **Try walking**. Move with WASD, arrow keys or the on-screen pad. Hold Shift or toggle **Run**. The centre button resets your position. This simulates movement in the Studio. Check the exported mod in a Hub too.
6. Choose **Apply overworld** and **Save project**. **Draw overworld sprite sheet** lets you refine individual frames across 11 layers. Download an editable project to keep the original cutout, angle drawings and joints. The game ZIP only contains the finished sheet and animation for this artwork. Reopening the wizard with **Saved original and joints** regenerates from the cutouts. Applying again replaces any manual frame edits, layers and timing. Keep a backup first. Cancel leaves your project unchanged.

For a different look, **Classic Navi** fits the head to a new animated suit and **Chibi** starts with a larger head. Position the mint chin guide before generating angles. Adjust the face direction, head size, suit colours and height. These styles use two layers, **Head** and **Suit and boots**.

For a finished multi-pose sheet, use **Sprite Mixer** or import its PNG and matching animation directly. Opening an older project keeps the original overworld until you choose to replace it.

### Repair an existing overworld sprite in v0.5.1

If your Navi slides without turning, open its editable project or choose **Import mod ZIP**. When all 24 states point to a single pose, choose **Repair overworld**. The wizard starts with the existing overworld drawing. It can ignore a few distant stray pixels in the preview. Uncheck that option if it hides an intentional detail.

Choose **Preserve original** and match the direction to the picture, even if the original mod uses that same drawing for every direction. Check the joints and angles, try the map and confirm replacement. Save an editable project and export a new mod ZIP. Keep the original as a backup. Repair changes only the overworld artwork and its animation.

For a complete sheet with many poses in one image, import its matching animation under **Artwork → Overworld sprite sheet animation** instead of treating the entire sheet as a drawing. If a still figure is intentional, you can confirm and export it unchanged.

### Design and test moves

In **Moves & forms**, choose a target diagram. An explosive shot hits the first target and splashes onto the four neighbouring panels. Adjust the pose, effect frame, damage, element, flinch and bonus HP. Bonus HP applies on use even if the attack misses. Choose a one-panel slide after the action. HubOS must allow the destination. For example, try an explosive charged shot with 40 damage, 5 bonus HP and a slide back.

Open a form and choose **Design transformation** to compare a tinted copy against the base. Select a crest, aura or no detail. Applying replaces this form’s pose selections with styled copies. Back up hand-edited variants before regenerating. Set the form's attack overrides and choose its menu or battle activation in **Moves & forms**.

**Practice battle** works offline in the browser and desktop app. Click a red panel to position the Navi and blue to position the target. Test the attack buttons, lower HP or advance the timer. The practice field simulates guided damage against one target. Use desktop **Test in HubOS** to check actual collisions, custom Lua, timing and elemental interactions.

### Open a mod ZIP

**Import mod ZIP** opens a separate copy retaining the package ID. Change the ID before installing alongside the original. ZIP exports from v0.4.0 onwards carry a small `studio-settings.json` file to recover guided settings. The ZIP includes flattened art. Use **Download editable project** for layers. The published v0.3.0 Kestrel and Ruby Pixel ZIPs also open with guided attacks.

Standard older Navi and chip layouts may open with their original script under **Advanced Lua**. The importer does not execute scripts. Only install or test mods you trust. Custom file layouts, edited settings, extra unsupported files and some older packages cannot be reconstructed. Import one package at a time, with at most 128 entries, 4 MiB per file and 48 MiB total.

## Mix and recolour game sprite sheets

**Sprite Mixer** builds a character from several game sheets in a few clicks. Find it in **Artwork** for the battle and overworld sheets, or in the Sprite Workshop. Drop in one or more sheets, then work through the five pages in any order. You never have to draw anything. The preview plays your sprite after every change, and **Undo** takes back any step.

- **Character.** Pick who to start from. Every animation is set up for you. You can also start from artwork you already have.
- **Head and cape.** Click a head to use it in every animation. The Studio follows the old head from pose to pose and puts the new one in its place. A raised hand stays in front where it can be told apart. Borrow a cape from another character, or take one off. Drag on the preview or press the arrow keys to adjust the position. **Neck line** sets how much of the old head is removed.
- **Poses.** Choose an animation and tap one of its poses to change it.
  - **Move or lean.** Drag the sprite to move it. Sliders make it lean, stretch or crouch. The shadow stays on the ground. Change one pose or every pose.
  - **Move a part.** Tap a glove, boot or other part, or draw a circle around an arm. Drag it to move it and drag the round handle to turn it. You can also flip, resize or hide it, or put it behind the body. The Studio fills the gap with nearby colours. **Do this in every pose** finds the same part in the rest of the animation.
  - **Swap the pose.** Click any picture from the character's sheet to use it here. Your head, cape and colours are put on for you.
  - **Ready-made moves.** Add Breathe, Bounce, Float, Sway, Shake, Jump, Dash or Recoil in one click.
  - Copy, remove and reorder poses, or hold one for longer. Animations keep the fewest poses the game needs.
- **Colours.** Click any colour on the sprite, then choose a new one. Its shading follows. Themes such as Fire and Shadow change everything at once, and printed palettes from open sheets are listed below them. Limit a change to the body, head or cape, or use the sliders to shift, brighten or mute every colour. Skin tones stay as they are unless you untick the option.
- **Effects.** Add an outline or a glow, and play the animations slower or faster.

**Surprise me** picks a head, a cape and a set of colours at random. Choose **Use this sprite** when you are happy. The body, head, cape and outline arrive in the Sprite Workshop on layers of their own. Open the mixer again before you apply the artwork and your choices are still there.

One-click setup knows the Battle Network 5 Navi and caped Navi, the Battle Network 6 MegaMan chip sheet and the Battle Network walking Navi. Heads can be swapped between characters of the same kind, so a battle sheet cannot lend a head to an overworld sheet. When a pose hides or turns its head, such as some hit reactions, the standing pose is used instead. The streaks of a warp keep their original shape.

Sheets can be up to 8192 pixels on a side, 32 megapixels and 24 MiB. Artwork keeps its original pixel size.

Moving a part works best in small steps, because nothing is drawn behind it on the sheet. For a big change, start from the closest picture under **Swap the pose**.

### Mix by hand

For any other sheet, or to cut out a part yourself, choose **Mix by hand**.

1. Outlined boxes, where each box is a pose, keep the spacing between frames. Loose poses on one flat colour are found by their shape. If the Studio missed something, choose **Whole sheet, drag to select** under **Show**.
2. Pick an animation and choose **Use row**, or click poses in playing order. Under **Put it on**, choose a new layer in front or behind, or replace a layer you already have. **The whole animation** replaces every layer.
3. Under **Cut**, drag a box or draw a freehand outline around the part. The first outline applies to every chosen pose. Click another pose to give it its own. **Remove the outlined part** keeps the rest instead.
4. Under **Place**, drag the part or press the arrow keys. **Move only this frame** corrects a single frame. Choose **Add to sprite**, then repeat for other animations. The position is kept while you use the same part set.

For an overworld sheet that shows one direction, tick **Use for every direction and speed**. Left-facing directions are mirrored.

**Recolour and themes** in the Sprite Workshop works on artwork of any kind. It can also change a single shade, one layer, one animation or one form.

Source sheets stay in memory until you close the Studio. The project stores only the parts you add. Check that you have permission to share artwork taken from other sheets, and credit the people who ripped it where they ask for it.

## Your first mod

On Windows x64, extract the whole **HubOS-Mod-Studio-Windows-x64.zip** and open **HubOS Mod Studio.exe** inside. Keep the other files in place. The Linux x64 desktop build uses **HubOS Mod Studio**. For editing in a browser, extract **HubOS-Mod-Studio-Portable.zip** and open **HubOS Mod Studio.html** in Chrome or Chromium.

No server or coding experience is needed. If a saved project opens, select **Starter projects**.

1. Choose **Make my first mod → Playable Navi**. Enter a name and click **Next**. The Studio gives your mod its own ID.
2. Pick an element, armour colour and charged attack. Try **5 in the menu + 3 in battle** to get eight editable transformations. Choose **Base form only** to start simpler.
3. Click **Next → Create my mod**. This saves a project with original sprites and opens **Review & export**. On desktop, choose **Test in HubOS**. For permanent use choose **Install into HubOS** or **Download mod ZIP** and restart the game.
4. To change the look, open **Artwork → Draw battle sprite sheet**. Click **+ Layer**, pick a colour and draw a badge. Duplicate the frame, move that layer up a pixel and play the animation. **Apply artwork** returns it to the project. **Save project** keeps it in this app or browser profile.
5. In **Moves & forms**, change the charged attack or give one transformation an element of its own. Stop the previous test and click **Test in HubOS** again to try a change. The Studio builds the game scripts for you. You can leave **Advanced Lua** alone.

**Keep an editable backup.** In **Review & export**, choose **Download editable project**. Open the resulting `.hubos.json` with **Open project file** to continue on another computer. The game ZIP contains flattened PNGs and scripts. It cannot restore the editable layers.

This local build was checked against [HubOS 0.114.4](https://github.com/Hub-OS/Hub-OS/releases/tag/0.114.4). The [published Studio release](https://github.com/Pannboo/HubOS-ModStudio/releases/latest) may have fewer features.

## Test in the desktop app

1. Download [HubOS for Windows and Linux](https://github.com/Hub-OS/Hub-OS/releases/latest) and extract it separately. The game is not included in the Studio ZIP. Choose **Choose game** and point to **hub_os.exe** on Windows or **hub_os** on Linux, beside the game's `resources` folder. The Studio remembers this location.
2. Open a project and click **Test in HubOS**. This tests the current draft including applied artwork. It uses the same package checks as export. The Studio starts the game in a separate window with muted audio, a temporary save and a fresh mods folder. Only test projects and game executables you trust.
3. Press Space, open **Sim** and select **Prism Drill** or the encounter you made. Press Enter then Space at Card Select. Use the arrows to move, Shift to shoot and F for Special. On an eight-form starter, F triggers the last transformation on its first press.
4. For chip, panel and status tests, the practice Navi uses F to try the effect. For augments, equip your boost under Navi first. Resource packs appear in the menu at the chosen time of day. Libraries and packs only supply data to other mods.
5. Choose **Stop test** or close the game. Temporary data is discarded. Save your project to keep your edits.

Linked packages need to be saved in this Studio profile. Each referenced ID should match one saved project. For external dependencies you cannot import, use ZIP export and install alongside those mods in your usual game instead. The practice opponent, temporary Navi and F shortcut stay out of the exported mod.

### Run from source

Install Node.js 22.12 or later, then run these commands in the repository folder.

```sh
npm ci
npm run dev
```

Open the local address printed in the terminal. Use the same browser profile and address to access previously saved projects. The development server binds to localhost. To test the production build, run `npm run build` followed by `npm run preview`. Run `npm run portable` to create a standalone HTML file and a ZIP with source, licences and instructions in `dist/`. Run it after the regular build, which clears that folder.

For desktop builds, first run `npm run portable`. Download the corresponding unmodified runtime from [Electron v45.8.2](https://github.com/electron/electron/releases/tag/v45.8.2). With Python 3, run one of these commands. The packager verifies the archive against its release checksum.

```sh
python3 scripts/build-desktop.py win32 electron-v45.8.2-win32-x64.zip
python3 scripts/build-desktop.py linux electron-v45.8.2-linux-x64.zip
```

The executable folder and distribution ZIP are written to `dist/`. These development packages are unsigned.

## Start from a template or blank project

1. Choose **Try a Navi starter** or **Try a Chip starter** to open an example with original pixel art. Use **New Navi** or **New chip** for a blank project. Give your mod a unique package ID such as `yourname.player.circuit` or `yourname.card.pulse`.
2. Set the stats in **Details**. Navis have starting HP, battle height and buster multipliers. Chips have codes, class, elements, folder limits and a behaviour preset. Choose straight shot, wide strike, recovery or change panel.
3. In **Artwork**, replace the PNGs and check the preview. A chip icon must be 14 × 14 pixels. For a Navi, each animation slot has a single-pose template and can use an imported HubOS `.animation` file. Pick a state in the preview to see its frames. A single-pose template repeats the image across the states so you can test before drawing a full sprite sheet.
4. Optional. Open **Advanced Lua** and turn on **Use a custom entry.lua**. The studio starts it from the generated script. Keep a global `player_init(player)` or `card_init(user, props)` and declare any HubOS library dependencies you use. Export compiles the Lua to check syntax. HubOS runs the script and resolves its libraries.
5. Click **Save project** to return to your draft later. In **Review & export**, use **Download editable project** to back it up as an asset-inclusive `.hubos.json` file. Use **Open project file** to edit it again.

Image imports support up to 2048 × 2048 pixels and 4 MiB per file. The Sprite Mixer accepts larger sheets because it only keeps the parts you use. The studio works with its own editable project files and imports individual PNG and animation files from other projects.

## Learn from Lumen Kestrel

Choose **Starter projects → Open Kestrel example**. This opens an editable copy with original battle, overworld and mugshot sprites. You can also open [the example project file](examples/lumen-kestrel.hubos.json) using **Open project file**.

1. In **Artwork → Draw battle sprite sheet**, play **Idle** and **Shoot**. Then find **SOLAR IDLE** and **SOLAR LANCE** in the state list to see the transformed art. Notice how the anchor stays at the feet and the attachment follows the weapon.
2. In **Moves & forms**, look at the normal shot. The projectile starts on frame 2, when the muzzle flashes. The charged sweep hits three panels on frame 3. Field Repair restores 25 HP on frame 3 of its sparkle animation. Try changing a single value, then export and test it.
3. Expand **Solar Mantle**. Its pose replacements use the red and gold frames. The form inherits the normal shot, changes the charged sweep to a 55-damage close strike, and increases Field Repair to 40 HP.
4. Export the package, install it in HubOS and select **Kestrel**. In battle, use Shoot, hold and release Shoot, or press Special to try the three moves. From the top row of Card Select, press up to open Form Select. Select Solar Mantle and confirm the turn to try its attacks.
5. Make a copy with your own display name and package ID before installing both the example and your version side by side.

## Draw a custom Navi

The easiest starting point is **Try a Navi starter → Artwork → Draw battle sprite sheet**.

1. Choose a drawing color, select **Swap color**, then click part of the armor. Choose whether to change the current animation, the current form when available, or the whole sheet. Form-specific changes affect its assigned poses. Shared poses still appear everywhere they are used. Hidden and locked layers stay unchanged. Use **Undo** to compare a few palettes. Battle, overworld, and mugshot artwork have separate sheets.
2. Change the silhouette in **Idle** with Pencil, Eraser and Fill. Use **Load tracing image** to put your own sketch behind the grid, or **Import image into frame** to bring in a pose you have already drawn. The tracing reference stays in the editor.
3. **Copy pose** and **Paste pose** between states, then change a small detail. For example, extend a hand in Shoot or tilt the head in Hit reaction. Use **Show previous pose**, **Duplicate frame**, and **Play animation** to check the movement. The pixel canvas also supports arrow keys and Space.
4. Use **Place anchor** to keep the feet in the same spot between frames. Set the attachment point on Shoot, Throw and weapon poses so HubOS knows where to put the buster or other effects. Core attack and movement states have game-controlled timing.
5. Click **Apply artwork**, then **Save project**. The workshop assembles the PNG and HubOS animation file. When starting blank, draw Idle first. The workshop can use it to fill undrawn poses and make missing overworld, mugshot and selection artwork. Replace the placeholders as you go.

### Work in layers and animate

- Use up to 16 layers per sheet. Each frame has its own drawing on each layer. Try separate layers for armour, hair and effects. Name, lock, hide, reorder or change opacity from the layer panel. Deleting a layer removes it across the sheet. Use **Undo** if you make a mistake.
- Use **Sample pose** to pick up a palette from the current picture. Change the brush size, enable mirror drawing or use the line, rectangle and ellipse tools. **Select** lets you outline a region, then move or copy it using the arrow buttons.
- Use **Grid and onion skin** to see faint copies of nearby frames. The timeline shows thumbnails and duration. Sixty game frames make a second. Preview speed and ping-pong affect playback in the editor only. To keep a reversed sequence in game, duplicate and reorder the frames.
- Use **Add a custom state → Copy whole animation** to make an independent version of a pose sequence. Give it a new name such as `FLAME_IDLE`, swap colours, apply the artwork and assign it in **Moves & forms**.
- Keyboard shortcuts include B for pencil, E for eraser, G for fill, I for colour picker, L for line, M for selection, and [ or ] for adjacent frames. Ctrl/Cmd+Z undoes an edit. Add Shift to redo it.

### Import a whole Navi battle sheet

1. Choose **New Navi**, give it a display name and open **Artwork → Smart Sprite Sheet Importer**. You can also open the importer from the battle Sprite Workshop.
2. Drop a PNG, JPEG or WebP into the dialog, or click **Choose sprite sheet**. Ripped game sheets open in the Sprite Mixer instead. Use one animation per row with a little space between sprites. A transparent or plain backdrop works best. The Studio samples the outer edges and outlines the detected poses.
3. Check the count and preview. If the background remains, turn on **Remove background**, pick its colour and adjust **Colour tolerance**. Lower the tolerance if details disappear. For touching sprites, try **Use a fixed grid** and set the rows and columns. For uneven margins or gaps, use **Import grid sprite sheet** in the workshop instead.
4. Check each suggested move. The default order is Idle, Move, Shoot, Swing weapon, Hit reaction and Throw. These guesses use row order. Change the dropdown if your sheet is arranged differently. Choose **Skip row** to leave a move alone. Select existing transformation poses to edit a form. Short animations repeat the last pose to meet the game's minimum.
5. Click a thumbnail to pause and inspect it. Use **Show attachment points** to check the yellow ground anchor and teal weapon markers. Poses share one scale, based on a typical height of 40 pixels. This keeps crouches short and leaves room for sword trails.
   - Open **Compare resizing** to check any pose enlarged and at actual pixel size. Try 48 px if 40 px loses facial details. A larger height also makes your character bigger in battle.
   - **Smooth** keeps soft edges. **Nearest pixel** samples the original colours directly. When shrinking, **Pixel art** sharpens outlines, makes edges fully opaque or transparent and limits the sheet to 32 shared colours. Check thin lines and translucent effects before choosing.
   - Choose a style to preview it across all rows, or **Cancel** to keep your settings. Keep your original image for future resizes. Enlarging a previously imported frame cannot restore lost details.
6. Choose **Import into Workshop**. This replaces the selected animations across layers and leaves other animations intact. Use **Undo** to reverse the import in one step. Refine the estimates with **Place anchor** or **Place attachment**, especially for airborne poses or weapons facing left.
7. Click **Apply artwork** to generate the sheet and HubOS animation file. For a new Navi the workshop can reuse Idle for missing portraits and walking art. **Save project**, then choose **Moves & forms** to link attacks. For example, select a wide strike for Special, choose Swing weapon, and set the effect frame to the frame where the sword reaches forward. Try **Test in HubOS** in the desktop app.

### Start from your own image or sprite sheet

- In **Artwork**, import a PNG, JPEG or WebP as the image for a Navi asset. From the workshop you can also import into a single frame or trace a sketch. Exports convert artwork to PNG. PNG is best when you want a transparent background.
- If your sheet already has a HubOS `.animation` file, import the sheet and its matching animation file in **Artwork**.
- For a grid without an animation file, open the Sprite Workshop and choose the state to fill, or use **Add a custom state**. Click **Import grid sprite sheet** and choose the image. Enter the frame size, any margins or gaps, the first cell and the number of frames. The preview highlights the selected cells in reading order. Click **Use selected frames**, then **Apply artwork**. Repeat for other states as needed.

### Create attacks and transformations

1. In **Moves & forms**, choose a behaviour for the Normal shot, Charged shot or Special button. Pick a projectile, close strike, wide strike or self recovery. Choose one of your animation states, the frame when the effect happens, and the damage or HP restored.
2. Draw or import an alternate idle state in the battle Sprite Workshop and apply it. Choose **Add menu form** or **Add battle-triggered form**, name the form, and pick the alternate idle state. Each form can swap other poses and override any of the Navi’s attacks. Unassigned poses and attacks use the base Navi settings.
3. Use up to **five menu forms** alongside **three battle-triggered forms**. Menu forms use HubOS’s built-in Form Select and transition. The Studio fits each portrait to the 72 × 16 menu row and can make one from the transformed idle pose and form name.
4. For each battle-triggered form, choose **HP at or below**, **After time in battle**, or **Press the Special button**. Try one of each. The timer pauses during Card Select and time freezes. A Special press used to transform takes the place of the Special attack on that press.
5. Each battle-triggered form can activate once per battle. When several are ready, they take effect in list order while the Navi is free to act, with at least one second of active battle time between switches. A newly activated form replaces the current one.
6. Use **Review & export** to check and export the Navi. In HubOS, open Form Select during Card Select to try a menu form, then meet each battle condition to try the others.

### Customize the projectile

In **Artwork → Draw projectile sprite**, start from the default pulse and recolour or redraw it. You can also import a transparent image up to 128 × 128 pixels. This sprite is shared by the Navi's straight-projectile moves or the chip's straight-shot preset. The default art is available again through **Use default pulse**.

### Include files for advanced Lua

Open **Advanced Lua → Additional package files** to add Lua helpers, animation files, PNGs, or Ogg audio alongside the generated files. The path you enter is relative to `custom/`. For example, add `moves/restore.lua` and use `require("custom/moves/restore")` in `entry.lua`. A helper's own relative paths start from its own folder.

You can edit Lua helpers and animation text in the Studio. Export syntax-checks `entry.lua` and every added Lua helper. You can add up to 32 files, each up to 4 MiB, for a total of 12 MiB.

Generated Lua uses the guided settings by default. If custom Lua is active, switch back to generated Lua or use **Replace with generated Lua** after changing guided settings.

## Make an augment

1. Choose **Try an Augment starter** to open Boost Patch, which adds 40 HP and one buster attack level. Use **New augment** for a blank project.
2. Enter the stat changes. Choose whether it can be equipped as a customizer block, a Switch Drive, or both. For a Drive, pick the body slot. For a block, draw its shape, choose its colours, and set its copy limit. Use **Add shape** to give it a second layout.
3. Under **Compatibility and interactions**, you can restrict an augment to Navis with specific tags or assign byproduct augments. Set a Navi’s tags in its **Details** tab.
4. Save and install from **Review & export**. In HubOS, open **Navi → Blocks** or **Navi → Drives** when that equipment system is enabled. Selecting both equipment types lets you equip a block and a Drive at the same time, so their boosts stack.

HubOS applies these stat changes from the package settings. For custom battle effects, the optional Lua editor starts with `augment_init(augment)`.

## Make a practice battle or linked mods

Choose **Starter projects** for these tools. Each starter can be edited and saved independently.

| Project | How to try it |
| --- | --- |
| Encounter | Place enemies on the right half of the grid, set HP, damage and time between shots, then draw their idle animation. Zero damage makes a practice dummy. Install and choose the encounter in Sim. Each encounter includes one enemy design that can appear several times. |
| Status | Set a duration and choose whether to stop movement or attacks. Save, open a straight-shot or wide-strike chip and select the status under **Linked effects**. |
| Battle panel | Set HP gained or lost on entry, lifetime and cleansing element. Save, then choose **Change panel** on a chip and select the panel. |
| Resource pack | Draw the menu sky or import a 240 × 160 background. Choose a time of day. Enable the resource pack in Config and restart HubOS. Extra replacement files need the corresponding game paths relative to `resources/`. |
| Library | Export artwork, an element and a power value. A custom script can read them via the library ID. |
| Mod pack | Select saved dependencies or list their IDs. This creates a dependency list. Distribute the other packages alongside it. |

For a chip that uses a status or panel, **install both mods**. If you change the linked mod’s ID or key, select it again on the chip before exporting. All 11 element settings are available, including None. The Studio covers guided patterns for the client. Custom enemy AI, new battle rules and unique script interactions may need Lua.

## Install the package in HubOS

1. In HubOS, choose **Config → Open Mods Folder**. This shows the folder the game reads its mods from.
2. In **Review & export**, click **Install into HubOS**, select that **mods** folder, and allow the browser to write there. The Studio validates the same files as ZIP export before installing. The button is available in browsers that support local folder access, such as Chrome and Chromium.
3. Restart HubOS. Choose the Navi from Character Select, or look for the chip in the Library and build a folder with it in Folders.

To update a mod you installed through the Studio, make your edits and click **Install into HubOS** again. The Studio can update its own installation from the same browser profile and Studio address, and asks before doing so. It checks the files before updating. If the folder was installed manually or changed outside the Studio, use a different package ID to install alongside it.

To share the mod or install it manually, click **Export package**. Inside the mods folder, extract its contents into `players/<package-id>/` for a Navi, `cards/<package-id>/` for a chip, or `augments/<package-id>/` for an augment. For any project, **Install from the ZIP** shows the exact folder. The manifest should sit directly in that package folder.

The editor uses the local folder format from the HubOS client, and its ZIP layout follows the Man and Shotgun packages linked by the official getting-started guide. Animation validation covers the documented battle states and attachment points, the directional overworld states, and the IDLE and TALK mugshots.

- [HubOS client modding guide](https://docs.hubos.dev/client/getting-started)
- [HubOS package documentation](https://docs.hubos.dev/client/packages)
- [HubOS character animations](https://docs.hubos.dev/client/character-animations)
- [Man example package](https://hubos.dev/mods/dev.konstinople.player.Man)
- [Shotgun example package](https://hubos.dev/mods/BattleNetwork3.Class01.Standard.011.Shotgun)

## Development checks

```sh
npm test
npm run build
npm run portable
```

HubOS Mod Studio is distributed under [GPL-3.0](LICENSE).
