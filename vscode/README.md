# fraktul for VS Code

Your system's map beside its code, tied together both ways.

- **From the map to the code.** Click a box that stands for a file or a function and it opens beside the map, at the line. Step
  through a tour and the code of each stop opens.
- **From the code to the map.** In any file, the map button at the top right (or right-click, **Show This on the Map**) goes to
  where the line you are on fits.
- **It keeps up.** Save the model or a file on the map, and the map is drawn again where you were.
- **Several repos.** A map can span them. Code opens from each one that is on this computer.

## Install

Not in the Marketplace yet. Get `fraktul.vsix`, then in VS Code: Extensions, the `...` menu, **Install from VSIX**. Or:

```sh
code --install-extension fraktul.vsix
```

It carries its own fraktul, so a project needs nothing installed. It does need Node 24.21 or later on this computer.

## Use

**fraktul: Open the Map** in the Command Palette. With several maps in the workspace it asks which, and remembers;
**fraktul: Choose Another Map** switches.

| Setting | |
|---|---|
| `fraktul.openCode` | Open the code as you move on the map. On by default |
| `fraktul.followEditor` | Move the map along as you move between files. Off by default |
| `fraktul.nodePath` | Which Node to use, if the one on your PATH is too old |

While the keyboard is in the map, its own keys work (`/` searches, `U` goes up). Click in an editor to have VS Code's back.

The map is shown from this computer only, at an address made up each time, because its page holds the source of what it shows. It
doesn't run in a workspace you haven't trusted.

## Work on it

From this folder: `npm install`, `npm test`, `npm run package` (makes `out/fraktul.vsix`).
