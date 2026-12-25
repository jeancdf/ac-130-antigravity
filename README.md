<img src="assets/icon.svg" width="64" height="64" alt="AC-130">

# AC-130 : Veille sur Saint-Val

Jeu navigateur **Three.js** original d’appui aérien AC-130 au-dessus de Saint-Val (campagne + quartier urbain + zone sûre), en français, sans build ni installation et entièrement autonome (**Three.js r170 vendored** dans `vendor/three.module.min.js`).

## Lancer en local

Sous Windows (PowerShell) :

```powershell
powershell -ExecutionPolicy Bypass -File .\serve.ps1
```

Puis ouvrez `http://127.0.0.1:8080/` dans un navigateur récent (WebGL).

Le dépôt est aussi directement compatible avec **GitHub Pages** (modules ES statiques, chemins relatifs).

## Fonctionnalités

- **1 carte hybride déterministe** : campagne vallonnée (fermes, granges, silos, champs, haies), quartier urbain (immeubles à étages, église à clocher, lampadaires) et **zone sûre** défendue par une garnison loyaliste.
- **5 vagues progressives** :
  1. Premiers foyers (zombies lents, coureurs, civils en fuite)
  2. La ville se vide (pression urbaine accrue)
  3. Mutants & éclaireurs rebelles (+ premier blindé léger)
  4. Coup d’État (chars rebelles, blindés légers, hélicoptères, horde)
  5. Assaut combiné final
- **3 canons AC-130** aux munitions strictement limitées :
  - `25 mm GAU-12/U` : cadence rapide, surchauffe, infanterie/coureurs
  - `40 mm Bofors L/60` : chargeur de 12, zone moyenne, blindés légers et détonation de proximité contre hélicoptères
  - `105 mm M102 Howitzer` : artillerie lourde, large souffle, décisive contre chars et mutants
- **Balistique réaliste jouable** : vitesse initiale propre au calibre, temps de vol visible (`TdV`), gravité, traînée quadratique, héritage partiel de vitesse de l’avion, dispersion légère, collision exacte sol + bâtiments AABB (avertissement `OBSTACLE` sur le réticule).
- **Optiques de visée** : `TV` couleur crépusculaire, `WHOT` (blanc chaud) et `BHOT` (noir chaud), zoom optique progressif (jusqu’à `9.0×` avec amélioration).
- **Largage de commandos (`G`)** : escouades alliées parachutées avec fusée verte et balise IR pulsante.
- **Retour à la base (`B`)** : tension risque/récompense entre rester accumuler des crédits (`CR`) et rentrer ravitailler/améliorer l’appareil pendant que le combat au sol continue en accéléré.
- **Mini-carte tactique interactive** : foyers de combat pulsants (« où ça se bat ») + clic pour déplacer le point d’orbite.
- **Audio synthétisé (Web Audio API)** : drone turbopropulseur, signatures sonores des 3 calibres, impacts, bips radio VHF, alerte tir ami (aucun fichier externe).

## Contrôles (bureau)

| Action | Touche / Souris |
|---|---|
| Viser / Tirer | Souris / Clic gauche |
| Changer de canon | `1` `2` `3` ou `Maj + Molette` |
| Zoom optique | Molette |
| Déplacer le point d’orbite | Flèches ou clic sur la mini-carte |
| Serrer / élargir l’orbite | `Q` / `E` |
| Monter / descendre | `Z` / `S` (ou `W` / `S`) |
| Basculer optique (`TV` / `WHOT` / `BHOT`) | `V` |
| Larguer une escouade alliée | `G`, puis clic au sol |
| Retour à la base (RTB) | `B` |
| Son / Muet | `M` |
| Pause / Annuler largage | `Échap` |

## Architecture

- `src/config.js` — constantes, armement, 10 archétypes d’unités, améliorations, vagues.
- `src/terrain.js` — hauteur de terrain, layout procédural déterministe, collisions rayon-AABB et raycast monde (JS pur).
- `src/ballistics.js` — solveur de visée balistique itératif, détection d’obstruction courbe, intégration physique et splash/armure (JS pur).
- `src/base.js` — crédits risque/récompense, boutique, améliorations et combat accéléré hors zone (JS pur).
- `src/waves.js` — orchestration des 5 vagues et accalmies (JS pur).
- `src/world.js` — scène Three.js crépusculaire et bascule optique `TV`/`WHOT`/`BHOT`.
- `src/aircraft.js` — orbite virage à gauche, caméra stabilisée, zoom et recul purement visuel.
- `src/projectiles.js` — traînées, explosions, ondes de choc, flashs poolés et cratères persistants.
- `src/entities.js` — modèles low-poly, strobes IR alliés et IA des 10 archétypes.
- `src/hud.js` / `src/minimap.js` / `src/audio.js` / `src/main.js` — HUD tactique, mini-carte interactive, audio et boucle principale.
- `tests/sim.test.mjs` — suite de tests automatisés headless des modules de simulation pure.

## Vérification automatisée

```powershell
node --test tests/sim.test.mjs
```

## Note d’originalité

Code, géométrie procédurale, interface et effets sonores écrits spécifiquement pour ce projet. Aucun asset copié d’un jeu commercial ou d’un fan game.
