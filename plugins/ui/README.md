# continuo UI

How Pi Roam's own page looks. Every restyling of it goes here; what the sidebar lists and does is in continuo sidebar.

- **A color per project**, picked from a palette of twelve colors by its name. Each color has a dark ink for light mode and a vivid light ink for dark mode. Its name has it in the sidebar, whichever is shown.
- The open chat's tab has its name instead of "Chat", a thread's as `⎇ project/thread`.
- While the chat shows, its tab is filled with the project's color, also while another side of a split page is in use. Its text is white or black, whichever reads better on it (at least 4.5:1). The message field's border and its Send arrow have the color too. A thread outside a project has its own. Main's tab stays neutral; its border and arrow have the text's color. Other tabs are grey.
- The title bar, which names the chat while the sidebar is collapsed, says `project/thread`, or the project's name for its main. The icon before it is a ⎇ in the chat's color, plain for the global main; while the chat works, failed or has news, Pi Roam's own mark for that shows.
- "1 plugin changed" in the title bar has an Apply button beside it, which applies right away. If Pi Roam refuses, the button says so and its tooltip why. The notice itself still opens the Plugins page. Not on a phone.
- Tabs look like a browser's: the one in use is a filled box, the others are bare with a short line between them.
- Rounded boxes have squircle corners, with larger radii. Circles and pills stay round, and a browser without `corner-shape` keeps Pi Roam's own corners.
- The sidebar's foot is lower and the collapsed sidebar narrower. The row under the message field is level with the foot's icons.
- The working spinner stays in place when the page is zoomed; Pi Roam's own slides sideways in the Mac app. It turns without work for the page.
- Code blocks fade at an edge with more to scroll to only under the pointer or with focus, which keeps long chats smooth.
- A failed command's output keeps the text's color; only its exit code is red.
- Messages from other sessions fill the transcript's text column and show a message icon next to the sender.
- What a tool did in a chat (a board made, a terminal opened, a port forwarded, a plugin installed, a picture generated, a subagent started) is a muted line with an arrow, not a box. A press on it opens the thing.
- Subagents have a simpler robot than Pi Roam's as their sign. Their list looks like the list of background commands.
- While a chat works, Stop is red with a turning ring, still with reduced motion. It stays beside Send once something is written, where Pi Roam shows only Send.
- The Settings of Pi, a project and a session have a search field. It finds rows by the text they show, also in folded groups, but not what is on the page a row opens.

To change something:

- `color.ts`: how a color is picked.
- `ui.module.css`: the styles, over the `data-` marks Pi Roam puts on its parts.
- `settings-search.tsx`: the search in Settings.
- `stop.tsx`: Stop beside Send. It uses public API only; the look of Pi Roam's own Stop is in `ui.module.css`.
- `web.tsx`: what the styles need to know: the projects' colors, the open chat's name and color.

Those marks are no public API: if an update of Pi Roam changes one, its own look comes back there.
