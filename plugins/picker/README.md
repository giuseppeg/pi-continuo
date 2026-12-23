# continuo picker

One small model picker under a main's or a thread's message field, in the place of Pi's model and effort pickers.

It looks and works as Pi's own picker: the model's button and the effort's. The model's button says the preset and the model it runs on now, like `powerful/large-model`, so you see when it moved to a fallback; or the model you picked by hand. It opens the same searchable list as Pi's, your presets first, each naming the model it runs on, then every model offered here by provider.

- **A preset** routes the chat through its models, with fallbacks. The model it names is for information: only a fallback moves it within the preset.
- **A model** picked by hand wins over the preset until you pick a preset again. A model picked by hand has no fallbacks.
- **Effort** applies over either, and a preset keeps it.

Where a provider reports usage limits, two small bars after Pi's cost show how much is used, in place of Pi's context figure. From 80% on a bar changes color and says when it resets. Press it for every limit and when it was last checked. "(old)" means the last check failed. Without limits to show, Pi's figures stay as they are.

A subagent, a chat that is no main or thread, a reader who may not change the model, or no presets yet: Pi's own pickers show. Switched off, they are back everywhere.
