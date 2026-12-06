# HubOS Mod Studio

A local editor for playable Navis and battle chips. The studio runs in your browser and keeps your projects and imported art on your device.

## Start the studio

Install Node.js 22.12 or later, then run these commands in the repository folder.

```sh
npm ci
npm run dev
```

Open the local address printed in the terminal. Use the same browser profile and address to access previously saved projects. The development server binds to localhost. To test the production build, run `npm run build` followed by `npm run preview`.

## Make a mod

1. Choose **Try a Navi starter** or **Try a Chip starter** to open an example with original pixel art. Use **New Navi** or **New chip** for a blank project. Give your mod a unique package ID such as `yourname.player.circuit` or `yourname.card.pulse`.
2. Set the stats in **Details**. Navis have starting HP, battle height and buster multipliers. Chips have codes, class, elements, folder limits and a behaviour preset. Choose straight shot, wide strike or recovery.
3. In **Artwork**, replace the PNGs and check the preview. A chip icon must be 14 × 14 pixels. For a Navi, each animation slot has a single-pose template and can use an imported HubOS `.animation` file. Pick a state in the preview to see its frames. A single-pose template repeats the image across the states so you can test before drawing a full sprite sheet.
4. Optional. Open **Lua** and turn on **Use a custom entry.lua**. The studio starts it from the generated script. Keep a global `player_init(player)` or `card_init(user, props)` and declare any HubOS library dependencies you use. Export compiles the Lua to check syntax. HubOS runs the script and resolves its libraries.
5. Click **Save project** to return to your draft later. In **Review & export**, use **Download editable project** to back it up as an asset-inclusive `.hubos.json` file. Use **Open project file** to edit it again.

Image imports support up to 2048 × 2048 pixels and 4 MiB per file. The studio works with its own editable project files and imports individual PNG and animation files from other projects.

## Learn from Lumen Kestrel

Choose **Starter projects → Open Kestrel example**. This opens an editable copy with original battle, overworld and mugshot sprites. You can also open [the example project file](examples/lumen-kestrel.hubos.json) using **Open project file**.

1. In **Artwork → Draw battle sprite sheet**, play **Idle** and **Shoot**. Then find **SOLAR IDLE** and **SOLAR LANCE** in the state list to see the transformed art. Notice how the anchor stays at the feet and the attachment follows the weapon.
2. In **Moves & forms**, look at the normal shot. The projectile starts on frame 2, when the muzzle flashes. The charged sweep hits three panels on frame 3. Field Repair restores 25 HP on frame 3 of its sparkle animation. Try changing a single value, then export and test it.
3. Expand **Solar Mantle**. Its pose replacements use the red and gold frames. The form inherits the normal shot, changes the charged sweep to a 55-damage close strike, and increases Field Repair to 40 HP.
4. Export the package, install it in HubOS and select **Kestrel**. In battle, use Shoot, hold and release Shoot, or press Special to try the three moves. From the top row of Card Select, press up to open Form Select. Select Solar Mantle and confirm the turn to try its attacks.
5. Make a copy with your own display name and package ID before installing both the example and your version side by side.

## Draw a custom Navi

The easiest starting point is **Try a Navi starter → Artwork → Draw battle sprite sheet**.

1. Choose a drawing color, select **Swap color**, then click part of the armor. Every matching pixel in that sheet changes together. Use **Undo** to compare a few palettes. Battle, overworld, and mugshot artwork have separate sheets.
2. Change the silhouette in **Idle** with Pencil, Eraser and Fill. Use **Load tracing image** to put your own sketch behind the grid, or **Import image into frame** to bring in a pose you have already drawn. The tracing reference stays in the editor.
3. **Copy pose** and **Paste pose** between states, then change a small detail. For example, extend a hand in Shoot or tilt the head in Hit reaction. Use **Show previous pose**, **Duplicate frame**, and **Play animation** to check the movement. The pixel canvas also supports arrow keys and Space.
4. Use **Place anchor** to keep the feet in the same spot between frames. Set the attachment point on Shoot, Throw and weapon poses so HubOS knows where to put the buster or other effects. Core attack and movement states have game-controlled timing.
5. Click **Apply artwork**, then **Save project**. The workshop assembles the PNG and HubOS animation file. When starting blank, draw Idle first. The workshop can use it as a placeholder for undrawn poses and missing overworld, mugshot and selection artwork. Replace the placeholders as you go.

### Start from your own image or sprite sheet

- In **Artwork**, import a PNG, JPEG or WebP as the image for a Navi asset. From the workshop you can also import into a single frame or trace a sketch. Exports convert artwork to PNG. PNG is best when you want a transparent background.
- If your sheet already has a HubOS `.animation` file, import the sheet and its matching animation file in **Artwork**.
- For a grid without an animation file, open the Sprite Workshop and choose the state to fill, or use **Add a custom state**. Click **Import grid sprite sheet** and choose the image. Enter the frame size, any margins or gaps, the first cell and the number of frames. The preview highlights the selected cells in reading order. Click **Use selected frames**, then **Apply artwork**. Repeat for other states as needed.

### Create attacks and transformations

1. In **Moves & forms**, choose a behaviour for the Normal shot, Charged shot or Special button. Pick a projectile, close strike, wide strike or self recovery. Choose one of your animation states, the frame when the effect happens, and the damage or HP restored.
2. For a transformation, draw or import an alternate idle state in the battle Sprite Workshop and apply it. In **Moves & forms**, choose **Add transformation**, name it, and select that state as its transformed idle pose. Optionally add a portrait, swap other poses and override any of the form’s attacks. The studio fits portraits into the 72 × 16 Form Select row and can make one from the transformed idle pose and form name. Unassigned poses and attacks use the base Navi settings.
3. Use **Review & export** to check and export the Navi. In HubOS, select the form through Form Select during Card Select. Forms use HubOS’s built-in transformation transition. The game loads the selected poses and attacks for that form.

Generated Lua uses the guided settings by default. If custom Lua is active, switch back to generated Lua or use **Replace with generated Lua** after changing guided settings.

## Install the package in HubOS

1. Click **Export package**. The ZIP contains the HubOS mod, with `package.toml` and `entry.lua` at its root.
2. In HubOS, go to **Config → Open Mods Folder**. Inside the folder that opens, put the extracted files in `players/<package-id>/` for a Navi or `cards/<package-id>/` for a chip. The manifest should sit directly in that package folder. The review screen displays the destination.
3. Restart HubOS. Choose the Navi from Character Select, or look for the chip in the Library and build a folder with it in Decks.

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
```

HubOS Mod Studio is distributed under [GPL-3.0](LICENSE).
