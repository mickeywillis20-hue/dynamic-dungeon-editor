# Dynamic Dungeon Editor

Un jeu 3D Three.js jouable **et** éditable, fait pour le téléphone de Julu (outils maison).

- Vue de derrière (caméra troisième personne, épaule), sur une carte médiévale-fantasy : un château, un chemin forestier, de la forêt, des dragons et une lagune.
- Le chevalier marche sur le chemin avec le joystick ; la caméra tourne au doigt.
- Un bouton **✏️ Éditeur** permet de déplacer librement chaque élément (arbres, rochers, murs, tours, donjon, portail, vitraux, phares, dragons, lanternes, statues, buissons) : sélection au toucher, glisser sur le plan, rotation, hauteur, échelle, ajout et suppression.
- La carte éditée est sauvegardée automatiquement dans le téléphone (localStorage). Rien n'est envoyé sur Internet.
- Réglage de qualité **Auto / Bas / Moyen / Haut** ; les 12 effets graphiques sont tous actifs en **Haut**.

## Les 12 effets graphiques

1. **Bruit procédural** : terrain déformé à plusieurs échelles (collines, rochers, bosses), aucune surface plate.
2. **Cartes de relief** : normal maps procédurales sur la roche, les troncs, la pierre et les toits.
3. **Rugosité** : cartes de rugosité par matière (armure chrome presque lisse, vitraux vernis, pierre et bois mats).
4. **Occlusion ambiante** : AO précalculée dans les textures (roche, écorce, pierre, toits) + ombres de contact sous le personnage.
5. **Ciel HDRI** : ciel de fin de journée généré (HDR équirectangulaire), éclairage et reflets par PMREM.
6. **Ombres douces** : soleil bas, ombres longues, filtre doux (PCF doux).
7. **Réflexion planaire** : la lagune est un miroir (2e rendu de la scène depuis sous la surface), reflet déformé par les vagues.
8. **Translucidité** : les vitraux s'illuminent à contre-jour et laissent passer la lumière.
9. **Particules** : poussière et feuilles soulevées à chaque pas, plus fort en accélérant ou en freinant.
10. **Lumière volumétrique** : faisceaux des phares et rayons du soleil à travers les vitraux.
11. **Flou de mouvement** : accumulation de plusieurs images ; le personnage reste net, les bords de la carte filent.
12. **Étalonnage** : ombres froides, lumières chaudes, halo et vignette.

## Fichiers

- `index.html`, `styles.css` : l'interface (mobile-first, en français)
- `js/main.js` : moteur, caméra, éditeur, post-traitement
- `js/terrain.js`, `js/noise.js` : relief et bruit procédural
- `js/textures.js` : textures, cartes de normales/rugosité/AO, vitraux, ciel HDRI
- `js/builders.js` : éléments de la carte et personnage
- `sw.js`, `manifest.webmanifest`, `icons/` : installation sur l'écran d'accueil et hors ligne
- `.github/workflows/publier.yml` : publication sur GitHub Pages

Tout est généré procéduralement : aucune image externe, aucun compte, aucun jeton.

Adresse : https://mickeywillis20-hue.github.io/dynamic-dungeon-editor/
