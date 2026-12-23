# continuo comments

Comment on a passage of a chat, as in continuo.

- Select words in an answer, or in a report or message another chat sent: a **Comment** button shows below, starting where they end.
- Press it and write. Enter adds the comment, Shift+Enter makes a new line, Esc or Cancel drops it. A press elsewhere closes an empty box and keeps one with words in it.
- The comment stands in the message field as a chip before what you type, one per comment. A press on the chip removes it.
- One send carries them all, each as the quoted passage with your comment under it, then your own words. The chips are part of the chat's draft, so they survive a reload.

It works in every chat with a message field, a subagent's too, and each comment goes to the field of the chat you selected in.

The passage is found by marks Pi Roam puts on its page (`data-transcript-markdown`, `data-transcript-drawn`, `data-attach-drop`), and the chip is Pi Roam's own of a pasted text, dressed and removed by continuo's core (`plugins/core/composer-picks.tsx`), as for the picks in a question. Those marks are no public API: if an update of Pi Roam changes them, the button stops showing and nothing else changes.
