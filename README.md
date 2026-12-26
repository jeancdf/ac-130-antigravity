<img src="assets/icon.svg" width="64" height="64" alt="AC-130">

# AC-130 : Veille sur Saint-Val (Édition EO/IR réaliste)

Jeu navigateur **Three.js** d’appui aérien AC-130 (vue capteur EO/IR **WHOT / BHOT / TV** par shaders GLSL), entièrement autonome (**Three.js r170** dans `vendor/three.module.min.js`), en français, sans build ni installation.

## Lancer en local

```powershell
powershell -ExecutionPolicy Bypass -File .\serve.ps1
```

Puis ouvrez `http://127.0.0.1:8080/` dans un navigateur WebGL récent. Compatible **GitHub Pages**.

## Nouveautés majeures

- **Rendu capteur EO/IR authentique** ([thermal.js](src/thermal.js), [post.js](src/post.js)) : signatures thermiques infrarouges par matériau (`onBeforeCompile`), post-traitement HDR multi-taps (halation/bloom, contraste FLIR, unsharp, grain capteur, scanlines fines, vignettage), **WHOT** (blanc chaud), **BHOT** (noir chaud) et **TV couleur crépuscule doré**.
- **Ville française texturée & destructible** ([textures.js](src/textures.js), [terrain.js](src/terrain.js), [world.js](src/world.js)) : carte aérienne **2048×2048** (champs labourés, haies, voirie continue sans couture, place du marché, base militaire), **rivière sinueuse + 2 ponts en pierre**, **135+ bâtiments** avec façades fenêtrées, toits à deux pans, église à clocher, voitures garées, incendies fumants, **ombres douces dynamiques 2048×2048**, et **effondrement réel en gravats** ouvrant les lignes de vue.
- **Cinématique AC-130 lourde & gimbal stabilisé** ([aircraft.js](src/aircraft.js)) : altitude haute (`460 m`), orbite lente (~100 s/tour), nacelle stabilisée au sol (mode Pointer Lock centré + fallback curseur fluide), recentrage orbite sur le point visé (`C`), zoom continu molette (`1×` à `12×`).
- **Artillerie, impacts & contre-mesures** ([ballistics.js](src/ballistics.js), [projectiles.js](src/projectiles.js)) : obus lents brillants (`TdV 1,1s – 3,3s`), particules GPU organiques (colonne de terre déchiquetée, poussière asymétrique, mottes, flash thermique, cratères refroidissants), **lanceurs sol-air SAM** dès la vague 3 et **salves de leurres thermiques (`F`)**.
- **Unités 3D articulées & hordes** ([entities.js](src/entities.js)) : silhouettes animées (marche/course, posture coureur, arme portée, strobes IR alliés), blindés APC (déploiement de 4 rebelles), chars à tourelle avec plage moteur chaude, hélicoptères avec crash en spirale, camions SAM avec radar tournant.
- **Symbologie EO/IR militaire** ([hud.js](src/hud.js), [minimap.js](src/minimap.js), [audio.js](src/audio.js)) : traits blancs cernés de noir (inversés en BHOT), ruban de cap, horloge `REC`, coordonnées GPS, repères ETA des obus en vol, hitmarker `×`, alerte rouge SAM, carte tactique extensible (`M`), audio multicouche avec écho de vallée et économie en euros (`€`).

## Contrôles

| Action | Commande |
| --- | --- |
| Viser / Tirer | Souris / Clic gauche |
| Zoom continu / Paliers rapides | Molette / Clic droit |
| Changer de canon (25 / 40 / 105 mm) | `1` `2` `3` (`Maj + Molette`) |
| Basculer capteur (`WHOT` / `BHOT` / `TV`) | `V` |
| Recentrer l’orbite sur le point visé | `C` |
| Lâcher les leurres thermiques | `F` |
| Larguer une section alliée | `G`, puis clic au sol |
| Carte tactique agrandie / Déplacer orbite | `M` / Flèches ou clic carte |
| Serrer / élargir l’orbite | `Q` (`A`) / `E` |
| Monter / descendre | `Z` (`W`) / `S` |
| Retour à la base (RTB) | `B` |
| Son / Muet | `N` |
| Pause / Annuler largage | `Échap` ou `P` |

## Tests automatisés

```powershell
node tests/sim.test.mjs
```

Code, textures procédurales, shaders et effets sonores écrits spécifiquement pour ce projet. Aucun fichier ni asset copié.
