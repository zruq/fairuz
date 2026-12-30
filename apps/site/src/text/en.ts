import type { ItemId } from '../book/arm.ts';
import type { BookName, PaintingName } from '../pictures/index.ts';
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
  type System,
  X,
} from '../site.ts';

/** What to do, how, and a line for the terminal where there is one. */
export type Step = [what: string, how: string, line?: string];
/** All there is to do, one thing after the other. It has a name where there is another way too. */
export interface Way {
  name?: string;
  steps: Step[];
}
export type Part = [title: string, words: string];
/** What stands under a picture on the page where all of them hang, and what is read out for it. */
export type Label = [maker: string, title: string, when: string, shows: string];
/** A word in a glossary. `[[month|months]]` leads to another one. */
export interface Word {
  name: string;
  also?: string;
  means: string;
  example?: string;
  /** Where readers go wrong. */
  beware?: string;
}
export type WordId = 'conjunction' | 'month' | 'libration' | 'gibbous' | 'terminator' | 'shine';
/** What Fairuz says first in a new project. */
export interface First {
  /** What to look out for, over the page, when they read together. */
  look?: string;
  says: string;
  /** What it made for that, and how much is in it. */
  made?: Part;
}

/**
 * Every word of the site. A translation is a file like this one with the same shape, added to
 * `TEXTS` in `index.ts`. Some lines have HTML in them: the title of a work in `<cite>`, a link, or
 * a line break that has to stay where it is. The words of the app are the ones it has in that
 * language, from `apps/web/src/locales`.
 */
export const en = {
  dir: 'ltr' as 'ltr' | 'rtl',
  /** Which fonts it needs, and which way the name in the logo is written. */
  script: 'latin' as 'latin' | 'arabic',
  /** With a country, as `og:locale` wants it. */
  region: 'en_US',
  /** In itself, because whoever looks for it can read that. */
  name: 'English',

  shared: {
    /** What the foot of every page leads to, in the order somebody comes to need it. */
    links: {
      'get-started': 'Get started',
      questions: 'Questions',
      privacy: 'Privacy',
      plugins: 'Plugins',
      'take-part': 'Take part',
    },
    /** People who want the code look for this word. */
    code: 'GitHub',
    /** Read out before the name of the language. */
    language: 'Language',
    addLanguage: 'Add your language',
    /** Where it is not known which system somebody has. */
    download: 'Download Fairuz',
    downloadFor: {
      windows: 'Download for Windows',
      mac: 'Download for Mac',
      linux: 'Download for Linux',
    },
    /** On a phone, which Fairuz does not run on: opens the menu for sharing. */
    send: 'Send the link to my computer',
    /** Under the button, where it names no system. */
    availableFor: 'For Windows, Mac and Linux',
    /** Read out for the menu beside the button, which has the others. */
    otherSystems: 'Other systems',
    /** Beside the sign of GitHub, and what it says in full. */
    star: 'Star',
    starAt: 'Star Fairuz on GitHub',
    /** What somebody can bring in place of an account with a service. */
    apiKey: 'API key',
    localModel: 'Local model',
    /** Read out in place of the logo, which leads to the first page. */
    home: 'Fairuz, first page',
    menu: 'Pages',
    /** Switches the sounds and the music of the first page on and off. */
    sound: 'Sound',
    /** Between a work and the museum that has it, or a page of it. */
    comma: ',',
    /** Read out for the logo in a picture, which is a button. */
    mark: 'Fairuz. Winks when touched.',
    card: 'Learn in good company. Beside the words, a painting of a girl reading.',
  },

  /** Words of the app, as they are in it. */
  app: {
    search: 'Search or ask…',
    fit: 'Fit width',
    of: '(<b>1</b><b>2</b> of 2)',
    highlight: 'Highlight',
    ask: 'Ask',
    newChat: 'New chat',
    thinking: 'Thinking',
    /** What the tutor makes to try something out: while it does, then, and what it is. */
    making: 'Making an activity',
    made: 'Made an activity',
    activity: 'Activity',
    open: 'Open',
    /** A chapter that is read in parts: the bar above it, and what is in the margin. */
    together: 'Reading with Fairuz',
    note: 'Note from Fairuz',
    back: 'Back',
    onward: 'Next',
    play: 'Play',
    first: 'Ask a question, or type / for more',
    next: 'Reply, or type / for more',
    /** A page as a source, `12` for example. */
    page: 'p.',
    /** The first screens of a new project: its files, whose AI answers, and what it is for. */
    newProject: 'New project',
    drop: 'Drop in what you want to learn from',
    chooseFiles: 'Choose files',
    noFile: 'Start without a file',
    whichAi: 'Which AI do you already use?',
    accounts: {
      gemini: 'Your Google account',
      chatgpt: 'Your ChatGPT account',
      claude: 'Your paid Claude plan',
      opencode: 'Your API keys or local models',
    },
    setUp: 'Set up',
    settingUp: 'Setting it up, only this once',
    signIn: 'Sign in in your browser',
    project: 'Project',
    purpose: 'Purpose',
    whereStart: 'Where do you want to start?',
    settings: 'Settings',
    addAnother: 'Add another file',
    whichToUse: 'Which AI should Fairuz use?',
    model: 'Model',
    stop: 'Stop',
    goOn: 'Continue',
    checkAgain: 'Check again',
    howToInstall: 'How to install it',
    noPage: 'The page didn’t open?',
    pasteCode: 'If the page shows a code, paste it here',
    submit: 'Submit',
    noModel:
      'OpenCode has no model yet. Connect a service in a terminal, or start a model in Ollama or LM Studio.',
    ownWords: 'Or in your own words',
    change: 'Or say what to change',
    /** A study plan. What is in curly brackets is filled in. */
    plan: {
      today: 'Today',
      tomorrow: 'Tomorrow',
      exam: 'Exam',
      examOn: 'Exam {day}',
      /** `45 min every day`, or on some days only: `45 min, Monday – Saturday` */
      everyDay: '{time} every day',
      onDays: '{time}, {days}',
      pages: 'pp.',
      quiz: 'Quiz',
      talk: 'With Fairuz',
      board: 'Whiteboard',
      open: 'Open plan',
      done: 'Mark as done',
      undone: 'Not done yet',
      isDone: 'Done',
      another: 'Another day',
      /** What changes the time, which moves the days, and what goes to a day. */
      options: 'Options for {title}',
      changeTime: 'Change study time…',
      studyTime: 'Study time',
      newDays: 'What is left to do gets new days, as far as it fits before the exam.',
      perDay: 'Time per day',
      whichDays: 'Days',
      update: 'Update plan',
      cancel: 'Cancel',
      goToDay: 'Go to a day',
      monthBefore: 'Previous month',
      monthAfter: 'Next month',
      nothing: 'Nothing planned.',
      undo: 'Undo',
      dismiss: 'Dismiss',
      /** What a change did. */
      moved: '“{name}” is now on {day}.',
      later: 'The steps after it moved too.',
      time: 'Time per day: {time}.',
      days: 'Days: {days}.',
      nowOut: 'No longer fits: {names}.',
      nowIn: 'Fits again: {names}.',
      /** At the end of a list of names that is too long. */
      more: 'and {count} more',
      lacks: 'Does not fit before the exam: {names}.',
      seeWhy: 'See why',
      doesNotFit: 'Does not fit before the exam',
      full: 'There is no room for it.',
      extra: 'It is marked as extra.',
      useful: 'It is marked as useful, not essential.',
    },
    quiz: {
      practice: 'Practice: check answers and use hints as you go.',
      answered: ['0 of 2 answered', '1 of 2 answered', '2 of 2 answered'],
      questions: 'Questions',
      question: 'Question {number}',
      finish: 'Finish',
      hint: 'Hint',
      nextHint: 'Next hint',
      sure: 'How sure?',
      levels: ['Sure', 'Unsure', 'Guessing'],
      check: 'Check answer',
      right: 'Correct',
      wrong: 'Incorrect. The answer is {letter}.',
    },
  },

  home: {
    title: 'Fairuz: an app to read and learn with an AI tutor',
    description:
      'Fairuz is an open-source app for reading and learning with an AI tutor beside you. Open a textbook, a novel or a whole course in it.',

    hero: {
      title: 'Learn in good company.',
      lead: 'Fairuz reads a novel or an old book with you, goes over your work, and helps you get ready for an exam. An AI tutor, there when you need one.',
      /** Under the button. The AIs follow, each with its sign. The second sentence stays in one line. */
      terms:
        'A free, open-source app for PDFs and e-books. Bring\u00a0the\u00a0AI\u00a0you\u00a0already\u00a0have:',
      painting:
        'A painting of a girl in a yellow dress, seen from the side, reading a small book she holds in one hand. Her other arm rests on a ledge.',
      /** A phone leaves out what is marked "wide". */
      label:
        '<span class="wide">Jean-Honoré</span> Fragonard, <cite>Young Girl Reading</cite><span class="wide">, about 1769</span>',
    },

    explains: {
      title: 'Fairuz explains.',
      body: 'Select the line that stopped you and ask. The answer stays beside it. You may forget it by next year. The page won’t.',
      painting:
        'A tall Chinese scroll in gray ink. Under a pine branch stand five short columns of writing. Far below them an old monk sits bent on the ground, holding a sheet of scripture close to his face. The logo of Fairuz stands in front of him.',
      label:
        'Unknown artist, <cite>Reading a Sutra by Moonlight</cite>, China, about 1332. The writing above him says that not a word of it is clear.',
      app: 'The window of Fairuz, with two pages of Ibn Battuta’s travels in Arabic, and beside them a chat about the last line of the first.',
      pages: [
        'Page 12 of the travels of Ibn Battuta, in Arabic.',
        'Page 13 of the travels of Ibn Battuta, in Arabic.',
      ],
      /** What is asked about the marked line, what the chat is then called, and the reply. */
      chat: {
        asks: 'What does this say?',
        title: 'Leaving Tangier alone',
        says: '<p>“Alone, without a companion whose company would cheer me.”</p><p>It is June 1325, and he is leaving Tangier for Mecca. He was twenty-two then, he says on the next page <span class="app-link">p. 13</span>.</p><p>The verb is <em>anisa</em>, to be at ease with somebody. Arabic has a noun for that feeling too, <em>uns</em>. It is what good company gives you.</p>',
      },
    },

    work: {
      title: 'Fairuz goes over your work.',
      body: 'Open a photo of your paper in Fairuz. Where you are stuck, it draws right on your page, so that you see it for yourself.',
      painting:
        'A part of a fresco. A bald man bends down and draws with compasses on a small slate, and four pupils lean over to see. The logo of Fairuz stands on his back and looks too.',
      label:
        'Raphael, <cite>The School of Athens</cite>, about 1510, detail. Five heads over one problem.',
      app: 'The window of Fairuz with a photo of a sheet of paper: a ladder against a wall, and how high it reaches, worked out by hand. Fairuz draws a square on each side, right on that drawing, and then the calculation is put right with a pen.',
      /** What the project and the file in the window are called, where that page is, and the chat. */
      project: 'Mathematics',
      file: 'The ladder',
      place: '(1 of 1)',
      chat: 'A ladder and a wall',
      paper:
        'A ladder drawn by hand, 5 meters long, with its foot 3 meters from the wall. Beside it is a calculation of how high it reaches, with the answer 5.8 meters.',
      /** What is written under it with the pen. The pictures of that are the same in every language. */
      lines: ['25 = 9 + x²', 'x² = 16', 'x = 4 m'],
      /** What Fairuz writes on the page: how long the ladder is, and at the height that can't be. */
      length: '5 m',
      answer: 'your 5.8 m',
      /** A step above each reply, and then the three questions with their replies. */
      drew: 'Drew on page 1',
      talk: [
        [
          'How high does the ladder reach? This is my work.',
          'Your drawing is right, but the ladder is 5\u00a0m long. Even standing straight up, as I drew it here, it can’t reach 5.8\u00a0m.',
        ],
        [
          'So what did I do wrong? Show me on my drawing.',
          'In your first line you added the ladder’s square to the ground’s. But look: the ladder’s is the biggest, as big as the other two together.',
        ],
        ['So 4 m?', 'Yes. And that makes sense: it is less than the ladder is long.'],
      ],
    },

    along: {
      title: 'Fairuz reads along.',
      /** What the project in the window is called. */
      project: 'Don Quixote',
      body: 'Fairuz reads the chapter first and knows the way. You go through it together, part by part, with a note in the margin where a line is worth a stop.',
      painting:
        'A Japanese print of an old man in a blue hat, smiling at a book while he sits sideways on a dark buffalo. Behind him, on the buffalo’s back, stands the logo of Fairuz and reads along.',
      label:
        'Totoya Hokkei, <cite>Chinese Sage Reading While Riding on a Buffalo</cite>, about 1820. Nobody is steering.',
      app: 'Chapter 2 of Don Quixote in Fairuz, read in three parts.',
      /**
       * Each with something to watch for, which is no question: nobody is tested on a novel. Then the
       * note at its marked passage, which stands in `book/quixote.ts`. `alt` is for the scan of that
       * page, on other pages of the site.
       */
      parts: [
        {
          look: 'Keep an eye on the horse.',
          pages: 'pp. 7–8',
          note: 'In chivalric romances, knights routinely dropped the reins so chance—or Providence—would choose their path.',
          page: '7',
          place: '(1 of 8)',
          alt: 'Page 7 of Don Quixote.',
        },
        {
          look: 'Keep an eye on the innkeeper.',
          pages: 'pp. 9–11',
          note: 'People used to beg pardon before they said “pigs.” The narrator refuses, right outside Don Quixote’s castle.',
          page: '9',
          place: '(3 of 8)',
          alt: 'Page 9 of Don Quixote.',
        },
        {
          look: 'Keep an eye on the supper.',
          pages: 'pp. 11–13',
          note: 'A piece of eight, the coin of pirate stories, was worth exactly eight reals. He expects small trout. “Troutlet” is a name for dried cod.',
          page: '12',
          place: '(6 of 8)',
          alt: 'Page 12 of Don Quixote.',
        },
      ],
      /** In place of “Next”, after the last part. */
      again: 'Start over',
      /** Under the window, once it was shown what can be done there. */
      turn: 'Your turn: try Next, or the underlined words.',
    },

    looks: {
      title: 'Fairuz looks where you point.',
      body: 'Draw a box around a figure, a formula or a table, and ask. When words are not enough, Fairuz makes you something to play with.',
      painting:
        'A painting of a man at a table by a window, leaning forward to put his hand on a globe of the stars. The logo of Fairuz stands on the cupboard behind it and looks down at the globe.',
      label:
        'Johannes Vermeer, <cite>The Astronomer</cite>, 1668. The book is open, but he wants to see for himself.',
      /** What the project in the window is called, where page 317 is in the book, and what the chat is about. */
      project: 'Astronomy',
      place: '(333 of 632)',
      chat: 'Why Jupiter goes in loops',
      app: 'The window of Fairuz, with a page of an old manual of astronomy, and beside it a chat about the figure on it. What Fairuz made to answer that opens over the page.',
      appFigure:
        'Page 317 of a manual of astronomy. The figure on it has a box drawn around it: the path of Jupiter seen from the Earth, a ring of loops.',
      appCrop: 'The figure in the box.',
      asks: 'Why does Jupiter go in loops?',
      says: '<p>Jupiter doesn’t. This is its path as seen from the Earth, and the Earth is moving too.</p><p>Each time we overtake it, Jupiter seems to go backward for a while, like a car you pass on the road <span class="app-link">p. 318</span>. Here it is from both places.</p>',
      /** What Fairuz made for that, which works. */
      tries: {
        title: 'Jupiter from two places',
        sky: 'The path of Jupiter from 1708 to 1720, with the Sun and the Earth.',
        sun: 'Sun',
        earth: 'Earth',
        jupiter: 'Jupiter',
        /** Followed by the two places, each on a button. */
        stand: 'Stand on',
        onEarth: 'the Earth',
        onSun: 'the Sun',
        year: 'Year',
        fromEarth:
          'From the Earth, Jupiter goes backward eleven times in twelve years. <b>Now stand on the Sun.</b>',
        fromSun:
          'From the Sun there is not one loop. Jupiter goes around, and so do we, only faster.',
        scale: 'The orbits are to scale, the dots are not.',
      },
    },

    plans: {
      title: 'Fairuz makes plans.',
      project: 'Gray’s Anatomy',
      /** Where page 222 is, which is open until the plan is there. */
      place: '(222 of 1402)',
      body: 'Fairuz first reads every page you need for the exam, then lays out what to do each day.',
      painting:
        'A Korean painting of tall bookshelves, filled with stacks of books and here and there a vase or a teapot. The logo of Fairuz stands on one of the shelves and looks along them.',
      label:
        'Yi Taek-gyun, <cite>Books and Scholars’ Accoutrements</cite>, Korea, late 1800s, detail. The whole screen has ten panels.',
      app: 'A study plan in Fairuz for the bones, muscles and nerves of the arm, day by day until the exam.',
      /**
       * The message, the reply to it, and what the plan is called. `{day}` is the day of the exam,
       * “January 12”: the plan begins on the day somebody looks at it.
       */
      asks: 'My anatomy exam is on {day}. It is only the arm. I have 45 minutes a day.',
      made: 'Made the plan',
      says: 'It all fits, and one day a week stays free.',
      name: 'The arm, by {day}',
      /**
       * What there is to do, and why. How long each takes, its pages and its order are in
       * `book/arm.ts`.
       */
      items: {
        hand: [
          'The bones of the hand',
          'Twenty-seven bones, so they come first, while you are fresh.',
        ],
        wrist: [
          'The eight bones of the wrist, from memory',
          'You name them, and I listen for the one that is missing.',
        ],
        elbow: ['The elbow', 'Three bones meet here. Much of the arm is easier after this.'],
        handElbow: ['Hand and elbow', 'A short one, to see what stayed.'],
        plexus: ['The brachial plexus', 'The hardest part of the arm. It gets a day of its own.'],
        drawPlexus: ['Draw the plexus without looking', 'Whoever can draw it can answer it.'],
        forearm: ['The two bones of the forearm', 'You met their upper ends at the elbow.'],
        shoulder: [
          'Collarbone, shoulder blade, humerus',
          'Most muscles of the shoulder begin here.',
        ],
        drawShoulder: ['Draw the shoulder from memory', 'The edges are enough. Then the names.'],
        shoulderMuscles: ['The muscles of the shoulder', 'You know what they hold on to now.'],
        shoulderJoint: ['The shoulder joint', 'It moves the most, and it slips the most.'],
        upperArm: ['The muscles of the upper arm', 'Only four, so this is a short one.'],
        soFar: ['Bones and muscles so far', 'What you miss here comes back later.'],
        front: ['The front of the forearm', 'What closes the hand.'],
        wristAgain: ['The wrist once more', 'Some days later, to see whether it lasts.'],
        back: ['The back of the forearm', 'What opens it again.'],
        plexusAgain: ['The plexus once more', 'From an empty board, like in the exam.'],
        nerves: ['The three great nerves', 'Median, ulnar and radial. Exams love these.'],
        arteries: [
          'The arteries from armpit to hand',
          'One vessel that changes its name on the way.',
        ],
        handMuscles: ['The small muscles of the hand', 'Good to know, but the nerves matter more.'],
        tendons: ['The tendons at the wrist', 'One good picture is enough here.'],
        veins: ['The veins of the arm', 'Rarely asked. It goes first if time gets short.'],
        lymph: ['The lymph nodes of the arm', 'Rarely asked as well.'],
        exam: ['A practice exam', 'As long as the real one, with the book closed.'],
        mixUps: ['What you still mix up', 'We go over it once. Then you sleep.'],
      } satisfies Record<ItemId, [title: string, why: string]>,
    },

    asks: {
      title: 'Fairuz asks you questions.',
      body: 'The questions come from your own pages. When you are stuck, you get a hint before the answer. What you get wrong comes back later, in a new question.',
      painting:
        'A Persian painting of a busy school. Pupils sit on carpets with books around a white-bearded teacher, and one holds a book up to him. One boy has his eyes closed and his head on his arm. The logo of Fairuz stands between the pupils on the floor.',
      label:
        'Shaikh Zada, <cite>Laila and Majnun in School</cite>, Herat, 1524 or 1525, detail. One of them is asleep.',
      app: 'A quiz in Fairuz with two questions, each with three choices and two hints.',
      project: 'History of the book',
      quiz: {
        title: 'In a Baghdad bookshop',
        /** `right` is the place of the right choice. Why another one is wrong stands under it. */
        questions: [
          {
            right: 0,
            ask: 'Al-Jahiz, a famous writer of the ninth century, used to rent bookshops and spend the night in them. Why?',
            choices: [
              ['To read the books in them'],
              [
                'To sell his own books in the morning',
                'He wrote many, but that is not why he rented the shop.',
              ],
              ['Because his house was far away', 'And who rents a bookshop to sleep in?'],
            ],
            hints: [
              'What is there in a bookshop?',
              'At night there are no customers, and nobody disturbs him.',
            ],
            why: 'Yaqut, who wrote about his life, says that he never got hold of a book, whatever it was, without reading all of it.',
          },
          {
            right: 1,
            ask: 'You walk into a bookshop in Baghdad in the year 850. Which book will you not find, however long you look?',
            choices: [
              [
                'The fables of Kalila and Dimna',
                'You will. They were put into Arabic about a hundred years before.',
              ],
              ['The travels of Ibn Battuta'],
              ['The poems of Imru’ al-Qais', 'You will. They are about three centuries older.'],
            ],
            hints: [
              'One of the three is not written yet.',
              'Which of the three is the most recent? One of them is further up on this page, with a date.',
            ],
            why: 'Ibn Battuta left Tangier in 1325, and told of his travels only thirty years later. You would have waited in that shop for five centuries.',
          },
        ],
      },
      /** Under the window, before the second question. */
      turn: 'Your turn: the second one is yours.',
    },

    quiet: {
      title: 'Good company knows when to be quiet.',
      body: 'He has not asked anything, so Fairuz says nothing.',
      painting:
        'A painting of a young man in a bright green robe and a turban, lying on his front on a carpet before a wall of deep blue tiles. He reads a large book with his chin on his hand. On the stone floor, some way off, stands the logo of Fairuz.',
      label: 'Osman Hamdi Bey, <cite>A Young Emir Studying</cite>, 1878.',
    },

    seat: {
      title: 'This seat is free.<br />So is Fairuz.',
      account: 'Bring the AI you already have:',
      painting:
        'A painting of an empty armchair at night. On the seat are two books and a lit candle. The logo of Fairuz stands on the arm of the chair.',
      label:
        'Vincent van Gogh, <cite>Gauguin’s Chair</cite>, 1888. The books and the candle come with it.',
    },

    last: {
      title: 'You got further than he did.',
      painting:
        'A dark painting of a student in a hat, asleep in his chair behind a tower of old books. On top of the tower sits the logo of Fairuz, asleep too.',
      /** Its title leads to where all the paintings hang. */
      label:
        'Constantin Verhout, <a href="page:pictures"><cite>The Sleeping Student</cite></a>, 1663.',
      maker: `Made by <a href="${X}" title="@z4uqv, X">Mehdi</a>`,
      /** Read out for the logo there, which is a button. */
      asleep: 'Fairuz, asleep.',
      /** The same, once it can. */
      wakes: 'Fairuz, asleep. Wakes up when touched.',
      /** While it hums to music that was switched on in the foot. */
      hums: 'Fairuz, awake and humming along.',
    },
  },

  questions: {
    title: 'Questions about Fairuz',
    description:
      'What Fairuz costs, which AI is behind it, where your files go, and what you can open and what not.',
    heading: 'You have doubts. Good.',
    painting:
      'A print in clear, flat colors. A woman in a dark blue dress sits at an open desk, before a wallpaper with green leaves. She looks down and holds an envelope to her lips to seal it.',
    label: 'Mary Cassatt, <cite>The Letter</cite>, 1890–91. She will have to wait for her answer.',
    /**
     * What somebody asks, and what Fairuz says to that, as “I”. Each has an address of its own, like
     * `/questions/#cost`, so the first word never changes. They stand in two columns, seven
     * in each: what it is and works with, then whether to trust it, and help.
     */
    list: {
      cost: [
        'What do you cost?',
        'Nothing, and there is nothing to buy later. But I need an AI, and that is an account of its own. Gemini and ChatGPT are free, up to a limit. Claude needs a paid plan.',
      ],
      ai: [
        'Which AI do you work with?',
        'Gemini, Claude or ChatGPT, and one of them is enough. You sign in with your own account. Any other model, with an API key or on your own computer, works through OpenCode.',
      ],
      directly: [
        'I have ChatGPT. Why you?',
        'Keep it, I work with it. But here your book is open beside us: select a line, or draw a box around a formula, and ask, with nothing to copy. We also read the chapter together, I ask you questions from your own pages, and what you get wrong comes back later in a new one.',
      ],
      work: [
        'Do you check my work?',
        'Yes. Give me a photo of your paper, and I go over it step by step. First I help you find the mistake yourself. If you don’t see it, I draw it for you, right on the paper.',
      ],
      opens: [
        'Which files can you open?',
        'PDFs, Word files, e-books, slides, web pages, photos of pages, and tables from Excel or in CSV. I can calculate with those, too. But no audio and no video. And no copy-protected books, such as most of those from the Kindle store.',
      ],
      scans: [
        'And old, scanned books?',
        'Yes. Select a line on the scanned page and ask, as in any other book. If the picture isn’t clear, draw a box around the line, and I look at it.',
      ],
      languages: [
        'Which languages do you speak?',
        'Write to me in yours, and I answer in it. The book can be in another one: you can read in Russian and ask me in English. My menus are in English, French and Arabic.',
      ],
      offline: [
        'Do you work without internet?',
        'For reading, highlighting and taking notes, yes. To ask me something you need it, unless your AI runs on your own computer.',
      ],
      phone: [
        'And on my phone?',
        'No, nor on a tablet. I need a computer: Windows, macOS or Linux, I like all three.',
      ],
      wrong: [
        'Are you ever wrong?',
        'Yes, and when I am, I sound just as sure. That is why I link to the page. Open it and see for yourself, above all before an exam.',
      ],
      files: [
        'Who can see my files?',
        'They stay on your computer, and none of them come to us. But what I need to help you, such as the page you ask about, goes to the AI you chose, under the terms of your account. Some accounts let the company learn from it, and you can switch that off. <a href="page:privacy">What exactly is sent?</a>',
      ],
      abandoned: [
        'What if you are gone one day?',
        `Your files are on your computer, and they stay there. You can save your notes and our chats as plain text, to read without me. And <a href="${REPO}">my code is public</a>, under the <a href="${REPO}/blob/main/LICENSE">MIT license</a>, so somebody else can go on.`,
      ],
      broken: [
        'What if something breaks?',
        `Tell Mehdi, the human who makes me and reads every message. Open the settings and choose Report a problem, at the end of General. If I don’t even open, write to <a href="mailto:${CONTACT}">${CONTACT}</a>.`,
      ],
      name: [
        'Why are you called Fairuz?',
        'After Fairuz, the Lebanese singer. The word is also Arabic for turquoise, and there is one in my logo. I don’t sing, though.',
      ],
    },
  },

  /** The page somebody has beside them while they set Fairuz up. */
  start: {
    title: 'Download Fairuz for Windows, Mac and Linux',
    description:
      'Every step from the download to your first book, on Windows, Mac and Linux, and with the AI you have.',
    heading: 'Get started.',
    lead: 'Fairuz is free. Here is all you need, step by step, up to your first book.',
    /** In place of what a file needs, once it was pressed or came with the page. */
    begun: {
      windows: `<strong>The download has started.</strong> Nothing there? <a href="${download('windows')}">Here is the file</a>`,
      mac: `<strong>The download has started.</strong> It is for a Mac with a chip from Apple. If yours has one from Intel, <a href="${download('macIntel')}">take this file</a> instead. Nothing there? <a href="${download('mac')}">Here it is again</a>`,
      macIntel: `<strong>The download has started.</strong> Nothing there? <a href="${download('macIntel')}">Here is the file</a>`,
      deb: `<strong>The download has started.</strong> Nothing there? <a href="${download('deb')}">Here is the file</a>`,
      appImage: `<strong>The download has started.</strong> Nothing there? <a href="${download('appImage')}">Here is the file</a>`,
    },
    painting:
      'A painting of a girl in a blue dress who points at a line in a book with a long pin. A small child beside her has a finger on the same page.',
    label: 'Jean Siméon Chardin, <cite>The Little Schoolmistress</cite>, after 1740',
    files: {
      /** Read out before the names of the three. */
      systems: 'Your system',
      /** The one for Windows says `shared.downloadFor`. */
      names: {
        mac: ['Apple chip', 'M1 or later'],
        macIntel: ['Intel chip', 'Older Macs'],
        deb: ['.deb', 'Ubuntu, Debian, Mint'],
        appImage: ['AppImage', 'Any other Linux'],
      } as Record<'mac' | 'macIntel' | 'deb' | 'appImage', Part>,
      /** Under the buttons, until one was pressed. For a Mac there are two things to look up, which the
       * first step says. */
      needs: {
        windows: 'From the Microsoft Store, for Windows 10 and 11.',
        linux: 'For a processor from Intel or AMD.',
      } as Partial<Record<System, string>>,
    },

    install: {
      title: 'First, install it.',
      copy: 'Copy',
      copied: 'Copied',
      /** The names of buttons are those that the systems and the browsers have in that language. */
      windows: {
        ways: [
          {
            steps: [
              [
                'Download the file',
                'It is small, comes from the Microsoft Store, and is for Windows 10 and 11.',
              ],
              [
                'Open the file',
                'It is in your Downloads folder, and its name is <strong>Fairuz AI Tutor Installer</strong>. Double-click it.',
              ],
              [
                'Wait a moment',
                'There is nothing to choose: Fairuz installs itself and opens. Next time, you find it in the Start menu.',
              ],
            ],
          },
        ] as Way[],
      },
      mac: {
        ways: [
          {
            steps: [
              [
                'Download the file for your Mac',
                'Open the Apple menu, at the top left of the screen, then <strong>About This Mac</strong>. It says M1 or later, or it says Intel. You need macOS 13 or later.',
              ],
              [
                'Drag it to Applications',
                'Open the file you downloaded, and a window appears. In it, drag Fairuz onto Applications.',
              ],
              [
                'Open Fairuz',
                'Go to your Applications folder and double-click Fairuz. The first time, your Mac asks whether you want to open an app from the internet. Press <strong>Open</strong>.',
              ],
            ],
          },
        ] as Way[],
      },
      linux: {
        ways: [
          {
            name: 'Ubuntu, Debian, Mint',
            steps: [
              ['Download the file', 'You need a computer with a processor from Intel or AMD.'],
              [
                'Type this line',
                'Open a terminal in the folder with the file: most often, a right-click in the folder offers it. Type the line below and press Enter. It asks for your password and shows nothing while you type it. That is normal.',
                LINES.deb,
              ],
              ['Open Fairuz', 'It is now among your apps.'],
            ],
          },
          {
            name: 'Any other Linux',
            steps: [
              [
                'Download the file',
                'Move it to a folder where it can stay. You need a computer with a processor from Intel or AMD.',
              ],
              [
                'Type this line',
                'Open a terminal in that folder. Type the line below and press Enter.',
                LINES.appImage,
              ],
              [
                'Give it an icon',
                'The app <a href="https://github.com/mijorus/gearlever">Gear Lever</a> gives Fairuz an icon and a place in your menu, like any other app.',
              ],
            ],
          },
        ] as Way[],
      },
      /** Each under the step where somebody needs it. */
      asides: {
        otherWays: [
          'Other ways to get it',
          `You can also <a href="${STORE}">install it from the Microsoft Store</a>, or take <a href="${EXE}" data-file="exe" data-on="windows">the&nbsp;.exe</a>.`,
        ],
        noSuchFile: [
          'If that doesn’t work',
          'If the terminal says that there is no such file, it is open in another folder. Type <code>cd ~/Downloads</code> first, or <code>cd</code> and the folder where your browser saves its files.',
        ],
        takeDeb: [
          'You have Ubuntu 24.04 or later?',
          'Then take the .deb. The AppImage works there too, but without the sandbox that protects you from harmful files.',
        ],
      } as Record<'otherWays' | 'noSuchFile' | 'takeDeb', Part>,
      /** Only once somebody takes the .exe. Everybody else would worry about nothing. */
      exe: {
        title: 'You may see a warning about this file',
        says: [
          'Nothing is wrong with it. Fairuz is new and has no certificate yet.',
          'If your browser holds it back, click <strong>Download suspicious file</strong> in Chrome. In Edge, click the three dots, then <strong>Keep</strong>, <strong>Show more</strong> and <strong>Keep anyway</strong>.',
          `If Windows warns you when you open <strong>${FILES.exe}</strong>, click <strong>More info</strong>, then <strong>Run anyway</strong>. If that button isn’t there, turn off Smart App Control first, in the Windows Security app under “App &amp; browser control”.`,
        ],
      },
    },

    /** What a Mac says about an app from the internet, to try it out before the real one. */
    practice: {
      about: 'Your Mac asks this only once. Try it here first.',
      title: '“Fairuz” is an app downloaded from the Internet. Are you sure you want to open it?',
      cancel: 'Cancel',
      open: 'Open',
      after: {
        cancel: 'Fairuz stays closed. You can open it later.',
        open: 'That’s it. Fairuz opens.',
      },
    },

    book: {
      title: 'Then, give it a book.',
      lead: 'Drag it into the window of Fairuz, or press <strong>Choose files</strong>.',
      /** What they are called, and what somebody has to do with them. Somebody new sees here what works,
       * and what doesn’t is under the questions. */
      things: {
        pdf: ['PDF'],
        epub: ['E-book'],
        photos: ['Photos'],
        web: ['Web page', 'Copy its link, go to the window of Fairuz and paste it there.'],
        slides: [
          'Slides, Word',
          'For these, Fairuz needs LibreOffice, which is free. If you don’t have it, Fairuz offers to download it, and you can go on meanwhile.',
        ],
        folder: ['Folder, zip', 'Drag in all of it.'],
      } as Record<
        'pdf' | 'epub' | 'photos' | 'web' | 'slides' | 'folder',
        [name: string, words?: string]
      >,
      /** For who cannot see them. */
      pictures: {
        pdf: 'A page of an old anatomy book, with the bones of a hand',
        photos: 'A sheet of squared paper: a ladder against a wall, and a calculation beside it',
      },
      /** What stands on the slide. */
      slide: 'The Moon',
    },

    ai: {
      title: 'Now, choose your AI.',
      lead: 'Fairuz has no AI of its own. It works with the account you have.',
      try: 'Press the one you have, and go through it here first.',
      /** What one has to have, in one large word and a few small ones; what happens then; and what the page in the browser asks, which is only drawn. */
      list: {
        gemini: {
          name: 'Gemini',
          big: 'Free',
          small: 'All you need is a Google account.',
          says: 'Fairuz downloads Google’s program, which is called Antigravity, and opens a page in your browser. Sign in there with your Google account and allow it. If the page shows you a code, copy it and paste it into Fairuz. Then press <strong>Continue</strong>.',
          page: ['Your Google account', 'Allow Antigravity to use it?'] as Part,
        },
        chatgpt: {
          name: 'ChatGPT',
          big: 'Free',
          small: 'All you need is a ChatGPT account.',
          says: 'Fairuz downloads OpenAI’s program, which is called Codex, and opens a page in your browser. Sign in there with your ChatGPT account and allow it. If the page shows you a code, copy it and paste it into Fairuz. Then press <strong>Continue</strong>.',
          page: ['Your ChatGPT account', 'Allow Codex to use it?'] as Part,
        },
        claude: {
          name: 'Claude',
          big: 'Paid',
          small: 'Pro or higher.',
          says: 'Fairuz downloads Anthropic’s program, which is called Claude Code, and opens a page in your browser. Sign in there with your Claude account and allow it. If the page shows you a code, copy it and paste it into Fairuz. Then press <strong>Continue</strong>.',
          page: ['Your Claude account', 'Allow Claude Code to use it?'] as Part,
        },
        opencode: {
          name: 'OpenCode',
          big: 'API key',
          small: 'For advanced users.',
          says: 'This one is for people who are at home with API keys and a terminal. Whatever you have set up in OpenCode, Fairuz can use: AI services, and models on your own computer.',
        },
      },
      allow: 'Allow',
      /** About OpenCode, which Fairuz can’t install on Windows. */
      byHand:
        'You install it yourself first. <a href="https://opencode.ai/docs">Its guide</a> says how.',
      byItself:
        'If you don’t have it yet, Fairuz downloads it. All the rest is in <a href="https://opencode.ai/docs">its guide</a>.',
      asides: [
        [
          'You have none of these?',
          'Take Gemini: you may already have a Google account. Or press <strong>Skip</strong> in Fairuz. You can read and take notes then, but nobody answers your questions.',
        ],
        [
          'Another one later?',
          'Open the settings, then <strong>AI</strong>. Your books, notes and chats stay as they are.',
        ],
      ] as Part[],
    },

    talk: {
      title: 'Last, say what it is for.',
      lead: 'Fairuz looks through your book first, and then it talks with you.',
      /** Under the window, with the one marked that somebody is at. */
      moments: [
        ['It asks', 'what you want to do with your book. Press an answer, or write your own.'],
        ['It proposes', 'a name and an aim for your project. You can change every word.'],
        ['It opens', 'with your book and your first chat. From here on, you read and ask.'],
      ] as Part[],
      other: 'Try it with another one:',
      /** Read out before the names of the books. */
      books: 'Try it with',
      again: 'Start over',
      hurry: [
        'In a hurry?',
        'Press <strong>Skip</strong>, and your project opens without questions.',
      ] as Part,
      /** Where the page is in its file, as the app says it. */
      places: {
        hand: '(222 of 1402)',
        shoulder: '(438 of 1402)',
        sheet: '(1 of 1)',
      },
      pictures: {
        hand: 'Page 222 of Gray’s Anatomy, with the bones of a hand',
        shoulder: 'Page 438 of Gray’s Anatomy, with the deep muscles of the chest and the arm',
        sheet: 'The sheet with the ladder, the wall and the calculation',
      },
      /** What Fairuz says about a book and asks, and for each answer what it proposes. `first` is what it says when the project is open, for each of the two starts. */
      list: {
        gray: {
          title: 'Gray’s Anatomy',
          file: 'Gray’s Anatomy',
          says: 'Hello, I’m Fairuz. This is Gray’s Anatomy, the edition of 1918: the whole body, on 1,402 pages. I doubt you need all of them.',
          asks: 'What do you need it for?',
          answers: [
            {
              say: 'An exam in three weeks, only the arm',
              reply:
                'Then I would begin with the hand. It has twenty-seven bones, and most of the arm leads there.',
              name: 'Anatomy of the arm',
              purpose: 'Pass the exam in three weeks. Only the arm.',
              starts: [
                [
                  'Quiz me on the bones of the hand',
                  'Ten questions, then a plan for the three weeks',
                ],
                ['Read about the hand with me', 'Pages 222 to 227, one part at a time'],
              ] as Part[],
              first: [
                {
                  says: 'Ten questions, from the pages about the hand. Look at the plate as long as you like, and then begin.',
                  made: ['The bones of the hand', '10 questions'],
                },
                {
                  look: 'Which row touches the forearm?',
                  says: 'Six pages, in three parts. We begin at the wrist: eight small bones, in two rows. Read up to my mark, and stop me whenever you want.',
                },
              ] as First[],
            },
            {
              say: 'I draw, and want to know what is under the skin',
              reply: 'Then most of the text can wait. The plates are what you came for.',
              name: 'Anatomy for drawing',
              purpose: 'Understand what gives the body its shape, to draw it.',
              starts: [
                [
                  'Show me what shapes the shoulder',
                  'The muscles you see from outside, plate by plate',
                ],
                ['Start with the hand', 'What moves when it closes'],
              ] as Part[],
              first: [
                {
                  says: 'From the inside to the outside, then. These are the deep muscles. The round one on top, which gives the shoulder its shape, has been taken away here.',
                },
                {
                  says: 'Close your hand and look at the knuckles. Those are the ends of the long bones in the palm.',
                },
              ] as First[],
            },
            {
              say: 'To look things up',
              reply: 'Then there is nothing to plan. Ask, and I open the page it is on.',
              name: 'Gray’s Anatomy',
              purpose: 'Look things up, with the page they are on.',
              starts: [
                ['Where is the carpal tunnel?', 'An answer with links to the pages'],
                ['Just open the book', 'I am here when you ask'],
              ] as Part[],
              first: [
                {
                  says: 'At the wrist, on this side. The small bones form a hollow there, and a band across it makes the tunnel. This plate shows only the bones.',
                },
                { says: 'It is open. Ask whenever you like.' },
              ] as First[],
            },
          ],
        },
        quixote: {
          title: 'Don Quixote',
          file: 'Don Quixote',
          says: 'Hello, I’m Fairuz. Don Quixote, the first volume, in the translation by John Ormsby.',
          asks: 'How do you want to read it?',
          answers: [
            {
              say: 'For pleasure, and I have never read it',
              reply:
                'Then I keep quiet about how it goes on. We could read the first chapter together.',
              name: 'Don Quixote',
              purpose: 'Read it for the first time, for pleasure. No spoilers.',
              starts: [
                ['Read chapter 1 with me', 'In parts, each with something to look out for'],
                ['Just let me read', 'I am here when you ask'],
              ] as Part[],
              first: [
                {
                  look: 'What does he spend his money on?',
                  says: 'I have split the chapter into three parts. Read up to my mark, go on when you are ready, and stop me whenever you want to talk about something.',
                },
                { says: 'Then I am quiet. I won’t say anything about what comes later.' },
              ] as First[],
            },
            {
              say: 'I have to write an essay about it',
              reply:
                'You have no topic yet, so I would look for a question first, and read with it in mind.',
              name: 'Essay on Don Quixote',
              purpose: 'Write an essay for a class. The topic is still open.',
              starts: [
                ['Help me find a question', 'From what strikes you in the first chapters'],
                ['Read chapter 1 with me', 'In parts, with notes you can use later'],
              ] as Part[],
              first: [
                {
                  says: 'Read these pages first, and tell me what strikes you. A good question often begins there.',
                },
                {
                  look: 'What is the narrator not sure about?',
                  says: 'Three parts, and a note wherever something could be of use for your essay. What the narrator doesn’t know can become a question.',
                },
              ] as First[],
            },
            {
              say: 'I read it years ago, and want to come back',
              reply: 'Let’s see what stayed. You may remember more than the windmills.',
              name: 'Don Quixote, again',
              purpose: 'Come back to a book from years ago.',
              starts: [
                ['Ask me what I still know', 'A few questions, with hints'],
                ['Take me to the windmills', 'Chapter 8, with the page open'],
              ] as Part[],
              first: [
                {
                  says: 'Five questions, and none of them is a trick. Take a hint whenever you want one.',
                  made: ['What I still know', '5 questions'],
                },
                {
                  says: 'Here they are, thirty or forty of them. Read on from here, and stop me whenever you want to talk about something.',
                },
              ] as First[],
            },
          ],
        },
        notes: {
          title: 'Your notes',
          file: 'The ladder',
          says: 'Hello, I’m Fairuz. This is a photo of your own work: a ladder against a wall, and how high it reaches. The drawing is good.',
          asks: 'What would you like to do with it?',
          answers: [
            {
              say: 'See if I got it right',
              reply:
                'Then I look at your steps with you. I say where to look, and you find what is there.',
              name: 'Homework',
              purpose: 'Go over my own work, and find my mistakes myself.',
              starts: [
                ['Go over it with me', 'Line by line, with your drawing beside it'],
                ['Just give me a hint', 'One, and no more unless you ask'],
              ] as Part[],
              first: [
                {
                  says: 'Begin with your drawing. How long is the ladder, and how high does your answer say it reaches?',
                },
                { says: 'Compare your answer with the length of the ladder.' },
              ] as First[],
            },
            {
              say: 'Practice for a test on this',
              reply: 'Then we do a few of the same kind, each a little harder than the one before.',
              name: 'Right triangles',
              purpose: 'Be ready for the test on right triangles.',
              starts: [
                ['Give me one to solve', 'With hints, if you want them'],
                ['Make a plan until the test', 'You say when it is'],
              ] as Part[],
              first: [
                {
                  says: 'First, compare your answer here with the length of the ladder. Then try this: a ladder of 13 meters, 5 meters from the wall. How high does it reach?',
                },
                { says: 'When is the test, and how much time do you have on a normal day?' },
              ] as First[],
            },
            {
              say: 'Understand why it works',
              reply: 'Good. The drawing already has everything in it that we need for that.',
              name: 'Why the rule works',
              purpose: 'Understand the rule, and not only use it.',
              starts: [
                ['Show me on my drawing', 'I draw on it, right where it matters'],
                ['Let me try it out', 'With something to move yourself'],
              ] as Part[],
              first: [
                {
                  says: 'Look at the three sides. I draw a square on each of them, we compare how large they are, and then we go back to your calculation.',
                },
                {
                  says: 'I make you a right triangle whose sides you can change. Watch the squares on them.',
                },
              ] as First[],
            },
          ],
        },
      },
    },

    stuck: {
      title: 'Stuck somewhere?',
      body: `Write to <a href="mailto:${CONTACT}">${CONTACT}</a> and say what you did and what you see on your screen. You also find many answers under <a href="page:questions">Questions</a>.`,
    },
    versions: [
      'New versions',
      'Fairuz tells you when there is one. Press <strong>Download</strong>, then <strong>Restart</strong>: only Fairuz restarts, not your computer. If you have it from the Microsoft Store, they come by themselves.',
    ] as Part,
  },

  /**
   * What goes out, to whom, and what somebody can do about it. All of it is from `docs/security.md`,
   * and what the companies do is from their own pages. When something there changes, it changes here,
   * and with it the day under `lookedUp`.
   */
  privacy: {
    title: 'Fairuz and your privacy',
    description:
      'Fairuz takes nothing from you. Everything that is sent from your computer, when and to whom, and how to delete it all.',
    heading: 'Who reads over your shoulder?',
    lead: 'Not us. Fairuz takes nothing from you. But the AI you choose gets what it needs to help you.',
    painting:
      'A painting of a young woman who writes a letter at a table. Another one leans on her chair and reads along, a third looks at us, and a small dog on a stool watches.',
    label: 'Gerard ter Borch, <cite>Curiosity</cite>, about 1660. Even the dog wants to know.',

    /** All of it. Each row reads as a sentence, together with the words above the columns. */
    out: {
      title: 'Everything that is sent',
      when: 'When',
      what: 'this is sent',
      who: 'to',
      /** First what people come to ask about: their files and their questions. */
      rows: [
        ['you start a project', 'some or all pages of its files', 'your AI'],
        [
          'you ask Fairuz something',
          'your question, the page you have open, and what you told Fairuz about yourself. If needed, also other pages, your notes and highlights, earlier chats, your quiz answers, or how long pages were open',
          'your AI',
        ],
        [
          'Fairuz searches the web for you',
          'the words of the search, which you see in the chat',
          'the company behind your AI, or a search service such as Exa if you use OpenCode',
        ],
        ['you add a web page', 'a request to open it, without your cookies', 'its website'],
        ['you set up an AI', 'a request to download it', 'the company that makes it'],
        [
          'you open your first Word file, slides, or an XLS or ODS table',
          'a request to download LibreOffice',
          'the website of LibreOffice',
        ],
        [
          'you search the web from the search in Fairuz',
          'what you typed, through your browser',
          'DuckDuckGo',
        ],
        [
          'you report a problem or suggest an idea',
          'what you see in that window before you press Send',
          'Mehdi, by email, through Cloudflare',
        ],
        [
          'you turn on a plugin from somebody else',
          'anything the plugin likes, so only turn on those you trust',
          'whoever made it',
        ],
        [
          'you open Fairuz',
          'the question whether there is a new version, and again every four hours. The Fairuz from the Microsoft Store doesn’t ask',
          'GitHub',
        ],
        ['you open Fairuz', 'the question which models you can use', 'the company behind your AI'],
        [
          'you open Fairuz for the first time, or choose another language for spelling',
          'a request to download a dictionary, only on Windows and Linux',
          'Google',
        ],
      ],
      /** Under the table: what somebody can do who wants none of it at a company. */
      instead:
        '<span>Don’t want your pages to go to any company?</span> <span>Use <a href="page:get-started#opencode">an AI on your own computer</a>. It takes some experience to set up.</span>',
    },

    delete: {
      title: 'Delete everything',
      body: 'There is no account to close, and no server that has your files. If you made a backup, it is where you put it, and no password protects it.',
      windows: [
        [
          'Delete what is in Fairuz',
          'Open the settings of Fairuz, then <strong>General</strong>, and choose <strong>Delete everything</strong>. Your files, notes and chats go, and so does the app of your AI, if Fairuz installed it.',
        ],
        ['Remove Fairuz', 'In the settings of Windows, under <strong>Apps</strong>.'],
        [
          'Delete it at your AI',
          'Its program has a copy of each chat in a folder of its own on your computer. And the company behind it keeps what it got for as long as its terms say, unless you have it deleted there.',
        ],
        [
          'Did you remove Fairuz before?',
          `Its folder may still be there. Paste this into the address bar of any folder, and delete everything you find. If nothing opens, nothing is left. If you had the .exe, it is <code>${FOLDERS.exe}</code>.`,
          FOLDERS.windows,
        ],
      ] as Step[],
      mac: [
        [
          'Delete what is in Fairuz',
          'Open the settings of Fairuz, then <strong>General</strong>, and choose <strong>Delete everything</strong>. Your files, notes and chats go, and so does the app of your AI, if Fairuz installed it.',
        ],
        ['Remove Fairuz', 'Drag it from Applications to the Trash.'],
        [
          'Delete it at your AI',
          'Its program has a copy of each chat in a folder of its own on your computer. And the company behind it keeps what it got for as long as its terms say, unless you have it deleted there.',
        ],
        [
          'Did you remove Fairuz before?',
          'Its folder may still be there. In the Finder, open the menu <strong>Go</strong>, choose <strong>Go to Folder</strong> and paste this. Delete everything you find. If nothing opens, nothing is left.',
          FOLDERS.mac,
        ],
      ] as Step[],
      linux: [
        [
          'Delete what is in Fairuz',
          'Open the settings of Fairuz, then <strong>General</strong>, and choose <strong>Delete everything</strong>. Your files, notes and chats go, and so does the app of your AI, if Fairuz installed it.',
        ],
        [
          'Remove Fairuz',
          'Delete the AppImage. If you installed the .deb, type <code>sudo apt remove fairuz</code> into a terminal.',
        ],
        [
          'Delete it at your AI',
          'Its program has a copy of each chat in a folder of its own on your computer. And the company behind it keeps what it got for as long as its terms say, unless you have it deleted there.',
        ],
        [
          'Did you remove Fairuz before?',
          'Its folder may still be there. Press Ctrl and L in your file manager, paste this, and delete everything you find. If nothing opens, nothing is left.',
          FOLDERS.linux,
        ],
      ] as Step[],
    },

    last: {
      reports: [
        'When you write to me',
        `<p>I’m Mehdi, and I make Fairuz. A report or an email from you comes to my own inbox, and I keep it nowhere else. If you want yours deleted, write to <a href="mailto:${CONTACT}">${CONTACT}</a>.</p><p>A report has what you wrote, and your address if you gave one. For a problem it also has the version, your system, which AI and plugins you use, and the last errors. You can read, change or delete any of it before you send it, and a picture of the window only goes along if you add it.</p>`,
      ],
      website: [
        'This website',
        `<p>It doesn’t count its visitors, and it loads nothing from anywhere else. When you choose a language, only your browser remembers it.</p><p>It is at Cloudflare, the download for Windows is at Microsoft, and the others and <a href="${REPO}">the code</a> are at GitHub. Like any website, all three see the address that your computer has on the internet.</p>`,
      ],
    },
  },

  /** What plugins are for, and how one gets one. Their names are those in `plugins/`. */
  plugins: {
    title: 'Plugins for Fairuz',
    description:
      'Whatever you miss in Fairuz, an AI can make for you as a plugin, also if you don’t program. And seven are already in.',
    heading: 'Teach Fairuz something new.',
    lead: 'Is something missing? Say what, and an AI that writes code makes it for you. You don’t have to program.',
    toMake: 'Make a plugin',
    toSeven: 'See the seven it comes with',
    painting:
      'A painting of a tall clock on the back of an elephant, with a bird on top, a man, a falcon, two dragons, and a driver with an axe. The logo of Fairuz rides along behind the clock.',
    label:
      'Farrukh ibn Abd al-Latif, <cite>The Elephant Clock</cite>, 1315, from al-Jazari’s book of ingenious devices. Al-Jazari wrote down how to build it, so that others could.',
    /** A sentence with four ends. The last is for whoever reads it to write. */
    wishes: {
      app: 'Fairuz with Don Quixote open, and the plugin that was asked for.',
      title: 'Make me a plugin that',
      ends: [
        'keeps the quotes I pick, with their page.',
        'tells me when my tea is ready.',
        'shows me an old highlight each day.',
      ],
      /** Stands in the field as long as nothing is written there. */
      own: 'does what I want.',
      /** Read out for the field. */
      field: 'What it should do',
      copy: 'Copy it for your AI',
      copied: 'Copied',
      /** What is copied. `{link}` is the guide for it, `{wish}` one of the ends, with its full stop. */
      line: 'Read {link} and make me a Fairuz plugin that {wish}',
      page: 'Page 9 of Don Quixote, with a passage selected.',
      chapter: 'Chapter II',
      quotes: {
        name: 'Quotes',
        count: '7 quotes',
        keep: 'Keep quote',
        kept: 'Kept',
        copyAll: 'Copy all, with their pages',
        copy: 'Copy with its page',
        /** What somebody wrote to two of them. */
        notes: {
          pigs: 'The best parenthesis in the whole book.',
          arms: 'The same before an exam.',
        },
      },
      tea: { ready: 'Your tea is ready.', waits: 'Page 9 will wait.' },
      /** The projects, with a card of the plugin among them. */
      home: {
        name: 'Projects',
        settings: 'Settings',
        place: 'Chapter II, page 9',
        goOn: 'Go on reading',
        card: 'From your highlights',
        /** When the others were opened last. */
        others: {
          astronomy: 'Yesterday',
          anatomy: 'Tuesday',
          bookshop: 'Last week',
          rihla: 'Two weeks ago',
        },
      },
      /** The settings, where a new plugin is turned on. */
      settings: {
        tabs: { general: 'General', ai: 'AI', plugins: 'Plugins', shortcuts: 'Shortcuts' },
        own: 'Your plugin',
        /** Under that, until something is written in the field. */
        does: 'Does what you want.',
        isNew: 'New',
        add: 'Add a plugin',
        from: 'From a file you were sent, or made yourself.',
        file: 'Add from a file…',
        folder: 'Open plugins folder',
      },
    },
    steps: [
      [
        'Open the folder.',
        'In the settings of Fairuz, under Plugins, press <strong>Open plugins folder</strong>.',
      ],
      [
        'Paste the line.',
        'Open a terminal in that folder: most often, a right-click offers it. Type <strong>claude</strong> or <strong>codex</strong>, press Enter, and paste the line you copied.',
      ],
      [
        'Turn it on.',
        'Your plugin is in the settings now, and says <strong>New</strong>. Want it different? Click its name and choose <strong>Allow changes to its files</strong> in the menu. Then tell your AI, and press <strong>Reload</strong> when it is done.',
      ],
    ],
    know: `A plugin can read, change and delete everything you have in Fairuz, and send it anywhere. So only add one from somebody you trust. If you’d rather write it by hand, <a href="${PLUGIN_GUIDE}">the guide</a> has all that a plugin can do.`,
    seven: {
      title: 'Seven are already in.',
      body: 'These are plugins too. Turn off what you don’t need, and it’s gone from Fairuz. What you made with it is kept.',
      app: 'Fairuz with a book about the stars open, and what the plugins have for its chapter on the Moon.',
      about: {
        interactive: 'Fairuz makes you something to try.',
        whiteboards: 'Work it out by hand. Fairuz can draw too.',
        'concept-map': 'How the ideas of a text hang together.',
        glossary: 'What its words mean, and where it says so.',
        'know-first': 'What a chapter takes for granted.',
        'study-plan': 'What to do each day, up to the exam.',
        calendar: 'All your plans and exams, day by day.',
      },
      /** The chapter on the Moon of the book, and pages of it. */
      moon: {
        title: 'The Moon, day by day',
        phases: [
          'New moon',
          'Waxing crescent',
          'First quarter',
          'Waxing gibbous',
          'Full moon',
          'Waning gibbous',
          'Last quarter',
          'Waning crescent',
        ],
        lit: '{share} of the side we see is lit.',
        day: 'Day {day}',
        /** Read out for the slider. */
        slide: 'Day since new moon',
        seen: 'From the northern hemisphere',
        above: 'From above, with the Sun to the left',
      },
      board: {
        drawing:
          'A drawing by hand: the Moon goes around the Earth, and the side toward the Sun is lit. Someone asks why there is no eclipse every new moon, and Fairuz has drawn the tilted orbit.',
        sun: 'sunlight',
        earth: 'Earth',
        phases: { new: 'new', first: 'first quarter', full: 'full', last: 'last quarter' },
        asks: ['Then why no eclipse', 'every new moon?'],
        says: ['Its orbit is tilted by 5°.', 'Most months it passes', 'above or below the Sun.'],
        by: 'You drew the left. Fairuz answered on the right.',
      },
      /** What a link says may take two lines. */
      map: {
        drawing: 'A map of eight ideas of the chapter, with the Moon in the middle.',
        ideas: {
          light: 'Sunlight',
          moon: 'The Moon',
          earth: 'The Earth',
          phases: 'Phases',
          libration: 'Libration',
          terminator: 'Terminator',
          month: 'Synodic month',
          shine: 'Earth-shine',
        },
        links: {
          light: 'lights',
          around: 'goes around',
          phases: 'shows us',
          face: 'keeps one face to us,\nbut for a slight',
          terminator: 'are split by the',
          month: 'come back after a',
          shine: 'lights the dark\npart, which is',
        },
      },
      /** In the order of the book. */
      words: {
        title: 'Words of the Moon',
        about: 'Chapter VII',
        terms: {
          conjunction: {
            name: 'Conjunction',
            means: 'The Moon and the Sun stand in the same direction. That is new moon.',
          },
          month: {
            name: 'Synodic month',
            also: 'Lunation',
            means: 'From one [[conjunction|conjunction]] to the next: about 29½ days.',
            beware: 'It is about two days longer than one turn around the Earth.',
          },
          libration: {
            name: 'Libration',
            means: 'A slight rocking, so that we see a little around the edge.',
            example: 'In all, 59% of the surface comes into sight.',
          },
          gibbous: {
            name: 'Gibbous',
            means: 'More than half of the lit side is in sight, but not all of it.',
          },
          terminator: {
            name: 'Terminator',
            means: 'The line between the dark part and the bright one.',
            example: 'When the Moon is [[gibbous|gibbous]], it bulges toward the dark part.',
          },
          shine: {
            name: 'Earth-shine',
            means: 'Sunlight that the Earth throws onto the dark part of the Moon.',
            example: 'It is seen best beside a thin crescent.',
          },
        } as Record<WordId, Word>,
      },
      first: {
        title: 'Before chapter VII, The Moon',
        /** What it is, why the chapter needs it, and what Fairuz says about it when it is asked. */
        subjects: [
          [
            'Ellipse',
            'An oval. The Moon’s orbit is one, so it is not always equally far away.',
            'Put two pins in a sheet of paper, lay a loop of thread around them, and pull it tight with a pencil. What you draw on the way around is an ellipse.',
          ],
          [
            'Degrees on the sky',
            'How far apart two things look. The Moon is half a degree wide.',
            'Stretch out your arm and look at your little finger. It is about one degree wide, so it covers the Moon twice over.',
          ],
          [
            'The ecliptic',
            'The path the Sun seems to take among the stars in a year.',
            'Imagine that the Sun leaves a mark among the stars every day. After a year, the marks make a circle around the whole sky. That is the ecliptic.',
          ],
          [
            'Rotation and revolution',
            'Turning on itself, and going around something else.',
            'Walk once around a chair and keep your face toward it. You have gone around the chair, and also turned once yourself. The Moon does just that.',
          ],
        ],
      },
      plan: {
        title: 'The Moon, by {day}',
        steps: {
          orbit: 'The month and the orbit',
          size: 'How far, how large, how heavy',
          phases: 'Rotation and phases',
          quiz: 'What you know so far',
          surface: 'What there is on it',
        },
        /** What Fairuz says about each. */
        whys: {
          orbit: 'Everything after this rests on how the Moon goes around us.',
          size: 'It is short, and shows how one weighs something without touching it.',
          phases: 'The hardest part of the chapter. Take your time with the drawings.',
          quiz: 'Before the last part, to see what has stayed.',
          surface: 'Craters and mountains. A good end, after all those numbers.',
        },
      },
      /** What stands on a day, in very few letters. */
      month: {
        orbit: 'The month',
        size: 'How far',
        phases: 'Phases',
        surface: 'Its surface',
        other: 'The arm',
      },
    },
  },
  takePart: {
    title: 'Take part in Fairuz',
    description:
      'A study aid, a plugin, something to try, your language: see where you could help, and how your first change gets into Fairuz.',
    heading: 'It isn’t finished.',
    lead: 'Neither is Fairuz. The code is open, so climb up and see where you could help.',
    github: 'Open GitHub',
    painting:
      'A painting of a huge round tower that is still being built, higher than the clouds, between a city and a harbor. Everywhere on it people work. In front of it masons cut stones for a king who has come to look, and the logo of Fairuz stands on one of them.',
    label: 'Pieter Bruegel, <cite>The Tower of Babel</cite>, 1563.',
    /** Read out for the list of all places. */
    floors: 'Where you could help',
    /**
     * From the ground to the top. Each has its name in the list, what is said there, a few ideas that
     * nobody has done yet, where the button leads, and read out: what one sees close by.
     */
    places: {
      aid: {
        name: 'A study aid',
        title: 'Lay one stone.',
        body: 'A study aid is one text file that tells the tutor what to do. You write it in plain English, and there’s no code in it.',
        ideas: [
          [
            'Who did it?',
            'For a crime novel. The tutor keeps your list of suspects, and never says who it was.',
          ],
          [
            'An oral exam',
            'The tutor asks as an examiner does, and goes deeper where an answer is vague.',
          ],
        ] as Part[],
        more: 'How to write one',
        seen: 'Masons cut and lift white stones in the grass, and one of them kneels before the king.',
      },
      try: {
        name: 'Trying things',
        title: 'Keep it turning.',
        body: 'Nobody has used OpenCode with Fairuz on a Mac or on Windows yet. If you can, say what happened.',
        ideas: [] as Part[],
        more: 'What was never tried',
        seen: 'A large wooden wheel on a ledge of the tower lifts stones from the harbor.',
      },
      plugin: {
        name: 'A plugin',
        title: 'Build your own house.',
        body: 'A plugin adds a page, a button or a tool. It’s yours, so nobody has to agree to it.',
        ideas: [
          ['A board for chess books', 'Play through the games of a book, right beside the page.'],
          ['Read it aloud', 'Select a passage and listen to it.'],
        ] as Part[],
        more: 'How to make one',
        seen: 'Small houses with roofs and awnings, which people have built onto the ledges of the tower.',
      },
      app: {
        name: 'The app',
        title: 'Go inside.',
        body: 'It’s all TypeScript: Electron, React and a small server on your own computer. For more than a small fix, ask first.',
        ideas: [
          [
            'Greek and Russian in scans',
            'So far, only words in Latin and Arabic letters can be selected and searched there.',
          ],
        ] as Part[],
        more: 'A tour of the code',
        seen: 'The inside of the tower, of red brick, with arches, stairs and scaffolds.',
      },
      translate: {
        name: 'A language',
        title: 'Go on where they stopped.',
        body: 'They no longer understood each other. Add your language with a pull request. The words of the app are in one file, and what isn’t translated yet shows in English, so a part is enough to begin.',
        ideas: [] as Part[],
        more: 'How to add one',
        seen: 'The top of the tower, open and unfinished, with a cloud in front of it.',
      },
    },
    /** For whoever is not at GitHub, beside the button for a language. */
    write: 'Or write to me',
    how: {
      title: 'From your computer to everybody’s',
      lead: 'Once your change is merged, the next version of Fairuz has it.',
      steps: [
        ['Get the code.', 'You need <a href="https://git-scm.com">Git</a> for this.', LINES.clone],
        [
          'Get what it’s made with.',
          'With <a href="https://nodejs.org">Node.js</a> 26.15.1 or later, and <a href="https://pnpm.io">pnpm</a> 12.',
          LINES.install,
        ],
        [
          'Start it.',
          'This copy keeps its data in a folder of its own. You can throw that away whenever you like.',
          LINES.start,
        ],
        [
          'Change something.',
          `A study aid, for example, goes into <a href="${REPO}/tree/main/skills">skills</a>. Type <code>/</code> in the message box, and it’s there. It’s read again whenever you save it.`,
        ],
        [
          'Send it.',
          `Open a pull request, and say what changes for the people who use Fairuz. You don’t speak French or Arabic? Say so, and I’ll help with the words. <a href="${REPO}/blob/main/CONTRIBUTING.md">All about it</a>`,
        ],
      ] as Step[],
    },
    know: {
      title: 'Before you start',
      parts: [
        [
          'Ask first if it’s large.',
          'Open an issue and say what you want to do. It would be a pity if you worked for weeks on something that doesn’t fit.',
        ],
        [
          'An AI may write it.',
          `Let it read <a href="${REPO}/blob/main/AGENTS.md">AGENTS.md</a> first. Then read yourself what it wrote, before you send it.`,
        ],
        [
          'Some things stay out.',
          'Fairuz has no accounts and no streaks, and never says that you’re late. It reaches an AI only through the tools people already have.',
        ],
      ] as Part[],
    },
  },

  /** The page where all paintings hang, sorted by the museum that has them. */
  pictures: {
    title: 'Where the pictures hang',
    description:
      'All paintings on this website, with the museums that have them, from New York to Abu Dhabi. And the old books that are open in it.',
    heading: 'Where the pictures hang',
    lead: 'All the paintings on this site are real. These are the museums that have them.',
    /** Read out for the list of all cities. */
    rooms: 'Rooms',
    painting:
      'A pastel, seen through a door with a frame of marble. A woman in brown has her back to us. She leans on her umbrella and looks at paintings in golden frames. In front of her sits another woman with an open guidebook.',
    label:
      'Edgar Degas, <cite>Mary Cassatt at the Louvre: The Paintings Gallery</cite>, 1885. One looks at the pictures, the other looks them up.',
    museums: {
      'new-york': ['New York', 'The Metropolitan Museum of Art'],
      washington: ['Washington', 'National Gallery of Art'],
      chicago: ['Chicago', 'The Art Institute of Chicago'],
      cleveland: ['Cleveland', 'The Cleveland Museum of Art'],
      paris: ['Paris', 'Musée du Louvre'],
      amsterdam: ['Amsterdam', 'Van Gogh Museum'],
      stockholm: ['Stockholm', 'Nationalmuseum'],
      vienna: ['Vienna', 'Kunsthistorisches Museum'],
      vatican: ['Vatican City', 'Vatican Museums'],
      'abu-dhabi': ['Abu Dhabi', 'Louvre Abu Dhabi'],
    } satisfies Record<string, [city: string, museum: string]>,
    /** Without Fairuz in them, so what is read out for them differs from the other pages. */
    works: {
      fragonard: [
        'Jean-Honoré Fragonard',
        'Young Girl Reading',
        'About 1769',
        'A girl in a yellow dress, seen from the side, reads a small book that she holds in one hand.',
      ],
      scroll: [
        'Unknown artist',
        'Reading a Sutra by Moonlight',
        'China, about 1332',
        'A tall scroll in gray ink. Far below five short columns of writing, an old monk sits bent over a sheet that he holds close to his face.',
      ],
      euclid: [
        'Raphael',
        'The School of Athens',
        'About 1510, detail',
        'A bald man bends down and draws with compasses on a small slate, and his pupils lean over to see.',
      ],
      buffalo: [
        'Totoya Hokkei',
        'Chinese Sage Reading While Riding on a Buffalo',
        'About 1820',
        'An old man in a blue hat smiles at his book while he sits sideways on a dark buffalo.',
      ],
      astronomer: [
        'Johannes Vermeer',
        'The Astronomer',
        '1668',
        'A man at a table by a window leans forward to put his hand on a globe of the stars.',
      ],
      babel: [
        'Pieter Bruegel',
        'The Tower of Babel',
        '1563',
        'A huge round tower, higher than the clouds and still being built, between a city and a harbor.',
      ],
      clock: [
        'Farrukh ibn Abd al-Latif',
        'The Elephant Clock',
        '1315',
        'A tall clock on the back of an elephant, with a bird on top, a man, a falcon, two dragons, and a driver with an axe.',
      ],
      shelves: [
        'Yi Taek-gyun',
        'Books and Scholars’ Accoutrements',
        'Korea, late 1800s, detail',
        'Tall bookshelves, filled with stacks of books and here and there a vase or a teapot.',
      ],
      school: [
        'Shaikh Zada',
        'Laila and Majnun in School',
        'Herat, 1524 or 1525, detail',
        'A busy school. Pupils sit on carpets with books around a white-bearded teacher, and one of them is asleep.',
      ],
      emir: [
        'Osman Hamdi Bey',
        'A Young Emir Studying',
        '1878',
        'A young man in a bright green robe and a turban lies on his front on a carpet and reads a large book, with his chin on his hand.',
      ],
      chair: [
        'Vincent van Gogh',
        'Gauguin’s Chair',
        '1888',
        'An empty armchair at night. On the seat are two books and a lit candle.',
      ],
      student: [
        'Constantin Verhout',
        'The Sleeping Student',
        '1663',
        'A student in a hat, asleep in his chair behind a tower of old books.',
      ],
      nobleman: [
        'Unknown artist',
        'A Nobleman Reading',
        'India, about 1750 to 1775',
        'A man with a mustache and a white turban sits upright and holds up an open book.',
      ],
      schoolmistress: [
        'Jean Siméon Chardin',
        'The Little Schoolmistress',
        'After 1740',
        'A girl in a blue dress points at a line in a book with a long pin. A small child beside her has a finger on the same page.',
      ],
      letter: [
        'Mary Cassatt',
        'The Letter',
        '1890–91',
        'A woman in a dark blue dress sits at an open desk and holds an envelope to her lips to seal it.',
      ],
      curiosity: [
        'Gerard ter Borch',
        'Curiosity',
        'About 1660, detail',
        'A young woman writes a letter at a table. Another one leans on her chair and reads along, a third looks at us, and a small dog on a stool watches.',
      ],
      visitor: [
        'Edgar Degas',
        'Mary Cassatt at the Louvre: The Paintings Gallery',
        '1885',
        'Seen through a door, a woman from behind, who leans on her umbrella and looks at paintings. Another one sits in front of her with an open guidebook.',
      ],
    } satisfies Record<PaintingName, Label>,
    books: {
      /** In the list of all rooms. */
      name: 'The books',
      title: 'The books are real too.',
      body: 'What is open in the app on this site was printed between 1853 and 1918. You can read all of it at the Internet Archive, for free.',
      list: {
        rihla: [
          'Ibn Battuta',
          'Voyages d’Ibn Batoutah',
          'Volume 1, Paris, 1853',
          'A printed page in Arabic, with the number 12.',
        ],
        quixote: [
          'Miguel de Cervantes',
          'Don Quixote',
          'Volume 1, translated by John Ormsby, 1896',
          'The printed page on which chapter 2 begins.',
        ],
        young: [
          'Charles A. Young',
          'Manual of Astronomy',
          '1902',
          'A printed page about the planets, with a drawing of the loops that Jupiter makes in the sky.',
        ],
        gray: [
          'Henry Gray',
          'Anatomy of the Human Body',
          '1918',
          'A printed page with a large drawing of the bones of a hand.',
        ],
        ladder: [
          'A pupil who doesn’t exist',
          'How high does the ladder reach?',
          'Made for this site, mistake included',
          'A sheet of squared paper with a ladder against a wall, and a calculation beside it.',
        ],
      } satisfies Record<BookName, Label>,
    },
  },
  notFound: {
    title: 'Nothing on this page',
    description: 'There is no page at this address.',
    heading: 'Nothing on this page.',
    body: 'Not on the ones he is holding either. The address may have a typing mistake in it, or the page has moved.',
    back: 'To the first page',
    painting:
      'An Indian drawing of a man with a mustache and a white turban, sitting upright and holding up an open book with empty pages. There is nothing under him. Behind him, also on nothing, sits the logo of Fairuz.',
    label: 'Unknown artist, <cite>A Nobleman Reading</cite>, India, about 1750 to 1775.',
  },
};
