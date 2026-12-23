# continuo answers

An answer format per chat, as in continuo, and answers with a TL;DR drawn as a digest.

## The switch

Beside Send in a main or a thread. A press goes to the next format, and it counts from the chat's next request.

- **auto**, the start: reports of work follow the reply template, other answers are plain and short.
- **standard**: always plain and short.
- **digest**: always the reply template.

The template is details, a `Context:` paragraph, a `TL;DR` line, then optional questions.

A thread that another chat started reports as its role says while it is on auto. It hears of a format only once you pick standard or digest there. Subagents and sessions that are no main or thread never do. Only people who may choose the chat's model see the switch.

## The digest

A finished answer with a line that starts with "TL;DR" shows that line big, then its context, then its questions. The rest folds under **full answer**. It starts open when short: at most 150 words and 12 lines, with no code, picture or table. This goes by the answer alone, not by the chat's format, so it also happens in other Pi Roam sessions. An answer without a TL;DR stays as it is.

Copy and Quote still take the whole answer.

Pi Roam has no way to draw an answer's text, so the digest finds it by marks on the page (`data-transcript-answer`, `data-transcript-markdown`), which are no public API. If an update of Pi Roam changes them, answers show whole and nothing else changes. While an answer is being written it shows whole too. It folds once it is done, or, if you are scrolled up then, once you are back at the chat's end.

Switched off, answers are Pi Roam's own again.
