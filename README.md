# gopikiran — portfolio

A scrolling portfolio where each chapter runs a live 3D machine in the browser:

| Chapter | What runs |
|---|---|
| Bullwork Mobility | An autonomous UGV towing a sprayer trailer down a vineyard row, with live grape-cluster detections |
| Degla AI | A search-and-rescue drone flying a lawnmower sweep, acquiring and tracking a person, with a thermal view |
| Saxion / SMART | Two SO-101 arms folding a cloth, simulated with verlet constraints rather than keyframed |
| AWL Robotics | A SCARA cell inspecting and colour-grading pointed peppers into crates |
| PomoGrader | A three-camera pomegranate grading line with three solenoid pushers (patent 202541015180) |

## Running it

No build step and no dependencies to install. Open `index.html`, or serve the folder:

```bash
python3 -m http.server 8000
```

## Files

- `index.html` — markup, styles, chapter copy
- `engine.js` — one WebGL renderer shared by every scene, drawn into each chapter's
  rectangle with the scissor test; studio lighting, a generated environment map,
  two-link inverse kinematics, drag-to-orbit
- `scenes.js` — the five machines

Three.js is loaded from a CDN. If it is ever unreachable the page falls back to the
written version rather than showing a blank screen.
