# continuo

One main chat that never ends, a main per project, and threads that do the long work and report back.

## How it works

- **Main** is a session you talk to. There is one at Global and one per project, made the first time you open it. Opening Coding from Home lands in the global one.
- **Names**: "main" is the global main. A project's main goes by the project's name wherever chats name each other. A thread still reaches the main it started from as "main".
- **Threads** are sessions main starts, in the project they work on. You can open one and talk to it.
- **Chats you start** with New session are threads too, from the next time they run: main knows them and can message them, and they give themselves a short name.
- **Who sees them**: mains are Private, and so are threads outside a project. A thread main starts in a project follows that project's Session defaults, shared unless they say otherwise. A chat searches and reads only what everyone who can read that chat may read too. Another person's Private chat stays out until they share it with you.
- **What a search finds**: what was said, and the tasks chats gave each other. Each match names who sent it: you, another chat or a plugin. Opening one shows its tool work too. An archived chat shows neither.
- **Reports**: when a thread is done, its answer goes back by code. It wakes main only if main left a note of what it does next. A thread is always woken by its own threads.
- **In the chat**: a thread started, a message to or from another chat and a report that wakes it are one line each. The name opens that chat, the rest of the line opens the whole text. Messages and reports of Pi Roam's subagents look the same.
- **Questions**: a chat asks in its reply, each question a paragraph and a list: `- ( ) option` to pick one, `- [ ] option` to pick several, `(?)` or `[?]` on the one it recommends. The page draws them as inputs right there, in the chat's color. What you pick stands in the message field as a chip you can remove, and one send, there or under the reply, carries the picks and what you type. Until you write, the chat needs you: its dot, the sound, the Inbox, and a thread's work stays open. Pi Roam's own ask tool is off in mains and threads.
- **Who may message whom** is a setting: parent and children (the default), same project, or everyone.
- **Limits**: the settings say how deep threads may start threads, how many unfinished ones a chat may have, and how many subagents one chat may have at work at once (5, empty for none). Starting or waking one more is refused. Threads are also told to use at most 5 helpers per task in total, which nothing enforces.
- **Long commands** don't hold a chat: the model starts them in the background, and any other bash command moves there 3 seconds after you write, or after 2 minutes. The model has to say in a few plain words what each command does, so every job has a name you can read. The chat shows the job number and whether it launched or moved. Its exit comes back as a line that opens to the command and its output. Under the message field, "1 job" counts those of every chat: press it to watch or stop one.
- **Compaction**: past a set size the older part of a chat is replaced, for the model only, by a summary whose lines name the entries they cover. The transcript stays whole.
- **Skills**: Claude's apps sync theirs into `~/.agents/skills/synced`, and put them back when you delete them. Chats aren't told of them. The setting "Hide skills in folders named" takes the names of more folders, a single skill's too. Of two skills with one name Pi Roam lists only the first, so a hidden one can take yours along: give yours another name.
- **Pi Roam's own prompt**: its words on other agents name a tool our chats don't use, so a main or thread gets ours in their place.

Switching the plugin off leaves mains and threads as ordinary sessions.
