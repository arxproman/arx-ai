---
name: arx
description: Use when the user asks to show something in ARX, such as a body part in 3D anatomy, the live globe, the drawing board, engineering or science screens, or to ask a model connected to ARX.
---

ARX must be running. Call `arx_status` first; if it is not reachable, tell the user to start ARX.

- `arx_open` switches the ARX window to a module.
- `arx_anatomy` points the 3D body at a region or organ, or changes the view. Region ids look like `front:knees-left`; the tool schema lists them all.
- `arx_shape` draws a shape on the 3D board.
- `arx_ask` sends a prompt to the models the user connected in ARX settings.

A result of "0 windows" means the command was accepted but no ARX page is open. Say so instead of reporting success. The anatomy model is for education, not diagnosis.
