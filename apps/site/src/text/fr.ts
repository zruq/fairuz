import {
  CONTACT,
  download,
  EXE,
  FILES,
  FOLDERS,
  LINES,
  PLUGIN_GUIDE,
  REPO,
  STORE,
  X,
} from '../site.ts';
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
      chatgpt: 'Votre compte ChatGPT',
      claude: 'Votre abonnement Claude',
      opencode: 'Vos clés d’API ou vos modèles locaux',
    },
    setUp: 'Configurer',
    settingUp: 'Installation, une seule fois',
    signIn: 'Connectez-vous dans votre navigateur',
    project: 'Projet',
    purpose: 'But',
    whereStart: 'Par où voulez-vous commencer ?',
    settings: 'Paramètres',
    addAnother: 'Ajouter un autre fichier',
    whichToUse: 'Quelle IA Fairuz doit-elle utiliser ?',
    model: 'Modèle',
    stop: 'Arrêter',
    goOn: 'Continuer',
    checkAgain: 'Vérifier à nouveau',
    howToInstall: 'Comment l’installer',
    noPage: 'La page ne s’est pas ouverte ?',
    pasteCode: 'Si la page affiche un code, collez-le ici',
    submit: 'Valider',
    noModel:
      'OpenCode n’a pas encore de modèle. Connectez un service dans un terminal, ou lancez un modèle dans Ollama ou LM Studio.',
    ownWords: 'Ou avec vos propres mots',
    change: 'Ou dites ce qu’il faut changer',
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
      'Ce que coûte Fairuz, avec quelle IA elle fonctionne, où vont vos fichiers, et ce que vous pouvez ouvrir ou non.',
    heading: 'Vous avez des doutes. Tant mieux.',
    painting:
      'Une estampe aux couleurs claires et sans ombres : une femme en robe bleu foncé est assise à un secrétaire ouvert, devant un papier peint à feuilles vertes. Les yeux baissés, elle porte une enveloppe à ses lèvres pour la fermer.',
    label: 'Mary Cassatt, <cite>La Lettre</cite>, 1890-1891. Elle, elle devra attendre la réponse.',
    list: {
      cost: [
        'C’est gratuit ?',
        'Moi, oui, et il n’y a rien à acheter plus tard. Mais il me faut une IA, et c’est un compte à part. Gemini et ChatGPT sont gratuits, jusqu’à une certaine limite. Pour Claude, il faut un abonnement payant.',
      ],
      ai: [
        'Vous marchez avec quelle IA ?',
        'Gemini, Claude ou ChatGPT, au choix. Vous vous connectez avec votre compte à vous. Pour un autre modèle, avec une clé API ou installé sur votre ordinateur, il faut passer par un logiciel, OpenCode.',
      ],
      directly: [
        'J’ai déjà ChatGPT. Pourquoi vous ?',
        'Gardez-le, je marche avec. Mais ici, la page est ouverte à côté : vous sélectionnez une ligne ou vous encadrez une formule, et vous demandez, sans rien copier. On lit aussi le chapitre ensemble, je vous interroge sur vos pages, et ce que vous ratez revient plus tard dans une autre question.',
      ],
      work: [
        'Vous corrigez mes exercices ?',
        'Oui. Donnez-moi une photo de votre feuille, et je reprends les étapes une par une. Je vous aide d’abord à trouver l’erreur vous-même. Si vous ne la voyez pas, je vous fais un dessin, directement sur la feuille.',
      ],
      opens: [
        'Quels fichiers pouvez-vous ouvrir ?',
        'PDF, Word, livres numériques, diapositives, pages web, tableaux Excel ou CSV, et même des pages scannées ou prises en photo. Avec les tableaux, je sais aussi calculer. Par contre, ni audio, ni vidéo. Et pas de livres protégés contre la copie, comme la plupart de ceux qu’on achète sur Kindle.',
      ],
      scans: [
        'Et les vieux livres scannés ?',
        'Oui. Vous sélectionnez une ligne sur la page scannée et vous demandez, comme dans n’importe quel livre. Si l’image n’est pas nette, encadrez la ligne, et je la regarde.',
      ],
      languages: [
        'Vous parlez quelles langues ?',
        'Écrivez-moi dans votre langue, je vous réponds dans la même. Le livre peut être dans une autre : vous pouvez lire en russe et me poser vos questions en français. Les menus, eux, sont en français, en anglais ou en arabe.',
      ],
      offline: [
        'Ça marche sans Internet ?',
        'Pour lire, surligner et prendre des notes, oui. Pour me poser une question, il faut Internet, sauf si votre IA tourne sur votre ordinateur.',
      ],
      phone: [
        'Et sur mon téléphone ?',
        'Non, et sur tablette non plus. Il me faut un ordinateur : Windows, macOS ou Linux, les trois me vont.',
      ],
      wrong: [
        'Vous ne vous trompez jamais ?',
        'Si, et le pire, c’est que j’ai l’air tout aussi sûre de moi. C’est pour ça que je mets un lien vers la page dans ma réponse : vous lisez, et vous jugez vous-même.',
      ],
      files: [
        'Qui peut voir mes fichiers ?',
        'L’IA que vous avez choisie, et seulement ce qu’il lui faut pour vous aider. Le reste ne quitte pas votre ordinateur : chez moi, ni inscription ni serveur. Avec certains comptes, elle peut s’entraîner sur ce qu’elle reçoit, mais ça se désactive. <a href="page:privacy">Ce que j’envoie exactement</a>',
      ],
      abandoned: [
        'Et si vous disparaissez un jour ?',
        `Vos fichiers sont sur votre ordinateur, ils y restent. Vous pouvez enregistrer vos notes et nos discussions en texte simple, pour les relire sans moi. Et comme <a href="${REPO}">mon code est public</a>, sous <a href="${REPO}/blob/main/LICENSE">licence MIT</a>, quelqu’un d’autre peut prendre la suite.`,
      ],
      broken: [
        'Et si ça ne marche pas ?',
        `Dites-le à Mehdi, l’humain qui me développe : c’est lui qui lit les messages. Dans les paramètres, page « Général », tout en bas, cliquez sur « Signaler un problème ». Si je ne démarre même pas, écrivez à <a href="mailto:${CONTACT}">${CONTACT}</a>.`,
      ],
      name: [
        'Pourquoi « Fairuz » ?',
        'Comme Fairouz, la chanteuse libanaise. En arabe, le mot veut aussi dire « turquoise ». Regardez bien mon logo, il y en a une dedans.',
      ],
    },
  },

  start: {
    title: 'Télécharger Fairuz pour Windows, Mac et Linux',
    description:
      'Toutes les étapes, du téléchargement à votre premier livre, sur Windows, Mac et Linux, et avec l’IA que vous avez.',
    heading: 'Premiers pas.',
    lead: 'Fairuz est gratuite. Vous avez ici tout ce qu’il faut, étape par étape, jusqu’à votre premier livre.',
    begun: {
      windows: `<strong>Le téléchargement a commencé.</strong> Rien ne vient ? <a href="${download('windows')}">Voici le fichier</a>`,
      mac: `<strong>Le téléchargement a commencé.</strong> Il est pour un Mac avec une puce Apple. Si le vôtre a un processeur Intel, <a href="${download('macIntel')}">prenez plutôt ce fichier</a>. Rien ne vient ? <a href="${download('mac')}">Le revoici</a>`,
      macIntel: `<strong>Le téléchargement a commencé.</strong> Rien ne vient ? <a href="${download('macIntel')}">Voici le fichier</a>`,
      deb: `<strong>Le téléchargement a commencé.</strong> Rien ne vient ? <a href="${download('deb')}">Voici le fichier</a>`,
      appImage: `<strong>Le téléchargement a commencé.</strong> Rien ne vient ? <a href="${download('appImage')}">Voici le fichier</a>`,
    },
    painting:
      'Un tableau : une jeune fille en robe bleue montre une ligne dans un livre avec une longue épingle. À côté d’elle, un petit enfant a le doigt sur la même page.',
    label:
      'Jean Siméon Chardin, <cite>La Petite Maîtresse d’école</cite>, après 1740. Une ligne à la fois.',
    files: {
      systems: 'Votre système',
      names: {
        mac: ['Puce Apple', 'M1 ou plus récent'],
        macIntel: ['Puce Intel', 'Mac plus anciens'],
        deb: ['.deb', 'Ubuntu, Debian, Mint'],
        appImage: ['AppImage', 'Tout autre Linux'],
      },
      needs: {
        windows: 'Depuis le Microsoft Store, pour Windows 10 et 11.',
        linux: 'Pour un processeur Intel ou AMD.',
      },
    },

    install: {
      title: 'Installez Fairuz chez vous.',
      copy: 'Copier',
      copied: 'Copié',
      windows: {
        ways: [
          {
            steps: [
              [
                'Téléchargez Fairuz',
                'C’est un petit fichier du Microsoft Store, pour Windows 10 et 11.',
              ],
              [
                'Ouvrez le fichier',
                'Il est dans votre dossier Téléchargements et s’appelle <strong>Fairuz AI Tutor Installer</strong>. Double-cliquez dessus.',
              ],
              [
                'Laissez faire Fairuz',
                'Vous n’avez rien à choisir : elle s’installe et s’ouvre toute seule. La prochaine fois, vous la trouverez dans le menu Démarrer.',
              ],
            ],
          },
        ],
      },
      mac: {
        ways: [
          {
            steps: [
              [
                'Téléchargez Fairuz',
                'Ouvrez le menu Pomme, en haut à gauche de l’écran, puis <strong>À propos de ce Mac</strong>. Vous y lirez M1 ou plus récent, ou bien Intel. Il faut macOS 13 ou plus récent.',
              ],
              [
                'Faites glisser Fairuz',
                'Ouvrez le fichier téléchargé : une fenêtre apparaît. Dans cette fenêtre, faites glisser Fairuz sur Applications.',
              ],
              [
                'Ouvrez Fairuz',
                'Allez dans votre dossier Applications et double-cliquez sur Fairuz. La première fois, votre Mac demande si vous voulez ouvrir une app téléchargée d’Internet : cliquez sur <strong>Ouvrir</strong>.',
              ],
            ],
          },
        ],
      },
      linux: {
        ways: [
          {
            name: 'Ubuntu, Debian, Mint',
            steps: [
              ['Téléchargez Fairuz', 'Il faut un ordinateur avec un processeur Intel ou AMD.'],
              [
                'Tapez cette ligne',
                'Ouvrez un terminal dans le dossier du fichier : en général, un clic droit dans le dossier le propose. Tapez la ligne ci-dessous, puis appuyez sur Entrée. On vous demande votre mot de passe : rien ne s’affiche pendant que vous le tapez, c’est normal.',
                LINES.deb,
              ],
              ['Ouvrez Fairuz', 'Elle est maintenant parmi vos applications.'],
            ],
          },
          {
            name: 'Tout autre Linux',
            steps: [
              [
                'Téléchargez Fairuz',
                'Mettez le fichier dans un dossier où il pourra rester. Il faut un ordinateur avec un processeur Intel ou AMD.',
              ],
              [
                'Tapez cette ligne',
                'Ouvrez un terminal dans ce dossier. Tapez la ligne ci-dessous, puis appuyez sur Entrée.',
                LINES.appImage,
              ],
              [
                'Ajoutez une icône',
                'Installez le logiciel <a href="https://github.com/mijorus/gearlever">Gear Lever</a> : il donne à Fairuz une icône et une place dans le menu des applications.',
              ],
            ],
          },
        ],
      },
      asides: {
        otherWays: [
          'D’autres façons de l’installer',
          `Vous pouvez aussi <a href="${STORE}">l’installer depuis le Microsoft Store</a>, ou prendre <a href="${EXE}" data-file="exe" data-on="windows">le fichier .exe</a>.`,
        ],
        noSuchFile: [
          'Si ça ne marche pas',
          'Si le terminal répond que le fichier est introuvable, c’est qu’il est ouvert dans un autre dossier. Tapez d’abord <code>cd ~/Téléchargements</code>, ou <code>cd</code> suivi du dossier où votre navigateur enregistre les fichiers.',
        ],
        takeDeb: [
          'Vous avez Ubuntu 24.04 ou plus récent ?',
          'Prenez plutôt le fichier .deb. L’AppImage y marche aussi, mais sans le « bac à sable », qui vous protège des fichiers malveillants.',
        ],
      },
      exe: {
        title: 'Vous verrez peut-être un avertissement',
        says: [
          'Le fichier n’a rien d’anormal. Fairuz est nouvelle et n’a pas encore de certificat.',
          'Si votre navigateur le bloque, cliquez sur <strong>Télécharger le fichier suspect</strong> dans Chrome. Dans Edge, cliquez sur les trois points, puis sur <strong>Conserver</strong>, <strong>Afficher plus</strong> et <strong>Conserver quand même</strong>.',
          `Si Windows vous avertit quand vous ouvrez <strong>${FILES.exe}</strong>, cliquez sur <strong>Informations complémentaires</strong>, puis sur <strong>Exécuter quand même</strong>. Si ce bouton n’y est pas, désactivez d’abord le contrôle intelligent des applications (Smart App Control), dans l’application Sécurité Windows, à la rubrique « Contrôle des applications et du navigateur ».`,
        ],
      },
    },

    practice: {
      about:
        'Votre Mac ne pose cette question qu’une seule fois. Entraînez-vous ici, avant la vraie.',
      title: '« Fairuz » est une app téléchargée d’Internet. Voulez-vous vraiment l’ouvrir ?',
      cancel: 'Annuler',
      open: 'Ouvrir',
      after: {
        cancel: 'Fairuz reste fermée. Vous pourrez l’ouvrir plus tard.',
        open: 'C’est tout : Fairuz s’ouvre.',
      },
    },

    book: {
      title: 'Donnez-\u2060lui un livre.',
      lead: 'Faites-le glisser dans la fenêtre de Fairuz, ou cliquez sur <strong>Choisir des fichiers</strong>.',
      things: {
        pdf: ['PDF'],
        epub: ['Livre numérique'],
        photos: ['Photos'],
        web: ['Page web', 'Copiez son lien, allez dans la fenêtre de Fairuz et collez-le.'],
        slides: [
          'Diapos, Word',
          'Pour les ouvrir, Fairuz a besoin de LibreOffice, un logiciel gratuit. Si vous ne l’avez pas, elle vous propose de le télécharger, et vous pouvez continuer pendant ce temps.',
        ],
        folder: ['Dossier, zip', 'Faites-le glisser en entier.'],
      },
      pictures: {
        pdf: 'Une page d’un vieux livre d’anatomie, avec les os d’une main',
        photos: 'Une feuille quadrillée : une échelle contre un mur, et un calcul à côté',
      },
      slide: 'La Lune',
    },

    ai: {
      title: 'Prêtez-\u2060lui votre IA.',
      lead: 'Fairuz n’a pas d’IA à elle : elle marche avec le compte que vous avez.',
      try: 'Cliquez sur votre IA, et essayez les étapes ici avant de les faire en vrai.',
      list: {
        gemini: {
          name: 'Gemini',
          big: 'Gratuit',
          small: 'Il suffit d’un compte Google.',
          says: 'Fairuz télécharge le programme de Google, qui s’appelle Antigravity, et ouvre une page dans votre navigateur. Connectez-vous avec votre compte Google et autorisez l’accès. Si un code s’affiche, copiez-le et collez-le dans Fairuz. Cliquez ensuite sur <strong>Continuer</strong>.',
          page: ['Votre compte Google', 'Autoriser Antigravity à l’utiliser ?'],
        },
        chatgpt: {
          name: 'ChatGPT',
          big: 'Gratuit',
          small: 'Il suffit d’un compte ChatGPT.',
          says: 'Fairuz télécharge le programme d’OpenAI, qui s’appelle Codex, et ouvre une page dans votre navigateur. Connectez-vous avec votre compte ChatGPT et autorisez l’accès. Si un code s’affiche, copiez-le et collez-le dans Fairuz. Cliquez ensuite sur <strong>Continuer</strong>.',
          page: ['Votre compte ChatGPT', 'Autoriser Codex à l’utiliser ?'],
        },
        claude: {
          name: 'Claude',
          big: 'Payant',
          small: 'À partir de Pro.',
          says: 'Fairuz télécharge le programme d’Anthropic, qui s’appelle Claude Code, et ouvre une page dans votre navigateur. Connectez-vous avec votre compte Claude et autorisez l’accès. Si un code s’affiche, copiez-le et collez-le dans Fairuz. Cliquez ensuite sur <strong>Continuer</strong>.',
          page: ['Votre compte Claude', 'Autoriser Claude Code à l’utiliser ?'],
        },
        opencode: {
          name: 'OpenCode',
          big: 'Clé API',
          small: 'Pour qui s’y connaît.',
          says: 'Celle-ci est pour qui se sert déjà de clés API et d’un terminal. Tout ce que vous avez configuré dans OpenCode, Fairuz peut l’utiliser : des services d’IA, et des modèles sur votre ordinateur.',
        },
      },
      allow: 'Autoriser',
      byHand:
        'C’est à vous de l’installer d’abord. <a href="https://opencode.ai/docs">Son guide</a> explique comment.',
      byItself:
        'Si vous ne l’avez pas encore, Fairuz le télécharge. Tout le reste est dans <a href="https://opencode.ai/docs">son guide</a>.',
      asides: [
        [
          'Vous n’en avez aucune ?',
          'Prenez Gemini : vous avez peut-être déjà un compte Google. Ou cliquez sur <strong>Passer</strong> dans Fairuz. Vous pourrez lire et prendre des notes, mais personne ne répondra à vos questions.',
        ],
        [
          'Une autre plus tard ?',
          'Ouvrez les paramètres, puis <strong>IA</strong>. Vous gardez vos livres, vos notes et vos discussions.',
        ],
      ],
    },

    talk: {
      title: 'Dites-\u2060lui ce qui vous amène.',
      lead: 'Fairuz parcourt d’abord votre livre, puis elle en parle avec vous.',
      moments: [
        [
          'Elle demande',
          'ce que vous voulez faire de votre livre. Cliquez sur une réponse, ou écrivez la vôtre.',
        ],
        ['Elle propose', 'un nom et un but pour votre projet. Vous pouvez changer chaque mot.'],
        [
          'Tout s’ouvre',
          'votre livre et, à côté, votre première discussion. À vous de lire et de demander.',
        ],
      ],
      other: 'Essayez avec autre chose :',
      books: 'Essayer avec',
      again: 'Recommencer',
      hurry: [
        'Pas le temps ?',
        'Cliquez sur <strong>Passer</strong> : votre projet s’ouvre sans questions.',
      ],
      places: {
        hand: '(222 sur 1402)',
        shoulder: '(438 sur 1402)',
        sheet: '(1 sur 1)',
      },
      pictures: {
        hand: 'La page 222 de Gray’s Anatomy, avec les os d’une main',
        shoulder:
          'La page 438 de Gray’s Anatomy, avec les muscles profonds de la poitrine et du bras',
        sheet: 'La feuille avec l’échelle, le mur et le calcul',
      },
      list: {
        gray: {
          title: 'Gray’s Anatomy',
          file: 'Gray’s Anatomy',
          says: 'Bonjour, je suis Fairuz. C’est Gray’s Anatomy, en anglais, l’édition de 1918 : tout le corps, en 1 402 pages. Vous n’aurez sans doute pas besoin de tout.',
          asks: 'Pour quoi en avez-vous besoin ?',
          answers: [
            {
              say: 'J’ai un examen sur le bras dans trois semaines',
              reply:
                'Commençons par la main : elle a 27 os, et beaucoup de muscles du bras la font bouger.',
              name: 'Anatomie du bras',
              purpose: 'Préparer mon examen sur le bras, dans trois semaines.',
              starts: [
                [
                  'Interroge-moi sur les os de la main',
                  'Dix questions, puis un programme de trois semaines',
                ],
                ['Lis avec moi les pages sur la main', 'Pages 222 à 227, partie par partie'],
              ],
              first: [
                {
                  says: 'Voici les os de la main, avec leurs noms. Regardez-les aussi longtemps que vous voulez, puis commencez.',
                  made: ['Les os de la main', '10 questions'],
                },
                {
                  look: 'Quelle rangée touche l’avant-bras ?',
                  says: 'J’ai partagé les six pages en trois parties. On commence par le poignet : huit petits os, sur deux rangées. Lisez jusqu’à la marque, et arrêtez-vous quand vous voulez pour m’en parler.',
                },
              ],
            },
            {
              say: 'Je dessine, et je veux voir ce qu’il y a sous la peau',
              reply:
                'Alors ce sont surtout les planches qui vont vous servir. Presque tout le texte peut attendre.',
              name: 'Anatomie pour le dessin',
              purpose: 'Comprendre ce qui donne sa forme au corps, pour le dessiner.',
              starts: [
                [
                  'Montre-moi ce qui forme l’épaule',
                  'Les muscles visibles de l’extérieur, un par un',
                ],
                ['Commençons par la main', 'Ce qui bouge quand elle se ferme'],
              ],
              first: [
                {
                  says: 'Partons de l’intérieur. Voici les muscles profonds de la poitrine et du bras. Le muscle rond qui donne sa forme à l’épaule n’y est pas : il a été enlevé sur cette planche.',
                },
                {
                  says: 'Fermez le poing et regardez les articulations qui ressortent. Ce sont les bouts des os longs de la paume.',
                },
              ],
            },
            {
              say: 'Je veux l’ouvrir quand j’ai une question',
              reply:
                'Alors pas besoin de programme. Posez votre question, et j’ouvre la page où est la réponse.',
              name: 'Gray’s Anatomy',
              purpose: 'Trouver vite la bonne page.',
              starts: [
                [
                  'Où est le canal carpien ?',
                  'Une réponse, avec des liens vers les pages du livre',
                ],
                ['Ouvre simplement le livre', 'Je suis là si vous avez une question'],
              ],
              first: [
                {
                  says: 'Au poignet, côté paume, comme sur cette planche. Les petits os forment un creux, et un ligament tendu par-dessus en fait un tunnel. Ici, on ne voit que les os.',
                },
                { says: 'Voilà, il est ouvert. Posez-moi une question quand vous voulez.' },
              ],
            },
          ],
        },
        quixote: {
          title: 'Don Quichotte',
          file: 'Don Quixote',
          says: 'Bonjour, je suis Fairuz. Don Quichotte, le premier volume, dans la traduction anglaise de John Ormsby. L’histoire d’un homme qui a trop lu.',
          asks: 'Comment voulez-vous le lire ?',
          answers: [
            {
              say: 'Pour le plaisir, c’est la première fois',
              reply:
                'Alors je ne vous dirai rien de la suite. Je vous propose de lire le premier chapitre ensemble.',
              name: 'Don Quichotte',
              purpose: 'Première lecture, pour le plaisir, sans rien savoir de la suite.',
              starts: [
                ['Lis le chapitre 1 avec moi', 'Partie par partie, avec un détail à repérer'],
                ['Laisse-moi lire de mon côté', 'Je suis là si vous avez une question'],
              ],
              first: [
                {
                  look: 'À quoi dépense-t-il son argent ?',
                  says: 'J’ai partagé le chapitre en trois parties. Lisez jusqu’à la marque, puis continuez quand vous voulez. Si un passage vous donne envie d’en parler, dites-le-moi.',
                },
                {
                  says: 'D’accord, je me tais. Et si vous me posez une question, je ne dirai rien de la suite.',
                },
              ],
            },
            {
              say: 'J’ai une dissertation à faire, mais pas de sujet',
              reply:
                'Trouvons d’abord une question. On lit autrement quand on cherche une réponse.',
              name: 'Dissertation sur Don Quichotte',
              purpose: 'Trouver une question, lire pour y répondre, écrire ma dissertation.',
              starts: [
                ['Aide-moi à trouver une question', 'À partir de ce qui vous étonne en lisant'],
                [
                  'Lis le chapitre 1 avec moi',
                  'Partie par partie, avec des notes utiles pour écrire',
                ],
              ],
              first: [
                {
                  says: 'Lisez d’abord ces pages, puis dites-moi ce qui vous étonne, même un petit détail. Beaucoup de bonnes questions commencent comme ça.',
                },
                {
                  look: 'Qu’est-ce que le narrateur ignore ?',
                  says: 'J’ai partagé le chapitre en trois, avec une note partout où quelque chose peut vous servir. Cherchez ce que le narrateur ne sait pas : cela peut faire une bonne question.',
                },
              ],
            },
            {
              say: 'Je l’ai lu il y a des années, et je veux y revenir',
              reply:
                'Voyons d’abord ce qu’il vous en reste. Les moulins à vent, sans doute. Et peut-être bien plus.',
              name: 'Retour à Don Quichotte',
              purpose: 'Revenir à un livre lu il y a des années.',
              starts: [
                [
                  'Demande-moi ce que j’en ai retenu',
                  'Quelques questions, et des indices au besoin',
                ],
                ['Emmène-moi aux moulins à vent', 'Au chapitre 8, ouvert à la bonne page'],
              ],
              first: [
                {
                  says: 'Voici cinq questions, sans piège. Si vous ne savez plus, demandez-moi un indice.',
                  made: ['Don Quichotte, de mémoire', '5 questions'],
                },
                {
                  says: 'Les voici : ils sont trente ou quarante. Lisez à partir d’ici, et arrêtez-vous quand vous voulez pour m’en parler.',
                },
              ],
            },
          ],
        },
        notes: {
          title: 'Vos notes',
          file: 'L’échelle',
          says: 'Bonjour, je suis Fairuz. Je vois un exercice de votre cahier : une échelle contre un mur, et la hauteur qu’elle atteint. Le dessin est bon.',
          asks: 'Que voulez-vous en faire ?',
          answers: [
            {
              say: 'Je veux savoir si mon résultat est juste',
              reply:
                'Reprenons les étapes ensemble. Je vous montre où regarder, et c’est vous qui me direz s’il est juste.',
              name: 'Mes devoirs',
              purpose: 'Relire mon travail, et trouver mes erreurs s’il y en a.',
              starts: [
                ['Reprends l’exercice avec moi', 'Ligne par ligne, avec le dessin à côté'],
                ['Donne-moi juste un indice', 'Un seul, puis un autre si vous le demandez'],
              ],
              first: [
                {
                  says: 'Partons du dessin. Quelle est la longueur de l’échelle ? Et d’après votre réponse, jusqu’à quelle hauteur monte-t-elle ?',
                },
                { says: 'Comparez votre réponse à la longueur de l’échelle.' },
              ],
            },
            {
              say: 'J’ai un contrôle et je veux m’entraîner',
              reply:
                'Alors faisons des exercices du même genre, un peu plus difficiles à chaque fois.',
              name: 'Triangles rectangles',
              purpose: 'M’entraîner sur les triangles rectangles avant le contrôle.',
              starts: [
                ['Donne-moi un exercice à faire', 'Avec des indices, si vous en voulez'],
                [
                  'Fais-moi un programme de révision',
                  'Je vous demande d’abord la date du contrôle',
                ],
              ],
              first: [
                {
                  says: 'D’abord, comparez votre réponse ici à la longueur de l’échelle. Ensuite, essayez ceci : une échelle de 13 mètres, le pied à 5 mètres du mur. À quelle hauteur arrive-t-elle ?',
                },
                {
                  says: 'Quel jour est le contrôle ? Et combien de temps avez-vous, un jour ordinaire ?',
                },
              ],
            },
            {
              say: 'Je veux comprendre pourquoi Pythagore a raison',
              reply: 'Votre dessin suffit pour le comprendre.',
              name: 'Le théorème de Pythagore',
              purpose: 'Comprendre le théorème, et pas seulement l’appliquer.',
              starts: [
                ['Montre-le-moi sur mon dessin', 'Je dessine dessus, seulement là où il le faut'],
                ['Je veux essayer moi-même', 'Avec un triangle à faire bouger à l’écran'],
              ],
              first: [
                {
                  says: 'Votre triangle a trois côtés : le mur, le sol et l’échelle. Je trace un carré sur chacun, on compare leurs aires, puis on revient à votre calcul.',
                },
                {
                  says: 'Voici un triangle rectangle dont vous pouvez changer les côtés. Regardez ce que deviennent les carrés posés dessus.',
                },
              ],
            },
          ],
        },
      },
    },

    stuck: {
      title: 'Quelque chose bloque ?',
      body: `Écrivez à <a href="mailto:${CONTACT}">${CONTACT}</a> : dites ce que vous avez fait et ce que vous voyez à l’écran. Vous trouverez aussi beaucoup de réponses sur la page <a href="page:questions">Questions</a>.`,
    },
    versions: [
      'Les nouvelles versions',
      'Quand une nouvelle version sort, Fairuz vous prévient. Cliquez sur <strong>Télécharger</strong>, puis sur <strong>Redémarrer</strong> : seule Fairuz redémarre, pas votre ordinateur. Si vous l’avez prise dans le Microsoft Store, elle se met à jour toute seule.',
    ],
  },

  privacy: {
    title: 'Fairuz et votre vie privée',
    description:
      'Fairuz ne vous prend rien. Tout ce qui est envoyé depuis votre ordinateur, quand et à qui, et comment tout supprimer.',
    /** What stands after the hyphen keeps the word in one line. */
    heading: 'Qui lit par-\u2060dessus votre épaule ?',
    lead: 'Pas nous. Fairuz ne vous prend rien. Mais l’IA que vous choisissez reçoit ce qu’il lui faut pour vous aider.',
    painting:
      'Un tableau : une jeune femme écrit une lettre à une table. Une autre, appuyée sur sa chaise, lit en même temps qu’elle. Une troisième nous regarde, et un petit chien observe la scène depuis un tabouret.',
    label: 'Gerard ter Borch, <cite>La Curiosité</cite>, vers 1660. Même le chien veut savoir.',

    out: {
      title: 'Tout ce qui est envoyé',
      when: 'Quand',
      what: 'ce qui est envoyé',
      who: 'à qui',
      rows: [
        ['vous créez un projet', 'certaines pages de ses fichiers, ou toutes', 'votre IA'],
        [
          'vous demandez quelque chose à Fairuz',
          'votre question, la page que vous avez ouverte et ce que vous avez dit de vous à Fairuz. Et si besoin, d’autres pages, vos notes et vos surlignages, des discussions précédentes, vos réponses aux quiz ou le temps pendant lequel des pages sont restées ouvertes',
          'votre IA',
        ],
        [
          'Fairuz cherche sur le web pour vous',
          'les mots de la recherche, que vous voyez dans la discussion',
          'l’entreprise qui est derrière votre IA, ou un service de recherche comme Exa si vous utilisez OpenCode',
        ],
        [
          'vous ajoutez une page web',
          'une demande pour l’ouvrir, sans vos cookies',
          'son site web',
        ],
        [
          'vous installez une IA',
          'une demande pour la télécharger',
          'l’entreprise qui la développe',
        ],
        [
          'vous ouvrez votre premier fichier Word, vos premières diapositives ou un tableau XLS ou ODS',
          'une demande pour télécharger LibreOffice',
          'le site de LibreOffice',
        ],
        [
          'vous cherchez sur le web depuis la barre de recherche de Fairuz',
          'ce que vous avez tapé, dans votre navigateur',
          'DuckDuckGo',
        ],
        [
          'vous signalez un problème ou proposez une idée',
          'ce que vous voyez dans cette fenêtre avant de cliquer sur Envoyer',
          'Mehdi, par e-mail, en passant par Cloudflare',
        ],
        [
          'vous activez une extension faite par quelqu’un d’autre',
          'tout ce que l’extension veut. N’activez donc que celles auxquelles vous faites confiance',
          'la personne qui l’a faite',
        ],
        [
          'vous ouvrez Fairuz',
          'une question : existe-t-il une nouvelle version ? Elle revient toutes les quatre heures. La Fairuz du Microsoft Store ne la pose pas',
          'GitHub',
        ],
        [
          'vous ouvrez Fairuz',
          'une question : quels modèles pouvez-vous utiliser ?',
          'l’entreprise qui est derrière votre IA',
        ],
        [
          'vous ouvrez Fairuz pour la première fois, ou choisissez une autre langue pour l’orthographe',
          'une demande pour télécharger un dictionnaire, seulement sous Windows et Linux',
          'Google',
        ],
      ],
      instead:
        '<span>Vous ne voulez pas que vos pages arrivent chez une entreprise ?</span> <span>Utilisez <a href="page:get-started#opencode">une IA qui tourne sur votre ordinateur</a>. Il faut s’y connaître un peu pour l’installer.</span>',
    },

    delete: {
      title: 'Tout supprimer',
      body: 'Il n’y a pas de compte à fermer, et aucun serveur n’a vos fichiers. Si vous avez fait une sauvegarde, elle est là où vous l’avez mise, et aucun mot de passe ne la protège.',
      windows: [
        [
          'Supprimer ce qu’il y a dans Fairuz',
          'Ouvrez les paramètres de Fairuz, page <strong>Général</strong>, et choisissez <strong>Tout supprimer</strong>. Vos fichiers, vos notes et vos discussions disparaissent, et l’application de votre IA aussi, si c’est Fairuz qui l’a installée.',
        ],
        [
          'Désinstaller Fairuz',
          'Dans les paramètres de Windows, sous <strong>Applications</strong>.',
        ],
        [
          'Supprimer aussi du côté de votre IA',
          'Son programme garde une copie de chaque discussion dans un dossier à lui, sur votre ordinateur. Et l’entreprise qui est derrière garde ce qu’elle a reçu aussi longtemps que le disent ses conditions, sauf si vous le faites supprimer chez elle.',
        ],
        [
          'Fairuz n’est déjà plus là ?',
          `Son dossier est peut-être resté. Collez ceci dans la barre d’adresse d’un dossier, et supprimez tout ce que vous y trouvez. Si rien ne s’ouvre, il ne reste rien. Si vous aviez pris le fichier .exe, c’est <code>${FOLDERS.exe}</code>.`,
          FOLDERS.windows,
        ],
      ],
      mac: [
        [
          'Supprimer ce qu’il y a dans Fairuz',
          'Ouvrez les paramètres de Fairuz, page <strong>Général</strong>, et choisissez <strong>Tout supprimer</strong>. Vos fichiers, vos notes et vos discussions disparaissent, et l’application de votre IA aussi, si c’est Fairuz qui l’a installée.',
        ],
        ['Désinstaller Fairuz', 'Faites-la glisser d’Applications vers la corbeille.'],
        [
          'Supprimer aussi du côté de votre IA',
          'Son programme garde une copie de chaque discussion dans un dossier à lui, sur votre ordinateur. Et l’entreprise qui est derrière garde ce qu’elle a reçu aussi longtemps que le disent ses conditions, sauf si vous le faites supprimer chez elle.',
        ],
        [
          'Fairuz n’est déjà plus là ?',
          'Son dossier est peut-être resté. Dans le Finder, ouvrez le menu <strong>Aller</strong>, choisissez <strong>Aller au dossier</strong> et collez ceci. Supprimez tout ce que vous y trouvez. Si rien ne s’ouvre, il ne reste rien.',
          FOLDERS.mac,
        ],
      ],
      linux: [
        [
          'Supprimer ce qu’il y a dans Fairuz',
          'Ouvrez les paramètres de Fairuz, page <strong>Général</strong>, et choisissez <strong>Tout supprimer</strong>. Vos fichiers, vos notes et vos discussions disparaissent, et l’application de votre IA aussi, si c’est Fairuz qui l’a installée.',
        ],
        [
          'Désinstaller Fairuz',
          'Supprimez l’AppImage. Si vous avez installé le .deb, tapez <code>sudo apt remove fairuz</code> dans un terminal.',
        ],
        [
          'Supprimer aussi du côté de votre IA',
          'Son programme garde une copie de chaque discussion dans un dossier à lui, sur votre ordinateur. Et l’entreprise qui est derrière garde ce qu’elle a reçu aussi longtemps que le disent ses conditions, sauf si vous le faites supprimer chez elle.',
        ],
        [
          'Fairuz n’est déjà plus là ?',
          'Son dossier est peut-être resté. Appuyez sur Ctrl et L dans votre gestionnaire de fichiers, collez ceci, et supprimez tout ce que vous y trouvez. Si rien ne s’ouvre, il ne reste rien.',
          FOLDERS.linux,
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
        `<p>Il ne compte pas ses visiteurs, et ne charge rien qui vienne d’ailleurs. Si vous choisissez une langue, seul votre navigateur s’en souvient.</p><p>Il est chez Cloudflare, le téléchargement pour Windows est chez Microsoft, et les autres sont chez GitHub, avec <a href="${REPO}">le code</a>. Comme pour tout site web, tous les trois voient l’adresse de votre ordinateur sur internet.</p>`,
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
        'Ouvrez un terminal dans ce dossier : en général, un clic droit le propose. Tapez <strong>claude</strong> ou <strong>codex</strong>, appuyez sur Entrée, puis collez la ligne que vous avez copiée.',
      ],
      [
        'Activez-la.',
        'Votre extension est maintenant dans les paramètres, avec la mention <strong>Nouvelle</strong>. Vous voulez la modifier ? Cliquez sur son nom et choisissez <strong>Autoriser la modification de ses fichiers</strong> dans le menu. Dites ensuite à votre IA ce qu’il faut changer, et cliquez sur <strong>Recharger</strong> quand elle a fini.',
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
          conjunction: {
            name: 'Conjonction',
            means: 'La Lune et le Soleil sont dans la même direction. C’est la nouvelle lune.',
          },
          month: {
            name: 'Mois synodique',
            also: 'Lunaison',
            means: 'D’une [[conjunction|conjonction]] à la suivante : environ 29 jours et demi.',
            beware: 'Il dure environ deux jours de plus qu’un tour autour de la Terre.',
          },
          libration: {
            name: 'Libration',
            means: 'Un léger balancement, qui laisse voir un peu derrière le bord.',
            example: 'En tout, on arrive à voir 59 % de la surface.',
          },
          gibbous: {
            name: 'Gibbeuse',
            means: 'On voit plus de la moitié du côté éclairé, mais pas tout.',
          },
          terminator: {
            name: 'Terminateur',
            means: 'La ligne entre la partie sombre et la partie claire.',
            example:
              'Quand la Lune est [[gibbous|gibbeuse]], cette ligne se bombe vers la partie sombre.',
          },
          shine: {
            name: 'Lumière cendrée',
            means: 'La lumière du Soleil que la Terre renvoie sur la partie sombre de la Lune.',
            example: 'On la voit le mieux à côté d’un fin croissant.',
          },
        },
      },
      first: {
        title: 'Avant le chapitre VII, La Lune',
        subjects: [
          [
            'Ellipse',
            'Un ovale. L’orbite de la Lune a cette forme, donc sa distance n’est pas toujours la même.',
            'Plantez deux épingles dans une feuille, passez une boucle de fil autour et tendez-la avec un crayon. Ce que vous tracez en faisant le tour est une ellipse.',
          ],
          [
            'Degrés dans le ciel',
            'L’écart apparent entre deux choses. La Lune fait un demi-degré de large.',
            'Tendez le bras et regardez votre petit doigt. Il fait environ un degré de large : de quoi cacher deux fois la Lune.',
          ],
          [
            'L’écliptique',
            'Le chemin que le Soleil semble suivre parmi les étoiles en une année.',
            'Imaginez que le Soleil laisse chaque jour une marque parmi les étoiles. Au bout d’un an, les marques font un cercle tout autour du ciel. C’est l’écliptique.',
          ],
          [
            'Rotation et révolution',
            'Tourner sur soi-même, et tourner autour d’autre chose.',
            'Faites une fois le tour d’une chaise en gardant le visage tourné vers elle. Vous avez fait le tour de la chaise, et aussi un tour sur vous-même. La Lune fait exactement cela.',
          ],
        ],
      },
      plan: {
        title: 'La Lune, pour le {day}',
        steps: {
          orbit: 'Le mois et l’orbite',
          size: 'Sa distance, sa taille, sa masse',
          phases: 'Rotation et phases',
          quiz: 'Ce que vous savez déjà',
          surface: 'Ce qu’il y a dessus',
        },
        whys: {
          orbit: 'Tout le reste repose sur la façon dont la Lune tourne autour de nous.',
          size: 'C’est court, et on y voit comment peser une chose sans la toucher.',
          phases:
            'La partie la plus difficile du chapitre. Prenez le temps de regarder les dessins.',
          quiz: 'Avant la dernière partie, pour voir ce qui est resté.',
          surface: 'Des cratères et des montagnes : une belle fin, après tous ces chiffres.',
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
          'Avec <a href="https://nodejs.org">Node.js</a> 26.15.1 ou plus récent, et <a href="https://pnpm.io">pnpm</a> 12.',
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

  pictures: {
    title: 'Où voir les tableaux',
    description:
      'Tous les tableaux de ce site et les musées qui les conservent, de New York à Abou Dhabi. Et les livres anciens qui y sont ouverts.',
    heading: 'Où voir les\u00a0tableaux',
    lead: 'Tous les tableaux de ce site existent vraiment. Voici les musées qui les conservent.',
    rooms: 'Salles',
    painting:
      'Un pastel : la scène est vue par une porte à l’encadrement de marbre. Une femme en brun, de dos, s’appuie sur son parapluie et regarde des tableaux aux cadres dorés. Devant elle, une autre femme est assise, un guide ouvert à la main.',
    label:
      'Edgar Degas, <cite>Mary Cassatt au Louvre : la peinture</cite>, 1885. L’une regarde, l’autre cherche dans le guide.',
    museums: {
      'new-york': ['New York', 'Metropolitan Museum of Art'],
      washington: ['Washington', 'National Gallery of Art'],
      chicago: ['Chicago', 'Art Institute of Chicago'],
      cleveland: ['Cleveland', 'Cleveland Museum of Art'],
      paris: ['Paris', 'Musée du Louvre'],
      amsterdam: ['Amsterdam', 'Musée Van Gogh'],
      stockholm: ['Stockholm', 'Nationalmuseum'],
      vienna: ['Vienne', 'Kunsthistorisches Museum'],
      vatican: ['Vatican', 'Musées du Vatican'],
      'abu-dhabi': ['Abou Dhabi', 'Louvre Abu Dhabi'],
    },
    works: {
      fragonard: [
        'Jean-Honoré Fragonard',
        'La Liseuse',
        'Vers 1769',
        'Une jeune fille en robe jaune, vue de profil, lit un petit livre qu’elle tient d’une main.',
      ],
      scroll: [
        'Anonyme',
        'Lecture d’un sutra au clair de lune',
        'Chine, vers 1332',
        'Un haut rouleau à l’encre grise. Loin sous cinq courtes colonnes d’écriture, un vieux moine assis se penche sur un feuillet qu’il tient tout près du visage.',
      ],
      euclid: [
        'Raphaël',
        'L’École d’Athènes',
        'Vers 1510, détail',
        'Un homme chauve se penche et dessine au compas sur une petite ardoise, et ses élèves regardent.',
      ],
      buffalo: [
        'Totoya Hokkei',
        'Sage chinois lisant sur un buffle',
        'Vers 1820',
        'Un vieil homme au bonnet bleu sourit à son livre, assis de côté sur un buffle sombre.',
      ],
      astronomer: [
        'Johannes Vermeer',
        'L’Astronome',
        '1668',
        'Un homme à sa table, près d’une fenêtre, se penche pour poser la main sur un globe céleste.',
      ],
      babel: [
        'Pieter Bruegel',
        'La Tour de Babel',
        '1563',
        'Une immense tour ronde en construction, plus haute que les nuages, entre une ville et un port.',
      ],
      clock: [
        'Farrukh ibn Abd al-Latif',
        'L’Horloge à l’éléphant',
        '1315',
        'Une haute horloge sur le dos d’un éléphant, avec un oiseau au sommet, un homme, un faucon, deux dragons et un cornac armé d’une hache.',
      ],
      shelves: [
        'Yi Taek-gyun',
        'Livres et objets de lettrés',
        'Corée, fin du XIX<sup>e</sup> siècle, détail',
        'De hautes étagères remplies de piles de livres, avec çà et là un vase ou une théière.',
      ],
      school: [
        'Shaykh Zada',
        'Laylâ et Majnûn à l’école',
        'Hérat, 1524 ou 1525, détail',
        'Une école pleine de monde. Des élèves sont assis sur des tapis avec des livres, autour d’un maître à la barbe blanche, et l’un d’eux dort.',
      ],
      emir: [
        'Osman Hamdi Bey',
        'Jeune émir à l’étude',
        '1878',
        'Un jeune homme en robe vert vif et turban, allongé à plat ventre sur un tapis, lit un grand livre, le menton dans la main.',
      ],
      chair: [
        'Vincent van Gogh',
        'La Chaise de Gauguin',
        '1888',
        'Un fauteuil vide, la nuit. Sur le siège, deux livres et une bougie allumée.',
      ],
      student: [
        'Constantin Verhout',
        'L’Étudiant endormi',
        '1663',
        'Un étudiant coiffé d’un chapeau, endormi sur sa chaise derrière une tour de vieux livres.',
      ],
      nobleman: [
        'Anonyme',
        'Noble lisant',
        'Inde, vers 1750-\u20601775',
        'Un homme à moustache et turban blanc, assis bien droit, tient un livre ouvert.',
      ],
      schoolmistress: [
        'Jean Siméon Chardin',
        'La Petite Maîtresse d’école',
        'Après 1740',
        'Une jeune fille en robe bleue montre une ligne dans un livre avec une longue épingle. À côté d’elle, un petit enfant a le doigt sur la même page.',
      ],
      letter: [
        'Mary Cassatt',
        'La Lettre',
        '1890-1891',
        'Une femme en robe bleu foncé, assise à un secrétaire ouvert, porte une enveloppe à ses lèvres pour la fermer.',
      ],
      curiosity: [
        'Gerard ter Borch',
        'La Curiosité',
        'Vers 1660, détail',
        'Une jeune femme écrit une lettre à une table. Une autre, appuyée sur sa chaise, lit en même temps qu’elle. Une troisième nous regarde, et un petit chien observe la scène depuis un tabouret.',
      ],
      visitor: [
        'Edgar Degas',
        'Mary Cassatt au Louvre : la peinture',
        '1885',
        'Par une porte, on voit une femme de dos qui s’appuie sur son parapluie et regarde des tableaux. Une autre est assise devant elle, un guide ouvert à la main.',
      ],
    },
    books: {
      name: 'Les livres',
      title: 'Les livres aussi sont vrais.',
      body: 'Ceux qui sont ouverts dans l’application, sur ce site, ont été imprimés entre 1853 et 1918. On peut les lire en entier et gratuitement sur Internet Archive.',
      list: {
        rihla: [
          'Ibn Battûta',
          'Voyages d’Ibn Batoutah',
          'Tome 1, Paris, 1853',
          'Une page imprimée en arabe, qui porte le numéro 12.',
        ],
        quixote: [
          'Miguel de Cervantes',
          'Don Quixote',
          'Tome 1, traduction anglaise de John Ormsby, 1896',
          'La page imprimée où commence le chapitre 2.',
        ],
        young: [
          'Charles A. Young',
          'Manual of Astronomy',
          '1902',
          'Une page imprimée sur les planètes, avec un dessin des boucles que Jupiter fait dans le ciel.',
        ],
        gray: [
          'Henry Gray',
          'Anatomy of the Human Body',
          '1918',
          'Une page imprimée avec un grand dessin des os d’une main.',
        ],
        ladder: [
          'Un élève qui n’existe pas',
          'À quelle hauteur arrive l’échelle ?',
          'Faite pour ce site, erreur comprise',
          'Une feuille quadrillée avec une échelle contre un mur, et un calcul à côté.',
        ],
      },
    },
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
