# Centrale RH — Night Club (version à plat, sans dossiers)

Tous les fichiers sont à la racine du dépôt GitHub. Aucun workflow, aucun secret.

## A. Supabase (la base de données)
1. supabase.com → New project : nom `centrale-rh`, mot de passe de base de données long (à conserver), région proche, plan Free. Attendre 2 minutes.
2. SQL Editor → New query → ouvrir `schema.sql`, tout copier-coller → Run. Résultat attendu : « Success ». (Une seule fois.)
3. Authentication → Sign In / Providers → Email : **désactiver « Allow new users to sign up »**.
4. Authentication → Users → Add user → Create new user : votre e-mail + mot de passe fort, cocher **Auto Confirm User**.
5. Project Settings → API : noter le **Project URL** et la clé **anon / publishable**.

## B. GitHub (le site)
1. Nouveau dépôt public `centrale-rh`.
2. Add file → Upload files : glisser **tous** les fichiers de ce dossier (il n'y a aucun sous-dossier) → Commit.
3. Ouvrir `config.js` dans GitHub → crayon : remplacer `VOTRE-PROJET.supabase.co` par le Project URL et `VOTRE_CLE_ANON_PUBLIQUE` par la clé anon → Commit.
4. Settings → Pages → Source : **Deploy from a branch** → Branch **main** / **(root)** → Save.
5. Attendre 1 à 2 minutes : l'adresse s'affiche en haut de la page Pages : `https://VOTRE-COMPTE.github.io/centrale-rh/`
   - Administration : cette adresse
   - Employés : cette adresse + `espace.html`

## C. Retour dans Supabase
Authentication → URL Configuration → Site URL : l'adresse du site → Save.

## D. Mise en service (depuis le Wi-Fi du club)
1. Ouvrir l'administration, se connecter (compte du A.4).
2. Réglages › Réseau : « Autoriser la connexion actuelle ».
3. Réglages : horaires par fonction (arrivée, départ, tolérance, retenue).
4. Employés : ajouter ; Comptes employés › Créer pour tous › Imprimer les accès.
5. Les employés ouvrent `espace.html` sur le Wi-Fi du club et l'ajoutent à l'écran d'accueil.
6. Test : pointage en Wi-Fi → accepté ; en 4G → « Wi-Fi du club requis ».
