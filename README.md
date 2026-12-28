# Synapse — turn notes into memory

A study tool that runs entirely in your browser. Paste notes, get flashcards, get quizzed on them, and let a spaced-repetition scheduler decide when you see each card again. Built as a school project: plain HTML, CSS and JavaScript. No build step, no server, no accounts, no tracking.

![black and white with NVIDIA green](https://img.shields.io/badge/theme-black%20%C2%B7%20white%20%C2%B7%20%2376B900-76b900)

## What it does

- **Notes → flashcards.** Paste a chapter summary or a list of definitions. Synapse understands `term: meaning`, `Q:` / `A:` pairs, `term - meaning`, `term (meaning)`, `X is Y`, and falls back to fill-the-blank for plain prose.
- **Quiz mode.** Multiple choice or typed answers, a live streak counter, a progress ring and a result screen. Every answer grades the card.
- **Spaced repetition.** Each card carries its own ease and interval (an SM-2 flavoured scheduler). Strong recall pushes a card weeks out; a miss pulls it back to ten minutes. Progress is saved in `localStorage`, so a reload keeps everything.
- **Focus timer.** 25-minute focus sessions and 5-minute breaks. Finished sessions are logged and counted.
- **Progress dashboard.** Cards, mastered count, recall accuracy, focused minutes, day streak, a 28-day study map and a deck breakdown, all computed from what you actually did.
- **AI helper that needs no key.** Two free public model routes are tried in order (BlockRun, then Pollinations) with no key and no account. If both are unreachable or rate limited, the AI tab says so in one line and everything else keeps working. A personal NVIDIA key can be added as an optional override; it stays in this browser only.

## Run it

Open `index.html` in a browser. That's it. No install, no server.

If you want a local server anyway:

```bash
python3 -m http.server 8000
# then open http://localhost:8000
```

## Deploy to GitHub Pages

1. Create a public repo and push these files to the `main` branch (keep `index.html` at the repo root).
2. Repo → **Settings → Pages**.
3. Under **Build and deployment**, set **Source** to `Deploy from a branch`, branch `main`, folder `/ (root)`. Save.
4. Wait about a minute. The site appears at `https://<username>.github.io/<repo>/`.

No build step and no Actions workflow needed. `.nojekyll` is included so GitHub serves the files as-is.

## AI helper

Two jobs: turn your notes into cards, and explain a card you keep missing.

- **Default: no key, no account.** The page calls a free public model (Pollinations' OpenAI-compatible endpoint). Nothing is installed, nothing is signed up for.
- Free tiers are shared and rate limited, so a request can fail. When it does, the tab says so in one sentence and the rest of the site is unaffected.
- **Optional override:** paste your own NVIDIA key in the AI tab and the requests go to NVIDIA instead. It is stored in this browser only. **No key is ever written into the code or committed.**

## Keyboard

| Key | Action |
| --- | --- |
| `1`–`4` | pick an answer |
| `Enter` | next card |
| `Space` | grade the card "good" and move on |

## Files

```
index.html          markup for the page and the studio
assets/styles.css   theme, nav, hero, sections
assets/app.css      studio: deck, quiz, timer, progress, AI
assets/core.js      parsing, scheduler, quiz scoring, stats (no DOM)
assets/motion.js    canvas field, springs, reveals, magnetic buttons, counters
assets/app.js       state, storage, deck and quiz logic
assets/views.js     timer, dashboard, AI panel, boot
```

`assets/core.js` has no DOM dependencies, so the study logic can be tested in Node directly.

## Notes

- Everything is client-side. Clearing your browser storage clears your deck.
- The AI panel needs a network. On a school network that blocks outbound API calls, it will say so and the study tools keep working offline.
- **Reset demo data** in the footer restores the sample deck and history.
- Motion respects `prefers-reduced-motion`.
