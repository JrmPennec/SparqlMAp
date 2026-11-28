# Fond de carte

La page avancée (`avance.html`) affiche un fond de carte **vectoriel** :

- **Tuiles** : [OpenFreeMap](https://openfreemap.org), gratuites et sans clé
  (source `https://tiles.openfreemap.org/planet`, schéma OpenMapTiles, données OpenStreetMap).
- **Affichage** : [MapLibre GL JS](https://maplibre.org) 5.24.1, intégré à Leaflet par le
  plugin `@maplibre/maplibre-gl-leaflet` 0.1.4. Leaflet garde tout le reste
  (points, frise, recherche, zone de la carte).
- **Style** : `style.json`, écrit pour ce projet à partir du style « dark » d'OpenFreeMap.

Comme les tuiles sont vectorielles, c'est le style qui choisit chaque couleur : la terre et
la mer ont donc **les mêmes couleurs à tous les niveaux de zoom** (ce n'était pas le cas avec
les images toutes faites d'Esri, dont le gris changeait selon le zoom).

## Ce que contient `style.json`

Un fichier JSON ne peut pas contenir de commentaires, d'où ce résumé. Les couches sont
dessinées dans cet ordre :

| Couche | Rôle | Couleur |
| --- | --- | --- |
| `terre` | fond de la carte (les terres) | `#1A2530` (ardoise, comme les panneaux) |
| `mer` | mers, lacs | `#10171E` (bleu nuit, plus sombre) |
| `cours-eau` | rivières et fleuves | `#16212B`, très discret |
| `autoroutes…`, `routes-principales…` | grands axes seulement | `#222E3B` à `#2A3846`, très discrets |
| `limites-departements` | à partir du zoom 7, en pointillés | `#2C3A47` |
| `limites-regions` | à partir du zoom 4 | `#3D4D5C` |
| `frontieres` | frontières de pays, nettes | `#6B7C8D` |
| `noms-…` | mers, villages, bourgs, villes, régions, pays | ivoire `#EAE5D9` (plus ou moins transparent selon l'importance), halo `#10171E` |

Volontairement **absents** : relief, végétation et occupation du sol (forêts, parcs, zones
urbaines), bâtiments, aéroports, voies ferrées, noms des routes.

Les noms sont **en français** quand OpenStreetMap le connaît :
`["coalesce", ["get", "name:fr"], ["get", "name"]]` (sinon le nom local).

La police est **Noto Sans** (Regular, Bold pour les pays, Italic pour les mers) : ce sont les
polices qu'OpenFreeMap sert au format attendu par MapLibre (`glyphs`). Inter, la police des
panneaux, n'y est pas disponible.

## Modifier le style

Changer une couleur dans `style.json` (clé `paint` de la couche voulue), puis recharger la page.
L'éditeur en ligne [Maputnik](https://maplibre.org/maputnik/) permet aussi d'ouvrir le fichier
et de voir les changements en direct.
