# ARX Creative Tools

The ARX workshop reads the browser’s saved engineering sheets from `arx.engineering.sheets.v1`. When no draft exists it identifies the engineering templates as samples. Save your changes on the engineering board and reopen or refresh the workshop to see the latest local draft.

## Local desktop integration

Run the Next application on loopback. Keep the project's `scripts/` directory in the runtime package and use the repository as the server's working directory. Desktop launches require the Linux desktop user's graphical session. A tool marked installed has an executable at one of the registered paths. Its actual launch can still fail, for example when the environment cannot run Snap. The workshop reports launch errors and never starts a GUI while listing installed tools.

The registry is shared with the local CLI. The following commands show the supported forms.

```sh
node scripts/arx-tools.mjs list
node scripts/arx-tools.mjs help solidcraft
node scripts/arx-tools.mjs help craft-anything
node scripts/arx-tools.mjs launch blender
node scripts/arx-tools.mjs launch o3de.editor
```

The list returns JSON with tool IDs, installation status, graphical session availability and CLI help availability. The help action passes only `--help` to an installed CLI. The launch action runs a registered GUI with no arguments. Only the local CLI offers help. Neither interface accepts an executable path, a shell command or additional options.

The Next Pages API route at `/api/creative` checks the TCP peer, Host, forwarded host and addresses, same-origin request metadata, a custom header and the Origin for POST. Keep it private and do not forward it through a public reverse proxy. Running behind a proxy that rewrites all client addresses and headers can invalidate local peer detection.

## Blueprint conversion

The exporter uses the board's 240 × 160 mm sheet and a user-defined extrusion thickness. Choose a mechanical, electronic or systems drawing. The model preserves X and Y coordinates, transforms the top-left origin to the center of the sheet, and maps the surface normal to Blender Z. Blender and GLB store geometry in meters.

- Rectangles and circles become solids. With cutouts enabled, fully enclosed circles and rectangles become holes in the outer profile. Use nonoverlapping holes. Disable cutouts to keep each profile as its own solid.
- Lines and wires become narrow extrusions. Connectors follow the board’s orthogonal routing. Pads become copper-colored rings. Electronic components and system blocks are illustrative volumes. Labels and dimension marks are omitted.
- A job accepts up to 256 resolved pieces or route segments and thicknesses from 0.1 to 100 mm. The generated JSON contains validated local geometry only. Blender runs with a fixed script, factory defaults and automatic execution disabled. A private temporary folder is removed after download or failure.
- Choose ZIP for both the editable Blender file and GLB, or choose either file individually. If Blender cannot run, GLB can also be generated entirely in the browser with Three.js. This conversion creates visualization assets, not fabrication files.

The registered tools include the ArtCraft launcher, Craft Anything, native Craft applications, SolidCraft, CADCraft, GridCraft, WordCraft, LibrePCB, O3DE Editor, OBS Studio and Blender. The GUI launch status reports that the operating system accepted a request. It cannot verify that an editor window is ready or a project was loaded.
