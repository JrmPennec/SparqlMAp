# Événements historiques en France

Objectif : Cartographier le web de données : plus de 1 500 événements, de l'Antiquité à aujourd'hui, interrogés en direct dans Wikidata et à la BnF.

[Voir le site en ligne](https://jrmpennec.github.io/SparqlMAp)

## Lancer le projet

Depuis le dossier du projet, lancer un petit serveur web :

```bash
python3 -m http.server 8001
```

puis ouvrir <http://localhost:8001/>. Ouvrir directement le fichier `index.html` dans le navigateur ne marche pas : les pages chargent les fichiers `.rq` et envoient des requêtes, ce que le navigateur bloque hors d'un serveur.

Les pages :

- `index.html` : page d'accueil ;
- `prototype.html` : version attendue TP (Sgvizler2) ;
- `avance.html` : version finale (Leaflet, frise, fiches, ouvrages BnF).

Les requêtes SPARQL sont expliquées ligne par ligne dans [requetes/README.md](requetes/README.md).

## Description de la démarche

### 1. La version attendue par le TP : construire les requêtes SPARQL

Le TP demandait de récupérer des données du web de données et de les projeter sur une carte avec Sgvizler2. Ici, le travail porte sur les requêtes SPARQL :

- **Le sujet :** les événements historiques en France (`?e wdt:P17 wd:Q142`), choisis après avoir compté les types les plus fréquents parmi les éléments situés en France.
- **Le chemin dans le graphe :** événement → lieu (`P276`) → coordonnées (`P625`), avec six couches d'événements grâce à `P31/P279*`.
- **Les filtres :** une date, un cadre autour de la France métropolitaine et au moins un article Wikipédia, avec une seule ligne par événement.
- **Le lien avec la BnF :** l'identifiant BnF (`P268`) mène à data.bnf.fr, où une seconde requête liste les ouvrages sur l'événement.
- **L'affichage :** Sgvizler2 dessine le résultat d'une requête sur la carte, une couche à la fois.

### 2. Une expérimentation : pousser le concept avec Claude Code

Dans un second temps, j'ai voulu voir jusqu'où on pouvait pousser le concept avec Claude Code. J'ai défini les fonctionnalités, le design et les corrections, Claude Code a écrit le code, et chaque version a été testée avant la suivante. La version finale ajoute les six couches superposées, une frise par siècle, une recherche, une fiche par événement et un fond de carte personnalisé. Côté SPARQL, voici ce qui a changé :

- **Des colonnes en plus :** les requêtes renvoient aussi l'année, l'identifiant Wikidata et l'identifiant BnF. Sgvizler2 les ignore, mais la frise, la recherche et la fiche les utilisent. Les mêmes fichiers `.rq` servent aux deux versions.
- **Des requêtes envoyées par la page elle-même :** la page envoie les six requêtes en parallèle et lit directement les résultats, sans passer par Sgvizler2.
- **La BnF interrogée en direct :** à l'ouverture d'une fiche, la page reprend la requête des ouvrages, remplace l'adresse d'exemple par celle de l'événement et l'envoie à data.bnf.fr. Une requête `COUNT` donne le total, et un `LIMIT 8` évite de télécharger des milliers de titres (2 749 pour la Révolution française).
- **Des points mieux placés :** quand un événement a plusieurs lieux, la requête ne garde que ceux situés en France (`?lieu wdt:P17 wd:Q142`), et `MIN` remplace `SAMPLE` pour que le point ne change pas d'un chargement à l'autre. On passe de 1 574 à 1 564 événements.
- **Les requêtes rendues visibles :** un panneau montre chaque requête réellement envoyée, avec son temps de réponse et son nombre de résultats, et permet de l'ouvrir dans l'éditeur de Wikidata ou de la BnF.

## Limites identifiées

- Les données de Wikidata sont inégales : certains événements n'ont pour lieu que « la France » entière, et quelques coordonnées sont fausses (la bataille des Ardennes de 1914 apparaît en Belgique).
- Seule une partie des événements a un identifiant BnF, et data.bnf.fr répond parfois lentement.
- Les années avant notre ère sont décalées d'un an, car il n'y a pas d'année zéro dans Wikidata.

## Technologies utilisées

- **Requêtes** : SPARQL ;
- **Données** : Wikidata (point d'accès QLever), data.bnf.fr, API de Wikipédia pour les résumés ;
- **Cartographie** : Sgvizler2 pour la version attendue TP, Leaflet pour la version finale ;
- **Fond de carte** : MapLibre, OpenFreeMap ;
- **Page web** : HTML, CSS, JavaScript, sans framework ;
- **Suivi du projet** : Git et GitHub, une branche par étape fusionnée par merge ou pull request ;
- **IA et agentique** : Claude, Claude Code.
