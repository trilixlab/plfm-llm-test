# Platform trial designer

A web app for designing and simulating Bayesian adaptive platform trials. You describe the trial
in the chat; an assistant (a language model on OpenRouter) asks about anything missing or unclear and
keeps the design up to date beside the chat. You can also change any value in the design directly
and have the assistant check it. **Run** simulates the trial in your browser, with a WebAssembly
build of the simulation engine, and shows the operating characteristics.

This repository holds the built site only: HTML, JavaScript and the compiled engine (`wasm/`).

## Using it

1. Open the site and press **Log in with OpenRouter** (top right).
2. At openrouter.ai, sign in and create a key for this app, with the spending limit and expiry you
   choose. You are sent back with the key, which stays in your browser: it is sent only to
   openrouter.ai, and usage is billed to your OpenRouter account. Revoke it any time at
   https://openrouter.ai/keys.
3. Describe your trial in the chat.

The model can be changed under **Settings** (any OpenRouter model that supports structured JSON
output). The first visit reloads the page once: a small service worker (`coi-serviceworker.js`)
enables the multi-threaded engine, which GitHub Pages cannot do with its own headers.

## Publishing on GitHub Pages

1. Push the contents of this folder to the default branch of a GitHub repository.
2. In the repository, *Settings → Pages → Build and deployment*: Source *Deploy from a branch*,
   branch `main` (or `master`), folder `/ (root)`. Save.
3. After a minute the site is at `https://<user>.github.io/<repository>/`.

Nothing needs building on GitHub. To update the site, rebuild it from the source
(`npm run build:site` in the web app's folder) and replace these files with the new ones.
