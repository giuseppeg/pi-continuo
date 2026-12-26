# continuo presets

Named sets of models for mains and threads, each with fallbacks to move to when a model reaches its limit or a provider is down.

A preset has main's models, in the order they are tried, and one or more choices for threads, each with fallbacks of its own. A chat moves to its next model when a limit is reached or a provider is down, and goes on with the same work. It goes back to its first model after its next compaction. A fallback billed per token asks first, in the chat and the Inbox: switch once, always for this preset, or decline.

Some providers give you a free reset of a limit, to use when you like before it expires. When a chat reaches the limit and you have one, the chat goes on with its fallback and asks you: use the reset, or decline and keep it. A yes brings back every chat that left that model, and they read their whole context anew there, which uses some of the refilled limit. Only who manages the sign-in can say yes. Nothing is ever used without asking.

For new threads, main can pick the model in Auto, or use the preset's first choice.

The `threads` tool requires `effort` for a new thread. In Auto, the caller picks a level. With Default or a fixed level in settings, pass `"default"` to use that setting. An effort level the user asks for wins. This doesn't change existing threads.

When a preset points at a sign-in that is missing, a warning names its models: under the message field of each chat on that preset, and by the preset on the settings page. A sign-in you removed and made again counts as a new one. Nothing is changed for you: edit the preset and pick those models again. Only a missing sign-in is warned about, not one that is there but no longer works or no longer offers the model.

You change presets on the settings page, or ask main: "add a preset with these models". A main can read, save and remove presets and set what new chats use. Threads and subagents can't. A main can do it only while the person it belongs to may edit the presets, and it can use only models offered to every chat.

Ask main to put existing threads on a preset. It previews which individual-model threads can join, then attaches exact matches to their model's chain without changing their effort. It leaves already routed and unmatched threads alone.
