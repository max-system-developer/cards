# Business Cards PWA

Digital versions of the six printed cards in `docs/namecards`, in Mongolian and English (MN/EN toggle top-right). Works offline once installed.

- **Cover-flow:** the card in front is full size; its neighbours sit smaller, angled and dimmed on either side. Swipe sideways (or tap a neighbour, a dot, or ←/→) to bring another card forward.
- **Flip:** tap the front card to turn it over about its vertical axis; it turns away from the side you tap. Press and hold to pick it up, then drag sideways to spin it by hand; let go with a flick and it spins several times before it settles. Enter, Space and ↑/↓ work too. While it turns, the card is tossed towards you and leans back, darkens as it goes edge-on, catches a band of light and shows its edge; it lands with a slight overshoot and a glint. A card that leaves the front turns face-up again.
- **Extras:** cards are dealt in on launch; the front card drifts gently; a glint passes over each card as it arrives; gold-foil cards get a slow light sweep over the logo, type and QR; the card catches the light and tilts towards a mouse pointer or a pressed finger; the background glow takes on the colour of the front card. All of this is switched off under *Reduce Motion*.
- The back carries a QR (vCard: English first name, English title, phone) that iPhone Camera turns into "Add to Contacts".

No build step: plain HTML/CSS/JS. Serve the folder over HTTP(S):

```sh
python -m http.server 8765   # then open http://localhost:8765
```

Installing to the home screen needs HTTPS (any static host: GitHub Pages, Netlify, …).

## Docker (Caddy, plain HTTP)

```sh
docker compose up -d --build        # http://<machine IP>:8880   (PORT=… in .env to change)
```

The image holds only the app (no `docs/`, `tools/`, README). Rebuild after editing `cards.json` or any app file.

There is no certificate, so browsers run no service worker on another machine's address: the cards, flipping, language toggle and QR all work, but offline mode and "install to home screen" don't (`http://localhost` is the exception). For those, put it behind HTTPS later; Caddy can do that by itself once there is a domain name pointing at the server.

## Editing cards: `cards.json`

Every position and size on a face is in **model pixels**: the printed artwork is 650 × 1064, and the app scales that grid to the card on screen. Any value can be a plain value or `{ "mn": …, "en": … }`.

```jsonc
{
  "person": { "given": { "mn": "Ганбаатар", "en": "Ganbaatar" }, "family": { "mn": "Дагвадорж", "en": "Dagvadorj" } },
  "cards": [
    {
      "id": "tennis",                                   // unique
      "org":   { "mn": "…", "en": "…" },               // caption under the cards + logo alt text
      "title": { "mn": "…", "en": "…" },               // "\n" = line break; English goes into the vCard
      "phone": "+976-99999999",                         // vCard TEL
      "accent": "#1856db",                              // background glow while this card is in front
      "front": {
        "background": "static/backgrounds/tennis.png",  // 650 × 1064 image, drawn edge to edge
        "logo": { "src": { "mn": "…-mn.png", "en": "…-en.png" }, "scale": 1.3 }   // no top/left = centred
      },
      "back": {
        "background": "static/backgrounds/tennis.png",
        "align": "center",                              // "center" | "left" (name, title, QR at x = 88)
        "foil": false,                                  // true = gold-foil light sweep
        "logo": { "src": { … }, "top": 89 },            // optional "left"; omit = horizontally centred
        "ink": "#ffffff", "inkStrong": "#ffffff",       // text colour; inkStrong = bold given name
        "name":  { "cap": 407, "size": 33 },            // cap = y of the top of the capitals
        "title": { "cap": 452, "size": 27, "lineHeight": 38, "uppercase": false },
        "qr": "#ffffff"                                 // any CSS colour, or "foil"
      }
    }
  ]
}
```

- Logos are shown at their natural pixel size × `scale` (default 1), because the supplied logos are already at print scale. Their wording is baked into the image; the app never draws org names on a card.
- The QR always sits at y 621, 354 × 354, like on the printed cards. It is the same in both languages.
- Type is Inter (bundled in `static/fonts`, OFL), the typeface of the printed cards.

`cards.json` is fetched network-first, so edits show up on the next online launch. After changing app code or assets (`app.js`, `app.css`, `static/…`) bump `CACHE` in `sw.js`, and add any new asset to its `SHELL` list.

## Assets: `static/`

`tools/build-assets.py` rebuilds `static/backgrounds` and `static/logos` from `docs/resources` (see the header of the script for how to run it):

| Asset | Source |
|---|---|
| `max-blue`, `max-white`, `tennis`, `mncci`, `horse`, `heroes` backgrounds | `docs/resources` as supplied (only the semi-transparent 1 px rim is made opaque) |
| `max-black` background (gold frame) | not supplied; the foil frame is taken from model `docs/namecards/2.jpg` |
| Max, tennis, MNCCI (EN), heroes (MN) logos | `docs/resources` as supplied |
| `horse-mn`, `mncci-mn` logos | not supplied; separated from models 5 and 4 (the models sit on the same background bitmaps, so the white ink can be lifted exactly) |
| `horse-en`, `heroes-en` logos | the emblem from the logo above, with the wording set in English |
