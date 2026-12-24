# pi-continuo

A collection of plugins that implement continuo in [Pi Roam](https://pi.dev): one main chat that never ends, and threads that do the long work and report back.

> ⚠️ **Experimental.** Provided as-is, without warranty or support. Things may change or break at any time.

![A project's main chat: it started two threads, one reported back, and it asks when to ship the fix. The sidebar lists the threads of every project.](docs/screenshot.png)

## Install

You need Pi Roam 1.10.0 or newer. On its Plugins page choose **Add plugin** and enter:

```
git:github.com/giuseppeg/pi-continuo
```

Or, with Pi Roam running, from a terminal:

```sh
pi-roam plugin install git:github.com/giuseppeg/pi-continuo
```

Both get you all the plugins at once, and show what they are before installing.

### First steps

Once a model is connected, a one-minute tour opens by itself if you have no threads yet. Then ask main for something, for example:

> Show me how threads work. Start two: one writes a haiku about never running out of space, the other lists five useful things you can do for me here. When both are done, ask me which of the five to start with.

### Updates

Pi Roam looks for new commits on `main` when it starts and once a day. It only installs them when you say so: choose **Update** on the Plugins page, or run `pi-roam plugin update git:github.com/giuseppeg/pi-continuo`.

To follow another branch, add it to the end when you install: `git:github.com/giuseppeg/pi-continuo@branch`. A tag or a full commit there stays on that version.

## Features

- **Main chats**: one global and one per project. They never fill up, so you never have to start over.
- **Threads**: main starts one for each job, or passes your message to the one already on it. You never create a session by hand, and can open a thread and talk to it.
- **Messages between chats**: with a setting for who may message whom.
- **Background commands**: long commands don't hold a chat.
- **Questions**: pick an option right in the chat, or write your own answer.
- **Presets**: lists of models. When one is out, the thread goes on with the next one.
- **Model picker**: presets and models in one list.
- **Sidebar**: mains and threads by project, with search and filters. It shows which thread needs you.
- **Answer formats**: auto, standard or digest, which gives the short answer first and folds the details below.
- **Comments**: select words in an answer and comment on them. Comments wait in the message field, so you can send several at once.
- **Web pages**: a tool for agents that reads a public page as text, with any model.
- **Chime**: a sound when a chat needs you, fails or is done.
- **Tour**: a one-minute practice round for newcomers. "How continuo works" in the command menu opens it again.
- **Look**: a color per project and small style changes to the page.

Each folder in `plugins/` is one plugin, with a README that says more. All the others but `plugins/web-fetch` need `plugins/core`, and the picker needs `plugins/presets` too.

## Limits

- Tested on Pi Roam 1.10.0 and 1.11.0, on macOS only.
- Searching other chats reads Pi Roam's own search index. An update there can break it; the rest keeps working.
- Parts of the look rely on Pi Roam's page as it is now, and may stop applying after an update.

## License

[MIT](LICENSE)
