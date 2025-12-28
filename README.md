# LM Chat (Local)

Minimal VS Code extension to chat with a local LM Studio OpenAI-compatible endpoint.

## Setup & run
1. Run the creation script: `scripts\create-extension.ps1` (or `node scripts/create-files.js`)
2. Install deps: `npm install` (the PowerShell script can run this automatically)
3. Build: `npm run compile`
4. Press `F5` in VS Code to open the Extension Development Host
5. Run **Open LM Chat** from the Command Palette and set `lmstudio.apiUrl` (e.g., `http://127.0.0.1:8000`)

## Notes
- Streams expect OpenAI-style "data: {...}" chunks from `POST /v1/chat/completions` with `stream: true`.
- If your server uses a different streaming format, provide an example and the parser can be adapted.

## Model selection

LM Chat does not select a model on the client side anymore. By default, it will omit the `model` field when making requests to your LM server, allowing the server to choose the default model. If you need to override this behavior in advanced scenarios, you can:

- Configure a default model on your LM server (recommended), or
- Programmatically call `callModelFromUrl(..., opts)` with an explicit `opts.model` value.

If the server returns an error complaining about a missing model, LM Chat will now provide a helpful diagnostic in the error message explaining how to fix the issue.

---

## Bundling & Packaging (recommended)
To produce a small, production-ready VSIX, bundle the extension and exclude development/test files:

1) Install bundler (dev dependency included):

   npm install --save-dev @vercel/ncc

2) Build a single-file bundle into `dist/` and include webview assets:

   npm run bundle

3) Package a VSIX (uses the bundle):

   npm run vsce:package

This project includes a `.vscodeignore` to exclude tests, `node_modules`, and other dev artifacts from the package. If you prefer `webpack` or `esbuild`, you can replace the `bundle` script with your preferred bundler ΓÇö bundling will improve performance and reduce VSIX size.

---

## .vscodeignore
A recommended `.vscodeignore` is included to exclude `test/`, `.vscode-test/`, `scripts/`, `node_modules/` and other temp files. Keep `src/webview/**` and `README.md` in the package so the webview HTML is available at runtime.

