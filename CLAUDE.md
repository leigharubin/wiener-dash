# Wiener Dash: Bedford Avenue

A dachshund runs 1.1 miles of the New York City marathon up Bedford Avenue in Williamsburg, Brooklyn, drawn so it feels like standing inside street-level map imagery. The site is static and served by GitHub Pages from `main`, so a push to `main` is a deploy.

`gym/` is a separate app that shares this domain. Do not change it, or `CNAME`, when working on the game.

## Run it locally

```
python3 -m http.server 8123 --bind 127.0.0.1
```

Then open `http://127.0.0.1:8123/`. There is no build step and nothing to install. `index.html` sets a strict Content Security Policy: no inline scripts, no inline styles, no third-party hosts.

## Files

| Path | What it does |
| --- | --- |
| `index.html`, `game/css/game.css` | Page and interface |
| `game/credits.html` | Data and photo credits. The licences require this page, so keep it linked |
| `game/js/main.js` | Loading, game flow, camera, controls, texture streaming |
| `game/js/run.js` | Rules of the run: lanes, jumps, obstacles, pickups, Smiskis. No rendering |
| `game/js/shop.js`, `game/film` | The treat stop at Aurora Hardware: a 10 second film in a wide and a tall cut, its sound as a separate file so the mute button works, and one still per shot for browsers that will not play it |
| `game/js/world.js` | Builds the street: storefront relief, side streets, ground, road markings |
| `game/js/landmarks.js` | Williamsburg Bridge, signals, street signs, crowd, trees, place labels |
| `game/js/materials.js` | Shaders and the shared sunlight |
| `game/js/ui.js`, `game/js/audio.js` | Address card, inset map, results, sound |
| `game/data/street.json` | Real lots, heights, addresses, trees, hydrants, cross streets |
| `game/data/props.json` | Atlas positions, place labels, corner walls |
| `game/tex/f`, `game/tex/m` | Storefronts at full size (desktop) and half size (phones) |
| `game/tex/l` | Smaller atlases for phones |
| `game/lib` | three.js r188, unmodified |
| `audio/` | Background music and the "oww" sound, both kept from the first version |
| `images/`, `lottie/` | Left over from the first version of the game (commit 4353413). Nothing loads them now |

## Coordinates

The avenue is straightened. `x` is metres across the street (east is positive), `s` is metres north along the centre line, and the scene uses `z = -s`. The kerbs are at `x = ±4.57`. The run starts at `s = 268` near Broadway and ends at `s = 2062` in McCarren Park.

| Cross street | s | Cross street | s |
| --- | --- | --- | --- |
| Broadway | 309 | N 6 St | 1225 |
| Williamsburg Bridge | 366 to 415 | N 7 St | 1304 |
| Grand St | 827 | N 8 St | 1384 |
| N 1 St | 883 | N 9 St | 1463 |
| Metropolitan Ave | 942 | N 10 St | 1542 |
| N 3 St | 982 | N 11 St | 1622 |
| N 4 St | 1066 | N 12 St | 1701 |
| N 5 St | 1146 | Nassau Ave | 2115 |

Storefront pictures are named by side and position: `L1472` is the west side at `s = 1472`, the corner of N 9 St with the dachshund mural.

## Jump to a spot

`/?debug&s=1450&hold` opens paused just before N 9 St. `?debug` also exposes `window.__game` with `step`, `jumpTo`, `look`, `begin` and `state` for automated checks. `/?lite` forces the phone-size textures.

## Changing things

- Game balance: constants at the top of `game/js/run.js`. `buildCourse` must always leave one way through each row, and biscuits must only lie on a way through. Other marathoners move, so `headStart` times them to be level with their row when the dog arrives.
- Hidden Smiskis: `SMISKIS` in `game/js/run.js` (position, lane, landmark name).
- The treat stop: `SHOP` in `game/js/run.js` says where the run hands over, where it picks up again and how much road stays clear around it. `SHOTS` and `LENGTH` in `game/js/shop.js` must match the film.
- A storefront: replace `game/tex/f/<key>.webp` and the half-size copy in `game/tex/m/`, keeping the aspect ratio.
- Sun direction: `SUN` in `game/js/world.js` must match the baked maps `game/tex/sun.webp` and `game/tex/sunw.webp`.
- Before pushing, check desktop, phone portrait and phone landscape, and that `/gym/` still opens.
