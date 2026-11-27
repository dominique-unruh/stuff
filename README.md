# Stuff

A personal inventory web app: items with photos, descriptions, QR/barcodes, and a location
(the item that contains them). Find things by searching or by scanning a code with the phone camera.

Features:
* Search (words, `code:...`, `location:<id>`), scanning QR/barcodes with the camera (with flashlight)
* Items with name, photos (camera or upload), attachments (e.g. PDF manuals), rich-text description, codes (scanned or typed in), location
* Location paths (Basement › Shelf A › Box 3), list of what is inside an item
* "Pack mode": scan item after item to put them into a box
* Trash (deleted items can be restored until the trash is emptied)
* Printable sheets of random QR codes to stick onto boxes
* Backup download (zip of all YAML files and photos)
* Safe against lost updates: edits from a stale copy never silently overwrite changes made elsewhere

The data is stored as plain YAML files (one per item) plus photo files, see [doc/db_format.md](doc/db_format.md).

## Development

Requires Node.js 24.

```sh
npm install
npm run dev            # builds the client (watching) and runs the server on http://localhost:9000/
STUFF_DEV_LOGIN=1 npm run dev   # same, with a login form that accepts any email (no Google)
npm run check          # typecheck, unit tests, build, end-to-end tests (Playwright)
```

Configuration is done with environment variables, see `server/src/config.ts`
(`STUFF_DB_ROOT`, `STUFF_CONTEXT`, `APPLICATION_SECRET`, `STUFF_ALLOWED_HOSTS`, `STUFF_GOOGLE_CLIENT_ID`, ...).

## Deployment

`make docker_build`, `make docker_try`, `make docker_deploy` (see `Makefile`, `Dockerfile`, `kubernetes.txt`).
