# Tesserae Dashboard for CrossPoint

A CrossPoint Reader (2.0+) SD-card plugin that shows a [Tesserae](https://github.com/dmellok/tesserae) dashboard as the sleep screen.

The plugin payload is in `tesserae.crosspoint-plugin/`. Copy that folder to `/plugins/tesserae/` on the SD card, or install it from Plugin Hub.

## How it works

- `plugin.js` runs in the reader's web UI. It pairs with Tesserae through `POST /api/v1/device/discover` (or a 6-digit code via `/register`) as a `crosspoint_gray` device, and writes `config.json` and `token.json` into the plugin folder.
- `device.json` has no code. On `sleep.enter` it downloads `GET /api/v1/device/<id>/frame.bmp` to `/sleep.bmp`, which the Custom sleep screen draws first. A failed download leaves the previous file in place.
- `reader.exit` posts a heartbeat to `/status` on the next sleep, so the device shows as seen.
- The on-device catalog browses `frames.json`: the current dashboard plus every dashboard bound to the reader.

Needs Tesserae 0.498.0 or later for the dashboard list.
