// =====================================================================
// Page avancée : carte des événements + frise chronologique
//
// Principe :
//  1. on lit les 6 requêtes SPARQL du dossier requetes/ (les mêmes fichiers
//     que la version attendue TP, avec Sgvizler2) ;
//  2. on les envoie en direct à Wikidata ;
//  3. on place chaque résultat sur la carte (Leaflet) et dans la frise ;
//  4. au clic sur un point, on affiche une fiche et on interroge la BnF
//     (data.bnf.fr) pour lister les ouvrages sur l'événement.
// =====================================================================

const WIKIDATA = 'https://query-next.wikidata.org/sparql';
const BNF = 'https://data.bnf.fr/sparql';

// Les 6 couches : fichier de requête, nom affiché et pictogramme (tracé SVG)
const COUCHES = [
  { id: 'militaires',   nom: 'Événements militaires',   fichier: 'requetes/01_evenements_militaires.rq',
    icone: 'M4 4l16 16M20 4L4 20M3 17l4 4M17 21l4-4M7 3h-4v4M17 3h4v4' },
  { id: 'violences',    nom: 'Violences politiques',    fichier: 'requetes/02_violences_politiques.rq',
    icone: 'M12 3c3 5 6 8.5 6 12a6 6 0 0 1-12 0c0-3.5 3-7 6-12z' },
  { id: 'diplomatie',   nom: 'Diplomatie',              fichier: 'requetes/03_diplomatie.rq',
    icone: 'M20 3c-7 1-12 6-14 14l-2 4 4-2c8-2 13-7 12-16zM6 17l6-6' },
  { id: 'catastrophes', nom: 'Catastrophes',            fichier: 'requetes/04_catastrophes.rq',
    icone: 'M12 3l10 18H2L12 3zM12 10v5M12 18v.5' },
  { id: 'sociaux',      nom: 'Mouvements sociaux',      fichier: 'requetes/05_mouvements_sociaux.rq',
    icone: 'M5 21V3M5 4h12l-3 4 3 4H5' },
  { id: 'revoltes',     nom: 'Révoltes et révolutions', fichier: 'requetes/06_revoltes.rq',
    icone: 'M12 2c1 3 4 4 4 8a4 4 0 0 1-8 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 0-7zM10 15h4l-1 7h-2z' },
];

// La couleur de chaque couche est définie dans avance.css (variables --militaires, etc.)
const styleRacine = getComputedStyle(document.documentElement);
for (const c of COUCHES) {
  c.couleur = styleRacine.getPropertyValue('--' + c.id).trim();
  c.actif = true;       // couche visible ou masquée
  c.points = [];        // événements chargés
  c.etat = 'attente';   // attente, chargement, ok ou erreur
}
const AMBRE = '#F2C55C';

// Petits outils -------------------------------------------------------

// Protège un texte avant de l'insérer dans du HTML
function echapper(texte) {
  return String(texte).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

// Dessin SVG d'un pictogramme
function pictogramme(c) {
  return `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${c.icone}"/></svg>`;
}

// Années : Wikidata compte sans année zéro. L'année -217 correspond à 218 av. J.-C.
function texteAnnee(a) {
  return a <= 0 ? (1 - a) + ' av. J.-C.' : String(a);
}

// Numéro du siècle d'une année (négatif avant J.-C.) : 1789 -> 18, -51 (52 av. J.-C.) -> -1
function siecleDe(a) {
  return a >= 1 ? Math.ceil(a / 100) : -Math.ceil((1 - a) / 100);
}

// Première année d'un siècle : 18 -> 1701, -1 -> -99 (100 av. J.-C.)
function debutSiecle(n) {
  return n > 0 ? 100 * (n - 1) + 1 : 1 + 100 * n;
}

// Écriture en chiffres romains (pour les siècles)
function romain(n) {
  const t = [[10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  let s = '';
  for (const [v, l] of t) while (n >= v) { s += l; n -= v; }
  return s;
}
function texteSiecle(n) {
  return n > 0 ? romain(n) + (n === 1 ? 'er' : 'e') : romain(-n) + (n === -1 ? 'er' : 'e') + ' av.';
}

// Lit un fichier de requête du dossier requetes/ (erreur claire si le fichier manque)
async function lireFichier(chemin) {
  // no-cache : le navigateur revérifie le fichier, pour ne jamais utiliser une ancienne version d'une requête
  const reponse = await fetch(chemin, { cache: 'no-cache' });
  if (!reponse.ok) throw new Error(`Fichier ${chemin} introuvable (${reponse.status})`);
  return reponse.text();
}

// ---------------------------------------------------------------------
// Journal des requêtes : chaque requête envoyée par la page y est notée
// (nom, service, état, durée, nombre de résultats, texte exact envoyé).
// Le panneau « Requêtes SPARQL » l'affiche.
// ---------------------------------------------------------------------
const journal = [];
function noter(entree) {
  entree.id = journal.length;
  entree.debut = performance.now();
  entree.etat = 'en cours';
  journal.push(entree);
  journalChange(entree);
  return entree;
}
function terminer(entree, etat, details) {
  Object.assign(entree, details, { etat, duree: Math.round(performance.now() - entree.debut) });
  journalChange(entree);
}
let journalChange = () => {};   // remplacée plus bas par la mise à jour du panneau

// Envoie une requête SPARQL en POST (les requêtes sont trop longues pour une URL).
// Toutes les requêtes SPARQL de la page passent par ici, pour être notées dans le journal.
async function envoyerSparql(nom, pointAcces, texte) {
  const entree = noter({ type: 'sparql', nom, pointAcces, texte });
  try {
    const reponse = await fetch(pointAcces, {
      method: 'POST',
      headers: { 'Accept': 'application/sparql-results+json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ query: texte }),
    });
    if (!reponse.ok) throw Object.assign(new Error('Réponse ' + reponse.status), { code: reponse.status });
    const lignes = (await reponse.json()).results.bindings;
    terminer(entree, 'réussie', { lignes: lignes.length });
    return lignes;
  } catch (erreur) {
    terminer(entree, 'erreur', { code: erreur.code || 'réseau' });
    throw erreur;
  }
}

// =====================================================================
// La carte
// =====================================================================

// Zone couverte par les requêtes. Elle doit correspondre au FILTER des
// fichiers requetes/01..06 (cadre de la France métropolitaine).
// C'est le seul endroit où elle est définie.
const ZONE = { ouest: -5.5, est: 9.8, sud: 41.2, nord: 51.2 };

// zoomSnap 0,25 : niveaux de zoom par quarts, pour que le dézoom maximal
// colle au plus près de la zone (avec des niveaux entiers, le palier suivant
// montrerait presque toute l'Europe).
const carte = L.map('carte', { zoomControl: false, preferCanvas: true, zoomSnap: 0.25, zoomDelta: 0.5, wheelPxPerZoomLevel: 120 });

// Règle la carte sur une zone : vue de départ, bords qu'on ne peut pas dépasser
// en faisant glisser, et dézoom maximal (toute la zone à l'écran, pas plus).
// Elle est rappelée quand la taille de la fenêtre change.
let zoneActive = null;
function appliquerZone(zone, recentrer = true) {
  zoneActive = zone;
  const cadre = L.latLngBounds([zone.sud, zone.ouest], [zone.nord, zone.est]);
  carte.setMaxBounds(cadre.pad(0.10));         // petite marge de 10 % autour de la zone
  carte.options.maxBoundsViscosity = 1;        // bord « dur » : impossible de sortir de la zone
  // La frise cache le bas de l'écran : on compte sa hauteur pour que toute la zone
  // reste visible au-dessus d'elle (sinon la Corse serait cachée au dézoom maximal).
  const hauteurFrise = document.getElementById('frise').offsetHeight + 16;
  // Niveau où toute la zone tient dans la partie visible (arrondi vers le bas)
  const zoomMin = carte.getBoundsZoom(cadre, false, L.point(0, hauteurFrise));
  carte.setMinZoom(zoomMin);                   // la molette, le pincement et le bouton « − » s'arrêtent là
  if (recentrer) carte.fitBounds(cadre, { paddingBottomRight: [0, hauteurFrise] });
  else if (carte.getZoom() < zoomMin) carte.setZoom(zoomMin);
}
appliquerZone(ZONE);
// Sur un autre écran (rotation du téléphone, fenêtre redimensionnée), on recalcule le dézoom maximal
window.addEventListener('resize', () => appliquerZone(zoneActive, false));
L.control.zoom({ position: 'topright' }).addTo(carte);
// Fond de carte : tuiles vectorielles OpenFreeMap (gratuites, sans clé), dessinées par
// MapLibre GL avec notre propre style (fond/style.json) aux couleurs des panneaux :
// mêmes couleurs à tous les zooms, pas de relief ni de végétation, noms en français.
L.maplibreGL({
  style: 'fond/style.json',
  // Crédits affichés en bas à droite (remplacent ceux fournis par les tuiles, en anglais)
  attributionControl: { customAttribution: '© <a href="https://openfreemap.org">OpenFreeMap</a> · © <a href="https://www.openmaptiles.org/">OpenMapTiles</a> · Données © les contributeurs d\'<a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · Événements <a href="https://www.wikidata.org">Wikidata</a>, <a href="https://data.bnf.fr">BnF</a>' },
}).addTo(carte);

// Anneau ambre autour du point sélectionné
const anneau = L.circleMarker([0, 0], { radius: 10, color: AMBRE, weight: 2.5, fill: false, interactive: false });

// =====================================================================
// Panneau des couches
// =====================================================================

const liste = document.getElementById('listeCouches');
for (const c of COUCHES) {
  const el = document.createElement('div');
  el.className = 'couche';
  el.style.setProperty('--c', c.couleur);
  el.setAttribute('role', 'switch');
  el.setAttribute('aria-checked', 'true');
  el.tabIndex = 0;
  el.innerHTML = `<span class="icone">${pictogramme(c)}</span><span class="nom">${c.nom}</span><span class="nb"></span>`;
  // Clic (ou Entrée / Espace) : afficher ou masquer la couche
  const basculer = () => {
    c.actif = !c.actif;
    el.classList.toggle('off', !c.actif);
    el.setAttribute('aria-checked', String(c.actif));
    rafraichir();
  };
  el.addEventListener('click', e => { if (!e.target.closest('.reessayer')) basculer(); });
  el.addEventListener('keydown', e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); basculer(); } });
  c.el = el;
  liste.appendChild(el);
}

// Sur téléphone, le panneau des couches se replie
const panneauCouches = document.getElementById('couches');
document.getElementById('replierCouches').addEventListener('click', e => {
  const replie = panneauCouches.classList.toggle('replie');
  e.currentTarget.setAttribute('aria-expanded', String(!replie));
});
// (aussi sur un écran peu haut : téléphone en paysage)
if (matchMedia('(max-width: 820px), (max-height: 500px)').matches) panneauCouches.classList.add('replie');

// Le panneau des couches et les boutons de zoom (sur petit écran) se placent juste
// sous l'en-tête, dont la hauteur varie (titre sur une ou deux lignes, etc.)
function placerAutourDesPanneaux() {
  const entete = document.querySelector('header');
  document.documentElement.style.setProperty('--bas-entete', (entete.offsetTop + entete.offsetHeight + 8) + 'px');
  // Les crédits de la carte (en bas à droite) se placent au-dessus de la frise
  const frise = document.getElementById('frise');
  document.documentElement.style.setProperty('--haut-frise', (innerHeight - frise.getBoundingClientRect().top + 4) + 'px');
}
placerAutourDesPanneaux();
document.fonts.ready.then(placerAutourDesPanneaux);   // les polices du titre peuvent changer sa hauteur
window.addEventListener('resize', placerAutourDesPanneaux);

// Met à jour le compteur (ou l'état de chargement) d'une couche
function afficherEtatCouche(c, nbPeriode) {
  const zone = c.el.querySelector('.nb');
  c.el.classList.toggle('erreur', c.etat === 'erreur');
  if (c.etat === 'chargement' || c.etat === 'attente') zone.innerHTML = '<span class="chargement" title="Chargement"></span>';
  else if (c.etat === 'erreur') {
    zone.innerHTML = '<button type="button" class="reessayer">Erreur · réessayer</button>';
    zone.querySelector('button').onclick = () => chargerCouche(c);
  } else zone.textContent = nbPeriode;
}

// =====================================================================
// Chargement des données
// =====================================================================

async function chargerCouche(c, essai = 1) {
  c.etat = 'chargement';
  afficherEtatCouche(c);
  try {
    // 1. lire le fichier .rq ; 2. l'envoyer à Wikidata
    const requete = await lireFichier(c.fichier);
    const lignes = await envoyerSparql(c.nom, WIKIDATA, requete);

    // 3. transformer chaque ligne de résultat en point
    c.points = [];
    for (const r of lignes) {
      // ?coord est du texte « POINT(longitude latitude) » (majuscules ou non selon le serveur)
      const m = /point\(\s*([-\d.eE]+)\s+([-\d.eE]+)\s*\)/i.exec(r.coord.value);
      if (!m || !r.annee) continue;
      const p = {
        couche: c,
        lat: +m[2], lon: +m[1],
        annee: +r.annee.value,
        // Les libellés Wikidata commencent souvent par une minuscule (« bataille d'Auray »)
        titre: r.titre ? r.titre.value.charAt(0).toUpperCase() + r.titre.value.slice(1) : 'Sans titre',
        lien: r.lien && r.lien.value,
        image: r.image && r.image.value,
        evenement: r.evenement && r.evenement.value,
        idBnF: r.idBnF && r.idBnF.value,
      };
      // Lieu imprécis : Wikidata donne seulement « France » comme lieu,
      // le point tombe alors au centre du pays (longitude 2, latitude 47).
      p.lieuImprecis = p.lon === 2 && p.lat === 47;
      // Le point : un disque plein avec un large contour transparent qui fait un halo.
      // Si le lieu est imprécis, on dessine un anneau creux.
      p.marqueur = L.circleMarker([p.lat, p.lon], p.lieuImprecis
        ? { radius: 5, weight: 2, color: c.couleur, opacity: .95, fillColor: c.couleur, fillOpacity: 0 }
        : { radius: 3.5, weight: 4, color: c.couleur, opacity: .22, fillColor: c.couleur, fillOpacity: .95 })
        // Infobulle calculée au survol : « N événements ici » si le point est partagé
        .bindTooltip(() => texteInfobulle(p), { direction: 'top', offset: [0, -6] })
        .on('click', () => clicSurPoint(p));
      c.points.push(p);
    }
    c.etat = 'ok';
  } catch (erreur) {
    console.error(c.nom, erreur);
    // Wikidata limite le nombre de requêtes simultanées : on réessaie une fois automatiquement
    if (essai === 1) { await new Promise(r => setTimeout(r, 2500)); return chargerCouche(c, 2); }
    c.etat = 'erreur';
  }
  regrouperParLieu();
  ajusterDomaine();
  rafraichir();
}

// ---------------------------------------------------------------------
// Points superposés : plusieurs événements ont exactement les mêmes
// coordonnées (souvent le lieu « Paris » ou « France »). On les regroupe
// pour pouvoir tous les proposer au clic.
// ---------------------------------------------------------------------

function regrouperParLieu() {
  const groupes = new Map();
  const parEvenement = new Map();
  for (const c of COUCHES) for (const p of c.points) {
    const cle = p.lat + ',' + p.lon;
    if (!groupes.has(cle)) groupes.set(cle, []);
    groupes.get(cle).push(p);
    p.groupe = groupes.get(cle);   // tous les événements du même lieu
    // Un même événement (même identifiant Wikidata) peut être dans deux couches,
    // par exemple un siège qui est aussi un massacre : p.memes relie ses copies.
    const id = p.evenement || p;
    if (!parEvenement.has(id)) parEvenement.set(id, []);
    parEvenement.get(id).push(p);
    p.memes = parEvenement.get(id);
  }
}

// Garde un seul exemplaire de chaque événement (le premier rencontré)
function sansDoublons(points) {
  const vus = new Set();
  return points.filter(p => {
    const id = p.evenement || p;
    if (vus.has(id)) return false;
    vus.add(id);
    return true;
  });
}

// Couches visibles d'un événement (une ou deux) : pour les pastilles de couleur
function couchesVisibles(p) {
  return p.memes.filter(estVisible).map(m => m.couche);
}
function pastilles(p) {
  return couchesVisibles(p).map(c => `<span class="pastille" style="background:${c.couleur};color:${c.couleur}" title="${c.nom}"></span>`).join('');
}

// Un événement est dans la période si son année est entre debut et fin (inclus)
function dansPeriode(p) {
  return p.annee >= debut && p.annee <= fin;
}
// Un événement est visible si sa couche est cochée et son année dans la période.
// C'est la seule règle de visibilité : carte, compteurs, recherche et listes l'utilisent.
function estVisible(p) {
  return p.couche.actif && dansPeriode(p);
}

// Événements visibles au même endroit que p (p compris), chacun une seule fois,
// du plus ancien au plus récent
function visiblesIci(p) {
  return sansDoublons(p.groupe.filter(estVisible)).sort((a, b) => a.annee - b.annee);
}

function texteInfobulle(p) {
  const ici = visiblesIci(p);
  if (ici.length > 1) return `${ici.length} événements ici`;
  return `${echapper(p.titre)} · ${texteAnnee(p.annee)}`;
}

// Clic sur un point : la fiche de l'événement, ou la liste s'il y en a plusieurs ici
function clicSurPoint(p) {
  const ici = visiblesIci(p);
  if (ici.length > 1) afficherListeLieu(ici);
  else choisir(p);
}

// =====================================================================
// Période choisie et mise à jour de l'affichage
// =====================================================================

let siecleMin = -3;                    // premier siècle de la frise (ajusté aux données)
const SIECLE_MAX = 21;
let debut = debutSiecle(siecleMin);    // période affichée (années incluses)
let fin = 2100;
let toutesEpoques = true;

// Élargit la frise si un événement est plus ancien que le IIIe siècle av. J.-C.
function ajusterDomaine() {
  let plusAncien = Infinity;
  for (const c of COUCHES) for (const p of c.points) plusAncien = Math.min(plusAncien, p.annee);
  if (plusAncien === Infinity) return;
  siecleMin = Math.min(-3, siecleDe(plusAncien));
  if (toutesEpoques) debut = debutSiecle(siecleMin);
}

// Affiche les points de la période et des couches actives, puis redessine la frise
function rafraichir() {
  const visibles = new Set();   // identifiants des événements affichés (sans doublons)
  for (const c of COUCHES) {
    let nbPeriode = 0;
    for (const p of c.points) {
      if (dansPeriode(p)) nbPeriode++;   // le compteur de la couche ignore la case cochée
      const visible = estVisible(p);
      if (visible) visibles.add(p.evenement || p);
      if (visible && !carte.hasLayer(p.marqueur)) p.marqueur.addTo(carte);
      if (!visible && carte.hasLayer(p.marqueur)) carte.removeLayer(p.marqueur);
    }
    afficherEtatCouche(c, nbPeriode);
  }
  document.getElementById('nbAffiches').textContent = visibles.size;
  document.getElementById('periodeTexte').textContent = toutesEpoques
    ? 'Toutes les époques'
    : `« ${texteAnnee(debut)} – ${texteAnnee(fin)} »`;
  document.querySelectorAll('#periodes button').forEach(b =>
    b.classList.toggle('actif', b.dataset.tout ? toutesEpoques : (!toutesEpoques && +b.dataset.d === debut && +b.dataset.f === fin)));
  dessinerFrise();
  // Si la liste de suggestions est ouverte, elle suit les filtres
  if (!document.getElementById('suggestions').hidden) mettreAJourSuggestions();
}

function choisirPeriode(d, f) {
  toutesEpoques = false;
  debut = Math.round(d);
  fin = Math.round(f);
  rafraichir();
}
function toutAfficher() {
  toutesEpoques = true;
  debut = debutSiecle(siecleMin);
  fin = 2100;
  rafraichir();
}

// =====================================================================
// La frise : un histogramme empilé, une barre par siècle
// =====================================================================

const svg = document.getElementById('histo');
const NS = 'http://www.w3.org/2000/svg';
const MARGE = 10;

// Liste des siècles affichés, sans siècle « zéro » : ..., -2, -1, 1, 2, ...
function listeSiecles() {
  const s = [];
  for (let n = siecleMin; n <= SIECLE_MAX; n++) if (n !== 0) s.push(n);
  return s;
}

// Position horizontale (0 à 1) d'une année sur la frise
function positionDe(annee, siecles) {
  const n = Math.max(siecleMin, Math.min(SIECLE_MAX, siecleDe(annee)));
  const i = siecles.indexOf(n);
  const fraction = Math.min(1, Math.max(0, (annee - debutSiecle(n)) / 100));
  return (i + fraction) / siecles.length;
}

// Année correspondant à une position (0 à 1) sur la frise
function anneeDe(x, siecles) {
  x = Math.max(0, Math.min(1, x));
  const v = x * siecles.length;
  const i = Math.min(siecles.length - 1, Math.floor(v));
  return Math.round(debutSiecle(siecles[i]) + (v - i) * 100);
}

function ajouter(nom, attributs, parent) {
  const e = document.createElementNS(NS, nom);
  for (const k in attributs) e.setAttribute(k, attributs[k]);
  parent.appendChild(e);
  return e;
}

function dessinerFrise() {
  const siecles = listeSiecles();
  const W = svg.clientWidth - 2 * MARGE, H = svg.clientHeight, haut = 12, bas = H - 22;
  if (W <= 0) return;
  svg.innerHTML = `<defs><filter id="lueur"><feGaussianBlur stdDeviation="3"/>
    <feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>`;
  const g = ajouter('g', { transform: `translate(${MARGE},0)` }, svg);
  const largeur = W / siecles.length;

  // Zone sélectionnée
  const xd = positionDe(debut, siecles) * W, xf = positionDe(fin, siecles) * W;
  ajouter('rect', { x: xd, y: 2, width: Math.max(2, xf - xd), height: bas - 2, rx: 8,
    fill: 'rgba(234,229,217,.08)', stroke: 'rgba(234,229,217,.35)' }, g);

  // Comptage : nombre d'événements par siècle et par couche active
  const compte = new Map();
  const distincts = new Map();   // siècle -> identifiants des événements (sans doublons)
  for (const c of COUCHES) if (c.actif) for (const p of c.points) {
    const n = siecleDe(p.annee);
    if (!compte.has(n)) { compte.set(n, {}); distincts.set(n, new Set()); }
    compte.get(n)[c.id] = (compte.get(n)[c.id] || 0) + 1;
    distincts.get(n).add(p.evenement || p);
  }
  let max = 1;
  for (const parCouche of compte.values()) max = Math.max(max, Object.values(parCouche).reduce((a, b) => a + b, 0));

  siecles.forEach((n, i) => {
    const x = i * largeur;
    const parCouche = compte.get(n) || {};
    // La barre est « dans la période » si le siècle touche la sélection
    const dedans = debutSiecle(n) + 99 >= debut && debutSiecle(n) <= fin;
    // Barres empilées ; racine carrée pour que les petits nombres restent visibles
    let cumul = 0, y = bas;
    for (const c of COUCHES) {
      const v = parCouche[c.id];
      if (!v) continue;
      cumul += v;
      const y2 = bas - Math.sqrt(cumul / max) * (bas - haut - 6);
      ajouter('rect', { x: x + 2, y: y2, width: Math.max(1, largeur - 4), height: y - y2,
        fill: c.couleur, opacity: dedans ? .95 : .22 }, g);
      y = y2;
    }
    const totalSiecle = distincts.has(n) ? distincts.get(n).size : 0;
    const bulle = ajouter('title', {}, ajouter('rect', { x, y: 0, width: largeur, height: bas, fill: 'transparent' }, g));
    bulle.textContent = `${texteSiecle(n)} siècle : ${totalSiecle} événement${totalSiecle > 1 ? 's' : ''}`;
    // Graduation et nom du siècle (un sur deux, ou moins, si la place manque)
    ajouter('line', { x1: x, x2: x, y1: bas, y2: bas + 4, stroke: 'rgba(234,229,217,.4)' }, g);
    if (i % Math.ceil(38 / largeur) === 0) {
      const t = ajouter('text', { x: x + largeur / 2, y: H - 4, 'text-anchor': 'middle' }, g);
      t.textContent = texteSiecle(n);
    }
  });
  ajouter('line', { x1: 0, x2: W, y1: bas, y2: bas, stroke: 'rgba(234,229,217,.35)' }, g);

  // Les deux poignées lumineuses
  for (const [x, quoi] of [[xd, 'debut'], [xf, 'fin']]) {
    ajouter('line', { x1: x, x2: x, y1: 2, y2: bas, stroke: AMBRE, 'stroke-width': 1.5 }, g);
    ajouter('circle', { cx: x, cy: bas, r: 7, fill: '#FFF3D0', filter: 'url(#lueur)', class: 'poignee', 'data-quoi': quoi }, g);
  }
}

// Cliquer-glisser sur la frise : choisir une période, ou déplacer une poignée
let glisse = null;
function positionPointeur(e) {
  return (e.clientX - svg.getBoundingClientRect().left - MARGE) / (svg.clientWidth - 2 * MARGE);
}
svg.addEventListener('pointerdown', e => {
  arreterLecture();
  const siecles = listeSiecles();
  const quoi = e.target.getAttribute('data-quoi');
  glisse = quoi ? { mode: quoi, siecles } : { mode: 'nouveau', siecles, depart: anneeDe(positionPointeur(e), siecles) };
  svg.setPointerCapture(e.pointerId);
});
svg.addEventListener('pointermove', e => {
  if (!glisse) return;
  const a = anneeDe(positionPointeur(e), glisse.siecles);
  if (glisse.mode === 'debut') choisirPeriode(Math.min(a, fin - 1), fin);
  else if (glisse.mode === 'fin') choisirPeriode(debut, Math.max(a, debut + 1));
  else {
    glisse.bouge = true;
    // Nouvelle sélection : elle s'aligne sur des siècles entiers
    const n1 = siecleDe(Math.min(glisse.depart, a)), n2 = siecleDe(Math.max(glisse.depart, a));
    choisirPeriode(debutSiecle(n1), debutSiecle(n2) + 99);
  }
});
svg.addEventListener('pointerup', e => {
  // Un simple clic (sans glisser) sélectionne le siècle cliqué
  if (glisse && glisse.mode === 'nouveau' && !glisse.bouge) {
    const n = siecleDe(glisse.depart);
    choisirPeriode(debutSiecle(n), debutSiecle(n) + 99);
  }
  glisse = null;
});

// Raccourcis de périodes
const PERIODES = [
  ['Antiquité', -799, 476]   /* -799 = 800 av. J.-C. (pas d'an 0) */, ['Moyen Âge', 476, 1492], ['Époque moderne', 1492, 1789],
  ['Révolution et Empire', 1789, 1815], ['XIXe', 1815, 1914], ['Guerres mondiales', 1914, 1945], ['Depuis 1945', 1945, 2100],
];
const zonePeriodes = document.getElementById('periodes');
const boutonTout = document.createElement('button');
boutonTout.type = 'button'; boutonTout.textContent = 'Tout'; boutonTout.dataset.tout = '1';
boutonTout.onclick = () => { arreterLecture(); toutAfficher(); };
zonePeriodes.appendChild(boutonTout);
for (const [nom, d, f] of PERIODES) {
  const b = document.createElement('button');
  b.type = 'button'; b.textContent = nom; b.dataset.d = d; b.dataset.f = f;
  b.onclick = () => { arreterLecture(); choisirPeriode(d, f); };
  zonePeriodes.appendChild(b);
}

// Lecture : une fenêtre de 50 ans qui avance de 5 ans toutes les 120 ms
let minuterie = null;
const boutonLecture = document.getElementById('lecture');
function arreterLecture() {
  clearInterval(minuterie);
  minuterie = null;
  boutonLecture.textContent = '▶ Lecture';
}
boutonLecture.onclick = () => {
  if (minuterie) return arreterLecture();
  boutonLecture.textContent = '⏸ Pause';
  // On repart du début de la période choisie, ou de l'an 1000 si tout est affiché
  let d = toutesEpoques || fin >= 2025 ? 1000 : debut;
  choisirPeriode(d, d + 49);
  minuterie = setInterval(() => {
    d += 5;
    if (d + 49 > 2030) return arreterLecture();
    choisirPeriode(d, d + 49);
  }, 120);
};

// =====================================================================
// Fiche « Focus » au clic sur un point
// =====================================================================

const fiche = document.getElementById('fiche');
let selection = null;   // sert à ignorer les réponses arrivées après un autre clic

// Liste des événements visibles à un même endroit
function afficherListeLieu(ici) {
  selection = null;
  const lieu = ici[0];
  anneau.setLatLng([lieu.lat, lieu.lon]).addTo(carte);
  fiche.innerHTML = `
    <div class="entete"><span>Focus</span><button id="fermer" type="button" aria-label="Fermer la fiche">×</button></div>
    <div class="corps">
      <h3>${ici.length} événements à cet endroit</h3>
      ${lieu.lieuImprecis ? '<div class="imprecis">Lieu imprécis : la France entière</div>' : ''}
      <ul class="listeLieu">
        ${ici.map((p, i) => `<li><button type="button" data-i="${i}">
          <span class="pastilles">${pastilles(p)}</span>
          <span class="titreSugg">${echapper(p.titre)}</span>
          <span class="anneeSugg">${texteAnnee(p.annee)}</span></button></li>`).join('')}
      </ul>
    </div>`;
  fiche.classList.add('ouverte');
  document.getElementById('fermer').onclick = fermerFiche;
  fiche.querySelectorAll('.listeLieu button').forEach(b => b.onclick = () => choisir(ici[+b.dataset.i]));
}

// Fiche d'un événement précis. On sélectionne l'objet de l'événement lui-même
// (donc son identifiant Wikidata), jamais un point retrouvé par sa position.
function choisir(p) {
  selection = p;
  anneau.setLatLng([p.lat, p.lon]).addTo(carte);
  // Le marqueur choisi passe au premier plan, devant ceux qui sont au même endroit
  if (carte.hasLayer(p.marqueur)) p.marqueur.bringToFront();
  const c = p.couche;
  const anglais = p.lien && p.lien.includes('en.wikipedia');
  const ici = visiblesIci(p);
  fiche.innerHTML = `
    <div class="entete"><span>Focus</span><button id="fermer" type="button" aria-label="Fermer la fiche">×</button></div>
    ${p.image ? `<img class="gravure" src="${echapper(p.image)}" alt="" onerror="this.remove()">` : ''}
    <div class="corps">
      ${[...new Set(p.memes.map(m => m.couche))].map(k => `<span class="etiquette" style="--c:${k.couleur}">${pictogramme(k)} ${k.nom}</span>`).join(' ')}
      <h3>${echapper(p.titre)}</h3>
      <div class="annee">${texteAnnee(p.annee)} · ${texteSiecle(siecleDe(p.annee))} siècle</div>
      ${p.lieuImprecis ? '<div class="imprecis">Lieu imprécis : la France entière</div>' : ''}
      ${ici.length > 1 ? `<button type="button" class="retourLieu" id="retourLieu">↩ ${ici.length} événements à cet endroit</button>` : ''}
      <p class="resume" id="resume"></p>
      <div class="liens">
        ${p.lien ? `<a href="${echapper(p.lien)}" target="_blank" rel="noopener">Wikipédia${anglais ? ' (anglais)' : ''} ↗</a>` : ''}
        ${p.evenement ? `<a href="${echapper(p.evenement)}" target="_blank" rel="noopener">Wikidata ↗</a>` : ''}
      </div>
      <div class="bnf" id="bnf"></div>
    </div>`;
  fiche.classList.add('ouverte');
  document.getElementById('fermer').onclick = fermerFiche;
  if (ici.length > 1) document.getElementById('retourLieu').onclick = () => afficherListeLieu(ici);
  chargerResume(p);
  chargerOuvragesBnF(p);
}

function fermerFiche() {
  fiche.classList.remove('ouverte');
  carte.removeLayer(anneau);
  selection = null;
}
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if (!panneauRequetes.hidden) fermerPanneauRequetes();
  else fermerFiche();
});

// Résumé : les premières lignes de l'article Wikipédia (API REST de Wikipédia)
async function chargerResume(p) {
  const zone = document.getElementById('resume');
  if (!p.lien || !p.lien.includes('wikipedia.org/wiki/')) return;
  try {
    const url = new URL(p.lien);
    const titre = decodeURIComponent(url.pathname.split('/wiki/')[1]);
    const adresse = `https://${url.host}/api/rest_v1/page/summary/${encodeURIComponent(titre)}`;
    const entree = noter({ type: 'api', nom: 'Résumé Wikipédia : ' + p.titre, pointAcces: adresse, texte: 'GET ' + adresse });
    let donnees;
    try {
      const r = await fetch(adresse);
      if (!r.ok) throw Object.assign(new Error('Réponse ' + r.status), { code: r.status });
      donnees = await r.json();
      terminer(entree, 'réussie', { lignes: donnees.extract ? 1 : 0 });
    } catch (erreur) {
      terminer(entree, 'erreur', { code: erreur.code || 'réseau' });
      throw erreur;
    }
    if (selection !== p || !donnees.extract) return;
    const texte = donnees.extract.length > 420 ? donnees.extract.slice(0, 420).replace(/\s+\S*$/, '') + '…' : donnees.extract;
    zone.textContent = texte;
  } catch (e) { /* pas de résumé : la fiche reste utilisable */ }
}

// Ouvrages de la BnF : on reprend les requêtes 08_bnf_ouvrages.rq (8 titres au plus)
// et 09_bnf_nombre_ouvrages.rq (le total), en remplaçant l'URI d'exemple
// (bataille d'Auray) par celle de l'événement. Les deux fichiers sont lus une seule fois.
const URI_EXEMPLE = '<http://data.bnf.fr/ark:/12148/cb16647574g>';
const NB_OUVRAGES = 8;
let modelesBnF = null;
function lireModelesBnF() {
  if (!modelesBnF) modelesBnF = Promise.all([lireFichier('requetes/08_bnf_ouvrages.rq'), lireFichier('requetes/09_bnf_nombre_ouvrages.rq')])
    .catch(e => { modelesBnF = null; throw e; });   // en cas d'échec, on réessaiera au prochain clic
  return modelesBnF;
}
const DELAI_BNF_LENT = 15000;   // ms avant d'afficher « data.bnf.fr est lent »
async function chargerOuvragesBnF(p) {
  const zone = document.getElementById('bnf');
  if (!p.idBnF) {
    zone.innerHTML = '<span class="discret">Pas d\'identifiant BnF pour cet événement dans Wikidata.</span>';
    return;
  }
  const uri = 'http://data.bnf.fr/ark:/12148/cb' + p.idBnF;
  const notice = texte => `<a href="${uri}" target="_blank" rel="noopener">${texte} ↗</a>`;

  // L'encart se construit en plusieurs temps : d'abord le total (rapide),
  // puis les titres (data.bnf.fr met parfois de 2 à 25 s à les renvoyer).
  const etat = { total: null, lignes: null, lent: false, erreur: false };
  function afficher() {
    if (selection !== p) return;   // un autre événement a été choisi entre-temps
    const titre = `<h4>Ouvrages à la BnF${etat.total !== null ? ' · ' + etat.total : ''}</h4>`;
    let corps;
    if (etat.lignes && etat.lignes.length) {
      corps = '<ul>' + etat.lignes.slice(0, NB_OUVRAGES).map(l =>
        `<li><a href="${echapper(l.lien ? l.lien.value : uri)}" target="_blank" rel="noopener">${echapper(l.titre.value)}</a>${l.date ? ` <span class="discret">(${echapper(l.date.value)})</span>` : ''}</li>`).join('') + '</ul>'
        + (etat.total > NB_OUVRAGES ? notice('Voir tout sur data.bnf.fr') : '');
    } else if (etat.lignes || etat.total === 0) {
      corps = `<span class="discret">Aucun ouvrage trouvé.</span> ${notice('Notice data.bnf.fr')}`;
    } else if (etat.erreur) {
      corps = `<span class="discret">data.bnf.fr ne répond pas.</span> ${notice('Ouvrir la notice')}`;
    } else if (etat.lent) {
      corps = `<span class="discret">data.bnf.fr est lent, les titres arrivent…</span> ${notice('Ouvrir la notice')}`;
    } else {
      corps = '<span class="discret">Recherche dans data.bnf.fr…</span>';
    }
    zone.innerHTML = titre + corps;
  }
  afficher();

  let modeleTitres, modeleNombre;
  try {
    [modeleTitres, modeleNombre] = await lireModelesBnF();
  } catch (e) {
    etat.erreur = true; afficher(); return;
  }
  // 1. Le total : affiché dès qu'il arrive
  envoyerSparql('Ouvrages BnF (total) : ' + p.titre, BNF, modeleNombre.replace(URI_EXEMPLE, `<${uri}>`))
    .then(l => { etat.total = l.length ? +l[0].nombre.value : 0; afficher(); })
    .catch(() => { /* pas de total : on affichera seulement les titres */ });
  // 2. Les titres : au bout de 15 s sans réponse, on prévient que data.bnf.fr est lent
  const minuteurLent = setTimeout(() => { etat.lent = true; afficher(); }, DELAI_BNF_LENT);
  try {
    etat.lignes = await envoyerSparql('Ouvrages BnF (titres) : ' + p.titre, BNF, modeleTitres.replace(URI_EXEMPLE, `<${uri}>`));
  } catch (e) {
    etat.erreur = true;
  }
  clearTimeout(minuteurLent);
  afficher();
}

// =====================================================================
// Recherche : suggestions parmi les événements actuellement affichés
// (couches cochées ET période choisie sur la frise)
// =====================================================================

const champ = document.getElementById('champRecherche');
const zoneSuggestions = document.getElementById('suggestions');
const MAX_SUGGESTIONS = 8;
let suggestions = [];   // événements proposés
let indexActif = -1;    // suggestion surlignée au clavier

// Met en minuscules et retire les accents : « Révolte » -> « revolte »
function normaliser(texte) {
  return texte.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

// Événements visibles en ce moment sur la carte
function evenementsVisibles() {
  return COUCHES.flatMap(c => c.points.filter(estVisible));
}

// Met en valeur (en ambre) la partie du titre qui correspond à la recherche
function surligner(titre, recherche) {
  const i = normaliser(titre).indexOf(recherche);
  if (i < 0) return echapper(titre);
  // normaliser() garde la même longueur de texte pour les lettres accentuées courantes
  return echapper(titre.slice(0, i)) + '<mark>' + echapper(titre.slice(i, i + recherche.length)) + '</mark>' + echapper(titre.slice(i + recherche.length));
}

function mettreAJourSuggestions() {
  const recherche = normaliser(champ.value.trim());
  if (!recherche) return fermerSuggestions();

  // On garde les titres qui contiennent le texte tapé ;
  // ceux où un mot commence par ce texte passent en premier.
  const trouves = [];
  for (const p of sansDoublons(evenementsVisibles())) {
    const titre = normaliser(p.titre);
    const position = titre.indexOf(recherche);
    if (position < 0) continue;
    const debutDeMot = position === 0 || /[\s'’(-]/.test(titre[position - 1]);
    trouves.push({ p, score: (debutDeMot ? 0 : 1000) + position });
  }
  trouves.sort((a, b) => a.score - b.score || a.p.annee - b.p.annee);
  suggestions = trouves.slice(0, MAX_SUGGESTIONS).map(t => t.p);
  indexActif = suggestions.length ? 0 : -1;

  if (!suggestions.length) {
    zoneSuggestions.innerHTML = '<li class="vide">Aucun événement dans les filtres actuels</li>';
  } else {
    zoneSuggestions.innerHTML = suggestions.map((p, i) => `
      <li role="option" id="sugg-${i}" data-i="${i}" aria-selected="${i === indexActif}">
        <span class="pastilles">${pastilles(p)}</span>
        <span class="titreSugg">${surligner(p.titre, recherche)}</span>
        <span class="anneeSugg">${texteAnnee(p.annee)}</span>
      </li>`).join('')
      + (trouves.length > MAX_SUGGESTIONS ? `<li class="plus">+ ${trouves.length - MAX_SUGGESTIONS} autres : précisez la recherche</li>` : '');
  }
  zoneSuggestions.hidden = false;
  champ.setAttribute('aria-expanded', 'true');
  surlignerActif();
}

function surlignerActif() {
  zoneSuggestions.querySelectorAll('li[role="option"]').forEach((li, i) => li.setAttribute('aria-selected', String(i === indexActif)));
  if (indexActif >= 0) champ.setAttribute('aria-activedescendant', 'sugg-' + indexActif);
  else champ.removeAttribute('aria-activedescendant');
}

function fermerSuggestions() {
  zoneSuggestions.hidden = true;
  zoneSuggestions.innerHTML = '';
  suggestions = [];
  indexActif = -1;
  champ.setAttribute('aria-expanded', 'false');
  champ.removeAttribute('aria-activedescendant');
}

// Choisir une suggestion : la carte vole jusqu'au point, puis la fiche s'ouvre
function allerA(p) {
  champ.value = p.titre;
  fermerSuggestions();
  champ.blur();
  carte.flyTo([p.lat, p.lon], Math.max(carte.getZoom(), 10), { duration: 1.2 });
  choisir(p);
}

champ.addEventListener('input', mettreAJourSuggestions);
champ.addEventListener('focus', () => { if (champ.value.trim()) mettreAJourSuggestions(); });
champ.addEventListener('keydown', e => {
  if (e.key === 'ArrowDown' && suggestions.length) { e.preventDefault(); indexActif = (indexActif + 1) % suggestions.length; surlignerActif(); }
  else if (e.key === 'ArrowUp' && suggestions.length) { e.preventDefault(); indexActif = (indexActif - 1 + suggestions.length) % suggestions.length; surlignerActif(); }
  else if (e.key === 'Enter' && indexActif >= 0) { e.preventDefault(); allerA(suggestions[indexActif]); }
  else if (e.key === 'Escape') { e.stopPropagation(); if (zoneSuggestions.hidden) champ.value = ''; fermerSuggestions(); }
});
// pointerdown (et non click) pour choisir avant que le champ ne perde le focus
zoneSuggestions.addEventListener('pointerdown', e => {
  const li = e.target.closest('li[role="option"]');
  if (li) { e.preventDefault(); allerA(suggestions[+li.dataset.i]); }
});
// Un clic ailleurs ferme la liste
document.addEventListener('pointerdown', e => { if (!e.target.closest('#recherche')) fermerSuggestions(); });

// =====================================================================
// Panneau « Requêtes SPARQL » : le journal des requêtes envoyées
// =====================================================================

const boutonRequetes = document.getElementById('boutonRequetes');
const badgeRequetes = document.getElementById('badgeRequetes');
const panneauRequetes = document.getElementById('panneauRequetes');
const listeJournal = document.getElementById('journal');

// Nom lisible du service interrogé
function nomService(entree) {
  if (entree.type === 'api') return 'Wikipédia (API, pas du SPARQL)';
  return entree.pointAcces === BNF ? 'data.bnf.fr' : 'Wikidata';
}

// Adresse qui ouvre la requête dans l'éditeur du service, préremplie
function adresseEditeur(entree) {
  if (entree.type === 'api') return entree.pointAcces;
  if (entree.pointAcces === BNF) return 'https://data.bnf.fr/sparql?qtxt=' + encodeURIComponent(entree.texte);
  return 'https://query-next.wikidata.org/#' + encodeURIComponent(entree.texte);
}

// Coloration légère du texte SPARQL : mots-clés, variables, adresses, textes, commentaires
const MOTS_CLES = 'PREFIX|SELECT|DISTINCT|WHERE|OPTIONAL|FILTER|NOT EXISTS|EXISTS|BIND|AS|VALUES|UNION|GROUP BY|ORDER BY|LIMIT|SERVICE|COUNT|SAMPLE|MIN|MAX|DESC|ASC|IRI|CONCAT|STR|YEAR|COALESCE|BOUND|REPLACE|IF|SUM';
const MOTIF_SPARQL = new RegExp(`(<[^\\s<>]*>)|("(?:[^"\\\\]|\\\\.)*")|(#[^\\n]*)|([?$][A-Za-z_]\\w*)|\\b(${MOTS_CLES})\\b`, 'g');
function colorer(texte) {
  let html = '', dernier = 0, m;
  MOTIF_SPARQL.lastIndex = 0;
  while ((m = MOTIF_SPARQL.exec(texte))) {
    html += echapper(texte.slice(dernier, m.index));
    const classe = m[1] ? 'iri' : m[2] ? 'chaine' : m[3] ? 'com' : m[4] ? 'var' : 'cle';
    html += `<span class="${classe}">${echapper(m[0])}</span>`;
    dernier = m.index + m[0].length;
  }
  return html + echapper(texte.slice(dernier));
}

// Crée la ligne d'une requête dans le panneau (une seule fois), puis la met à jour
function ligneJournal(entree) {
  if (!entree.el) {
    const li = document.createElement('li');
    li.className = 'requete';
    li.innerHTML = `
      <div class="enteteRequete">
        <span class="etat"></span>
        <span class="nomRequete">${echapper(entree.nom)}</span>
        <span class="service">${nomService(entree)}</span>
      </div>
      <div class="mesures"></div>
      <details>
        <summary>${entree.type === 'api' ? 'Voir l\'adresse appelée' : 'Voir la requête envoyée'}</summary>
        <pre><code>${entree.type === 'api' ? echapper(entree.texte) : colorer(entree.texte)}</code></pre>
      </details>
      <div class="actionsRequete">
        <button type="button" class="copier">Copier</button>
        <a href="${echapper(adresseEditeur(entree))}" target="_blank" rel="noopener">${entree.type === 'api' ? 'Ouvrir l\'adresse' : 'Ouvrir dans l\'éditeur'} ↗</a>
      </div>`;
    li.querySelector('.copier').onclick = e => copier(entree.texte, e.currentTarget);
    entree.el = li;
    listeJournal.appendChild(li);
  }
  const li = entree.el;
  li.dataset.etat = entree.etat;
  li.querySelector('.etat').textContent = entree.etat === 'en cours' ? '…' : entree.etat === 'réussie' ? '✓' : '✗';
  li.querySelector('.etat').title = entree.etat;
  li.querySelector('.mesures').textContent = entree.etat === 'en cours'
    ? 'en cours…'
    : entree.etat === 'réussie'
      ? `réussie · ${entree.duree} ms · ${entree.lignes} résultat${entree.lignes > 1 ? 's' : ''}`
      : `erreur (${entree.code}) · ${entree.duree} ms`;
}

// Le badge du bouton indique le nombre de requêtes en cours
function majBadge() {
  const enCours = journal.filter(e => e.etat === 'en cours').length;
  badgeRequetes.hidden = enCours === 0;
  badgeRequetes.textContent = enCours;
  boutonRequetes.setAttribute('aria-label', `Requêtes SPARQL : ${journal.length} envoyées, ${enCours} en cours`);
}

journalChange = entree => { ligneJournal(entree); majBadge(); };
journal.forEach(e => journalChange(e));   // requêtes notées avant que le panneau soit prêt

// Copie dans le presse-papiers
async function copier(texte, bouton) {
  try {
    await navigator.clipboard.writeText(texte);
  } catch (e) {
    // Repli si le presse-papiers est refusé : on sélectionne le texte dans une zone temporaire
    const zone = Object.assign(document.createElement('textarea'), { value: texte });
    document.body.appendChild(zone); zone.select(); document.execCommand('copy'); zone.remove();
  }
  bouton.textContent = 'Copié ✓';
  setTimeout(() => { bouton.textContent = 'Copier'; }, 1500);
}

function ouvrirPanneauRequetes() {
  panneauRequetes.hidden = false;
  boutonRequetes.setAttribute('aria-expanded', 'true');
  document.getElementById('fermerRequetes').focus();
}
function fermerPanneauRequetes() {
  panneauRequetes.hidden = true;
  boutonRequetes.setAttribute('aria-expanded', 'false');
  boutonRequetes.focus();
}
boutonRequetes.addEventListener('click', () => panneauRequetes.hidden ? ouvrirPanneauRequetes() : fermerPanneauRequetes());
document.getElementById('fermerRequetes').addEventListener('click', fermerPanneauRequetes);

// =====================================================================
// Démarrage
// =====================================================================

window.addEventListener('resize', dessinerFrise);
rafraichir();
// Les 6 couches sont demandées en même temps, une fois tout le reste en place
COUCHES.forEach(c => chargerCouche(c));
