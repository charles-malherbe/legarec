# Site vitrine Legarec

Site en HTML, CSS et JavaScript, sans build ni dépendance. L'accueil est dans `index.html` ; quatre guides et une page 404 l'accompagnent depuis le 29/12/2026, les services et les articles de l'ancien legarec.fr depuis le 02/01/2027.
Aperçu local : `python3 -m http.server 8000`, puis http://localhost:8000

## Fichiers
- `index.html` : toute la page. Chaque section a son `<style>` juste avant son HTML.
- `facture-impayee/`, `mise-en-demeure/`, `penalites-de-retard/`, `courrier-de-recouvrement/` : guides pour les moteurs de recherche, une page par dossier, sans script. `recouvrement-garanti/`, `recouvrement-de-creances/`, `lettre-davocat/`, `plateforme-outsourcee-de-recouvrement/`, `prestations-de-recouvrement/`, `a-propos/`, `articles/` et un dossier par article : contenu repris de l'ancien legarec.fr (WordPress), aux mêmes adresses. `404.html` : page introuvable. Leur style commun est `guides.css`.
- `embleme.png`, `embleme-negatif.png` : en-tête, bas de page et maquette.
- `logo-couleur.png` : lettre illustrée de l'accueil. `logo-negatif.png` : réserve, non utilisé.
- `filigrane.png` : fond de l'accueil. `favicon.ico` (onglet), `icone.png` (192 px, moteurs de recherche et Android) et `icone-apple.png` (180 px, iPhone) : les mêmes icônes que les portails, copiées de `packages/ui/src/marque` (02/01/2027) ; `scripts/site.test.ts` vérifie qu'elles restent identiques.
- `polices/` : Roboto et Poppins, avec leurs licences. Rien n'est chargé depuis un autre site.
- `partage.png` : image affichée quand le lien est partagé (1200 × 630, faite depuis l'accueil). `robots.txt`, `sitemap.xml` : moteurs de recherche.
- `docs/charte-graphique-legarec.pdf` : charte à respecter. Ne pas mettre `docs/` ni `CLAUDE.md` en ligne.

## Repères
- Coordonnées et mentions légales : lues dans l'API à l'ouverture (`GET /public/site`). L'objet `SITE`, au début du script en fin de page, garde les valeurs de secours. Un champ vide affiche « À compléter » (médiateur : ligne cachée).
- Le téléphone, l'e-mail, l'adresse et les mentions légales sont aussi écrits en dur dans le HTML, pour la page sans JavaScript, et dans la description lue par les moteurs de recherche (`application/ld+json`, dans l'en-tête) : chercher l'ancienne valeur dans tout le fichier. `scripts/site.test.ts` vérifie qu'ils disent la même chose que `SITE`.
- Mentions légales et confidentialité : `#mentions` et `#confidentialite`, affichées par `:target`.
- Espace créancier et espace paiement en avant (demande du 02/01/2027) : deux grands boutons dans le premier écran de l'accueil (`.acces`), une barre au-dessus de l'en-tête des autres pages (`.esp`, `guides.css`). Boutons simples : un nom et quelques mots, sans cadenas ni adresse (demande du 02/01/2027). Fonds, bordures et champs aux valeurs de `packages/tokens`.
- Menu replié derrière un bouton « Menu » jusqu'à 1240 px (77,5 em) ; sans JavaScript, il reste affiché et l'en-tête ne suit plus le défilement.
- Sans JavaScript : la classe `sj` cache ce qui ne peut pas marcher (calcul, formulaire), la classe `nj` montre le message qui le remplace.
- Tailles de texte en `rem` et largeurs des `@media` en `em` (02/01/2027) : la page suit la taille de texte choisie dans le navigateur. Texte courant de 17 à 18 px, secondaire de 15 à 16 px, jamais sous 13 px ; les pixels restent pour les espaces et les traits.
- Impression : règles `@media print` du premier `<style>` (fonds imprimés, questions dépliées, menu caché).
- « Confier cette créance » (estimation) reporte le montant et l'ancienneté dans le formulaire.
- En ligne, seuls les scripts dont l'empreinte est dans `infra/caddy/Caddyfile` s'exécutent. Après un changement de script, lancer `scripts/site.test.ts` et y recopier les empreintes. Pas d'attribut `onclick` ni de fichier d'un autre site.
- Un nouveau fichier du site s'ajoute aussi à `infra/docker/caddy.Dockerfile`.
- Ancien site : `legarec.fr/<page reprise>` mène à la même adresse sur www ; `/services`, `/contact` et `/bonjour-tout-le-monde` ont leur règle dans `infra/caddy/Caddyfile`. Un nouvel article s'ajoute à `articles/index.html` au lieu de l'accueil.
- Un nouveau guide s'ajoute à `sitemap.xml`, au pied de page des autres guides, à la section « Guides pratiques » de l'accueil, à `infra/ci/smoke.sh` et à `scripts/site.test.ts`. Titre de 65 caractères au plus, description de 160 au plus, sources officielles en fin de page. Après une correction, changer `dateModified`, et `lastmod` dans `sitemap.xml`.
- Moteurs de recherche : `espace.legarec.fr` est exclu ; de `partenaires` et `paiement`, seule la première page peut être trouvée (`X-Robots-Tag` dans `infra/caddy/Caddyfile`).
- Thème automatique (28/12/2026, comme les trois portails) : clair ou sombre selon l’appareil du visiteur, avec `light-dark()` ; pas de bouton.
- Un numéro qui n’est pas un téléphone n’a jamais l’air d’un lien : `format-detection: telephone=no` dans l’en-tête et règle `tcxspan` (extension 3CX du navigateur) du premier `<style>`. Les téléphones restent des liens `a[data-tel]`.
- Portails existants : partenaires.legarec.fr (créanciers), paiement.legarec.fr (débiteurs).

## Formulaire et réglages
- Réglages : espace.legarec.fr, Paramètres techniques › Site vitrine. L'identité du cabinet vient de Paramètres › Cabinet.
- Envoi : `POST /public/contact` de `https://api.legarec.fr` (`http://localhost:3000` en local), puis Resend vers l'adresse de réception. Aucune clé dans la page. `mailto:` seulement si l'envoi échoue.
- Les choix des listes et les longueurs des champs suivent `packages/contracts/src/site.ts` ; `scripts/site.test.ts` le vérifie.
- En local, ouvrir http://localhost:8000 (pas 127.0.0.1), seule origine acceptée par l'API de développement.

## Règles de la charte
- Marine #002B74 dominant, ardoise #5D7087 pour le texte secondaire, or #FCBE03 en accent, jamais en texte sur fond clair.
- Roboto pour tous les textes. Poppins Bold seulement pour le nom LEGAREC.
- Boutons et champs : coins de 8 px. Cartes : 12 px. Aucun texte sous 12 px.
- Pastilles pastel avec un mot. Violet réservé à l'IA et aux litiges.
- Montants : 48 200 € ou 13 547.25 €. Dates : 26/12/2026.
- Dire « créancier » et « débiteur ». Boutons qui commencent par un verbe. Ton courtois et ferme, jamais de menace.
- Logo jamais déformé, recoloré ou modifié.

## Décisions prises
- En-tête et bas de page : emblème et nom, sans « Cabinet de recouvrement ».
- Slogan : « Faire valoir vos droits, préserver vos relations. »
- Espace créancier présenté par une maquette HTML, sans légende, avec des sociétés anonymes (A à E). Ne pas y mettre de vrais noms.
- Paiement par chèque et virement seulement, jamais par carte (règle de l'application).
- Ne promettre au débiteur que ce que paiement.legarec.fr permet vraiment.
- Garantie d'encaissement (70 %) : mise en avant sur l'accueil (`.gge` dans le premier écran, section `#encaissement` avant les services, 02/01/2027), toujours suivie de « à concurrence de nos honoraires ». Ne pas reprendre de l'ancien site « seul organisme en France », « 90 % » ni « Voilier Group » (02/01/2027).
- Application et intelligence artificielle : section `#application` (02/01/2027). Ne dire que ce que `docs/ia.md` décrit : elle résume, classe, propose ; un collaborateur relit et valide toujours. Exemple fictif, en violet comme dans l'application.
- Pas de lien ni de bouton en double dans le corps d'une page (02/01/2027, vérifié par un test) ; le menu et le bas de page sont à part. « Accéder à mon dossier » reste dans « Régler un dossier », loin du premier écran.
- Téléphone, jusqu'à 560 px (02/01/2027) : les deux espaces côte à côte au-dessus des encadrés, aucun exemple illustré (canaux, espace créancier, IA) et aucun slogan, ni en haut ni en bas de page.
- Ne jamais inventer d'avis, de chiffres de résultats, de certifications ou d'effectif.

## Reste à faire
1. Saisir dans l'espace les valeurs « À compléter » : assurance, médiateur et durée dans Paramètres techniques › Site vitrine ; capital et hébergeur dans Paramètres › Cabinet.
2. Fait le 26/12/2026 : formulaire relié à l'API (voir « Formulaire et réglages »).
3. Fait le 26/12/2026 : polices hébergées avec le site, paragraphe « Cookies » à jour.
4. Fait le 26/12/2026 : URL canonique, Open Graph, `robots.txt`, `sitemap.xml`.
5. Fait le 26/12/2026 : assistant IA et dossiers de recouvrement dans la politique de confidentialité, avec les textes approuvés des portails (`packages/ui/src/PageLegale.tsx`). Les deux pages doivent dire la même chose.
6. À confirmer par le cabinet : numéro de TVA (calculé depuis le SIREN), compte bancaire dédié, assurance.
7. Faire relire les pages légales et la FAQ par un juriste.
8. Avant la mise en ligne : vérifier une réception réelle dans contact@legarec.fr (question 538).
9. Mise en ligne sur le VPS : étapes dans `docs/deploiement.md`, « Site vitrine » (déploiement, puis DNS de legarec.fr).
