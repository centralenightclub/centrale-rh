# Centrale RH — version 3

## Mise à jour (si l'ancienne version est déjà en ligne)
1. GitHub > votre dépôt > "Add file" > "Upload files" : glissez TOUS les fichiers de ce zip (sauf config.js, que vous gardez : il contient vos clés). Supprimez l'ancien `logo.jpg`. Cliquez "Commit changes".
2. Supabase > SQL Editor > New query : collez tout `mise_a_jour.sql` > Run (choisir "Run and enable RLS" si demandé). Une seule fois.
3. Attendez 1 minute, puis rechargez le site avec Ctrl+Maj+R (sur téléphone : videz le cache ou rouvrez le lien).

## Nouvelle installation
Exécutez d'abord `schema.sql`, puis `mise_a_jour.sql`, dans le SQL Editor de Supabase. Renseignez ensuite config.js.

## Nouveautés
- 19 employés importés, mot de passe provisoire 1234 (changement obligatoire à la première connexion, 6 caractères minimum).
- Nouveau logo, mode jour/nuit (bouton soleil/lune), interface style Windows 11.
- Export des bulletins : PDF (impression > Enregistrer au format PDF), Excel (.xls), CSV.
- L'admin peut ajouter, corriger ou supprimer un pointage (onglet Pointage ou clic sur une case de Présences). Mois clôturé : le rouvrir d'abord dans Bulletins.

## Fermeture de la soirée (v3.1)
Exécutez `fermeture.sql` une fois dans le SQL Editor de Supabase (après mise_a_jour.sql). Les employés de fonction Manager (et Propriétaire) reçoivent le bouton « Fermer la soirée » dans leur espace : il pointe le départ de tous les employés encore présents. Pour donner ou retirer ce droit à quelqu'un : Employés > Modifier > « Autorisé à fermer la soirée ». Une fonction « Propriétaire » est créée : créez la fiche du propriétaire avec cette fonction et un compte.
