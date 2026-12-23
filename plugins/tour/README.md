# continuo tour

A one-minute practice round for someone new to continuo.

It tells one small story in a drawn copy of the app, and the person moves it on by doing what they would do for real:

1. They send a project's main a request. No session to create.
2. Main, the orchestrator, starts a thread for each part of it, one after the other. They send a second request.
3. Main passes that one on to the thread already on it, which lights up in the sidebar.
4. A model reaches its limit, and the thread goes on with the preset's next one.
5. They are in one thread when another one needs them. They see what each mark in the sidebar means, and press that thread to open it.
6. They pick an answer and send it.
7. The answer comes back as a digest, with what they picked in it.
8. They comment on marked words of an answer, and send the comment from the message field.
9. They pick a first real message, to watch threads work or to set up presets. It opens main with the message in its field. Nothing is sent until they press Send. Words already in the field stay, and the message is left out.

Until the last step nothing is live, so it uses no model.

It opens by itself for a person without any thread, until they close it once on that device. It waits until a model is connected, so it never covers Pi Roam's own setup. "How continuo works" in the command menu opens it again at any time.

It needs the plugins it shows: core, sidebar, presets, answers and comments. The app in it is drawn here, so when the look of the real one changes, change `tour.module.css` too. Its dialog is wider than Pi Roam's others by a rule over the mark `data-sheet-frame`. Without that mark it is only narrower.
