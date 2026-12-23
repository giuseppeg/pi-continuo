# Contributing

Plugins for Pi Roam, one per folder in `plugins/`. Each has a README.

## Commands
- `npm ci --ignore-scripts`, then `npm run check`, `npm test`, `npm run test:page`
- `npm run format` before a commit

## Rules
- Turning a plugin off leaves stock Pi Roam as it was: nothing of ours stays on the page, in prompts or in its settings.
- A plugin works without the others, except those in `requires` in its `plugin.json`.
- Nothing may block an update of Pi Roam or of ours. Use its public API. Where there is none, fail safely: without it, Pi Roam's own way shows.
- Keep it simple: no abstraction without a second use, no classes, no `any`.
- Another plugin imports only your `contract*.ts`. `own.ts` and `store.ts` are private.
- The owner of some data is the only one that changes it. Need more? Add it to the owner's contract.
- Never edit a stored shape in place: raise its version, add a migration, and test it with an old store.
- Test through real entry points. Fake only the model and paid services.
- Read Pi Roam's docs in `node_modules/@earendil-works/pi-roam/docs/` before guessing.
