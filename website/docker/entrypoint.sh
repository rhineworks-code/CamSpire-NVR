#!/bin/sh
# Bereitet die eingebundenen Ordner vor und startet Apache.
set -e
W=/var/www/html
for d in data uploads; do
    mkdir -p "$W/$d"
    # Schutzdateien ergänzen, falls ein leerer Ordner eingebunden wurde
    for f in /opt/camspire-web/skel/$d/.htaccess /opt/camspire-web/skel/$d/index.html; do
        [ -e "$f" ] && [ ! -e "$W/$d/$(basename "$f")" ] && cp "$f" "$W/$d/"
    done
    chown -R www-data:www-data "$W/$d"
done
if [ -n "$TZ" ]; then
    echo "date.timezone = $TZ" > /usr/local/etc/php/conf.d/zz-timezone.ini
fi
exec "$@"
