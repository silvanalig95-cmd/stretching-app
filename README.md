# Olympus

> The app used to be called Unfurl, then Atlas. Its settings names (`UNFURL_…`), the data folder and the Docker volumes keep the old spelling so nothing that exists has to move. The name itself lives in one constant, `js/brand.js`, and a few lines of `index.html`.

Find yoga and stretching routines that fit **the muscles you want to work on and the time you have**, play them right in the app, and let the app **learn what actually helps your body**.

You tell it what you need ("*15–20 min, tight hips and weak glutes, desk posture*"). It searches YouTube, reads each candidate's details, chapters and **viewer comments** to work out which muscles the routine really works and what people say it did for them, ranks the results, and plays the best one. Afterwards you tell it whether it helped; that feeds back into the next suggestion.

## Quick start

You need Python 3 (already on macOS and most Linux; [python.org](https://www.python.org/downloads/) for Windows). Nothing else to install.

```
python3 serve.py
```

It opens <http://localhost:8765>. (macOS: double-click `start.command`. Windows: double-click `start.bat`; to use it from your other devices at home too, see [deploy/WINDOWS.md](deploy/WINDOWS.md).)

It works immediately from a small built-in starter shelf. To let it **search the whole of YouTube on its own**, add a free YouTube key (below).

> Why a local server rather than just opening `index.html`? YouTube won't play embedded videos on pages opened straight from disk, and the server also keeps your data in files that survive clearing your browser and updating the app.

## Getting a YouTube key (free, about 3 minutes)

1. Go to <https://console.cloud.google.com/>, sign in, create a project (any name).
2. **APIs & Services → Library** → search **YouTube Data API v3** → **Enable**.
3. **APIs & Services → Credentials → Create credentials → API key**. Copy it.
4. Under **API restrictions** choose **Restrict key → YouTube Data API v3**. Leave *Application restrictions* on **None** (the app calls YouTube from your own browser).
5. In the app: **Settings → paste → Save & test**.

The free allowance is 10,000 units a day. A web search costs about 100–400 units depending on how much digging it does (the app shows a running total in Settings), so a few dozen searches a day.

The key is stored only on your computer (in your data folder, below) and only ever sent to Google's YouTube API.

## Using it

- **Today**: type what you need ("*15–20 min, tight hips and weak glutes, desk posture*"; add a pose or a teacher too: "*pigeon pose, 20 min*", "*Kassandra neck*"), or tap muscles. Tap a muscle once for *tight* (wants stretching), twice for *weak* (wants strengthening), a third time to clear it. Press **Find my routine**.
  - **Another one ↻** gives a different good option; **＋ Add to library** keeps it; **Not for me** hides it for good; **I did it ✓** asks whether it helped.
  - **Your body**: "Use my usual spots", and "What have I been neglecting?", which aims at the spots you've gone longest without working.
  - **Pick from**: everything the app knows, only your library, or just one of your **collections**.
  - **Style**: Stretching, Yoga, Flow, Yin, Gentle, Pilates, Mobility, Strength, and under “More styles” Hatha, Power yoga, Ashtanga, Yoga nidra, Chair yoga, Wall Pilates, Reformer, foam rolling, tai chi, barre, meditation … (see *What kind of routine is it?* below).
  - **Follow along** (under the player): the routine's **sections** from its chapter list (or, without one, what the teacher says, or the times viewers wrote in comments), with **Now / Next**, jump to a section, back and forward 10 s, **repeat this section**, slow down or speed up, **keep the screen on**, and a **focus view** that hides everything but the video. When you press “I did it”, the dialog tells you how much you actually played and which sections you skipped, and that is noted in your training log.
  - **Picture quality.** When a video starts, the app asks YouTube for the highest picture quality it has and shows under the player what you really get (e.g. “720p · up to 1080p”). YouTube decides in the end (player size, connection and your own ⚙ → Quality choice, which it remembers), so the request may be ignored; Settings → Video explains it and can switch the request off.
  - **Female or male teacher.** Choose one on Today (next to Style) or in the Library, or type it (“…with a female teacher”). YouTube doesn't say who teaches, so the app reads it from what you tell it (“Teacher ▾” on a video; applies to the whole channel; always wins), a short list of well-known teachers, what a video's description says outright (“she/her”), and what viewers clearly agree on in comments. It never guesses from a name. A teacher known to be the other one is left out; an unknown one is still offered, after the ones that fit.
  - **Teachers.** A browsable list of 188 YouTube teachers (yoga, stretching, mobility, rehab, Pilates): style, what each is good for, level, and who teaches where a source said so. Filter, open on YouTube, add their videos (with a key), favourite them. It came from web search results, so treat it as a map, not a guarantee (see the “How was this list made” note on the page). It also feeds the teacher filter and makes web searches more varied.
  - **Body map** (closed by default, under the muscle chips and in Settings → My body): tap a front or back figure instead of a chip. It does exactly what the chips do, and the two always agree.
- **Library**: yours to build, in three shelves:
  - **My library**: videos you chose. Starts empty. Add by pasting links, pressing "＋ Library" anywhere, or just doing a routine. Add tags and notes; search covers them.
  - **Discovered**: everything the app's searches and imports found. Used for suggestions; promote the ones you like.
  - **Suggestions**: a small starter shelf of well-known routines.
  - **Collections** (on “My library”): your own groups such as “Morning”, “After a run” or “Desk”. Use “Collections ▾” on any video (in the Library or on Today) to put it in one or several; filter the Library by a collection, put its videos in order with ▲ ▼, **play it in order** (after each video you say how it went), or ask Today for a routine from just that collection. A collection only holds library videos.
  - **Style filter**: show only Yin, Pilates, foam rolling … Each video card also carries a badge for the kind of routine it is.
  - **Look at a video first**: paste one video link and the app reads it (title, description, chapters, tags, and — with a key — the viewer comments) and shows a report: which muscles it works and *why* (in the title? the chapter list? which exercises? what commenters say), the exercises it contains, the chapter list, what viewers report it did for them, its quality signals (likes, hidden gem, trusted or new teacher), and **how it fits you** (your standing tight/weak spots it covers or misses, and gaps in your library it would fill). Nothing is kept until you press **Add to my library** (or *Add and do it now*). It reads text, not footage: muscle tags are inferred, and the report says so. Without a key it can only read the title and says that its analysis is thin.
  - The box below it takes **video links, playlists, and teachers** (a channel link, an @handle, or just a name). A teacher's whole catalogue costs about 1 quota unit per 50 videos; you can **follow** a teacher and check for new uploads later.
  - **How hard to look**: *Quick / Balanced / Thorough / Exhaustive*. A search is a **wide net**: it runs several differently-worded YouTube searches, reads further pages when results are mostly familiar, learns new wording from the best hits, and keeps going in rounds until enough *strong fits* turn up (or the unit budget for that run is spent). Balanced typically weighs a few hundred videos for ~300 units; the setting caps what one search may cost.
  - **Build a combo** (offered when you pick two or more muscle areas): no single video usually covers them all, so it chains 2–3 short, well-fitting ones into one session that fits your time, shows how much of your list it covers versus the best single video, and plays them back to back.
- **Searching your library** (Library tab): plain words find titles, teachers, chapters, poses, muscles, what viewers wrote, and your own tags and notes, with typo tolerance, synonyms ("glutes" ≈ "buttocks"), and suggestions as you type. Extra syntax: `"exact phrase"`, `-word` to exclude, `teacher:kassandra`, `pose:pigeon`, `tag:morning`, `for:hips`, `len:10-20` / `len:<15`. The line under the box shows how it understood you. Save a search you use often and it appears as a chip.
- **Journal**: your **training log** (this week against a goal, streaks, a 12-week chart, a calendar, achievements, per-muscle progress, a one-click “✓ Did today” on any video, log things without a video or for an earlier day, CSV export), what's working for you per muscle, a 4-week map of which muscles you've been working, and your history.
- **Quality filter** (Settings): every video gets a score from 0 to 100, from how sure Olympus is that it is a routine of a kind you want (yoga, stretching, Pilates, mobility, foam rolling, rehab by default; the kinds that count are yours to choose) and how good it is (likes, views, comments, trusted and favourite teachers). Searches, teacher imports, followed uploads and the nightly sweep only keep videos at or above your minimum, so workouts, vlogs and music never pile up; channels you block are never added again; what you add yourself is never judged; the index is capped (2,000 videos) and forgets the lowest scores first. Scores show on Library rows and under “Why this one”.
- **Your videos are 20 minutes or longer, mostly.** The shortest length you usually want (Settings → Quality filter, 20 by default) shapes everything: Today starts at 20–90 minutes, shorter videos rank a little lower and have to score a little more to be kept (so only a few are), searches ask YouTube for long videos first, and comments and Gemini's reading go to the long ones first. Nothing short is ever excluded: a video for one specific problem can still be your pick.
- **Searches start from what is collected.** Pressing Find ranks everything stored first (the nightly sweep and every earlier search have filled it): with plenty of strong fits it does not touch YouTube at all and says so (and offers “Search YouTube too”), with a few it makes one light search, with hardly any the full one. “✨ Ask Gemini too” asks Gemini to search the web for videos that fit your selection. The smart search can be switched off on Today.
- **Use up the day's leftover allowance** (Settings; needs the server and Node.js 18+, which Docker includes after one rebuild). Shortly before YouTube's day ends (midnight in California, 09:00 in Germany), the server spends what is left of your free YouTube allowance on reading comments, reading more of the teachers you like and searching for the muscles your library covers least, and keeps a reserve. **Gemini has its own day** (its requests and the minutes of video it may watch, 420 by default), used up whether or not YouTube's units are left: it looks for new videos (YouTube confirms each one, your quality filter judges it), watches the best videos (yours first, then discovered ones that score well, 20 minutes or longer first) and reads the text of the rest. The report says what it did, and why when it did nothing. It runs once a day, never while you are using the app, and everything it finds goes to “Discovered”.
- **A page for every teacher.** Click a teacher's name anywhere (Today, the cards, the Library, the Journal, the Teachers list) to see their videos (search, filter by muscle / kind / length, sort, add to your library, play), what they usually teach (kinds of routine, length, muscles, poses, how it covers your tight and weak spots, how it went when you did their routines), and to **find more of their videos** from YouTube (needs a key: it shows the rough cost first, offers YouTube's closest channels when the name is not exact, and can follow the teacher for new uploads). It also has favourite, “Teacher ▾”, “Not for me” and, with the AI helper, “Let Gemini read their videos”.
- **AI helper (optional, Gemini).** With a free Google AI key (Settings → AI helper; <https://aistudio.google.com/apikey>, about 2 minutes), **✨ Ask Gemini ▾** on a video lets Gemini *watch* it and tell the app its sections (a Follow-along timeline even without chapters), poses, kind, level and muscles, or just read its text. The Library can ask it about many videos a few at a time, and Teachers has **✨ Find more with Gemini**, which searches the web for teachers that are not in the list (shown as unchecked suggestions you can keep). What it says is checked against what the app knows, labelled as Gemini’s, never overrides what you set, and can be removed. The key stays on the server; only public things are sent to Google (never your history, notes or library); the free tier lets Google use submitted content. Off until you add a key. See `CHANGELOG.md` 0.11.0 for the details.
- **Settings**: the key, your standing tight/weak spots, how adventurous the app is, auto-add, backups.

## What kind of routine is it?

Every video gets an estimate of **what it is** (yoga, and which kind; Pilates, and whether it is wall or reformer; plain stretching; mobility work; foam rolling; rehab-style exercises; tai chi; barre; meditation; a workout) and **how it feels to do** (slow or flowing, gentle or challenging, long holds or short, mostly on the floor or standing, which props it uses, and, with a transcript, whether the teacher talks you through it or mostly stays quiet).

It is worked out from the words around the video: title, channel name, tags, description, chapter list, the poses and exercises it names (Sanskrit pose names, classic Pilates exercises, yin poses …), hold times mentioned ("hold for three minutes"), what viewers write, and, if you added one, the transcript. Each label comes with the **evidence** it rests on (hover the badge, or see “What kind of routine is it?” in *Look at a video first*) and how sure it is (“clearly / probably / possibly”). If it is wrong, choose the real kind and the app remembers it for that video. It never looks at the footage: it can't tell a yin class from a vinyasa class if nothing written about the video says so.

## How it works

```
what you typed ─► parse (muscles, tight/weak, length, style, free-text words)
        │
        ▼
  query generator ─► YouTube search (varied wording, teachers, sort order,
        │            result pages; remembers what it has already tried and
        │            looks further down when results are mostly familiar)
        ▼
  video details + channel size ─► text analysis (title, description, chapters,
        │                          tags, named poses → muscles worked)
        ▼
  viewer comments ─► which muscles do people say it helped? ("my sciatica is
        │            so much better", "didn't help my hips"), pace, benefits
        ▼
  local search index ─► BM25 over all of the above + your tags and notes
        ▼
  ranking = how well it matches your muscles (+ typed words)
          + quality (likes, views, comment sentiment, teacher trust)
          + what YOUR history predicts
          + novelty (new teachers, "hidden gems"), then length / style / recency
```

Every suggestion shows **why** it was picked (which exercises, which comments) and a score breakdown.

### What it learns from you

When you finish a routine you say, per muscle, *much better / a little / not really*, plus intensity and "show again?". The app credits that answer to the **specific exercises in the video that work that muscle**, the teacher, and the style. So if pigeon pose keeps helping your glutes, *other* videos containing pigeon pose rise for glutes, and the Journal says so. Ratings are rebuilt from your history each time, so deleting an entry removes its influence. "Too hard" answers nudge it toward gentler videos; "Never show again" removes the video from your library and blocks it.

## Your data, and updating the app

Your data is **outside the app folder**, so updating, replacing or re-downloading the app can't touch it:

| OS | Folder |
| --- | --- |
| macOS | `~/Library/Application Support/Unfurl` |
| Windows | `%APPDATA%\Unfurl` |
| Linux | `~/.local/share/unfurl` |

The exact path is printed when the server starts and shown under **Settings → Your data**. Override it with `--data-dir /some/folder` or the `UNFURL_DATA` environment variable.

```
profile.json   your library, history, ratings, preferences  (small; this is what's backed up)
index.json     every video the app has discovered + its analysis (rebuildable)
config.json    your API key (private)
backups/       a daily backup of profile.json, plus one before every data-format upgrade
```

- **Upgrading from 0.1**: on first launch your old `./userdata` files are copied to the new location and converted (the originals stay where they were). Videos you saved or did, and ones you pasted, become your library.
- **A new version that changes the data format** upgrades it automatically *after* backing up the old format. Run an older app on newer data and it opens it **read-only** instead of risking damage.
- **Damaged file?** It's set aside (never deleted) and the latest backup is restored automatically. **Settings → Your data** lists all backups with one-click restore (what you replace is kept too).
- **Moving to another computer**: copy the data folder, or use **Export backup / Import backup**. Backups never contain your API key.
- The analysis keeps getting better: when it changes, the app re-analyses everything you already have from the text and comments it stored; nothing is re-fetched.

See `CHANGELOG.md` for the exact promise.

## Running it on a server (shared, always on, self-updating)

Everything above also works as an internal website for you, your household or a team: logins (one shared, or one per person each with their own library), HTTPS via a reverse proxy, an optional **server-held YouTube key** so nobody needs their own, and — the point of it — **automatic updates**: the server follows a git branch, and when a new version is pushed it tests it, switches to it, health-checks it and **rolls back by itself** if anything is wrong. Open pages offer a one-click reload. Your data lives in its own folder and is never touched.

```
sudo deploy/install.sh --branch main --host unfurl.internal      # Linux + systemd
docker compose -f deploy/docker-compose.yml up -d --build        # or Docker
```

Full guide, including HTTPS, private repositories, SSO and operations: **[deploy/README.md](deploy/README.md)**. On Windows: **[deploy/WINDOWS.md](deploy/WINDOWS.md)**. Letting friends use it from outside your network: **[deploy/EXTERNAL.md](deploy/EXTERNAL.md)**. Backing up to the cloud (what to include, Proton Drive, restoring): **[deploy/BACKUP.md](deploy/BACKUP.md)**.

## Honest limitations

- **English only** for now (search and text analysis).
- By default the "intelligence" is transparent keyword and heuristic analysis (anatomy tables in `js/lexicon.js`), not a language model; the optional Gemini helper adds a second, opinionated reader that can be wrong (and that the app checks and labels). It can be fooled by clickbait titles; the comment evidence and your own ratings are what correct it. Comments are noisy; small sample sizes are labelled "early signal".
- The suggested starter videos came from web search results, not the YouTube API, so their channel names and lengths are best guesses until verified. The app checks them against YouTube the first time you search with a key, fixes them, and hides any that no longer exist; the player also corrects a video's length when you open it.
- **Sources**: YouTube only, through its official API. Reddit and other forums, Vimeo, Instagram etc. are not included: they have no reliable open API for this (Reddit now needs its own credentials; the rest are not searchable for exercise content).
- Muscle tags are inferred, not medically reviewed. **This isn't medical advice**: stop if something hurts, and see a professional for persistent pain, numbness or sciatica.
- Uses only the official YouTube Data API and embedded player. It doesn't scrape YouTube or download video. (With the optional Gemini helper, Google’s own Gemini API fetches and watches the public video itself.)
- The Gemini helper was developed against a stand-in for Google’s API (docs-based request and response shapes), not against a live key. Google’s model names and free-tier limits change; the app lists the models your key can use and reports whatever Google says.

## Development

```
npm test           # unit, storage-server, hosting and auto-update tests, no dependencies (Node 18+, needs python3, git and bash)
npm i && npm run test:e2e   # real Chromium + real server (needs Playwright)
npm run bench      # timings with a synthetic 2,000-video library (the most the app keeps); tests/unit/perf.test.js guards them
```

YouTube is never contacted by the tests: `tests/helpers/fake-youtube.js` is a stand-in for the Data API with the real response and error shapes, and the e2e test stubs the embedded player. Likewise `tests/helpers/fake-gemini.js` stands in for Google’s Gemini API (it checks the key the way Google does, pages the model list, and returns what a test queues).

```
index.html, css/       the app shell
js/lexicon.js          muscle areas, pose → muscle tables, sentiment words
js/analyze.js          video text + comment analysis → profiles
js/query.js            command parser, query generator
js/youtube.js          Data API client, discovery pipeline, quota
js/model.js            ranking + learning
js/index.js            local BM25 search index
js/state.js            data shape, upgrades between versions, library rules
js/store.js            saving/loading (server files or browser storage), backups
js/report.js           the readable analysis behind "Look at a video first"
js/score.js           the 0-100 video score (is it a routine you want, and is it good)
js/autopilot.js, sweep.mjs   the nightly sweep: the turns it takes, and the headless Node runner the server starts
js/teacherinfo.js      one teacher: their videos, what they teach, browsing (the page is js/views/teacherpage.js)
js/ai.js, js/aiwork.js, js/gemini.js   the optional Gemini helper: prompts + strict answer reading, what it does with your data, the server calls
js/views/              Today, Library, Journal, Settings, feedback dialog
serve.py               server (static files, saving to disk, logins, shared YouTube key, --selftest)
deploy/                hosting kit: update.sh (self-update + rollback), run.sh (supervisor), install.sh, Dockerfile, systemd unit
data/suggestions.js    the small suggested-videos shelf
```

### Changing the analysis or the data format

- Changed how videos are analysed (lexicon, weights, parsing)? **Bump `ANALYSIS_VERSION`** in `js/analyze.js`. Users' stored videos are re-analysed on next launch.
- Changed the shape of the profile? **Bump `SCHEMA`** in `js/state.js`, add a step to `PROFILE_MIGRATIONS`, and add a test with a saved sample of the old shape. Never edit old steps.
- Added suggested videos? Bump `SUGGESTIONS_VERSION` in `data/suggestions.js`; new ids are added to existing installs and nothing else changes.
