# Assistant

When your Nextcloud has an AI provider set up (such as Nextcloud Assistant with a local or a hosted model),
Hubbub can use it. Everything goes through your server: Hubbub never talks to an AI service itself.

## In the chat

- **Summaries** of what you missed in a conversation, or of a thread.
- **Translate** a message into the language you pick.
- **Writing help** in the message box: rephrase, simplify, make it more formal, change the tone or
  translate your draft, with Undo.

While the server is busy, Hubbub shows where you are in line.

## The Assistant

The **Assistant** button in the left bar opens the server's AI in a part of its own:

- **Chat with AI**: Nextcloud Assistant's conversations, the same as on the web. Answers appear as they're
  written, with **Stop**. Write an answer again, rename a conversation, or delete it. With the **Context
  Agent** on the server, the AI can act for you (add events, send messages, …): it shows what it wants to
  do, who it affects and whether it can be undone, and waits for **Do it** or **Don't**.
- **Tools**: everything else the server's AI offers, such as a free prompt, summarizing, proofreading,
  translating, generating or analyzing images, and transcribing audio. Each tool's form is built from what
  the server says it takes; results can be copied or saved to Nextcloud. A picture you give a tool (from
  your Nextcloud files or from this computer) shows large in the form; click it to see it full size.
- **Earlier results**: the tool runs your server keeps, to open again or remove.

**Settings → AI** shows what your server's AI can do, and lets you pick the model and the longest answer,
where the server offers a choice.

!!! info "Beta"
    The Assistant's tools are **Beta** in Hubbub 1.0: what they can do depends on your server's AI.

Turn the Assistant off in **Settings → Features**.
