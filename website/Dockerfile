# CamSpire-Webseite als Container (Apache + PHP 8.3)
FROM php:8.3-apache

ENV TZ=Europe/Berlin

RUN a2enmod headers expires deflate remoteip \
 && a2disconf serve-cf-security 2>/dev/null || true

COPY docker/apache.conf /etc/apache2/conf-enabled/zz-camspire.conf
COPY docker/php.ini /usr/local/etc/php/conf.d/zz-camspire.ini
COPY docker/entrypoint.sh /usr/local/bin/camspire-web
COPY --chown=www-data:www-data . /var/www/html/

RUN chmod 755 /usr/local/bin/camspire-web \
 && rm -rf /var/www/html/docker /var/www/html/Dockerfile /var/www/html/docker-compose.yml \
 && mkdir -p /opt/camspire-web/skel/data /opt/camspire-web/skel/uploads \
 && cp -a /var/www/html/data/. /opt/camspire-web/skel/data/ \
 && cp -a /var/www/html/uploads/. /opt/camspire-web/skel/uploads/

VOLUME ["/var/www/html/data", "/var/www/html/uploads"]
EXPOSE 80

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD php -r 'exit(@file_get_contents("http://127.0.0.1/") === false ? 1 : 0);'

ENTRYPOINT ["camspire-web"]
CMD ["apache2-foreground"]
