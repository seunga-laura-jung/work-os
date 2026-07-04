# Work OS — run it locally

This is the same app you've been using inside Claude, set up as a normal local
project so you can run it in your own browser at `localhost`, outside of Claude.

## Requirements
- **Node.js 18 or newer.** Check with `node -v` in a terminal. If you don't have
  it: https://nodejs.org (get the "LTS" version).

## First-time setup
1. Unzip this folder and open a terminal inside it (`cd path/to/work-os-app`).
2. Install dependencies:
   ```
   npm install
   ```
3. Start it:
   ```
   npm run dev
   ```
4. Open the URL it prints — usually **http://localhost:5173** — in your browser.

That's it. The app runs exactly like it did in Claude, including the demo data,
group sessions, calendar, everything.

## Where your data lives
The app saves everything in your browser's **localStorage**, scoped to
`localhost:5173`. That means:
- It'll still be there next time you run `npm run dev` and open the same browser.
- It's tied to *this browser on this computer* — a different browser, or a
  different machine, starts fresh. This is the same fundamental limitation as
  before; it just moved from Claude's storage to your browser's storage. Real
  multi-device sync still needs a backend.
- To reset to demo data, use the "Reset demo data" button in the app header
  (same as before), or clear localStorage for `localhost:5173` in your browser's
  dev tools.

## Making changes
`src/App.jsx` is the entire app — same file as the one Claude has been editing.
If you (or Claude, in a future session) update that file, just save it — Vite
hot-reloads the browser automatically while `npm run dev` is running.

## Building for real deployment
```
npm run build
```
This produces a `dist/` folder with a static site you could host anywhere
(Vercel, Netlify, etc.) — though for a real multi-device app you'd still want
a backend behind it rather than just hosting the static files as-is.
