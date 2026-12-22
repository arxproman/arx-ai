# ARX site: guide for developers and coding agents

Read this whole file before changing the site. It's written for both people and agents (OpenCode, ChatGPT/Codex and similar).

## 1. What the site is

The ARX site is the public page for ARX, an independent "Intelligence Operating System" built by two anonymous programmers, **arx** and **arxproman**.

Live addresses:
- https://arxproman.vercel.app
- https://arxai.vercel.app
- https://arxproman.com (once DNS is active)

## 2. Hard rules (never break these)

1. **Anonymity.** Never put a real name, email, photo, CV, resume or personal GitHub link on the site. The only names allowed are `arx` and `arxproman`. The only GitHub link is `https://github.com/arxproman`.
2. **Keep other projects off it.** Don't mention or link any other project: no "ARX OS", no camera or monitoring project, no personal portfolio. The global for the 3D scene is `ArxScenes`; keep it.
3. **Two themes only:**
   - **ARX · Earth:** the 3D cube, a modern technology world, blue and cyan.
   - **ARXProman · Sky:** an animated anime fantasy world in space, orange and violet, built from the poster art.
   - Switching between them plays the star-flight transition.
4. **Keep the plan as teasers.** The core system names and product names stay short labels ("classified until launch"). Don't add long explanations of the internal plan.
5. **No secrets in the repo.** No API keys or tokens in files or commits.
6. **Don't touch anything outside the site files** listed below unless the owner asks.

## 3. Where the files are

Repository: `maddixmhn/arx-ai` on GitHub. Work on the branch **`arx-site`**.

| Path | What it is |
|---|---|
| `arx/public/showcase/index.html` | The whole site: HTML, CSS and JS in one file |
| `arx/public/showcase/scenes.js`, `three.min.js` | The 3D cube scene (`window.ArxScenes.init(el, {theme:"arx"})`) |
| `arx/public/showcase/poster.jpg` | Main poster: ARX and ARXProman |
| `arx/public/showcase/human.jpg` | Earth theme background |
| `arx/public/showcase/realm.jpg` | Sky theme layer and the "Two worlds" section |
| `arx/public/showcase/lab.jpg`, `brain.jpg` | Lab and research sections |
| `arx/next.config.js` | Makes `/` show `/showcase/index.html` on Vercel. `/?app=1` opens the app instead. |

The rest of the repository is the ARX AI desktop app. Leave it alone for site work.

## 4. Running it locally

No build is needed for the site:

```bash
git clone -b arx-site https://github.com/maddixmhn/arx-ai.git
cd arx-ai/arx
python3 -m http.server 4420 -d public
# open http://127.0.0.1:4420/showcase/index.html
```

Before you finish, check:
- Both themes in a desktop-sized window, and in a phone-sized one (390px wide).
- No errors in the browser console.
- With "reduce motion" turned on, the page still reads well.
- `grep -ri "maddix\|ARX OS\|camera" arx/public/showcase` finds nothing, apart from the word `camera` inside `scenes.js` and `three.min.js` (that's 3D code).

## 5. Publishing

- Commit and push to the `arx-site` branch. Vercel builds a preview of each push.
- When a change is ready, open a pull request from `arx-site` into `main`. The owner reviews and merges it.
- Merging into `main` publishes the live site in about 2 minutes.
- Use small commits with clear messages. Never push or force-push to `main` directly.

## 6. Style

- **Font:** system sans-serif for text, monospace for labels.
- **Colors:** CSS variables `--a`, `--b`, `--bg`, `--glass`, `--line`. Each theme overrides them under `html[data-look="sky"]`.
- **Animations:** smooth and cinematic. Anything heavy must stop under `prefers-reduced-motion`.
- **Text:** English, short and confident. No marketing filler.

## 7. Prompt to paste into OpenCode or ChatGPT

```
You are working on the ARX public site in the repo maddixmhn/arx-ai, branch arx-site.
First read arx/docs/SITE-AGENTS.md and follow its hard rules exactly:
anonymity (only "arx" and "arxproman"), no other projects, two themes
(ARX Earth 3D cube / ARXProman Sky anime space), no secrets.
Only edit files in arx/public/showcase/ unless told otherwise.
Before finishing: run the site locally, check both themes on desktop and
mobile, check the console for errors, and run the grep check in section 4.
Then report what you changed, which files, and what you tested.
Task: <describe the change here>
```
