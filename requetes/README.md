# Requêtes SPARQL

Toutes les requêtes ont été testées le 28 novembre 2026 (1,6 à 2,8 s chacune sur Wikidata).

| Fichier | Point d'accès | Résultat |
| --- | --- | --- |
| `01_evenements_militaires.rq` | Wikidata | 1 166 événements (batailles, sièges, opérations militaires) |
| `02_violences_politiques.rq` | Wikidata | 142 événements |
| `03_diplomatie.rq` | Wikidata | 108 événements |
| `04_catastrophes.rq` | Wikidata | 94 événements |
| `05_mouvements_sociaux.rq` | Wikidata | 20 événements |
| `06_revoltes.rq` | Wikidata | 47 événements |
| `07_evenements_avec_bnf.rq` | Wikidata | 66 événements avec un identifiant BnF |
| `08_bnf_ouvrages.rq` | BnF | 8 ouvrages au plus sur un événement (exemple : bataille d'Auray) |
| `09_bnf_nombre_ouvrages.rq` | BnF | nombre total d'ouvrages sur cet événement |

Points d'accès :

- Wikidata : `https://query-next.wikidata.org/sparql` (interface : https://query-next.wikidata.org)
- BnF : `https://data.bnf.fr/sparql`

Pour tester une requête, copie le contenu du fichier dans l'interface et lance-la.

## Comment marche une requête de couche (01 à 06)

Les six requêtes de couche ont la même structure. Seule la liste `VALUES ?classe` change.

### 1. Les préfixes

```sparql
PREFIX wd:  <http://www.wikidata.org/entity/>
PREFIX wdt: <http://www.wikidata.org/prop/direct/>
```

Un préfixe est un raccourci d'URI. `wd:Q142` veut dire `http://www.wikidata.org/entity/Q142`, c'est-à-dire la France. `wdt:P17` est la propriété « pays ».

### 2. Les colonnes demandées

```sparql
SELECT ?coord ?titre ?texte ?lien ?image
```

Sgvizler2 lit les colonnes **dans cet ordre** pour dessiner la carte : un point (`POINT(longitude latitude)`), puis le titre, le texte, le lien et l'image de la fiche qui s'ouvre au clic.

Trois colonnes de plus, `?annee ?evenement ?idBnF`, servent à la version avancée (curseur temporel, lien vers la BnF). Sgvizler2 ne lit que les cinq premières et ignore les autres.

### 3. Les triplets de la sous-requête

```sparql
VALUES ?classe { wd:Q178561 wd:Q188055 wd:Q645883 }
```

`VALUES` donne une liste de valeurs possibles pour `?classe` : ici bataille, siège militaire, opération militaire.

```sparql
?e wdt:P31/wdt:P279* ?classe ;
```

Triplet « `?e` est une instance de (P31) `?classe` ». Le `/wdt:P279*` ajoute « ou d'un sous-type de `?classe` » : l'étoile veut dire zéro, un ou plusieurs sauts sur la propriété « sous-classe de » (P279). Une « bataille navale » est ainsi comptée comme une bataille.

```sparql
   wdt:P17 wd:Q142 .
```

Le `;` reprend le même sujet `?e` : « `?e` a pour pays (P17) la France (Q142) ».

```sparql
{ ?e wdt:P585 ?d } UNION { ?e wdt:P580 ?d }
```

Un événement a soit une date ponctuelle (P585), soit une date de début (P580). `UNION` accepte l'une ou l'autre.

```sparql
{ ?e wdt:P625 ?c }
UNION { ?e wdt:P276 ?lieu . ?lieu wdt:P625 ?c ; wdt:P17 wd:Q142 . }
```

C'est le cœur du projet. Un événement a rarement ses propres coordonnées (P625). En général il a un **lieu** (P276), et c'est le lieu qui a des coordonnées. Le second bloc fait ce saut dans le graphe : événement → lieu (P276) → coordonnées (P625). On exige en plus que le lieu soit en France (`?lieu wdt:P17 wd:Q142`) : sans cette condition, un événement qui a aussi un lieu à l'étranger pouvait être placé en Belgique ou en Suisse (par exemple les émeutes de 2023, dont un des lieux est la Belgique).

```sparql
FILTER(geof:longitude(?c) > -5.5 && ... )
```

Garde seulement les points situés dans un cadre autour de la France métropolitaine. Sans ce filtre, on récupère des opérations militaires françaises à l'étranger (le Mali, par exemple), les essais nucléaires en Polynésie et des coordonnées fausses.

```sparql
OPTIONAL { ?e wdt:P18 ?img }
```

`OPTIONAL` : on prend l'image (P18) si elle existe, sans écarter les événements qui n'en ont pas.

```sparql
GROUP BY ?e   avec   MIN(?c)  MIN(?d)  SAMPLE(?img)
```

Un événement peut avoir plusieurs lieux ou plusieurs dates, et ressortirait alors plusieurs fois. On regroupe par événement et on garde un seul point, la date la plus ancienne (`MIN(?d)`) et une image. Pour le point, on utilise `MIN(?c)` plutôt que `SAMPLE(?c)` : `SAMPLE` prend une valeur au hasard, et le point pouvait changer d'un chargement à l'autre ; `MIN` donne toujours le même.

### 4. Après la sous-requête

```sparql
OPTIONAL { ?articleFr schema:about ?e ; schema:isPartOf <https://fr.wikipedia.org/> }
OPTIONAL { ?articleEn schema:about ?e ; schema:isPartOf <https://en.wikipedia.org/> }
FILTER(BOUND(?articleFr) || BOUND(?articleEn))
```

On cherche l'article Wikipédia en français et en anglais qui parle de `?e` (`schema:about`). Le `FILTER` ne garde que les événements qui ont **au moins un des deux** : `BOUND` teste si une variable a reçu une valeur. Cela écarte les événements qui n'ont qu'une fiche Wikidata, sans aucune page pour s'informer (environ 350 événements écartés ; il en reste 1 577, soit 1 564 événements distincts).

```sparql
SERVICE wikibase:label { bd:serviceParam wikibase:language "fr,en" . ?e rdfs:label ?titre . }
```

Service propre à Wikidata : il récupère le nom de l'événement en français, ou en anglais à défaut.

```sparql
BIND(COALESCE(?articleFr, ?articleEn) AS ?lien)
```

`BIND` crée une nouvelle variable. `COALESCE` prend la première valeur qui existe : l'article en français, sinon l'article en anglais.

```sparql
BIND(IRI(CONCAT(REPLACE(STR(?imageOriginale), "^http:", "https:"), "?width=300")) AS ?image)
```

L'image de Wikimedia Commons est demandée en miniature de 300 pixels de large (paramètre `?width=300`) et en `https`, pour que les fiches se chargent vite.

## Le pont vers la BnF (07, 08 et 09)

1. `07_evenements_avec_bnf.rq` cherche dans Wikidata les événements qui ont un identifiant BnF (P268), et construit leur URI data.bnf.fr : `http://data.bnf.fr/ark:/12148/cb` + identifiant.
2. `08_bnf_ouvrages.rq` interroge **une autre base**, data.bnf.fr, avec cette URI : le triplet `?oeuvre dcterms:subject <URI>` trouve les ouvrages dont c'est le sujet. Elle s'arrête à 8 titres (`LIMIT 8`), ceux que la fiche affiche.
3. `09_bnf_nombre_ouvrages.rq` reprend la même condition avec `COUNT(*)` pour donner le nombre total d'ouvrages, sans tous les télécharger (la Révolution française en compte plus de 2 700).

Ce passage d'une base à l'autre par un identifiant commun est le principe du web de données liées.

## Limites connues des données

- Seulement 66 événements ont un identifiant BnF : l'enrichissement BnF ne concerne qu'une partie des fiches.
- Un même événement peut apparaître dans deux couches (le siège de Béziers de 1209 est à la fois un siège et un massacre) : 13 cas. La page avancée le compte une seule fois (total, recherche, liste d'un lieu) et affiche les pastilles de ses deux couches.
- Les années avant notre ère sont négatives et décalées d'un an : `-217` correspond à 218 av. J.-C. (il n'y a pas d'année zéro).
- Le point retenu pour un événement à plusieurs lieux est le même à chaque chargement (`MIN`), mais ce n'est pas forcément le lieu principal.
- Quelques événements ont leurs propres coordonnées hors de France alors que Wikidata leur donne la France comme pays (par exemple la bataille des Ardennes de 1914, en Belgique) : ce sont des erreurs ou des approximations des données, gardées telles quelles.
- Les territoires d'outre-mer sont exclus par le cadre géographique, et le cadre déborde un peu sur les pays voisins.
- La couche « Mouvements sociaux » ne garde que 20 manifestations : la plupart n'ont pas d'article Wikipédia.
