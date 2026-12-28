import { CONTACT, download, FILES, FOLDERS, LINES, PLUGIN_GUIDE, REPO, X } from '../site.ts';
import type { SiteText } from './index.ts';

/**
 * French, with the words of the app where it has them (`apps/web/src/locales/fr.po`). The reader is
 * “vous”, without words that would say whether that is a man or a woman, and Fairuz is feminine.
 * Before ; : ! ? and inside « » stands a narrow space that does not break.
 */
export const fr: SiteText = {
  dir: 'ltr',
  script: 'latin',
  region: 'fr_FR',
  name: 'Français',

  shared: {
    links: {
      'get-started': 'Premiers pas',
      questions: 'Questions',
      privacy: 'Confidentialité',
      plugins: 'Extensions',
      'take-part': 'Participer',
    },
    code: 'GitHub',
    language: 'Langue',
    addLanguage: 'Ajouter votre langue',
    download: 'Télécharger Fairuz',
    downloadFor: {
      windows: 'Télécharger pour Windows',
      mac: 'Télécharger pour Mac',
      linux: 'Télécharger pour Linux',
    },
    send: 'Envoyer le lien à mon ordinateur',
    availableFor: 'Pour Windows, Mac et Linux',
    otherSystems: 'Autres systèmes',
    star: 'Étoile',
    starAt: 'Donner une étoile à Fairuz sur GitHub',
    apiKey: 'Clé d’API',
    localModel: 'Modèle local',
    home: 'Fairuz, page d’accueil',
    menu: 'Pages',
    sound: 'Son',
    comma: ',',
    mark: 'Fairuz. Fait un clin d’œil quand on la touche.',
    card: 'Apprendre en bonne compagnie. À côté des mots, un tableau : une jeune fille qui lit.',
  },

  app: {
    search: 'Rechercher ou poser une question…',
    fit: 'Ajuster à la largeur',
    of: '(<b>1</b><b>2</b> sur 2)',
    highlight: 'Surligner',
    ask: 'Demander',
    newChat: 'Nouvelle discussion',
    thinking: 'Réflexion',
    making: 'Prépare une activité',
    made: 'Création d’une activité',
    activity: 'Activité',
    open: 'Ouvrir',
    together: 'Lecture avec Fairuz',
    note: 'Note de Fairuz',
    back: 'Retour',
    onward: 'Suivant',
    play: 'Lancer',
    first: 'Posez une question, ou tapez / pour plus d’options',
    next: 'Répondez, ou tapez / pour plus d’options',
    page: 'p.',
    newProject: 'Nouveau projet',
    drop: 'Déposez ce que vous voulez lire ou étudier',
    chooseFiles: 'Choisir des fichiers',
    noFile: 'Commencer sans fichier',
    whichAi: 'Quelle IA utilisez-vous déjà ?',
    accounts: {
      gemini: 'Votre compte Google',
      claude: 'Votre abonnement Claude Pro ou Max',
      chatgpt: 'Votre compte ChatGPT',
      opencode: 'Vos clés d’API ou vos modèles locaux',
    },
    setUp: 'Configurer',
    settingUp: 'Installation, une seule fois',
    signIn: 'Connectez-vous dans votre navigateur',
    ready: 'Prêt',
    project: 'Projet',
    purpose: 'But',
    whereStart: 'Par où voulez-vous commencer ?',
    plan: {
      today: 'Aujourd’hui',
      tomorrow: 'Demain',
      exam: 'Examen',
      examOn: 'Examen le {day}',
      everyDay: '{time} tous les jours',
      onDays: '{time}, {days}',
      pages: 'p.',
      quiz: 'Quiz',
      talk: 'Avec Fairuz',
      board: 'Tableau blanc',
      open: 'Ouvrir le programme',
      done: 'Marquer comme fait',
      undone: 'Décocher',
      isDone: 'Fait',
      another: 'Un autre jour',
      options: 'Options de « {title} »',
      changeTime: 'Modifier le temps d’étude…',
      studyTime: 'Temps d’étude',
      newDays:
        'Ce qui reste à faire est réparti sur de nouveaux jours, dans la limite du temps avant l’examen.',
      perDay: 'Temps par jour',
      whichDays: 'Jours',
      update: 'Mettre à jour',
      cancel: 'Annuler',
      goToDay: 'Aller à un jour',
      monthBefore: 'Mois précédent',
      monthAfter: 'Mois suivant',
      nothing: 'Rien de prévu.',
      undo: 'Annuler',
      dismiss: 'Fermer',
      moved: '« {name} » est maintenant prévu le {day}.',
      later: 'Les étapes suivantes ont aussi été déplacées.',
      time: 'Temps par jour : {time}.',
      days: 'Jours : {days}.',
      nowOut: 'Il n’y a plus de place pour : {names}.',
      nowIn: 'Il y a de nouveau de la place pour : {names}.',
      more: 'et {count} autres',
      lacks: 'Pas de place avant l’examen pour : {names}.',
      seeWhy: 'Voir pourquoi',
      doesNotFit: 'Pas de place avant l’examen',
      full: 'Il n’y a plus de place.',
      extra: 'Noté comme un complément.',
      useful: 'Noté comme utile, pas essentiel.',
    },
    quiz: {
      practice: 'Entraînement : vérifiez vos réponses et utilisez les indices au fur et à mesure.',
      answered: ['Réponses : 0 sur 2', 'Réponses : 1 sur 2', 'Réponses : 2 sur 2'],
      questions: 'Questions',
      question: 'Question {number}',
      finish: 'Terminer',
      hint: 'Indice',
      nextHint: 'Indice suivant',
      sure: 'C’est sûr ?',
      levels: ['Certitude', 'Doute', 'Au hasard'],
      check: 'Vérifier la réponse',
      right: 'Juste',
      wrong: 'Faux. La réponse est {letter}.',
    },
  },

  home: {
    title: 'Fairuz : une application pour lire et apprendre avec un tuteur IA',
    description:
      'Fairuz est une application open source pour lire et apprendre avec un tuteur IA à vos côtés. Ouvrez-y un manuel, un roman ou un cours entier.',

    hero: {
      title: 'Apprendre en bonne compagnie.',
      lead: 'Un roman, un livre ancien, un exercice qui coince, un examen qui approche : Fairuz est un tuteur IA, là quand vous en avez besoin.',
      terms:
        'Une application gratuite et open source pour vos PDF et livres numériques. Venez avec l’IA que vous avez déjà :',
      painting:
        'Un tableau : une jeune fille en robe jaune, vue de profil, lit un petit livre qu’elle tient d’une main. Son autre bras repose sur un rebord.',
      label:
        '<span class="wide">Jean-Honoré</span> Fragonard, <cite>La Liseuse</cite><span class="wide">, vers 1769. Fonctionne sans batterie.</span>',
    },

    explains: {
      title: 'Je ne comprends pas.',
      body: 'Cela arrive même aux moines. Sélectionnez le mot, la phrase ou la formule, et demandez à Fairuz. Elle vous l’explique juste à côté.',
      painting:
        'Un haut rouleau chinois à l’encre grise. Sous une branche de pin, cinq courtes colonnes d’écriture. Loin en dessous, un vieux moine est assis par terre, courbé, un feuillet de texte sacré tout près du visage. Le logo de Fairuz se tient devant lui.',
      label:
        'Anonyme, <cite>Lecture d’un sutra au clair de lune</cite>, Chine, vers 1332. Le texte au-dessus de lui dit que pas un mot n’est clair.',
      app: 'La fenêtre de Fairuz, avec deux pages des voyages d’Ibn Battûta en arabe et, à côté, une discussion sur la dernière ligne de la première.',
      pages: [
        'Page 12 des voyages d’Ibn Battûta, en arabe.',
        'Page 13 des voyages d’Ibn Battûta, en arabe.',
      ],
      chat: {
        asks: 'Que dit cette ligne ?',
        title: 'Seul au départ de Tanger',
        says: '<p>« Seul, sans un compagnon dont la présence me serait douce. »</p><p>Nous sommes en juin 1325, et il quitte Tanger pour La Mecque. Il avait vingt-deux ans, dit-il à la page suivante <span class="app-link">p. 13</span>.</p><p>Le verbe est <em>anisa</em>, se sentir bien auprès de quelqu’un. L’arabe a aussi un nom pour cela, <em>uns</em>. C’est ce que donne la bonne compagnie.</p>',
      },
    },

    work: {
      title: 'Tu vois mon erreur ?',
      body: 'Ouvrez une photo de votre feuille dans Fairuz. Si vous ne trouvez pas l’erreur, elle dessine directement dessus pour vous la faire voir.',
      painting:
        'Un détail d’une fresque. Un homme chauve se penche et dessine au compas sur une petite ardoise, et quatre élèves regardent. Le logo de Fairuz se tient sur son dos et regarde avec eux.',
      label:
        'Raphaël, <cite>L’École d’Athènes</cite>, vers 1510, détail. Quatre élèves, et aucun n’ose le lui dire.',
      app: 'La fenêtre de Fairuz, avec la photo d’une feuille : une échelle contre un mur, et le calcul à la main de la hauteur qu’elle atteint. Fairuz dessine un carré sur chaque côté, sur le dessin même, puis le calcul est corrigé au stylo.',
      project: 'Mathématiques',
      file: 'L’échelle',
      place: '(1 sur 1)',
      chat: 'L’échelle contre le mur',
      paper:
        'Une échelle dessinée à la main, longue de 5 mètres, dont le pied est à 3 mètres du mur. À côté, le calcul de la hauteur qu’elle atteint, avec pour résultat 5,8 mètres.',
      lines: ['25 = 9 + x²', 'x² = 16', 'x = 4 m'],
      length: '5 m',
      answer: 'votre résultat',
      drew: 'Dessin sur la page 1',
      talk: [
        [
          'L’échelle monte jusqu’où ? Je trouve 5,8\u00a0m. C’est bon ?',
          'Votre dessin est juste, mais l’échelle ne fait que 5\u00a0m. Je l’ai redressée contre le mur : même toute droite, elle n’arrive pas à vos 5,8\u00a0m.',
        ],
        [
          'Ah oui, impossible. Mais où est mon erreur ? Montre-moi sur le dessin.',
          'Regardez les trois carrés sur le dessin. À la première ligne, vous avez additionné celui de l’échelle et celui du sol. Mais celui de l’échelle est le plus grand : il vaut les deux autres réunis.',
        ],
        [
          'Ça fait 4\u00a0m, alors ?',
          'Oui, 4\u00a0m. Et cette fois, ça se tient : l’échelle est plus longue que ça.',
        ],
      ],
    },

    along: {
      title: 'On lit ensemble ?',
      project: 'Don Quichotte',
      body: 'Fairuz a déjà lu le chapitre. À chaque partie, elle vous dit à quoi faire attention, mais pas pourquoi. Une vieille coutume, un jeu de mots ? Il y a une note.',
      painting:
        'Une estampe japonaise : un vieil homme au bonnet bleu sourit à son livre, assis de côté sur un buffle sombre. Derrière lui, sur le dos du buffle, le logo de Fairuz lit par-dessus son épaule.',
      label:
        'Totoya Hokkei, <cite>Sage chinois lisant sur un buffle</cite>, vers 1820. Personne ne tient les rênes.',
      app: 'Le chapitre 2 de Don Quichotte dans Fairuz, lu en trois parties.',
      parts: [
        {
          look: 'Gardez un œil sur le cheval.',
          pages: 'p. 7–8',
          note: '« Aventure » voulait d’abord dire « ce qui doit arriver ». Alors, dans les romans, le chevalier laisse son cheval choisir la route.',
          page: '7',
          place: '(1 sur 8)',
          alt: 'Page 7 de Don Quichotte, en anglais.',
        },
        {
          look: 'Gardez un œil sur l’aubergiste.',
          pages: 'p. 9–11',
          note: 'On disait autrefois « un cochon, sauf votre respect ». Le narrateur s’en passe, juste devant le château de Don Quichotte.',
          page: '9',
          place: '(3 sur 8)',
          alt: 'Page 9 de Don Quichotte, en anglais.',
        },
        {
          look: 'Gardez un œil sur le repas.',
          pages: 'p. 11–13',
          note: 'Le compte est bon : la pièce de huit, celle des pirates, valait huit réaux. Mais ici, « troutlet » n’est pas une petite truite. C’est de la morue séchée.',
          page: '12',
          place: '(6 sur 8)',
          alt: 'Page 12 de Don Quichotte, en anglais.',
        },
      ],
      again: 'Recommencer',
      turn: 'À vous : essayez « Suivant », ou les mots soulignés.',
    },

    looks: {
      title: 'Et ça, c’est quoi ?',
      body: 'Tracez un cadre autour d’une figure, d’une carte ou d’une formule. Quand les mots ne suffisent pas, Fairuz vous prépare quelque chose à essayer.',
      painting:
        'Un tableau : un homme à sa table, près d’une fenêtre, se penche pour poser la main sur un globe céleste. Le logo de Fairuz se tient sur l’armoire, derrière, et regarde le globe d’en haut.',
      label:
        'Johannes Vermeer, <cite>L’Astronome</cite>, 1668. Le livre est ouvert, mais il veut voir par lui-même.',
      project: 'Astronomie',
      place: '(333 sur 632)',
      chat: 'Les boucles de Jupiter',
      app: 'La fenêtre de Fairuz, avec une page d’un vieux manuel d’astronomie et, à côté, une discussion sur sa figure. Ce que Fairuz a fait pour y répondre s’ouvre par-dessus la page.',
      appFigure:
        'Page 317 d’un manuel d’astronomie, en anglais. Sa figure est entourée d’un cadre : la trajectoire de Jupiter vue de la Terre, un anneau de boucles.',
      appCrop: 'La figure dans le cadre.',
      asks: 'Pourquoi Jupiter fait-il des boucles ?',
      says: '<p>Il n’en fait pas. C’est sa trajectoire vue de la Terre, et la Terre bouge aussi.</p><p>Chaque fois que nous le dépassons, Jupiter semble reculer un moment, comme une voiture que l’on double sur la route <span class="app-link">p. 318</span>. Voici les deux points de vue.</p>',
      tries: {
        title: 'Jupiter, deux points de vue',
        sky: 'La trajectoire de Jupiter de 1708 à 1720, avec le Soleil et la Terre.',
        sun: 'Soleil',
        earth: 'Terre',
        jupiter: 'Jupiter',
        stand: 'Vue depuis',
        onEarth: 'la Terre',
        onSun: 'le Soleil',
        year: 'Année',
        fromEarth:
          'Vu de la Terre, Jupiter recule onze fois en douze ans. <b>Passez maintenant au Soleil.</b>',
        fromSun:
          'Vu du Soleil, pas une seule boucle. Tout le monde tourne en rond, la Terre plus vite que Jupiter.',
        scale: 'Les orbites sont à l’échelle, les points non.',
      },
    },

    plans: {
      title: 'J’ai un examen.',
      project: 'Gray’s Anatomy',
      place: '(222 sur 1402)',
      body: 'Dites quand, et combien de temps vous avez par jour. Fairuz lit les pages qu’il faut, puis répartit le travail jour par jour.',
      painting:
        'Une peinture coréenne : de hautes étagères remplies de piles de livres, avec çà et là un vase ou une théière. Le logo de Fairuz se tient sur l’une d’elles et les passe en revue.',
      label:
        'Yi Taek-gyun, <cite>Livres et objets de lettrés</cite>, Corée, fin du XIX<sup>e</sup> siècle, détail. Tout n’est pas au programme.',
      app: 'Un programme dans Fairuz pour les os, les muscles et les nerfs du bras, jour après jour jusqu’à l’examen.',
      asks: 'Mon examen d’anatomie est le {day}. Seulement le membre supérieur. J’ai 45 minutes par jour.',
      made: 'Création du programme',
      says: 'Tout tient dans le temps prévu, et un jour par semaine reste libre.',
      name: 'Le membre supérieur, pour le {day}',
      items: {
        hand: [
          'Les os de la main',
          'Il y en a vingt-sept, alors ils passent en premier, tant que vous avez la tête fraîche.',
        ],
        wrist: ['Réciter les huit os du poignet', 'Vous les nommez, je compte jusqu’à huit.'],
        elbow: [
          'Le coude',
          'Trois os s’y rejoignent. Nerfs, artères, muscles : tout passe par là.',
        ],
        handElbow: ['La main et le coude', 'Un quiz court, pour voir ce qui est resté.'],
        plexus: [
          'Le plexus brachial',
          'C’est souvent la bête noire. Il a une journée pour lui seul.',
        ],
        drawPlexus: [
          'Dessiner le plexus sans regarder',
          'On croit le connaître, jusqu’au moment de le dessiner.',
        ],
        forearm: [
          'Les deux os de l’avant-bras',
          'Grâce au coude, vous en connaissez déjà un bout.',
        ],
        shoulder: [
          'Les os de l’épaule',
          'Clavicule, scapula, humérus : la plupart des muscles de l’épaule s’y attachent.',
        ],
        drawShoulder: [
          'Dessiner l’épaule de mémoire',
          'Les contours suffisent. Ensuite, les noms.',
        ],
        shoulderMuscles: [
          'Les muscles de l’épaule',
          'Vous savez maintenant à quoi ils s’accrochent.',
        ],
        shoulderJoint: [
          'L’articulation de l’épaule',
          'Celle qui bouge le plus, et qui se déboîte le plus.',
        ],
        upperArm: ['Les muscles du bras', 'Ils ne sont que quatre, alors c’est court.'],
        soFar: ['Bilan : os et muscles', 'Ce qui vous échappe reviendra plus tard.'],
        front: ['La face antérieure de l’avant-bras', 'Ce qui ferme la main.'],
        wristAgain: ['Revoir le poignet', 'Quelques jours après, pour voir si c’est resté.'],
        back: ['La face postérieure de l’avant-bras', 'Ce qui rouvre la main.'],
        plexusAgain: ['Revoir le plexus', 'Sur une feuille blanche, comme à l’examen.'],
        nerves: [
          'Les trois grands nerfs',
          'Médian, ulnaire et radial. Ils tombent souvent à l’examen.',
        ],
        arteries: [
          'Les artères de l’aisselle à la main',
          'Un seul vaisseau, qui change de nom en chemin.',
        ],
        handMuscles: [
          'Les petits muscles de la main',
          'Bons à connaître, mais les nerfs comptent davantage.',
        ],
        tendons: ['Les tendons du poignet', 'Ici, une bonne image suffit.'],
        veins: [
          'Les veines du membre supérieur',
          'Elles tombent rarement. Si le temps manque, on les saute en premier.',
        ],
        lymph: ['Les nœuds lymphatiques du membre supérieur', 'Ils tombent rarement, eux aussi.'],
        exam: ['Un examen blanc', 'Aussi long que le vrai, sans le livre.'],
        mixUps: ['Ce que vous confondez encore', 'On le revoit une fois. Ensuite, vous dormez.'],
      },
    },

    asks: {
      title: 'Je crois que j’ai compris.',
      body: 'Fairuz vous pose des questions tirées de vos propres pages. Si vous bloquez, elle vous souffle un indice, pas la réponse. Et ce qui vous a échappé revient plus tard, dans une autre question.',
      painting:
        'Une peinture persane : une école pleine de monde. Des élèves sont assis sur des tapis avec des livres, autour d’un maître à la barbe blanche, et l’un d’eux lui tend un livre. Un garçon a les yeux fermés et la tête sur son bras. Le logo de Fairuz se tient par terre, entre les élèves.',
      label:
        'Shaykh Zada, <cite>Laylâ et Majnûn à l’école</cite>, Hérat, 1524 ou 1525, détail. L’un d’eux dort.',
      app: 'Un quiz dans Fairuz avec deux questions, chacune avec trois choix et deux indices.',
      project: 'Histoire du livre',
      quiz: {
        title: 'Dans une librairie de Bagdad',
        questions: [
          {
            right: 0,
            ask: 'Al-Jâhiz, un écrivain célèbre du IXe siècle, louait des librairies pour la nuit. Pourquoi, à votre avis ?',
            choices: [
              ['Pour lire tout ce qui s’y trouvait'],
              [
                'Pour vendre ses propres livres le matin',
                'Des livres, il en a écrit beaucoup. Mais ce n’est pas pour les vendre qu’il louait la boutique.',
              ],
              [
                'Parce qu’il habitait trop loin',
                'Toute une librairie, juste pour dormir ? Il y avait sûrement des lits moins chers.',
              ],
            ],
            hints: [
              'Qu’est-ce qu’on trouve dans une librairie ?',
              'La nuit, plus de clients, plus personne pour vous déranger. À sa place, que feriez-vous ?',
            ],
            why: 'Son biographe Yâqût raconte que dès qu’un livre lui tombait entre les mains, il le lisait en entier. Avec une librairie pour la nuit, il avait de quoi faire.',
          },
          {
            right: 1,
            ask: 'Vous poussez la porte d’une librairie de Bagdad, en l’an 850. Quel livre n’y trouverez-vous pas, même en cherchant bien ?',
            choices: [
              [
                'Les fables de Kalîla et Dimna',
                'Si, si, elles y sont ! On les lit en arabe depuis une centaine d’années.',
              ],
              ['Les voyages d’Ibn Battûta'],
              [
                'Les poèmes d’Imru’ al-Qays',
                'En 850, ces poèmes ont déjà trois siècles, ou à peu près. Le libraire les connaît par cœur.',
              ],
            ],
            hints: [
              'L’un des trois n’est pas encore écrit.',
              'Lequel des trois est le plus récent ? L’un d’eux apparaît plus haut sur cette page, avec une date.',
            ],
            why: 'Ibn Battûta n’a quitté Tanger qu’en 1325, et il n’a raconté son voyage que trente ans plus tard. Il aurait fallu patienter cinq siècles.',
          },
        ],
      },
      turn: 'La deuxième est pour vous.',
    },

    quiet: {
      title: 'En bonne compagnie, on sait aussi se taire.',
      body: 'Il n’a rien demandé, alors Fairuz ne dit rien.',
      painting:
        'Un tableau : un jeune homme en robe vert vif et turban, allongé à plat ventre sur un tapis devant un mur de carreaux bleu profond. Il lit un grand livre, le menton dans la main. Sur le sol de pierre, un peu plus loin, se tient le logo de Fairuz.',
      label: 'Osman Hamdi Bey, <cite>Jeune émir à l’étude</cite>, 1878.',
    },

    seat: {
      title: 'Prenez place.<br />Fairuz est gratuite.',
      account: 'Venez avec l’IA que vous avez déjà :',
      painting:
        'Un tableau : un fauteuil vide, la nuit. Sur le siège, deux livres et une bougie allumée. Le logo de Fairuz se tient sur l’accoudoir.',
      label:
        'Vincent van Gogh, <cite>La Chaise de Gauguin</cite>, 1888. Les livres et la bougie sont inclus.',
    },

    last: {
      title: 'Vous avez tenu plus longtemps que lui.',
      painting:
        'Un tableau sombre : un étudiant coiffé d’un chapeau, endormi sur sa chaise derrière une tour de vieux livres. Tout en haut de la tour, le logo de Fairuz, endormi lui aussi.',
      label:
        'Constantin Verhout, <a href="page:pictures"><cite>L’Étudiant endormi</cite></a>, 1663.',
      maker: `Créée par <a href="${X}" title="@z4uqv, X">Mehdi</a>`,
      asleep: 'Fairuz, endormie.',
      wakes: 'Fairuz, endormie. Se réveille quand on la touche.',
      hums: 'Fairuz, réveillée, fredonne avec la musique.',
    },
  },

  questions: {
    title: 'Questions sur Fairuz',
    description:
      'Ce que coûte Fairuz, avec quelle IA elle fonctionne, où vont vos fichiers, ce que vous pouvez ouvrir ou non, et pourquoi Windows se méfie du téléchargement.',
    heading: 'Vous avez des doutes. Tant mieux.',
    painting:
      'Une estampe aux couleurs claires et sans ombres : une femme en robe bleu foncé est assise à un secrétaire ouvert, devant un papier peint à feuilles vertes. Les yeux baissés, elle porte une enveloppe à ses lèvres pour la fermer.',
    label: 'Mary Cassatt, <cite>La Lettre</cite>, 1890-1891. Elle, elle devra attendre la réponse.',
    list: {
      cost: ['Combien coûtez-vous ?', 'Rien. Et chez moi, il n’y a rien à acheter non plus.'],
      ai: [
        'Quelle IA me faut-il ?',
        'Je n’ai pas d’IA à moi, vous vous connectez donc avec la vôtre. Avec Gemini, un compte Google ordinaire suffit. ChatGPT et Claude demandent un abonnement payant, et vos questions comptent dans ses limites. <a href="page:get-started#ai">Laquelle choisir</a>',
      ],
      directly: [
        'Pourquoi pas juste ChatGPT ?',
        'Vous pouvez. Mais avec moi, le livre est ouvert juste à côté, vous montrez une ligne ou une figure sans rien copier, et je renvoie à la page dont je parle.',
      ],
      wrong: [
        'Avez-vous toujours raison ?',
        'Non. Et quand je me trompe, j’ai l’air tout aussi sûre de moi. C’est pour cela que je renvoie à la page. Allez voir.',
      ],
      opens: [
        'Que pouvez-vous ouvrir ?',
        'Des PDF, des livres numériques, des scans, des photos de pages, des diapositives, des fichiers Word et des pages web.',
      ],
      'opens-not': [
        'Qu’est-ce que vous n’ouvrez pas ?',
        'Les livres protégés contre la copie, c’est-à-dire la plupart de ceux de la boutique Kindle. Seule l’application de la boutique peut les ouvrir. Et je ne sais ni écouter, ni regarder une vidéo, ni lire une feuille de calcul.',
      ],
      languages: [
        'Vous parlez ma langue ?',
        'Je réponds dans la langue de votre message, et vos livres peuvent être dans n’importe laquelle. Mes menus sont en français, en anglais et en arabe.',
      ],
      phone: [
        'Et sur téléphone ?',
        'Non, ni sur une tablette. Il me faut un ordinateur, sous Windows, macOS ou Linux.',
      ],
      files: [
        'Que faites-vous de mes fichiers ?',
        'Ils restent sur votre ordinateur. Quand vous me demandez quelque chose, les pages nécessaires sont envoyées à l’IA que vous avez choisie, et parfois vos notes, vos surlignages, des discussions précédentes, vos réponses aux quiz ou la liste des pages que vous avez ouvertes. Dans la discussion, vous voyez quelles pages j’ai lues.',
      ],
      others: [
        'Qui d’autre voit mes fichiers ?',
        'L’entreprise qui est derrière l’IA que vous avez choisie, selon les conditions de votre compte. Certains comptes l’autorisent à entraîner ses modèles avec ce que vous envoyez, sauf si vous désactivez l’option. Personne d’autre : je n’ai ni comptes, ni serveur qui garde quoi que ce soit. <a href="page:privacy">Tout ce qui est envoyé</a>',
      ],
      source: [
        'Êtes-vous open source ?',
        `Oui. Tout le monde peut <a href="${REPO}">lire mon code</a>, le modifier et le transmettre, sous <a href="${REPO}/blob/main/LICENSE">licence MIT</a>.`,
      ],
      abandoned: [
        'Et si vous disparaissez un jour ?',
        'Vos fichiers seront toujours sur votre ordinateur, et vos notes et vos discussions peuvent être enregistrées en texte brut, que n’importe quel programme ouvre. Mon code reste public, pour que quelqu’un d’autre puisse continuer.',
      ],
      warning: [
        'Pourquoi Windows se méfie-t-il ?',
        'Il ne me connaît pas. Un certificat pour Windows est payant, et personne n’en a acheté. <a href="page:get-started#windows">Comment m’ouvrir quand même</a>. Un Mac demande seulement une fois avant de m’ouvrir.',
      ],
      broken: [
        'Quelque chose ne marche pas ?',
        `Ouvrez les paramètres et choisissez Signaler un problème, à la fin de Général. Si je ne m’ouvre même pas, écrivez à <a href="mailto:${CONTACT}">${CONTACT}</a>. C’est quelqu’un qui vous lira, pas moi.`,
      ],
      name: [
        'Qui vous a donné ce nom ?',
        'Mehdi, qui me développe et aime les chansons de Fairuz, la chanteuse libanaise. Le mot veut aussi dire turquoise en arabe, et ma pierre en est une.',
      ],
    },
  },

  start: {
    title: 'Télécharger Fairuz pour Windows, Mac et Linux',
    description:
      'Toutes les étapes, du téléchargement à votre premier livre, sur Windows, Mac et Linux, et avec l’IA que vous avez.',
    heading: 'Premiers pas.',
    lead: 'Gardez cette page ouverte. Elle vous accompagne du téléchargement jusqu’à votre premier livre.',
    begun: {
      windows: `<strong>Le téléchargement a commencé.</strong> Rien ne vient ? <a href="${download('windows')}">Voici le fichier</a>`,
      mac: `<strong>Le téléchargement a commencé.</strong> Il est pour un Mac avec une puce Apple. Si le vôtre a un processeur Intel, <a href="${download('macIntel')}">prenez plutôt ce fichier</a>. Rien ne vient ? <a href="${download('mac')}">Le revoici</a>`,
    },
    next: 'La suite : l’installer',
    painting:
      'Un tableau : une jeune fille en robe bleue montre une ligne dans un livre avec une longue épingle. À côté d’elle, un petit enfant a le doigt sur la même page.',
    label:
      'Jean Siméon Chardin, <cite>La Petite Maîtresse d’école</cite>, après 1740. Une ligne à la fois.',

    install: {
      title: 'Installez Fairuz chez vous.',
      systems: 'Votre système',
      copy: 'Copier',
      copied: 'Copié',
      windows: {
        ways: [
          {
            steps: [
              [
                'Télécharger Fairuz',
                `<a href="${download('windows')}">${FILES.windows}</a> est pour Windows 10 et 11.`,
              ],
              [
                'Garder le fichier',
                'Peu de gens l’ont déjà, alors votre navigateur le bloquera peut-être. Dans Chrome, choisissez <strong>Télécharger le fichier suspect</strong>. Dans Edge, cliquez sur les trois points à côté du fichier, puis sur <strong>Conserver</strong>, <strong>Afficher plus</strong> et <strong>Conserver quand même</strong>.',
              ],
              ['L’ouvrir', 'Il est dans vos téléchargements.'],
              [
                'Passer l’avertissement',
                'Windows ne connaît pas Fairuz, parce que personne n’a payé de certificat. Choisissez <strong>Informations complémentaires</strong>, puis <strong>Exécuter quand même</strong>.',
              ],
              [
                'Attendre un instant',
                'Fairuz s’installe toute seule et s’ouvre. Il n’y a rien à choisir. Ensuite, elle est dans le menu Démarrer.',
              ],
            ],
          },
        ],
        notes: [
          [
            'Pas de « Exécuter quand même » ?',
            'Alors le contrôle intelligent des applications (Smart App Control) est actif, et Windows n’accepte que les applications qu’il connaît. Tant qu’il est actif, Fairuz ne peut pas s’installer. Vous le trouverez dans l’application Sécurité Windows, sous Contrôle des applications et du navigateur.',
          ],
          [
            'Les nouvelles versions',
            'Fairuz vous prévient quand il y en a une. Choisissez <strong>Télécharger</strong>, puis <strong>Redémarrer</strong>, et elle l’installe.',
          ],
        ],
      },
      mac: {
        ways: [
          {
            steps: [
              [
                'Télécharger Fairuz',
                `Ouvrez le menu Pomme et choisissez <strong>À propos de ce Mac</strong>. Si la puce est une M1 ou plus récente, prenez <a href="${download('mac')}">le fichier pour les puces Apple</a>. S’il y est écrit Intel, prenez <a href="${download('macIntel')}">celui pour Intel</a>. Il faut macOS 13 ou plus récent.`,
              ],
              [
                'La mettre dans Applications',
                'Ouvrez le fichier. Dans sa fenêtre, faites glisser Fairuz sur Applications.',
              ],
              [
                'L’ouvrir',
                'Ouvrez Fairuz depuis Applications. La première fois, votre Mac demande si vous voulez vraiment ouvrir une app téléchargée d’Internet. Choisissez <strong>Ouvrir</strong>.',
              ],
            ],
          },
        ],
        notes: [
          [
            'Les nouvelles versions',
            'Fairuz vous prévient quand il y en a une. Choisissez <strong>Télécharger</strong>, puis <strong>Redémarrer</strong>, et elle l’installe.',
          ],
        ],
      },
      linux: {
        ways: [
          {
            name: 'Ubuntu, Debian, Mint',
            steps: [
              [
                'Télécharger Fairuz',
                `Prenez <a href="${download('deb')}">${FILES.deb}</a>. Il faut un processeur Intel ou AMD.`,
              ],
              [
                'Taper une ligne',
                'Ouvrez un terminal dans le dossier du fichier, et tapez cette ligne. Elle demande votre mot de passe, et n’affiche rien pendant que vous le tapez.',
                LINES.deb,
              ],
              ['L’ouvrir', 'Fairuz est maintenant parmi vos applications.'],
            ],
          },
          {
            name: 'Tout autre Linux',
            steps: [
              [
                'Télécharger Fairuz',
                `Prenez <a href="${download('appImage')}">${FILES.appImage}</a> et mettez ce fichier dans un dossier où il peut rester. Il lui faut aussi un processeur Intel ou AMD.`,
              ],
              [
                'L’ouvrir',
                'Ouvrez un terminal dans ce dossier, et tapez cette ligne.',
                LINES.appImage,
              ],
              [
                'La mettre dans le menu',
                '<a href="https://github.com/mijorus/gearlever">Gear Lever</a> lui donne une icône et une place parmi vos applications.',
              ],
            ],
          },
        ],
        notes: [
          [
            'Deux choses qui peuvent mal tourner',
            'Si le fichier est introuvable, le terminal est dans un autre dossier. Tapez d’abord <code>cd ~/Téléchargements</code>, ou le dossier où votre navigateur met ses fichiers. Et sur Ubuntu 24.04 ou plus récent, prenez le .deb : l’AppImage s’y ouvre aussi, mais sans le bac à sable qui vous protège des fichiers malveillants.',
          ],
          [
            'Les nouvelles versions',
            'Fairuz vous prévient quand il y en a une. Choisissez <strong>Télécharger</strong>, puis <strong>Redémarrer</strong>, et elle l’installe.',
          ],
        ],
      },
    },

    practice: {
      windows: {
        about: 'Voici l’avertissement. Essayez d’abord ici.',
        title: 'Windows a protégé votre ordinateur',
        body: 'Microsoft Defender SmartScreen a empêché le démarrage d’une application non reconnue. L’exécution de cette application peut mettre votre ordinateur en danger.',
        close: 'Fermer',
        more: 'Informations complémentaires',
        app: 'Application :',
        publisher: 'Éditeur :',
        unknown: 'Éditeur inconnu',
        run: 'Exécuter quand même',
        dont: 'Ne pas exécuter',
        after: {
          more: '« Exécuter quand même » est apparu.',
          dont: 'La fenêtre se ferme, et rien n’est installé. Il faudrait rouvrir le fichier.',
          run: 'C’est tout. Fairuz s’installe et s’ouvre.',
        },
      },
      mac: {
        about: 'Votre Mac pose cette question une seule fois. Essayez d’abord ici.',
        title: '« Fairuz » est une app téléchargée d’Internet. Voulez-vous vraiment l’ouvrir ?',
        cancel: 'Annuler',
        open: 'Ouvrir',
        after: {
          cancel: 'Fairuz reste fermée. Vous pourrez l’ouvrir quand vous voudrez.',
          open: 'C’est tout. Fairuz s’ouvre.',
        },
      },
      linux: {
        about: 'Voici à quoi cela ressemble.',
        title: 'Terminal',
      },
    },

    book: {
      title: 'Donnez-\u2060lui un livre.',
      parts: [
        [
          'Comment l’ajouter',
          'Faites-le glisser dans la fenêtre, ou cliquez sur <strong>Choisir des fichiers</strong>. Vous pouvez aussi déposer un dossier entier ou un fichier zip, ou coller le lien d’une page web. Vous pourrez ajouter d’autres fichiers plus tard.',
        ],
        [
          'Ce qui s’ouvre',
          'Les PDF, les livres numériques (EPUB), les scans, les photos, les diapositives, les fichiers Word, le texte brut et les pages web, dans toutes les langues. Ce qui ne s’ouvre pas : les livres protégés contre la copie, l’audio, la vidéo et les feuilles de calcul.',
        ],
        [
          'Diapositives et fichiers Word',
          'Il leur faut LibreOffice, qui est gratuit. Si vous ne l’avez pas, Fairuz propose de le télécharger, entre 210 et 380 Mo. Vous pouvez continuer pendant ce temps.',
        ],
      ],
    },

    ai: {
      title: 'Prêtez-\u2060lui votre IA.',
      lead: 'Fairuz n’en a pas à elle. Elle passe par le compte que vous avez déjà, et vous demande lequel dès que votre livre est ajouté. Cliquez sur le vôtre pour voir quoi faire.',
      none: 'Je n’en ai aucune',
      list: {
        gemini: {
          name: 'Gemini',
          lead: 'Un compte Google personnel suffit, si vous avez 18 ans ou plus. C’est gratuit jusqu’à une limite, remise à zéro chaque semaine. Avec un abonnement, Google AI Pro ou supérieur, vous avez plus de marge.',
          ways: [
            {
              steps: [
                [
                  'Cliquer sur Gemini',
                  'Fairuz télécharge pour cela le programme de Google, qui s’appelle Antigravity.',
                ],
                [
                  'Se connecter',
                  'La page s’ouvre dans votre navigateur. Connectez-vous avec votre compte Google et autorisez l’accès. Si la page affiche ensuite un code, copiez-le et collez-le dans Fairuz.',
                ],
                [
                  'Revenir à Fairuz',
                  'Quand vous y lisez <strong>Prêt</strong>, cliquez sur <strong>Continuer</strong>. Tout cela n’est à faire que la première fois.',
                ],
              ],
            },
          ],
        },
        claude: {
          name: 'Claude',
          lead: 'Il faut un abonnement payant, Pro ou supérieur. Vos questions comptent dans ses limites.',
          ways: [
            {
              steps: [
                [
                  'Cliquer sur Claude',
                  'Fairuz télécharge pour cela le programme d’Anthropic, qui s’appelle Claude Code.',
                ],
                [
                  'Se connecter',
                  'La page s’ouvre dans votre navigateur. Connectez-vous avec votre compte Claude et autorisez l’accès. Si la page affiche ensuite un code, copiez-le et collez-le dans Fairuz.',
                ],
                [
                  'Revenir à Fairuz',
                  'Quand vous y lisez <strong>Prêt</strong>, cliquez sur <strong>Continuer</strong>. Tout cela n’est à faire que la première fois.',
                ],
              ],
            },
          ],
        },
        chatgpt: {
          name: 'ChatGPT',
          lead: 'Il faut un abonnement payant, Plus ou supérieur. Free et Go ne suffisent pas. Vos questions comptent dans les limites de votre abonnement.',
          ways: [
            {
              steps: [
                [
                  'Cliquer sur ChatGPT',
                  'Fairuz télécharge pour cela le programme d’OpenAI, qui s’appelle Codex. Il pèse environ 200 Mo : avec une connexion lente, il faut dix minutes ou plus.',
                ],
                [
                  'Se connecter',
                  'La page s’ouvre dans votre navigateur. Connectez-vous avec votre compte ChatGPT et autorisez l’accès. Si la page affiche ensuite un code, copiez-le et collez-le dans Fairuz.',
                ],
                [
                  'Revenir à Fairuz',
                  'Quand vous y lisez <strong>Prêt</strong>, cliquez sur <strong>Continuer</strong>. Tout cela n’est à faire que la première fois.',
                ],
              ],
            },
          ],
        },
        opencode: {
          name: 'OpenCode',
          lead: 'Une application gratuite qui donne accès à de nombreux services, et aux modèles sur votre ordinateur. Avec une clé, le service vous facture ce que vous demandez. Votre propre modèle ne coûte rien, mais demande un ordinateur puissant.',
          ways: [
            {
              name: 'Avec une clé d’API',
              steps: [
                [
                  'Cliquer sur OpenCode',
                  'Sur Mac et Linux, Fairuz le télécharge, environ 130 Mo. Sous Windows, <a href="https://opencode.ai/docs">téléchargez vous-même sa version en ligne de commande (CLI)</a> et décompressez-la dans ce dossier : <code>%USERPROFILE%\\.opencode\\bin</code>',
                ],
                [
                  'Connecter votre service',
                  'Ouvrez un nouveau terminal et tapez cette ligne. Choisissez-y votre service, et collez la clé. Fairuz ne la voit jamais.',
                  LINES.openCode,
                ],
                [
                  'Revenir à Fairuz',
                  'Cliquez sur <strong>Vérifier à nouveau</strong>, choisissez un modèle, puis cliquez sur <strong>Continuer</strong>.',
                ],
              ],
            },
            {
              name: 'Avec un modèle sur votre ordinateur',
              steps: [
                [
                  'Lancer le modèle',
                  'Prenez-en un, dans Ollama ou LM Studio, qui sache se servir d’outils. Sinon, il ne peut pas regarder dans vos fichiers.',
                ],
                [
                  'Lui donner de la place',
                  'Dans les réglages d’Ollama, mettez la longueur de contexte (<bdi>Context length</bdi>) sur 64k ou plus. Avec moins, l’essentiel de ce que Fairuz envoie échappe au modèle. Dans LM Studio, démarrez le serveur.',
                ],
                [
                  'Cliquer sur OpenCode dans Fairuz',
                  'Fairuz le télécharge. Sous Windows, c’est à vous de le faire, comme avec une clé. Le modèle apparaît ensuite tout seul.',
                ],
              ],
            },
          ],
        },
        none: {
          name: 'Aucune',
          lead: 'Alors commencez par Gemini. Un compte Google personnel suffit si vous avez 18 ans ou plus, et vous en avez peut-être déjà un. C’est gratuit jusqu’à une limite, remise à zéro chaque semaine.',
          ways: [
            {
              steps: [
                [
                  'Cliquer sur Gemini',
                  'Fairuz télécharge pour cela le programme de Google, qui s’appelle Antigravity.',
                ],
                [
                  'Se connecter',
                  'La page s’ouvre dans votre navigateur. Connectez-vous avec votre compte Google et autorisez l’accès. Si la page affiche ensuite un code, copiez-le et collez-le dans Fairuz.',
                ],
                [
                  'Revenir à Fairuz',
                  'Quand vous y lisez <strong>Prêt</strong>, cliquez sur <strong>Continuer</strong>. Ou, à la place de tout cela, cliquez sur <strong>Passer</strong> : vous pouvez alors lire et prendre des notes, mais personne ne répond.',
                ],
              ],
            },
          ],
        },
      },
      later:
        'Vous pourrez en changer plus tard, dans les paramètres, sous <strong>IA</strong>. Vos livres, vos notes et vos discussions restent en place.',
    },

    talk: {
      title: 'Dites-\u2060lui ce qui vous amène.',
      steps: [
        [
          'Répondre à ses questions',
          'Fairuz parcourt vos fichiers, puis vous demande ce que vous voulez en faire. Cliquez sur une réponse, ou écrivez la vôtre.',
        ],
        [
          'Lire ce qu’elle propose',
          'Un nom pour le projet, et à quoi il sert. Vous pouvez en changer chaque mot.',
        ],
        [
          'Choisir par où commencer',
          'Le projet s’ouvre avec le livre, et votre première discussion à côté.',
        ],
        [
          'Lire, et demander',
          'Sélectionnez une ligne que vous ne comprenez pas, ou tracez un cadre autour d’une figure, et posez votre question. Dans un livre numérique, cliquez sur la figure.',
        ],
      ],
      hurry:
        'Pas le temps ? Cliquez sur <strong>Passer</strong>, et le projet s’ouvre sans aucune question.',
      books: 'Essayer avec',
      over: 'Avec votre propre livre, le projet s’ouvre à ce moment-là, et Fairuz répond.',
      again: 'Recommencer',
      list: {
        gray: {
          title: 'Gray’s Anatomy',
          says: 'C’est Gray’s Anatomy, l’édition de 1918 : le corps entier, en 1 402 pages. Vous n’aurez sans doute pas besoin de tout.',
          asks: 'À quoi va-t-il vous servir ?',
          answers: [
            {
              say: 'Un examen dans trois semaines, seulement le bras',
              reply:
                'Alors je commencerais par la main. Elle a vingt-sept os, et presque tout le bras travaille pour elle.',
              name: 'Anatomie du bras',
              purpose: 'Réussir l’examen dans trois semaines. Seulement le bras.',
              starts: [
                [
                  'Interroge-moi sur les os de la main',
                  'Dix questions, puis un programme pour les trois semaines',
                ],
                ['Lis avec moi ce qui concerne la main', 'Pages 222 à 227, une partie à la fois'],
              ],
            },
            {
              say: 'Je dessine, et je veux savoir ce qu’il y a sous la peau',
              reply:
                'Alors la plus grande partie du texte peut attendre. Ce sont les planches qu’il vous faut.',
              name: 'L’anatomie pour le dessin',
              purpose: 'Comprendre ce qui donne sa forme au corps, pour le dessiner.',
              starts: [
                [
                  'Montre-moi ce qui forme l’épaule',
                  'Les muscles qui se voient de l’extérieur, planche par planche',
                ],
                ['Commençons par la main', 'Ce qui bouge quand elle se ferme'],
              ],
            },
            {
              say: 'À chercher des choses précises',
              reply:
                'Alors il n’y a rien à prévoir. Demandez, et j’ouvre la page où cela se trouve.',
              name: 'Gray’s Anatomy',
              purpose: 'Chercher des choses précises, avec la page où elles se trouvent.',
              starts: [
                ['Où est le canal carpien ?', 'Une réponse avec des liens vers les pages'],
                ['Ouvre simplement le livre', 'Je suis là si vous avez une question'],
              ],
            },
          ],
        },
        quixote: {
          title: 'Don Quichotte',
          says: 'Don Quichotte, le premier volume, dans la traduction anglaise de John Ormsby. L’histoire d’un homme qui a trop lu.',
          asks: 'Comment voulez-vous le lire ?',
          answers: [
            {
              say: 'Pour le plaisir, et je ne l’ai jamais lu',
              reply:
                'Alors je ne dis rien de la suite. Nous pourrions lire le premier chapitre ensemble.',
              name: 'Don Quichotte',
              purpose: 'Le lire pour la première fois, pour le plaisir. Sans rien dévoiler.',
              starts: [
                [
                  'Lis le chapitre 1 avec moi',
                  'En plusieurs parties, chacune avec un détail à guetter',
                ],
                ['Laisse-moi simplement lire', 'Je suis là si vous avez une question'],
              ],
            },
            {
              say: 'Je dois écrire une dissertation dessus',
              reply:
                'Alors cherchons d’abord une question. On ne lit pas de la même façon quand on cherche quelque chose.',
              name: 'Dissertation sur Don Quichotte',
              purpose: 'Écrire une dissertation pour un cours. Le sujet reste à trouver.',
              starts: [
                [
                  'Aide-moi à trouver une question',
                  'À partir de ce qui vous frappe dans les premiers chapitres',
                ],
                [
                  'Lis le chapitre 1 avec moi',
                  'En plusieurs parties, avec des notes qui resserviront',
                ],
              ],
            },
            {
              say: 'Je l’ai lu il y a des années, et je veux y revenir',
              reply: 'Voyons ce qu’il vous en reste. Les moulins, sans doute. Et à part eux ?',
              name: 'Don Quichotte, de nouveau',
              purpose: 'Revenir à un livre lu il y a des années.',
              starts: [
                ['Demande-moi ce que je sais encore', 'Quelques questions, avec des indices'],
                ['Emmène-moi aux moulins à vent', 'Le chapitre 8, avec la page ouverte'],
              ],
            },
          ],
        },
        young: {
          title: 'Un manuel d’astronomie',
          says: 'Un manuel d’astronomie de 1902. Personne n’avait encore vu Pluton.',
          asks: 'Qu’est-ce qui vous y amène ?',
          answers: [
            {
              say: 'Je veux comprendre le ciel',
              reply:
                'Pas d’examen, donc ni programme ni quiz. Nous pourrions commencer par une chose étrange.',
              name: 'Le ciel',
              purpose: 'Comprendre ce que l’on voit dans le ciel, par curiosité.',
              starts: [
                [
                  'Pourquoi les planètes font-elles des boucles ?',
                  'Page 317, avec quelque chose à essayer',
                ],
                [
                  'Lis le premier chapitre avec moi',
                  'En plusieurs parties, aussi loin que vous voulez',
                ],
              ],
            },
            {
              say: 'J’ai un cours d’astronomie',
              reply:
                'Les planètes tournent comme avant, mais le livre a vieilli. Je vous dirai ce qui a changé depuis.',
              name: 'Cours d’astronomie',
              purpose: 'Suivre le cours, et voir ce qui a changé depuis 1902.',
              starts: [
                ['Revoyons comment bougent les planètes', 'Avec les figures ouvertes'],
                [
                  'Interroge-moi sur ce que j’ai lu',
                  'Des questions sur les pages que vous avez ouvertes',
                ],
              ],
            },
            {
              say: 'J’aime la science ancienne',
              reply: 'Alors vous allez aimer ses erreurs.',
              name: 'L’astronomie en 1902',
              purpose: 'Voir ce que l’on savait en 1902, et ce que l’on ignorait.',
              starts: [
                ['Que pensait-on de Mars ?', 'Avec les pages, et ce que l’on sait aujourd’hui'],
                ['Lis le premier chapitre avec moi', 'Comme on l’aurait lu en 1902'],
              ],
            },
          ],
        },
      },
    },

    stuck: {
      title: 'Quelque chose bloque ?',
      body: `Écrivez à <a href="mailto:${CONTACT}">${CONTACT}</a> et dites ce que vous avez fait et ce que vous voyez. Beaucoup de réponses sont déjà dans les <a href="page:questions">Questions</a>.`,
    },
  },

  privacy: {
    title: 'Fairuz et votre vie privée',
    description:
      'Ce qui quitte votre ordinateur quand vous utilisez Fairuz, qui le reçoit, si une IA s’en sert pour s’entraîner, et comment tout supprimer.',
    /** What stands after the hyphen keeps the word in one line. */
    heading: 'Qui lit par-\u2060dessus votre épaule ?',
    lead: 'Personne chez Fairuz. Seulement l’IA que vous avez choisie, quand vous lui demandez quelque chose.',
    hurry: 'Peu de temps ?',
    painting:
      'Un tableau : une jeune femme écrit une lettre à une table. Une autre, appuyée sur sa chaise, lit en même temps qu’elle. Une troisième nous regarde, et un petit chien observe la scène depuis un tabouret.',
    label: 'Gerard ter Borch, <cite>La Curiosité</cite>, vers 1660. Même le chien veut savoir.',

    story: {
      app: 'La page 9 de Don Quichotte dans Fairuz, en anglais. Une ligne y est surlignée et, dans la discussion à côté, Fairuz répond à une question sur cette ligne.',
      chat: 'Pardon pour les cochons',
      first:
        'Je l’ai parcouru : un chevalier, une auberge qu’il prend pour un château, et un narrateur que cela amuse beaucoup. Par où voulez-vous commencer ?',
      asks: 'Pourquoi s’excuser de parler de cochons ?',
      query: 'demander pardon avant de dire cochon Espagne XVIIe siècle',
      searched: 'Recherche de « {query} » sur le web',
      says: '<p>Parce que les gens polis le faisaient. On ne parlait pas de cochons en bonne compagnie sans demander d’abord pardon.</p><p>Le narrateur s’y refuse, juste devant l’auberge que Don Quichotte prend pour un château <span class="app-link">p. 9</span>.</p>',
      steps: {
        starts: [
          'Vous créez un projet.',
          'Les pages de votre livre partent.',
          'Votre IA les parcourt, pour que vous décidiez ensemble de ce que vous voulez apprendre. Parfois, ce sont toutes les pages.',
        ],
        reads: [
          'Vous lisez, surlignez et prenez des notes.',
          'Rien.',
          'Tout cela est gardé dans un dossier sur votre ordinateur. Un fichier ajouté plus tard y reste aussi, tant que vous ne demandez rien qui le concerne.',
        ],
        asks: [
          'Vous posez une question sur une ligne.',
          'Votre question, la ligne et la page 9.',
          'S’il en faut plus pour répondre, d’autres pages partent aussi, et parfois des notes, des surlignages, des discussions précédentes ou des réponses aux quiz. Dans la discussion, vous voyez quelles pages ont été lues.',
        ],
        searches: [
          'Votre IA fait une recherche.',
          'Les mots de la recherche.',
          'La discussion les montre, mot pour mot. L’IA a pour consigne de ne rien y mettre de personnel.',
        ],
        closes: [
          'Vous fermez Fairuz.',
          'Rien.',
          'Tout ce que vous avez est dans ce dossier. Ce que votre IA a reçu est chez l’entreprise qui est derrière elle, et <a href="#learns">certaines entreprises s’en servent pour entraîner leurs modèles</a>.',
        ],
      },
      folder: {
        library: 'Vos fichiers',
        database: 'Vos notes, discussions, surlignages et quiz',
        profile: 'Ce que vous avez dit de vous à Fairuz',
        plugins: 'Les extensions que vous avez ajoutées',
        logs: 'Les erreurs, sans vos textes ni les noms de vos fichiers',
      },
    },

    out: {
      title: 'Tout ce qui est envoyé',
      when: 'Quand',
      what: 'Ce qui part',
      who: 'Qui le reçoit',
      groups: {
        itself: {
          name: 'Automatiquement',
          rows: [
            [
              'Une minute après le démarrage, puis toutes les quatre heures',
              'Une question : existe-t-il une nouvelle version ? Vous décidez quand la télécharger',
              'GitHub',
            ],
            [
              'Une fois pour chaque langue dont Fairuz vérifie l’orthographe, sous Windows et Linux',
              'Le téléchargement d’un dictionnaire',
              'Google',
            ],
          ],
        },
        you: {
          name: 'Quand vous faites quelque chose',
          rows: [
            ['Vous créez un projet', 'Les pages de ses fichiers, parfois toutes', 'Votre IA'],
            [
              'Vous demandez quelque chose',
              'Ce que vous avez écrit, la page qui est ouverte, ce que vous avez dit de vous à Fairuz, et ce qu’il faut d’autre pour répondre : des pages, et parfois des notes, des surlignages, des discussions précédentes, des réponses aux quiz ou le temps pendant lequel des pages sont restées ouvertes',
              'Votre IA',
            ],
            [
              'Votre IA fait une recherche',
              'Les mots de la recherche, que la discussion montre',
              'L’entreprise qui est derrière votre IA. Avec OpenCode, un service de recherche comme Exa',
            ],
            ['Vous ajoutez une page web', 'Une visite, sans vos cookies', 'Ce site web'],
            [
              'Vous installez une IA, ou ouvrez des diapositives ou un fichier Word pour la première fois',
              'Un téléchargement',
              'L’entreprise qui est derrière cette IA, ou LibreOffice',
            ],
            [
              'Vous cherchez sur le web depuis la barre de recherche de Fairuz',
              'Ce que vous avez tapé, dans votre navigateur',
              'DuckDuckGo',
            ],
            [
              'Vous signalez un problème ou proposez une idée',
              'Ce que vous voyez dans cette fenêtre avant de cliquer sur Envoyer',
              'Mehdi, par e-mail, en passant par Cloudflare',
            ],
            [
              'Vous activez une extension faite par quelqu’un d’autre',
              'Tout ce qu’elle veut. N’activez donc que celles auxquelles vous faites confiance',
              'La personne qui l’a faite',
            ],
          ],
        },
      },
    },

    learns: {
      title: 'Votre IA apprend-\u2060elle de vous ?',
      which: 'Votre IA',
      lookedUp: 'Vérifié le 27 décembre 2026.',
      list: {
        gemini: {
          short: 'Oui, sauf si vous le désactivez.',
          says: [
            'Google se sert de ce qui passe par Antigravity, le programme qui fait marcher Gemini dans Fairuz, pour améliorer ses produits. Des personnes qui travaillent pour Google peuvent le lire, et Google demande de ne rien envoyer de confidentiel.',
          ],
          steps: [
            [
              'Ouvrir un terminal',
              'Tapez cette ligne. Elle lance Antigravity, que Fairuz a installé.',
              LINES.antigravity,
            ],
            [
              'Ouvrir ses réglages',
              'Tapez <code>/settings</code> et cherchez « telemetry » : tout y est en anglais.',
            ],
            [
              'Désactiver l’option',
              'Elle s’appelle <strong>Enable Telemetry</strong>, et vaut pour tout votre compte.',
            ],
          ],
          pages: [
            ['Les conditions de Google', 'https://antigravity.google/terms'],
            ['À propos de l’option', 'https://antigravity.google/docs/settings'],
          ],
        },
        chatgpt: {
          short: 'Oui, sauf si vous le désactivez.',
          says: [
            'Avec un abonnement personnel, comme Plus ou Pro, OpenAI entraîne ses modèles avec ce que vous envoyez. Avec celui d’une école ou d’une entreprise, non.',
          ],
          steps: [
            [
              'Ouvrir ChatGPT',
              'Dans votre navigateur, avec le compte que vous utilisez dans Fairuz.',
            ],
            [
              'Aller dans les paramètres',
              'Choisissez <strong>Paramètres</strong>, puis <strong>Contrôles des données</strong>.',
            ],
            [
              'Désactiver l’option',
              'Elle s’appelle <strong>Améliorer le modèle pour tous</strong>.',
            ],
          ],
          pages: [
            [
              'Ce qu’en dit OpenAI',
              'https://help.openai.com/fr-fr/articles/7730893-data-controls-faq',
            ],
          ],
        },
        claude: {
          short: 'Seulement si une option est activée.',
          says: [
            'Regardez si elle l’est chez vous. Si oui, Anthropic entraîne ses modèles avec ce que vous envoyez, et le garde cinq ans. Sinon, Anthropic le garde 30 jours.',
          ],
          steps: [
            [
              'Ouvrir les paramètres de Claude',
              'Ils sont <a href="https://claude.ai/settings/data-privacy-controls">sur cette page</a>, dans votre navigateur.',
            ],
            [
              'Désactiver l’option',
              'Elle s’appelle <strong>Aider à améliorer nos modèles d’IA</strong>.',
            ],
          ],
          pages: [
            ['Ce qu’en dit Anthropic', 'https://code.claude.com/docs/en/data-usage'],
            [
              'À propos de l’option',
              'https://privacy.claude.com/fr/articles/12109829-how-do-i-change-my-model-improvement-privacy-settings',
            ],
          ],
        },
        key: {
          short: 'Le plus souvent, non.',
          says: [
            'OpenAI et Anthropic n’entraînent pas leurs modèles avec ce qui arrive par une clé, sauf si vous l’autorisez. Google le fait quand la clé est gratuite, et des personnes peuvent alors le lire. Ce n’est pas le cas si vous payez, ou si vous vivez dans l’Espace économique européen, en Suisse ou au Royaume-Uni.',
            'Avec un autre service, lisez d’abord ses conditions. Les modèles gratuits d’OpenCode ne sont pas dans Fairuz, parce que certains apprennent de ce qu’ils reçoivent.',
          ],
          steps: [],
          pages: [
            ['Les conditions de Google pour les clés', 'https://aistudio.google.com/docs/terms'],
          ],
        },
        local: {
          short: 'Non. Vos pages restent chez vous.',
          says: [
            'Le modèle tourne sur votre ordinateur, alors personne d’autre ne reçoit vos pages ni vos questions.',
            'Seuls les mots d’une recherche sur le web partent, vers un service de recherche. Si la recherche est désactivée dans OpenCode, elle l’est aussi dans Fairuz.',
          ],
          steps: [],
          pages: [],
        },
      },
    },

    delete: {
      title: 'Tout supprimer',
      body: 'Il n’y a pas de compte à fermer. Si vous avez fait une sauvegarde, elle est là où vous l’avez mise, et elle n’a pas de mot de passe.',
      windows: [
        [
          'Désinstaller Fairuz',
          'Dans les paramètres de Windows, sous <strong>Applications</strong>.',
        ],
        [
          'Supprimer son dossier',
          'Collez ceci dans la barre d’adresse d’un dossier. Vous voyez alors un dossier qui s’appelle <strong>Fairuz</strong>. Vos fichiers, vos notes et vos discussions sont tous dedans.',
          FOLDERS.windows,
        ],
        [
          'Supprimer aussi du côté de votre IA',
          'Son programme garde une copie de chaque discussion dans un dossier à lui, sur votre ordinateur. Et l’entreprise qui est derrière garde ce qu’elle a reçu aussi longtemps que le disent ses conditions, sauf si vous le faites supprimer chez elle.',
        ],
      ],
      mac: [
        ['Désinstaller Fairuz', 'Faites-la glisser d’Applications vers la corbeille.'],
        [
          'Supprimer son dossier',
          'Dans le Finder, ouvrez le menu <strong>Aller</strong>, choisissez <strong>Aller au dossier</strong> et collez ceci. Vous voyez alors un dossier qui s’appelle <strong>Fairuz</strong>. Vos fichiers, vos notes et vos discussions sont tous dedans.',
          FOLDERS.mac,
        ],
        [
          'Supprimer aussi du côté de votre IA',
          'Son programme garde une copie de chaque discussion dans un dossier à lui, sur votre ordinateur. Et l’entreprise qui est derrière garde ce qu’elle a reçu aussi longtemps que le disent ses conditions, sauf si vous le faites supprimer chez elle.',
        ],
      ],
      linux: [
        [
          'Désinstaller Fairuz',
          'Supprimez l’AppImage. Si vous avez installé le .deb, tapez <code>sudo apt remove fairuz</code> dans un terminal.',
        ],
        [
          'Supprimer son dossier',
          'Dans la plupart des gestionnaires de fichiers, appuyez sur Ctrl et L et collez ceci. Vous voyez alors un dossier qui s’appelle <strong>Fairuz</strong>. Vos fichiers, vos notes et vos discussions sont tous dedans.',
          FOLDERS.linux,
        ],
        [
          'Supprimer aussi du côté de votre IA',
          'Son programme garde une copie de chaque discussion dans un dossier à lui, sur votre ordinateur. Et l’entreprise qui est derrière garde ce qu’elle a reçu aussi longtemps que le disent ses conditions, sauf si vous le faites supprimer chez elle.',
        ],
      ],
    },

    last: {
      reports: [
        'Quand vous m’écrivez',
        `<p>Je suis Mehdi, et je développe Fairuz. Un signalement ou un message de votre part arrive dans ma propre boîte mail, et je ne le garde nulle part ailleurs. Si vous voulez que je le supprime, écrivez à <a href="mailto:${CONTACT}">${CONTACT}</a>.</p><p>Un signalement contient ce que vous avez écrit, et votre adresse si vous l’avez donnée. Pour un problème, il contient aussi la version, votre système, l’IA et les extensions que vous utilisez, et les dernières erreurs. Avant de l’envoyer, vous pouvez tout lire, et modifier ou effacer ce que vous voulez. Une image de la fenêtre n’est jointe que si vous l’ajoutez.</p>`,
      ],
      website: [
        'Ce site',
        `<p>Il ne compte pas ses visiteurs, et ne charge rien qui vienne d’ailleurs. Si vous choisissez une langue, seul votre navigateur s’en souvient.</p><p>Il est chez Cloudflare, et les téléchargements et <a href="${REPO}">le code</a> sont chez GitHub. Comme pour tout site web, les deux voient l’adresse de votre ordinateur sur internet.</p>`,
      ],
    },
  },

  plugins: {
    title: 'Extensions pour Fairuz',
    description:
      'S’il vous manque quelque chose dans Fairuz, une IA peut en faire une extension pour vous, même si vous ne savez pas programmer. Et sept sont déjà incluses.',
    heading: 'Au tour de Fairuz d’apprendre.',
    lead: 'Il vous manque quelque chose ? Dites quoi, et une IA qui écrit du code le fait pour vous. Pas besoin de savoir programmer.',
    toMake: 'Faire une extension',
    toSeven: 'Voir les sept déjà incluses',
    painting:
      'Une peinture d’une haute horloge sur le dos d’un éléphant, avec un oiseau au sommet, un homme, un faucon, deux dragons et un cornac armé d’une hache. Le logo de Fairuz voyage derrière l’horloge.',
    label:
      'Farrukh ibn Abd al-Latif, <cite>L’Horloge à l’éléphant</cite>, 1315, tirée du livre d’al-Jazari sur les machines ingénieuses. Al-Jazari a écrit comment la construire, pour que d’autres puissent le faire.',
    wishes: {
      app: 'Fairuz avec Don Quichotte ouvert, et l’extension demandée.',
      title: 'Fais-moi une extension qui',
      ends: [
        'garde les citations que je choisis, avec leur page.',
        'me dit quand mon thé est prêt.',
        'me montre chaque jour un ancien surlignage.',
      ],
      own: 'fait ce que je veux.',
      field: 'Ce qu’elle doit faire',
      copy: 'Copier pour votre IA',
      copied: 'Copié',
      line: 'Lis {link} et fais-moi une extension Fairuz qui {wish}',
      page: 'La page 9 de Don Quichotte, avec un passage sélectionné.',
      chapter: 'Chapitre II',
      quotes: {
        name: 'Citations',
        count: '7 citations',
        keep: 'Garder',
        kept: 'Gardée',
        copyAll: 'Tout copier, avec les pages',
        copy: 'Copier avec la page',
        notes: {
          pigs: 'Ma parenthèse préférée de tout le livre.',
          arms: 'Pareil avant un examen.',
        },
      },
      tea: { ready: 'Votre thé est prêt.', waits: 'La page 9 attendra.' },
      home: {
        name: 'Projets',
        settings: 'Paramètres',
        place: 'Chapitre II, page 9',
        goOn: 'Reprendre la lecture',
        card: 'Parmi vos surlignages',
        others: {
          astronomy: 'Hier',
          anatomy: 'Mardi',
          bookshop: 'La semaine dernière',
          rihla: 'Il y a deux semaines',
        },
      },
      settings: {
        tabs: { general: 'Général', ai: 'IA', plugins: 'Extensions', shortcuts: 'Raccourcis' },
        own: 'Votre extension',
        does: 'Fait ce que vous voulez.',
        isNew: 'Nouvelle',
        add: 'Ajouter une extension',
        from: 'À partir d’un fichier que vous avez reçu ou créé.',
        file: 'Ajouter depuis un fichier…',
        folder: 'Ouvrir le dossier des extensions',
      },
    },
    steps: [
      [
        'Ouvrez le dossier.',
        'Dans les paramètres de Fairuz, à la page Extensions, choisissez <strong>Ouvrir le dossier des extensions</strong>.',
      ],
      [
        'Collez la ligne.',
        'Lancez votre IA dans ce dossier, par exemple Claude Code ou Codex, et donnez-lui la ligne que vous avez copiée.',
      ],
      [
        'Activez-la.',
        'Votre extension est maintenant dans les paramètres, avec la mention <strong>Nouvelle</strong>. Vous voulez la modifier ? Dites-le simplement à votre IA.',
      ],
    ],
    know: `Une extension peut lire, modifier et supprimer tout ce que vous avez dans Fairuz, et l’envoyer n’importe où. N’en ajoutez donc que si vous faites confiance à la personne qui l’a faite. Si vous préférez l’écrire à la main, <a href="${PLUGIN_GUIDE}">le guide</a> dit tout ce qu’une extension peut faire.`,
    seven: {
      title: 'Sept sont déjà incluses.',
      body: 'Ce sont aussi des extensions. Désactivez celles dont vous n’avez pas besoin, et elles disparaissent de Fairuz. Ce que vous avez fait avec est gardé.',
      app: 'Fairuz avec un livre sur les astres ouvert, et ce que les extensions proposent pour son chapitre sur la Lune.',
      about: {
        interactive: 'Des choses à essayer, pas à lire.',
        whiteboards: 'Un crayon pour vous, un pour Fairuz.',
        'concept-map': 'Les liens entre les idées d’un texte.',
        glossary: 'Le sens des mots, avec la page.',
        'know-first': 'Ce que le livre croit que vous savez.',
        'study-plan': 'Quoi faire avant l’examen, et quand.',
        calendar: 'Tous vos programmes, côte à côte.',
      },
      moon: {
        title: 'La Lune, jour après jour',
        phases: [
          'Nouvelle lune',
          'Premier croissant',
          'Premier quartier',
          'Lune gibbeuse croissante',
          'Pleine lune',
          'Lune gibbeuse décroissante',
          'Dernier quartier',
          'Dernier croissant',
        ],
        lit: '{share} de la face que nous voyons est éclairée.',
        day: 'Jour {day}',
        slide: 'Jours depuis la nouvelle lune',
        seen: 'Depuis l’hémisphère Nord',
        above: 'Vue d’en haut, le Soleil à gauche',
      },
      board: {
        drawing:
          'Un dessin à la main : la Lune tourne autour de la Terre, et le côté tourné vers le Soleil est éclairé. Quelqu’un demande pourquoi il n’y a pas d’éclipse à chaque nouvelle lune, et Fairuz a dessiné l’orbite inclinée.',
        sun: 'Soleil',
        earth: 'Terre',
        phases: {
          new: 'nouvelle',
          first: 'premier quartier',
          full: 'pleine',
          last: 'dernier quartier',
        },
        asks: ['Et pourquoi pas d’éclipse', 'à chaque nouvelle lune ?'],
        says: ['Son orbite penche de 5°.', 'Le plus souvent, elle passe', 'plus haut ou plus bas.'],
        by: 'Vous avez dessiné à gauche. Fairuz a répondu à droite.',
      },
      map: {
        drawing: 'Une carte de huit idées du chapitre, avec la Lune au milieu.',
        ideas: {
          light: 'Le Soleil',
          moon: 'La Lune',
          earth: 'La Terre',
          phases: 'Phases',
          libration: 'Libration',
          terminator: 'Terminateur',
          month: 'Mois synodique',
          shine: 'Lumière cendrée',
        },
        links: {
          light: 'éclaire',
          around: 'tourne autour de',
          phases: 'nous montre ses',
          face: 'garde la même face\nvers nous, sauf une légère',
          terminator: 'sont coupées\npar le',
          month: 'reviennent\naprès un',
          shine: 'éclaire la partie\nsombre, c’est la',
        },
      },
      words: {
        title: 'Les mots de la Lune',
        about: 'Chapitre VII',
        terms: {
          conjunction: [
            'Conjonction',
            'La Lune et le Soleil sont dans la même direction, à la nouvelle lune.',
          ],
          month: [
            'Mois synodique',
            'D’une nouvelle lune à la suivante : environ 29 jours et demi.',
          ],
          libration: [
            'Libration',
            'Un léger balancement, qui laisse voir un peu derrière le bord.',
          ],
          gibbous: ['Gibbeuse', 'On voit plus de la moitié du côté éclairé, mais pas tout.'],
          terminator: ['Terminateur', 'La ligne entre la partie sombre et la partie claire.'],
          shine: [
            'Lumière cendrée',
            'La lumière du Soleil que la Terre renvoie sur la partie sombre de la Lune.',
          ],
        },
      },
      first: {
        title: 'Avant le chapitre VII, La Lune',
        know: 'Je connais',
        goOver: 'Regardons ça ensemble',
        subjects: [
          [
            'Ellipse',
            'Un ovale. L’orbite de la Lune a cette forme, donc sa distance n’est pas toujours la même.',
          ],
          [
            'Degrés dans le ciel',
            'L’écart apparent entre deux choses. La Lune fait un demi-degré de large.',
          ],
          ['L’écliptique', 'Le chemin que le Soleil semble suivre parmi les étoiles en une année.'],
          ['Rotation et révolution', 'Tourner sur soi-même, et tourner autour d’autre chose.'],
        ],
      },
      plan: {
        title: 'La Lune, pour le {day}',
        start: 'Commencer',
        steps: {
          orbit: 'Le mois et l’orbite',
          size: 'Sa distance, sa taille, sa masse',
          phases: 'Rotation et phases',
          quiz: 'Ce que vous savez déjà',
          surface: 'Ce qu’il y a dessus',
        },
      },
      month: {
        orbit: 'Le mois',
        size: 'Distance',
        phases: 'Phases',
        surface: 'Sa surface',
        other: 'Le bras',
      },
    },
  },
  takePart: {
    title: 'Participer à Fairuz',
    description:
      'Une aide à l’étude, une extension, un essai, votre langue : voyez où vous pourriez aider, et comment votre première modification arrive dans Fairuz.',
    heading: 'Elle n’est pas finie.',
    lead: 'Fairuz non plus. Le code est ouvert : montez, et voyez où vous pourriez aider.',
    github: 'Ouvrir GitHub',
    painting:
      'Une peinture d’une immense tour ronde en construction, plus haute que les nuages, entre une ville et un port. Partout, des gens y travaillent. Devant elle, des maçons taillent des pierres pour un roi venu voir le chantier, et le logo de Fairuz se tient sur l’une d’elles.',
    label: 'Pieter Bruegel, <cite>La Tour de Babel</cite>, 1563.',
    floors: 'Où vous pourriez aider',
    places: {
      aid: {
        name: 'Une aide à l’étude',
        title: 'Apportez votre pierre.',
        body: 'Une aide à l’étude est un simple fichier texte qui dit au tuteur quoi faire. Vous l’écrivez en anglais courant, sans une ligne de code.',
        ideas: [
          [
            'Qui est le coupable ?',
            'Pour un roman policier. Le tuteur garde la liste de vos suspects, et ne dit jamais qui c’est.',
          ],
          [
            'Un oral',
            'Le tuteur interroge comme un examinateur, et creuse là où la réponse reste vague.',
          ],
        ],
        more: 'Comment en écrire une',
        seen: 'Des maçons taillent et soulèvent des pierres blanches dans l’herbe, et l’un d’eux s’agenouille devant le roi.',
      },
      try: {
        name: 'Des essais',
        title: 'Faites tourner la roue.',
        body: 'Personne n’a encore utilisé OpenCode avec Fairuz sur un Mac ou sous Windows. Si vous le pouvez, dites ce qui s’est passé.',
        ideas: [],
        more: 'Ce qui n’a jamais été essayé',
        seen: 'Une grande roue de bois, sur une corniche de la tour, monte des pierres depuis le port.',
      },
      plugin: {
        name: 'Une extension',
        title: 'Faites comme chez vous.',
        body: 'Une extension ajoute une page, un bouton ou un outil. Elle est à vous : personne n’a à l’approuver.',
        ideas: [
          [
            'Un échiquier pour les livres d’échecs',
            'Rejouez les parties d’un livre, juste à côté de la page.',
          ],
          ['La lecture à voix haute', 'Sélectionnez un passage et écoutez-le.'],
        ],
        more: 'Comment en faire une',
        seen: 'De petites maisons avec des toits et des auvents, que des gens ont bâties sur les corniches de la tour.',
      },
      app: {
        name: 'L’application',
        title: 'Entrez, c’est ouvert.',
        body: 'Tout est en TypeScript : Electron, React et un petit serveur sur votre propre ordinateur. Pour plus qu’une petite correction, demandez d’abord.',
        ideas: [
          [
            'Le grec et le russe dans les scans',
            'Pour l’instant, on n’y sélectionne et n’y cherche que des mots en lettres latines ou arabes.',
          ],
        ],
        more: 'Une visite du code',
        seen: 'L’intérieur de la tour, en brique rouge, avec des arches, des escaliers et des échafaudages.',
      },
      translate: {
        name: 'Une langue',
        title: 'Reprenez le chantier.',
        body: 'Ils ne se comprenaient plus. Ajoutez votre langue avec une pull request. Les mots de l’application sont dans un seul fichier, et ce qui n’est pas encore traduit s’affiche en anglais : une partie suffit pour commencer.',
        ideas: [],
        more: 'Comment en ajouter une',
        seen: 'Le sommet de la tour, ouvert et inachevé, avec un nuage devant.',
      },
    },
    write: 'Ou écrivez-moi',
    how: {
      title: 'De votre ordinateur à celui de tous',
      lead: 'Une fois votre modification acceptée, elle est dans la version suivante de Fairuz.',
      steps: [
        [
          'Prenez le code.',
          'Il vous faut <a href="https://git-scm.com">Git</a> pour cela.',
          LINES.clone,
        ],
        [
          'Installez ce qu’il lui faut.',
          'Avec <a href="https://nodejs.org">Node.js</a> 26.15.1 ou plus récent, et <a href="https://pnpm.io">pnpm</a> 10.',
          LINES.install,
        ],
        [
          'Lancez Fairuz.',
          'Cette copie garde ses données dans un dossier à elle. Vous pouvez le jeter quand vous voulez.',
          LINES.start,
        ],
        [
          'Changez quelque chose.',
          `Une aide à l’étude, par exemple, va dans <a href="${REPO}/tree/main/skills">skills</a>. Tapez <code>/</code> dans le champ de message, et elle est là. Fairuz la relit chaque fois que vous l’enregistrez.`,
        ],
        [
          'Envoyez votre modification.',
          `Ouvrez une pull request, et dites ce qui change pour les personnes qui utilisent Fairuz. Vous ne parlez pas arabe ? Dites-le, et je vous aiderai pour les mots. <a href="${REPO}/blob/main/CONTRIBUTING.md">Tout savoir</a>`,
        ],
      ],
    },
    know: {
      title: 'Avant de commencer',
      parts: [
        [
          'Pour un gros changement, demandez.',
          'Ouvrez un ticket et dites ce que vous voulez faire. Ce serait dommage de travailler des semaines sur quelque chose qui ne convient pas.',
        ],
        [
          'Une IA peut l’écrire.',
          `Faites-lui d’abord lire <a href="${REPO}/blob/main/AGENTS.md">AGENTS.md</a>. Puis relisez vous-même ce qu’elle a écrit, avant de l’envoyer.`,
        ],
        [
          'Tout n’y a pas sa place.',
          'Fairuz n’a ni comptes ni séries de jours à tenir, et ne dit jamais que vous êtes en retard. Elle ne passe que par les outils d’IA que chacun a déjà.',
        ],
      ],
    },
  },

  pages: {
    pictures: {
      title: 'Où voir les tableaux',
      description: 'Les tableaux de ce site, et les musées qui les conservent.',
      heading: 'Où voir les tableaux',
      parts: {},
    },
  },
  owners: {
    fragonard: ['La Liseuse', 'National Gallery of Art, Washington'],
    scroll: ['Lecture d’un sutra au clair de lune', 'Metropolitan Museum of Art, New York'],
    euclid: ['L’École d’Athènes', 'Musées du Vatican'],
    buffalo: ['Sage chinois lisant sur un buffle', 'Metropolitan Museum of Art, New York'],
    astronomer: ['L’Astronome', 'Musée du Louvre, Paris'],
    babel: ['La Tour de Babel', 'Kunsthistorisches Museum, Vienne'],
    clock: ['L’Horloge à l’éléphant', 'Metropolitan Museum of Art, New York'],
    shelves: ['Livres et objets de lettrés', 'Cleveland Museum of Art'],
    school: ['Laylâ et Majnûn à l’école', 'Metropolitan Museum of Art, New York'],
    emir: ['Jeune émir à l’étude', 'Louvre Abu Dhabi'],
    chair: ['La Chaise de Gauguin', 'Musée Van Gogh, Amsterdam'],
    student: ['L’Étudiant endormi', 'Nationalmuseum, Stockholm'],
    nobleman: ['Noble lisant', 'Metropolitan Museum of Art, New York'],
    schoolmistress: ['La Petite Maîtresse d’école', 'National Gallery of Art, Washington'],
    letter: ['La Lettre', 'Art Institute of Chicago'],
    curiosity: ['La Curiosité', 'Metropolitan Museum of Art, New York'],
  },
  notFound: {
    title: 'Rien sur cette page',
    description: 'Il n’y a pas de page à cette adresse.',
    heading: 'Rien sur cette page.',
    body: 'Ni sur celles qu’il tient. Il y a peut-être une erreur dans l’adresse, ou la page a été déplacée.',
    back: 'Retour à l’accueil',
    painting:
      'Un dessin indien : un homme à moustache et turban blanc, assis bien droit, tient ouvert un livre aux pages vides. Il n’y a rien sous lui. Derrière lui, le logo de Fairuz ne repose sur rien non plus.',
    label:
      'Anonyme, <cite>Noble lisant</cite>, Inde, vers 1750-\u20601775. Son siège aussi est introuvable.',
  },
};
