# REWIND

REWIND turns a short phone video of a ramp slide, a toss, or a pendulum into a playable 3D experiment. Students and teachers without lab sensors can see the path, scrub time backward, and change the setup with sliders.

Built for the Gemini API New Year Hackathon.

## What it does

1. Upload, record, or open one of the three built-in sample clips (3–8 seconds).
2. The server sends the clip to Gemini and asks for a structured reading: experiment type, timestamps, normalized positions, a scale cue, and estimated parameters.
3. The browser refines the path with lightweight color and motion tracking, then fits the motion with deterministic physics code.
4. A glass Three.js scene shows the object, a velocity trail, and force arrows. What-if sliders recompute the prediction.
5. A second take can be overlaid on that prediction, with the measured error and a short Gemini explanation.
6. A share link stores the experiment numbers in the URL. The video is not stored.

## How Gemini is used at runtime

Every analysis is a live call. Results are never mocked.

- SDK: official Google GenAI SDK, `@google/genai`, Interactions API (`ai.interactions.create`).
- Model: `gemini-helium` by default. Override with the server env var `GEMINI_MODEL`. The id was checked against the Gemini API models docs (`gemini-helium`, stable, video understanding, structured outputs, code execution).
- Video: clips at or under 8 MB are sent inline. Larger clips use the Files API (`ai.files.upload`), then the file is deleted after the call. The browser compresses and trims clips so the request stays under Vercel body limits.
- Video processing: static sampling at 5 fps and low media resolution. The prompt asks for at most 16 positions.
- Sample cache: `data/sample-extractions.json` stores genuine Gemini outputs for the built-in clips. Judges can re-run a sample live.
- Structured output: JSON schema constrained to `projectile`, `ramp`, and `pendulum`, including a retake hint when the clip is unusable.
- Code execution: supported by the model, but not placed on the analyze request. A second code-execution call can outlive the Vercel function limit. The playable simulation is local physics code fitted from Gemini's positions.
- Verify explanation: a second Gemini call writes two plain-English sentences about why the second take differs from the prediction.

The API key stays on the server as `GEMINI_API_KEY`. It is never exposed to the browser.

## Setup

```bash
npm install
cp .env.example .env.local
# put a Gemini API key from https://aistudio.google.com/apikey in GEMINI_API_KEY
npm run dev
```

Open `http://localhost:3000`. The lab is one click from the landing page.

Deploy on Vercel with `GEMINI_API_KEY` set in the project environment. `GEMINI_MODEL` is optional.

```bash
npm run build
npm start
```

Precompute the built-in sample analyses with a real Gemini call:

```bash
GEMINI_API_KEY=... node scripts/precompute-samples.mjs
```

The script skips samples already saved, writes after each success, and stops cleanly if the free-tier daily quota is exhausted. Commit the resulting `data/sample-extractions.json`. The lab serves those results immediately and labels them as analyzed by Gemini, cached.

Live analyses are limited per network and by `GEMINI_DAILY_CAP` (default 15). Cached samples do not call Gemini. `GEMINI_FALLBACK_MODEL` is optional and unset by default.

Regenerate the sample clips (original synthetic footage, not downloaded video):

```bash
python3 scripts/generate_samples.py
```

## Free-tier data notice

On the Gemini API free tier, content sent to the API may be used by Google to improve its products. The app shows this notice before a clip is sent. Do not upload faces or private spaces.

## Limits

- Clips must be MP4, WebM, or QuickTime, under 4 MB after browser compression, and about 3–8 seconds.
- Analysis routes are rate limited per network address.
- Share links carry the experiment JSON in the URL. Very long tracks can make a long URL.
- Scale is only as good as the ruler or other cue visible in the frame. If Gemini cannot read a scale, the app assumes a 1.6 m wide view.
- Phone footage with a moving camera, a front view, or heavy blur is rejected with a retake hint.

## Third-party libraries

| Library | License | Use |
| --- | --- | --- |
| Next.js | MIT | App framework |
| React, React DOM | MIT | UI |
| `@google/genai` | Apache-2.0 | Official Gemini API SDK |
| three | MIT | 3D rendering |
| `@react-three/fiber` | MIT | React renderer for Three.js |
| `@react-three/drei` | MIT | Glass materials, orbit controls, environment |
| Newsreader | SIL Open Font License 1.1 | Display type, self-hosted |
| Figtree | SIL Open Font License 1.1 | UI type, self-hosted |
| Poly Haven HDRIs via drei-assets | CC0 | Local glass reflections (`public/hdri`) |

Sample clips were rendered for this project with Python, Pillow, and FFmpeg. Ground-truth physics for those clips lives in `scripts/ground_truth`.

## Built for the Gemini API New Year Hackathon

REWIND was built for the Gemini API New Year Virtual Hackathon (Google DeepMind × Cerebral Valley). Code and assets in this repository were created for that event.
