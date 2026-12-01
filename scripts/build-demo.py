"""Génère demo/questions-demo.csv (jeu de démonstration : 4 thématiques × 10 niveaux × 2 questions + sélection)."""
import csv, os

H = ['thématique', 'niveau', 'énoncé', 'proposition 1', 'proposition 2', 'proposition 3',
     'numéro de la bonne réponse', '4e proposition', 'lien média', 'sélection du champion']

# (thème, niveau, énoncé, p1, p2, p3, bonne, 4e)
Q = [
 # ---------------- Histoire ----------------
 ('Histoire', 1, 'Qui fut le premier empereur des Français ?', 'Louis XIV', 'Napoléon Ier', 'Charlemagne', 2, 'Clovis'),
 ('Histoire', 1, 'En quelle année l\'homme a-t-il marché sur la Lune pour la première fois ?', '1969', '1959', '1979', 1, '1989'),
 ('Histoire', 2, 'Quelle ville était la capitale de l\'Empire romain d\'Orient ?', 'Athènes', 'Constantinople', 'Alexandrie', 2, 'Rome'),
 ('Histoire', 2, 'En quelle année est tombé le mur de Berlin ?', '1991', '1987', '1989', 3, '1985'),
 ('Histoire', 3, 'Quel pharaon a été retrouvé dans une tombe quasi intacte en 1922 ?', 'Toutânkhamon', 'Ramsès II', 'Khéops', 1, 'Akhenaton'),
 ('Histoire', 3, 'En quelle année la Belgique est-elle devenue indépendante ?', '1815', '1830', '1848', 2, '1870'),
 ('Histoire', 4, 'Quel traité a mis fin à la Première Guerre mondiale avec l\'Allemagne ?', 'Traité de Versailles', 'Traité de Rome', 'Traité de Vienne', 1, 'Traité de Paris'),
 ('Histoire', 4, 'Qui était le roi des Belges pendant la Première Guerre mondiale ?', 'Léopold II', 'Baudouin', 'Albert Ier', 3, 'Léopold III'),
 ('Histoire', 5, 'Quelle bataille de 1415 a vu la défaite de la chevalerie française face aux archers anglais ?', 'Crécy', 'Azincourt', 'Poitiers', 2, 'Bouvines'),
 ('Histoire', 5, 'Quel empereur a fait d\'Aix-la-Chapelle sa résidence principale ?', 'Charlemagne', 'Charles Quint', 'Otton Ier', 1, 'Louis le Pieux'),
 ('Histoire', 6, 'En quelle année fut signé le traité de Rome instituant la CEE ?', '1951', '1957', '1962', 2, '1948'),
 ('Histoire', 6, 'Quelle dynastie régnait en Chine lors de la construction de la Cité interdite ?', 'Ming', 'Qing', 'Han', 1, 'Tang'),
 ('Histoire', 7, 'Qui était le dernier tsar de Russie ?', 'Alexandre III', 'Nicolas II', 'Pierre III', 2, 'Ivan VI'),
 ('Histoire', 7, 'Quelle ville fut la capitale des ducs de Bourgogne avant Bruxelles ?', 'Gand', 'Lille', 'Dijon', 3, 'Namur'),
 ('Histoire', 8, 'En quelle année Christophe Colomb atteint-il les Amériques ?', '1488', '1492', '1498', 2, '1502'),
 ('Histoire', 8, 'Quel souverain a promulgué l\'édit de Nantes ?', 'Henri IV', 'Louis XIII', 'François Ier', 1, 'Charles IX'),
 ('Histoire', 9, 'Quelle civilisation a bâti la cité de Machu Picchu ?', 'Aztèque', 'Maya', 'Inca', 3, 'Olmèque'),
 ('Histoire', 9, 'Dans quelle ville a été signée la Paix de 1648 mettant fin à la guerre de Trente Ans ?', 'Utrecht', 'Westphalie (Münster et Osnabrück)', 'Ryswick', 2, 'Aix-la-Chapelle'),
 ('Histoire', 10, 'Quel roi d\'Angleterre a signé la Magna Carta en 1215 ?', 'Jean sans Terre', 'Richard Cœur de Lion', 'Henri II', 1, 'Édouard Ier'),
 ('Histoire', 10, 'Quelle bataille de 1302 opposa les milices flamandes à la chevalerie française ?', 'Bataille de Mons-en-Pévèle', 'Bataille de Courtrai', 'Bataille de Roosebeke', 2, 'Bataille de Cassel'),
 # ---------------- Sciences ----------------
 ('Sciences', 1, 'Combien de pattes possède une araignée ?', '6', '8', '10', 2, '12'),
 ('Sciences', 1, 'Quelle planète est la plus proche du Soleil ?', 'Vénus', 'Mars', 'Mercure', 3, 'Terre'),
 ('Sciences', 2, 'Quel gaz les plantes absorbent-elles pour la photosynthèse ?', 'Le dioxyde de carbone', 'L\'oxygène', 'L\'azote', 1, 'L\'hélium'),
 ('Sciences', 2, 'À quelle température l\'eau bout-elle au niveau de la mer ?', '90 °C', '100 °C', '110 °C', 2, '120 °C'),
 ('Sciences', 3, 'Quel est le symbole chimique de l\'or ?', 'Ag', 'Au', 'Or', 2, 'Go'),
 ('Sciences', 3, 'Combien d\'os compte le squelette d\'un adulte ?', '206', '186', '226', 1, '256'),
 ('Sciences', 4, 'Quelle est la plus grande planète du système solaire ?', 'Saturne', 'Neptune', 'Jupiter', 3, 'Uranus'),
 ('Sciences', 4, 'Quel organe produit l\'insuline ?', 'Le foie', 'Le pancréas', 'La rate', 2, 'Les reins'),
 ('Sciences', 5, 'Quelle est la vitesse approximative de la lumière dans le vide ?', '300 000 km/s', '30 000 km/s', '3 000 000 km/s', 1, '150 000 km/s'),
 ('Sciences', 5, 'Qui a formulé la théorie de la relativité générale ?', 'Isaac Newton', 'Niels Bohr', 'Albert Einstein', 3, 'Max Planck'),
 ('Sciences', 6, 'Quel est l\'élément chimique le plus abondant dans l\'univers ?', 'L\'hélium', 'L\'hydrogène', 'L\'oxygène', 2, 'Le carbone'),
 ('Sciences', 6, 'Combien de chromosomes possède une cellule humaine non sexuelle ?', '46', '23', '48', 1, '44'),
 ('Sciences', 7, 'Quel scientifique a découvert la pénicilline ?', 'Louis Pasteur', 'Alexander Fleming', 'Robert Koch', 2, 'Edward Jenner'),
 ('Sciences', 7, 'Quelle unité mesure la résistance électrique ?', 'Le volt', 'L\'ampère', 'L\'ohm', 3, 'Le watt'),
 ('Sciences', 8, 'Quel est le numéro atomique du carbone ?', '6', '8', '12', 1, '14'),
 ('Sciences', 8, 'Quelle particule porte une charge électrique négative ?', 'Le proton', 'L\'électron', 'Le neutron', 2, 'Le photon'),
 ('Sciences', 9, 'Quel physicien belge est à l\'origine de la théorie de l\'atome primitif (Big Bang) ?', 'Georges Lemaître', 'Ernest Solvay', 'François Englert', 1, 'Paul Janssen'),
 ('Sciences', 9, 'Quelle est la constante notée g, l\'accélération de la pesanteur terrestre (environ) ?', '6,67 m/s²', '9,81 m/s²', '3,71 m/s²', 2, '1,62 m/s²'),
 ('Sciences', 10, 'Quel mathématicien a démontré le dernier théorème de Fermat en 1994 ?', 'Grigori Perelman', 'Andrew Wiles', 'Terence Tao', 2, 'Pierre Deligne'),
 ('Sciences', 10, 'Quel boson a été observé au CERN en 2012 ?', 'Le boson W', 'Le boson de Higgs', 'Le boson Z', 2, 'Le gluon'),
 # ---------------- Géographie ----------------
 ('Géographie', 1, 'Quelle est la capitale de l\'Italie ?', 'Milan', 'Rome', 'Naples', 2, 'Venise'),
 ('Géographie', 1, 'Sur quel continent se trouve l\'Égypte ?', 'Asie', 'Afrique', 'Europe', 2, 'Océanie'),
 ('Géographie', 2, 'Quel est le plus long fleuve de France ?', 'La Seine', 'La Loire', 'Le Rhône', 2, 'La Garonne'),
 ('Géographie', 2, 'Quel océan borde la côte ouest des États-Unis ?', 'L\'océan Atlantique', 'L\'océan Indien', 'L\'océan Pacifique', 3, 'L\'océan Arctique'),
 ('Géographie', 3, 'Quelle est la capitale du Canada ?', 'Toronto', 'Ottawa', 'Montréal', 2, 'Vancouver'),
 ('Géographie', 3, 'Dans quelle province belge se trouve la ville de Bastogne ?', 'Luxembourg', 'Namur', 'Liège', 1, 'Hainaut'),
 ('Géographie', 4, 'Quel est le plus haut sommet d\'Europe occidentale ?', 'Le Mont Rose', 'Le Cervin', 'Le Mont Blanc', 3, 'L\'Aneto'),
 ('Géographie', 4, 'Quel pays a la plus grande superficie au monde ?', 'Le Canada', 'La Russie', 'La Chine', 2, 'Les États-Unis'),
 ('Géographie', 5, 'Quelle est la capitale de l\'Australie ?', 'Sydney', 'Melbourne', 'Canberra', 3, 'Perth'),
 ('Géographie', 5, 'Quel détroit sépare l\'Europe de l\'Afrique ?', 'Le détroit de Gibraltar', 'Le Bosphore', 'Le détroit de Messine', 1, 'Le Pas de Calais'),
 ('Géographie', 6, 'Quel est le point culminant de la Belgique ?', 'Le mont Kemmel', 'Le Signal de Botrange', 'La Baraque de Fraiture', 2, 'Le mont de l\'Enclus'),
 ('Géographie', 6, 'Quel fleuve traverse Bagdad ?', 'L\'Euphrate', 'Le Tigre', 'Le Jourdain', 2, 'Le Nil'),
 ('Géographie', 7, 'Quelle est la capitale du Kazakhstan ?', 'Almaty', 'Astana', 'Tachkent', 2, 'Bichkek'),
 ('Géographie', 7, 'Quel désert couvre une grande partie du Botswana ?', 'Le Kalahari', 'Le Namib', 'Le Sahara', 1, 'Le Gobi'),
 ('Géographie', 8, 'Quel est le lac le plus profond du monde ?', 'Le lac Tanganyika', 'Le lac Supérieur', 'Le lac Baïkal', 3, 'Le lac Victoria'),
 ('Géographie', 8, 'Combien de pays ont une frontière terrestre avec l\'Allemagne ?', '7', '9', '11', 2, '8'),
 ('Géographie', 9, 'Quelle est la capitale de la Mongolie ?', 'Oulan-Bator', 'Astana', 'Thimphou', 1, 'Katmandou'),
 ('Géographie', 9, 'Dans quel pays se trouve le mont Kilimandjaro ?', 'Le Kenya', 'La Tanzanie', 'L\'Ouganda', 2, 'L\'Éthiopie'),
 ('Géographie', 10, 'Quel pays possède le plus grand nombre de fuseaux horaires (territoires d\'outre-mer compris) ?', 'La Russie', 'Les États-Unis', 'La France', 3, 'Le Royaume-Uni'),
 ('Géographie', 10, 'Quel fleuve se jette dans la mer à Anvers via l\'estuaire du même nom ?', 'La Meuse', 'L\'Escaut', 'L\'Yser', 2, 'La Dyle'),
 # ---------------- Culture générale ----------------
 ('Culture générale', 1, 'Combien de joueurs compte une équipe de football sur le terrain ?', '9', '11', '12', 2, '10'),
 ('Culture générale', 1, 'Quelle couleur obtient-on en mélangeant du bleu et du jaune ?', 'Vert', 'Violet', 'Orange', 1, 'Marron'),
 ('Culture générale', 2, 'Qui a peint « La Joconde » ?', 'Michel-Ange', 'Raphaël', 'Léonard de Vinci', 3, 'Botticelli'),
 ('Culture générale', 2, 'Quel dessinateur belge a créé Tintin ?', 'Franquin', 'Hergé', 'Peyo', 2, 'Morris'),
 ('Culture générale', 3, 'Combien de cordes compte un violon ?', '4', '5', '6', 1, '3'),
 ('Culture générale', 3, 'Quel écrivain a écrit « Les Misérables » ?', 'Émile Zola', 'Victor Hugo', 'Honoré de Balzac', 2, 'Alexandre Dumas'),
 ('Culture générale', 4, 'Dans quelle ville se trouve l\'Atomium ?', 'Anvers', 'Liège', 'Bruxelles', 3, 'Charleroi'),
 ('Culture générale', 4, 'Quel compositeur est l\'auteur de « La Flûte enchantée » ?', 'Mozart', 'Beethoven', 'Bach', 1, 'Haydn'),
 ('Culture générale', 5, 'Quel peintre belge a réalisé « Ceci n\'est pas une pipe » ?', 'Paul Delvaux', 'René Magritte', 'James Ensor', 2, 'Félicien Rops'),
 ('Culture générale', 5, 'Combien de cases compte un échiquier ?', '64', '81', '100', 1, '72'),
 ('Culture générale', 6, 'Quel est le nom de famille de la reine des Belges Mathilde avant son mariage ?', 'de Merode', 'd\'Udekem d\'Acoz', 'de Ligne', 2, 'de Lannoy'),
 ('Culture générale', 6, 'Quel instrument jouait principalement Django Reinhardt ?', 'Le saxophone', 'Le piano', 'La guitare', 3, 'La trompette'),
 ('Culture générale', 7, 'Qui a inventé le saxophone ?', 'Adolphe Sax', 'Charles Sax', 'Joseph Sax', 1, 'Antoine Sax'),
 ('Culture générale', 7, 'Dans quelle ville se déroule « Le Petit Prince » de Saint-Exupéry ?', 'À Paris', 'Dans le désert du Sahara', 'À Lyon', 2, 'À Casablanca'),
 ('Culture générale', 8, 'Quel peintre flamand a réalisé « L\'Adoration de l\'Agneau mystique » avec son frère ?', 'Jan van Eyck', 'Pieter Bruegel', 'Rubens', 1, 'Memling'),
 ('Culture générale', 8, 'Combien de symphonies Beethoven a-t-il achevées ?', '7', '9', '12', 2, '5'),
 ('Culture générale', 9, 'Quel écrivain belge a créé le commissaire Maigret ?', 'Georges Simenon', 'Jean Ray', 'Stanislas-André Steeman', 1, 'Thomas Owen'),
 ('Culture générale', 9, 'Dans quel opéra de Puccini trouve-t-on l\'air « Nessun dorma » ?', 'La Bohème', 'Tosca', 'Turandot', 3, 'Madame Butterfly'),
 ('Culture générale', 10, 'Quel architecte belge est considéré comme un pionnier de l\'Art nouveau (hôtel Tassel) ?', 'Henry van de Velde', 'Victor Horta', 'Paul Hankar', 2, 'Joseph Poelaert'),
 ('Culture générale', 10, 'Quel prix Nobel de littérature belge a écrit « L\'Oiseau bleu » ?', 'Maurice Maeterlinck', 'Émile Verhaeren', 'Michel de Ghelderode', 1, 'Charles De Coster'),
]

SELECTION = [
 ('Combien de jours compte une année bissextile ?', '365', '366', '364', 2),
 ('Quelle est la couleur du cheval blanc d\'Henri IV ?', 'Noir', 'Blanc', 'Gris', 2),
 ('Combien font 7 × 8 ?', '54', '56', '64', 2),
 ('Quel animal est le roi de la jungle selon l\'expression ?', 'Le tigre', 'Le lion', 'L\'éléphant', 2),
 ('Combien de continents compte-t-on traditionnellement ?', '5', '7', '6', 1),
 ('Quelle est la capitale de la Belgique ?', 'Bruxelles', 'Anvers', 'Gand', 1),
 ('Combien de minutes dans une heure ?', '100', '60', '30', 2),
 ('Quel est le résultat de 15 + 27 ?', '42', '32', '52', 1),
]

os.makedirs('demo', exist_ok=True)
with open('demo/questions-demo.csv', 'w', newline='', encoding='utf-8-sig') as f:
    w = csv.writer(f, delimiter=';')
    w.writerow(H)
    for t, lvl, q, a, b, c, ok, extra in Q:
        w.writerow([t, lvl, q, a, b, c, ok, extra, '', 'non'])
    for q, a, b, c, ok in SELECTION:
        w.writerow(['Culture générale', 1, q, a, b, c, ok, '', '', 'oui'])
print(len(Q), 'questions +', len(SELECTION), 'sélection')
