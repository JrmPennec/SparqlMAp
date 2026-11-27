// Charge la requête SPARQL d'une couche depuis le dossier requetes/,
// la place dans le conteneur Sgvizler2, puis demande à Sgvizler2 de dessiner la carte.
const carte = document.getElementById('carte');
const statut = document.getElementById('statut');
const blocRequete = document.getElementById('requete');
const boutons = document.querySelectorAll('#couches button');

async function afficherCouche(bouton) {
  boutons.forEach(b => b.classList.toggle('actif', b === bouton));
  statut.textContent = 'Chargement de la couche « ' + bouton.textContent + ' »…';

  let requete;
  try {
    const reponse = await fetch(bouton.dataset.fichier, { cache: 'no-cache' });   // toujours la dernière version du fichier
    if (!reponse.ok) throw new Error('Réponse ' + reponse.status);
    requete = await reponse.text();
  } catch (erreur) {
    console.error(erreur);
    statut.textContent = 'Impossible de lire la requête de cette couche. Réessayez dans un instant.';
    return;
  }
  blocRequete.textContent = requete;
  carte.setAttribute('data-sgvizler-query', requete);

  sgvizler2.containerDraw('carte')
    .done(() => { statut.textContent = 'Couche « ' + bouton.textContent + ' » affichée.'; })
    .fail(() => { statut.textContent = 'La requête a échoué. Réessayez dans un instant.'; });
}

boutons.forEach(b => b.addEventListener('click', () => afficherCouche(b)));
afficherCouche(boutons[0]);
