# REWIND submission

## 160-character pitch

Film a toss, ramp, or pendulum. Gemini reads the clip, then REWIND rebuilds it as a glass 3D lab you can scrub, tilt, and retest.

## Gemini API write-up

REWIND is a classroom lab for students and teachers who have a phone and no motion sensors. A short side-view clip of a projectile, a ramp slide, or a pendulum is sent from a Next.js server route to Gemini through the official Google GenAI SDK. The default model is `gemini-helium`, chosen because it accepts video, returns structured JSON, and can run code. The model id is configurable with `GEMINI_MODEL`. The API key never leaves the server.

The extraction call asks Gemini for one of the three experiment types, key event timestamps, normalized object positions, a scale cue such as a ruler, and estimated parameters: launch angle and speed, incline angle and friction, or pendulum length, release angle, period, and damping. Static video sampling at 8 fps keeps a short clip fully visible to the model. Clips that fit inline are sent directly; larger files go through the Files API. If the camera shakes or the view is unusable, Gemini returns a retake hint instead of a fake trajectory.

A second Gemini call uses code execution to fit those sampled positions in Python and report a residual. The playable experiment does not trust the language model for motion. Browser tracking refines the path, a deterministic simulator recomputes position, velocity, and forces, and the Three.js scene draws a glass object, a trail, and force arrows. What-if sliders change the prediction. A second take is extracted the same way, overlaid on the prediction, and scored in centimeters. Gemini then explains the difference in plain English.

On the free tier, uploaded clips may be used by Google to improve products. The app says so before analysis. Share links store only the experiment numbers.

Built for the Gemini API New Year Hackathon.
