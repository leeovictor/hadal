# HADAL — a 34-second teaser (Three.js)

**▶ Watch it live: https://leeovictor.github.io/hadal/**

A small drone named Pip descends into a hadal trench, finds a whale fall, gets watched by things in the dark, follows a light it shouldn't, and only just gets away. It ends with a tiny, warm light.

Everything is made from code: the models, the procedural PBR materials, the rigs, the animation, the lighting, the post-processing, the score and the sound effects. No external assets are used. The only dependency is `three`.

## Run

```
python serve.py        # then open http://localhost:8173
```

Click **Play**: the score is synthesized offline first, which takes a few seconds. Press **F** for fullscreen. Headphones are recommended.
Debug: `?t=12.5` jumps to a frame and holds it there. In the console, `__seek(t)` renders one frame and `__sheet([t1,t2,...])` builds a contact sheet.

## Structure

| file | what |
|---|---|
| `src/pip.js` | The hero. A hull with a sculpted eye opening, a mechanical eye with a hex aperture, arched eyelids for blinks and smiles, ear fins, a propeller in a shroud, a chin spotlight and a skinned 5-bone antenna with follow-through. |
| `src/angler.js` | The monster. A skinned head with body, skull and jaw bones, about 80 hooked fangs, filaments, and a 7-bone lure stalk. |
| `src/world.js` | The trench walls and floor that drops into the abyss, boulders, the whale fall (tapered ribs, vertebrae, mandible), the eel, the watching eyes, the jellyfish, marine snow and bubbles. |
| `src/materials.js` | Procedural materials driven by band-limited 3D noise: paint wear, metal, rubber, rock, bone, flesh and teeth. There are no UVs, no tiling and no texture blur. |
| `src/post.js` | The HDR pipeline: MSAA, volumetric light ray-marched against depth, bokeh depth of field, camera motion blur, bloom, ACES grade, grain and dither. |
| `src/shots.js` | The whole film as a pure function of time: shots, camera, acting curves, lights and grade. |
| `src/audio.js` | The orchestral-style score (string ensemble, celesta theme, braams) and the sound design (sonar, heartbeat, Pip's voice, creaks, the snap). It renders offline and is peak-normalized to −1 dBFS. |

Note: the renderer is a real-time rasterizer with ray-marched volumetrics. It is not an offline path tracer.
