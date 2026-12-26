# continuo sidebar

Your mains and threads in the sidebar, Pi Roam's own sidebar, or none at all.

The list is continuo's thread picker:

- **main** first, with the threads of no project under it, then each project with its threads, the one with the newest message or answer on top. An agent's count too. The projects don't change places while the pointer is over them. A project's name opens its main. Threads show by status: working, needs you, failed, done and not read yet, idle. Those with the same one show newest first. In a search or filter, a thread sits one step in under the one that started it when both match.
- **The arrow** folds a line's threads, and it stays that way on this device. Folded, the line shows the most pressing mark of what is in it.
- **Eight threads** show under a line, and "Show all" at the end shows the rest. What is waiting there shows its mark beside it.
- **The ⋯ menu** is Pi Roam's own, on every line: a project's on a project, a session's on main and the threads (pin, rename, move, share, settings, archive, delete). The title bar's list has none.
- **Buttons at the top**: a new session (it asks where first: main or a project, the current one on top), a new project, and a button on the right, shown only in Done, to mark the displayed threads read.
- **Find threads** goes by name, a project's name too. When nothing has what you typed, it finds what is one typo away: "sde" finds "sidebar". The × or `Esc` clears it. `↓` walks the list, `Enter` opens the first match.
- **The filter buttons** keep one status: idle, done, failed and needs you at the left, working at the right over the status marks, each with its number first. The first one shows the threads idle for more than a day, which are hidden otherwise. A search finds them too. When a filter's last thread leaves it, as the only done one does once read, the filter clears.
- **Marks**: the same spinner as the chat while it works, "needs you" for a question or an approval, a full red dot for a failure, a full green one for done with an answer you haven't read, also in a thread you never opened, unless its report woke the chat that asked. A press on the green dot marks it read without opening it. An idle thread has a pale ring. The button beside the spinner stops a thread and every thread below it.

Pi Roam's **things** (documents, boards, widgets and the like) are in a separate list below the threads. The button with the layers, at the sidebar's foot, switches between three:

- **Content**: things with a view of their own. A thread with its own content gets an arrow to show it under the thread.
- **All**: adds a folded **Settings and more** row for configuration, inherited things and disabled things. A thread can also show its own configuration when opened. Empty threads have no arrow.
- **None**.

A thing opens, drags and has its ⋯ menu as in Pi Roam's own sidebar. A search or filter shows threads only, and so does the title bar's list.

A project's main is made the first time you open it.

The button at the top right collapses the sidebar, and at the top of the collapsed one expands it. Collapsed, it has a ⎇ in the color of the project you are in, plain outside one. It lists the global main and every project, and a pick opens that main. The color comes from continuo's look plugin (`ui`). It keeps the buttons for a new session and a new project. While threads need you, one more opens the sidebar with only those. The search button opens the list beside it, ready to type.

Three commands in the command menu switch the sidebar: mains and threads, Pi Roam's own, or hidden. Hidden, the title bar has a button for the list and one that brings the sidebar back. The choice is kept on each device. On a phone the sidebar is a drawer already, so it is never hidden.

`thread-list.tsx` is the list alone: it takes the chats and says what was pressed, so it can stand anywhere. `threads.tsx` joins it to Pi Roam, and the sidebar and the popup (`popup.tsx`) both show that. `section.tsx` is the sidebar's own part: its lines are Pi Roam's own rows, and `things.tsx` the things below them.
