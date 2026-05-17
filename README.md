# Logic Lens

Logic Lens is now structured as a React + Vite app while preserving the original split-view design, animated execution flow, scrubber, and variable tooltips.

## Run It

1. Open PowerShell in this project folder.
2. Run `npm install`
3. Run `npm run dev`
4. Open the local Vite URL shown in the terminal

## Project Structure

- `index.html` is the Vite HTML entry.
- `package.json` contains the React and Vite setup.
- `src/main.jsx` boots React.
- `src/App.jsx` contains the UI and interaction logic.
- `src/parser.js` creates a lightweight AST-like structure.
- `src/flow-model.js` maps parsed code into nodes, links, and playback frames.
- `src/render.js` draws the animated SVG flow.
- `src/data/samples.js` stores starter snippets.
- `styles.css` contains the shared visual system.

## Notes

- The old plain-browser files are still in the folder for safety, but the app now starts from `src/main.jsx`.
- If `npm install` or `npm run dev` fails, send me the exact terminal output and I'll help fix it.

I’ll take it from there and do the proper app scaffold for you.
