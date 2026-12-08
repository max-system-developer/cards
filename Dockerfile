FROM caddy:2-alpine

COPY Caddyfile /etc/caddy/Caddyfile

# Only the app itself goes into the image: no docs/, tools/ or README.
COPY index.html app.css app.js sw.js cards.json manifest.webmanifest /srv/
COPY icons  /srv/icons
COPY lib    /srv/lib
COPY static /srv/static
