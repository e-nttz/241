# Quiz « 1 contre tous »

Application web de quiz en temps réel inspirée de « 1 contre 100 » : un candidat affronte le public.
Un animateur pilote la partie depuis un pupitre qui sert aussi de grand écran projeté. Les joueurs
participent depuis leur smartphone ou leur tablette, et un Hacker peut perturber la partie.

- **Front-end** : React 18 + TypeScript + Vite (routes distinctes par rôle).
- **Back-end** : Supabase (Auth, Postgres + RLS, Realtime, Storage, fonctions RPC Postgres).
- **Hébergement** : Vercel (front statique), Supabase (données et temps réel).

---

## 1. Structure du dépôt

```
supabase/migrations/   Scripts SQL (schéma, RLS, stockage, moteur de jeu)
supabase/tests/        Simulation d'une partie complète contre le moteur SQL (Postgres local)
src/lib/               Client Supabase, temps réel, horloge serveur, sons, imports/exports
src/pages/auth/        Inscription, connexion, mot de passe oublié
src/pages/dashboard/   Tableau de bord : jeux, thématiques, questions, import, sons, parties
src/pages/host/        Pupitre de l'animateur + grand écran
src/pages/play/        Écrans joueur et candidat
src/pages/hacker/      Écran du Hacker
demo/                  Jeu de questions de démonstration (CSV et Excel)
scripts/               Test de charge (75 joueurs simulés), générateur de la démo
```

## 2. Installation de Supabase

1. Créez un projet sur <https://supabase.com> (région UE conseillée, par exemple Frankfurt).
2. **Base de données** : ouvrez *SQL Editor* et exécutez **dans l'ordre** :
   - `supabase/migrations/20261201000001_schema.sql`
   - `supabase/migrations/20261201000002_engine.sql`
   - `supabase/migrations/20261201000003_grants.sql` (droits d'accès de l'API, indispensables sur les projets Supabase récents)

   **Mise à jour d'une base déjà installée** : exécutez les fichiers de mise à jour (`2026120400000x_…`) que vous
   n'avez pas encore passés, dans l'ordre. Chacun contient le moteur complet et peut être rejoué sans risque.
   Le plus récent est `20261207000006_maj_ordre_propositions.sql`, qui contient aussi toutes les mises à jour
   précédentes : sur une base installée avec les fichiers 1 à 3, il suffit à lui seul.

   Avec la CLI Supabase, vous pouvez aussi lancer `supabase link --project-ref <ref>` puis `supabase db push`.
3. **Temps réel** : la migration ajoute la table `session_public` à la publication `supabase_realtime`.
   Pour vérifier, allez dans *Database → Publications → supabase_realtime* : `session_public` doit être cochée.
4. **Stockage** : la migration crée deux buckets publics. Le bucket `sounds` accepte uniquement des MP3 de
   10 Mo maximum. Le bucket `media` reçoit les médias des questions (50 Mo maximum).
   Vérifiez leur présence dans *Storage*.
5. **Authentification** (*Authentication → URL Configuration*) :
   - *Site URL* : l'URL Vercel de production (ex. `https://mon-quiz.vercel.app`) ;
   - *Redirect URLs* : ajoutez `https://mon-quiz.vercel.app/**` et `http://localhost:5173/**`.
   - Le fournisseur *Email* doit être actif. La confirmation de l'adresse e-mail est conseillée. Pour des volumes
     d'e-mails importants, configurez un SMTP personnel (*Authentication → SMTP*) : le SMTP intégré de Supabase
     est fortement limité.
6. Récupérez l'**URL du projet** et la **clé `anon`** (*Project Settings → API*). La clé `service_role` n'est
   **jamais** utilisée par l'application.

## 3. Lancement en local

```bash
cp .env.example .env        # renseignez VITE_SUPABASE_URL et VITE_SUPABASE_ANON_KEY
npm install
npm run dev                 # http://localhost:5173
```

Pour tester avec des smartphones sur le même Wi-Fi, lancez `npm run dev -- --host`, puis définissez
`VITE_PUBLIC_URL=http://<ip-du-pc>:5173` pour que le QR code pointe vers une adresse joignable.

## 4. Déploiement sur Vercel

1. Poussez le dépôt sur GitHub, GitLab ou Bitbucket, puis importez-le dans Vercel. Le framework **Vite** est détecté automatiquement.
2. Variables d'environnement (*Settings → Environment Variables*) :

| Variable | Obligatoire | Description |
|---|---|---|
| `VITE_SUPABASE_URL` | oui | URL du projet Supabase |
| `VITE_SUPABASE_ANON_KEY` | oui | Clé publique `anon` |
| `VITE_PUBLIC_URL` | non | URL publique utilisée dans les QR codes (par défaut : l'adresse du navigateur) |

3. Le fichier `vercel.json` redirige toutes les routes vers `index.html`, ce qui permet d'ouvrir directement
   `/join/ABC123` ou `/host/...`.
4. Après le premier déploiement, reportez l'URL dans *Site URL* et *Redirect URLs* de Supabase (étape 2.5).

## 5. Prise en main

1. **Créer un compte animateur** : `/register`, puis connexion.
2. **Jeux & questions** : créez un jeu, puis ses thématiques et ses questions, une par une ou par import
   CSV ou Excel. Un modèle de fichier est téléchargeable. Pour démarrer vite, importez `demo/questions-demo.xlsx`
   (4 thématiques × 10 niveaux × 2 questions, plus 8 questions de sélection), ce qui suffit pour 2 manches de 10 tours.
3. **Sons** : téléversez vos MP3 par événement. Plusieurs sons par événement sont possibles et l'un d'eux est
   joué au hasard. Une case par événement permet de jouer le son aussi sur l'écran des joueurs.
4. **Parties → Nouvelle partie** : choisissez le jeu et réglez les paramètres. Le contrôle de stock s'affiche en
   direct. Créez ensuite la partie : le pupitre s'ouvre.
5. **Pupitre (`/host/:id`)** :
   - le grand écran affiche le QR code, le lien et le code ; les joueurs apparaissent dans la salle d'attente ;
   - le panneau de droite contient les commandes. Touche **H** pour le masquer ou l'afficher, **F** pour le plein écran,
     **→** pour passer à l'étape suivante ;
   - *Écran de projection ↗* ouvre l'écran seul dans un second onglet, à placer sur le vidéoprojecteur.
     `?mode=controls` affiche les commandes seules, par exemple sur une tablette. Cochez « sons sur cet onglet »
     sur l'onglet qui doit jouer les sons ;
   - cliquez sur **Activer le son** une fois, car les navigateurs bloquent la lecture automatique.
6. **Hacker** : communiquez-lui le lien et le code Hacker affichés dans le panneau « Accès Hacker ».
7. **Exports** : depuis le pupitre ou la liste des parties, en Excel (4 onglets : Manches, Joueurs, Réponses,
   Journal) ou en CSV (4 fichiers, séparateur « ; », compatibles avec Excel en français).

### Déroulement piloté par le bouton « Étape suivante »

`Salle d'attente → Introduction → Sélection du champion → (égalité : nouvelle question) → Champion →
[Thématiques → Question → Clôture → Révélation] × N tours → Fin de manche → Manche suivante… → Fin de partie`

La fin du chrono clôt automatiquement les réponses. L'échéance est vérifiée sur l'horloge du serveur.

## 6. Architecture et sécurité

- **Autorité serveur** : toute la logique (tirages, horodatage des réponses à la microseconde, éliminations,
  repêchages, gains, bonus et malus, annulation) est écrite en fonctions Postgres `SECURITY DEFINER`
  (`supabase/migrations/20261201000002_engine.sql`). Le navigateur n'écrit jamais directement dans les tables de jeu.
- **Diffusion** : après chaque action, l'état public est reconstruit dans `session_public.state`, puis diffusé par
  Supabase Realtime (*postgres_changes*). Cet état **ne contient jamais la bonne réponse avant la révélation** ni
  la réponse du candidat. Les données personnelles d'un joueur (réponse, propositions retirées, répartition
  des réponses, questions vues par le candidat) passent par `player_view(token)`.
- **Identification** :
  - animateurs : Supabase Auth (e-mail et mot de passe), avec RLS : chacun ne voit que ses jeux, ses questions, ses sons et ses parties ;
  - joueurs : jeton aléatoire stocké dans `localStorage`, ce qui permet de se reconnecter après un rafraîchissement ou une coupure ;
  - Hacker : code de partie + code Hacker propre à la session (6 caractères).
- **Chrono** : l'échéance est stockée côté serveur. Chaque appareil calcule son décalage d'horloge via
  `server_now()`. Une réponse arrivée plus d'une seconde après l'échéance est refusée (tolérance réseau).
- **Pause** : en reprise, l'échéance est décalée de la durée de la pause.
- **Annuler** : chaque action de l'animateur, du Hacker ou du candidat enregistre une photographie de l'état
  (`events.snapshot`) ; « Annuler » restaure la dernière.
- **Fonctions internes** (préfixe `_`) : droit d'exécution retiré aux rôles `anon` et `authenticated`.

### Quotas Supabase

Les limites ci-dessous sont celles publiées par Supabase (documentation Realtime) au 1er décembre 2026.

| | Free | Pro |
|---|---|---|
| Connexions Realtime simultanées | 200 | 500 |
| Messages Realtime par seconde | 100 | 500 |
| Messages par mois inclus | 2 millions | 5 millions |

Chaque diffusion d'état compte **un message par appareil abonné** : avec 75 joueurs, une étape représente
environ 77 messages. Pour rester sous ces plafonds :

- les étapes du jeu ne déclenchent qu'une diffusion chacune. Les réponses des joueurs n'en déclenchent aucune ;
- les **inscriptions** et les **bonus du public** sont regroupés : le pupitre les diffuse au plus une fois toutes
  les 1,5 s (`host_sync`). Sans ce regroupement, une arrivée en rafale de 75 joueurs dépasserait le quota ;
- les clients relisent l'état toutes les 5 s en filet de sécurité.

Recommandations :

- **Offre gratuite** : convient pour des groupes de quelques dizaines de joueurs et une partie à la fois.
  Attention : un projet gratuit **inactif pendant 7 jours est mis en pause**. Il faut le réactiver depuis le
  tableau de bord Supabase avant une session de formation.
- **Offre Pro** : recommandée dès 75 joueurs ou plusieurs parties simultanées (pas de mise en pause, quotas 5×).
- Stockage : 1 Go en offre gratuite, ce qui représente environ 200 MP3 de 5 Mo.

## 7. Tests

### Moteur SQL (partie complète simulée)

Ces tests demandent un Postgres local (16 ou plus) et Python 3 :

```bash
createdb quiz_test
psql -d quiz_test -f supabase/tests/supabase_stub.sql      # imite auth.uid(), rôles anon/authenticated
psql -d quiz_test -f supabase/migrations/20261201000001_schema.sql
psql -d quiz_test -f supabase/migrations/20261201000002_engine.sql
psql -d quiz_test -f supabase/migrations/20261201000003_grants.sql
# adaptez la ligne DB = [...] en tête de sim.py (hôte, port, base), puis :
python3 supabase/tests/sim.py
```

La simulation joue 2 manches avec 6 joueurs et vérifie notamment :
- la sélection du plus rapide ;
- l'absence de fuite de la bonne réponse ;
- les bonus du candidat et du public ;
- les malus du Hacker (4ᵉ proposition, double repêchage, changement des thématiques) ;
- l'immunité ;
- l'annulation ;
- le calcul du gain (arrondi inférieur) ;
- la non-répétition des questions entre manches ;
- les exports et l'isolation entre animateurs.

### Test de charge (75 joueurs simulés)

```bash
node scripts/load-test.mjs CODE 75
```

Lancez une partie depuis le pupitre et pilotez-la normalement. Les 75 robots rejoignent la partie, répondent au
hasard, et le script affiche la latence de réception (médiane, p95, max). L'objectif est une latence inférieure à 1 s.

## 8. Choix d'implémentation à connaître

Les hypothèses de la section 17 du cahier des charges sont appliquées telles quelles. Précisions :

- **Repêchage** : il tire au hasard parmi tous les joueurs éliminés au moment du repêchage, y compris ceux éliminés
  au même tour.
- **Double repêchage (Hacker)** : il « arme » le prochain repêchage, qui ramènera deux joueurs. Pour un repêchage
  immédiat, le Hacker dispose aussi de « Repêchage au hasard » et du bouton « Repêcher » sur chaque joueur éliminé.
- **Bonus du public et du candidat** : leurs compteurs sont réinitialisés à chaque manche, puisque rien ne se cumule.
- **Annonce des bonus du public** : elle s'affiche en bandeau, sans flash plein écran, pour ne pas saturer l'écran
  quand de nombreux joueurs utilisent un bonus. Le jingle est limité à un toutes les 3 s.
- **Questions de sélection** : les questions cochées « sélection du champion » sont réservées à la sélection.
  S'il n'y en a plus, la sélection puise dans les questions du plus bas niveau disponible. Le contrôle de stock en tient compte.
- **Candidat absent** : l'animateur peut choisir la thématique à sa place ou en tirer une au hasard, mettre en pause
  ou prolonger le chrono (+10 s).
- **Corrections** : l'animateur peut juger une réponse correcte ou fausse après la révélation (la cagnotte ou le statut
  est ajusté), éliminer ou remettre en jeu un joueur, corriger la cagnotte, et annuler la dernière action
  (plusieurs annulations successives sont possibles).
- **Réponses modifiables** (remplace l'hypothèse 9 du cahier des charges) : chaque joueur peut changer sa réponse
  jusqu'à la fin du chrono. C'est le dernier choix qui compte. Pour la sélection du champion, la rapidité est mesurée
  sur ce dernier choix.
- **Joueurs éliminés** : ils peuvent continuer à répondre pour s'entraîner. Leur écran indique qu'ils sont éliminés.
  Leurs réponses n'ont aucun effet sur la partie : pas de remise en jeu, pas de score, et elles ne sont pas comptées
  dans la répartition des réponses. L'export les signale avec la colonne `hors_jeu`.
- **Sons** :
  - « Bonne réponse », « Mauvaise réponse », « Élimination » et « Repêchage » ne sont joués que sur l'écran du
    joueur concerné, jamais sur le grand écran ;
  - sons ajoutés : « Choix de la thématique », « Fin des réponses » (à la clôture), « Musique de victoire » (fin de
    manche) et « Musique de fond » (en boucle quand aucun autre son ne joue ; case à cocher dans le soundboard) ;
  - tout son en cours est coupé, avec un fondu, au passage à l'étape suivante et à la mise en pause.
- **Pop-ups** : elles restent affichées 4,5 s sur les écrans des joueurs et du Hacker. On peut toucher l'écran pour
  les fermer plus tôt. Le bandeau d'événement du grand écran reste 6,5 s.
- **4ᵉ proposition du Hacker** : pendant la question, elle s'affiche immédiatement. Pendant le choix de la thématique,
  le Hacker peut piéger une thématique ; la 4ᵉ proposition n'apparaîtra que si le candidat choisit cette thématique.
  Le bouton « Piéger toutes les thématiques » ajoute d'un coup, à chaque thématique du tour, la 4ᵉ proposition
  enregistrée dans la banque de questions. Les thématiques déjà piégées et les questions sans 4ᵉ proposition
  enregistrée ne sont pas modifiées. Changer les questions des thématiques annule les pièges.
- **Suspense** : il ne joue jamais en même temps qu'un autre son. Tout autre son, jingles Hacker et Bonus compris,
  le coupe net, et ce son démarre aussitôt.
- **Ordre des propositions** : quand il y a une 4ᵉ proposition, elle n'est plus toujours en dernier.
  Si la thématique a été piégée avant le choix, les 4 propositions sont mélangées. Si la 4ᵉ est ajoutée pendant
  la question, elle est insérée à une position au hasard, sans déplacer les 3 propositions déjà affichées.
  La 4ᵉ proposition n'a aucun signe distinctif à l'écran. Les lettres A à D suivent l'ordre affiché sur tous les
  écrans (grand écran, joueurs, pupitre, Hacker).
- **Médias** : images, audio, vidéo MP4/WebM ou liens YouTube, affichés sur toutes les vues.
- **Fin de chrono sans pupitre ouvert** : la clôture automatique est déclenchée par l'écran de l'animateur. Si celui-ci
  est fermé, les réponses tardives sont quand même refusées par le serveur, et la partie reprend à la reconnexion.
