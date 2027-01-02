# Reverse proxy: the only container that publishes a port. Its configuration is part of the image.
FROM caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0
COPY infra/caddy/Caddyfile /etc/caddy/Caddyfile
# The public files of media.legarec.fr, served from here alone (no bucket since 11/12/2026).
COPY infra/media /srv/media
# The public website, www.legarec.fr (26/12/2026): what it serves, named one by one, never its notes nor the brand guide.
COPY apps/site/index.html apps/site/404.html apps/site/guides.css apps/site/robots.txt apps/site/sitemap.xml apps/site/*.png apps/site/favicon.ico /srv/site/
COPY apps/site/polices /srv/site/polices
COPY apps/site/facture-impayee /srv/site/facture-impayee
COPY apps/site/mise-en-demeure /srv/site/mise-en-demeure
COPY apps/site/penalites-de-retard /srv/site/penalites-de-retard
COPY apps/site/courrier-de-recouvrement /srv/site/courrier-de-recouvrement
COPY apps/site/recouvrement-garanti /srv/site/recouvrement-garanti
COPY apps/site/recouvrement-de-creances /srv/site/recouvrement-de-creances
COPY apps/site/lettre-davocat /srv/site/lettre-davocat
COPY apps/site/plateforme-outsourcee-de-recouvrement /srv/site/plateforme-outsourcee-de-recouvrement
COPY apps/site/prestations-de-recouvrement /srv/site/prestations-de-recouvrement
COPY apps/site/a-propos /srv/site/a-propos
COPY apps/site/articles /srv/site/articles
COPY apps/site/le-role-de-lintelligence-artificielle-dans-lanalyse-predictive-des-flux-de-tresorerie /srv/site/le-role-de-lintelligence-artificielle-dans-lanalyse-predictive-des-flux-de-tresorerie
COPY apps/site/optimisez-la-gestion-de-vos-creances-avec-notre-plateforme-outsourcee-de-recouvrement /srv/site/optimisez-la-gestion-de-vos-creances-avec-notre-plateforme-outsourcee-de-recouvrement
COPY apps/site/optimiser-la-gestion-du-poste-client-un-facteur-cle-de-la-rentabilite-de-votre-entreprise /srv/site/optimiser-la-gestion-du-poste-client-un-facteur-cle-de-la-rentabilite-de-votre-entreprise
COPY apps/site/le-recouvrement-garanti-une-solution-strategique-pour-optimiser-la-gestion-de-votre-poste-client /srv/site/le-recouvrement-garanti-une-solution-strategique-pour-optimiser-la-gestion-de-votre-poste-client
COPY apps/site/digitalisation-du-recouvrement /srv/site/digitalisation-du-recouvrement
# The page shown while a portal does not answer (mode maintenance, 12/12/2026), with the tokens of the brand.
COPY infra/caddy/maintenance /srv/maintenance
COPY packages/tokens/src/tokens.css /srv/maintenance/tokens.css
# The right to open a port under 1024 is not needed in a container, and would keep the program from starting without it.
# Certificates and their keys: a volume takes the owner of this folder the first time it is used.
RUN chown -R 10110:10110 /data /config && chmod 700 /data /config \
  && setcap -r /usr/bin/caddy
USER 10110:10110
EXPOSE 80 443 443/udp
CMD ["caddy", "run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile", "--envfile", "/run/secrets/caddy"]
