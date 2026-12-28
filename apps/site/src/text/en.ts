import type { ItemId } from '../book/arm.ts';
import type { PaintingName } from '../pictures/index.ts';
import { CONTACT, download, FILES, FOLDERS, LINES, PLUGIN_GUIDE, REPO, X } from '../site.ts';

/** What to do, how, and a line for the terminal where there is one. */
export type Step = [what: string, how: string, line?: string];
/** All there is to do, one thing after the other. It has a name where there is another way too. */
export interface Way {
  name?: string;
  steps: Step[];
}
export type Part = [title: string, words: string];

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
      claude: 'Your Claude Pro or Max plan',
      chatgpt: 'Your ChatGPT account',
      opencode: 'Your API keys or local models',
    },
    setUp: 'Set up',
    settingUp: 'Setting it up, only this once',
    signIn: 'Sign in in your browser',
    ready: 'Ready',
    project: 'Project',
    purpose: 'Purpose',
    whereStart: 'Where do you want to start?',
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
      body: 'The questions come from your own pages. When you are stuck, you get a hint before the answer.',
      painting:
        'A Persian painting of a busy school. Pupils sit on carpets with books around a white-bearded teacher, and one holds a book up to him. One boy has his eyes closed and his head on his arm. The logo of Fairuz stands between the pupils on the floor.',
      label:
        'Shaikh Zada, <cite>Laila and Majnun in School</cite>, Herat, 1524 or 1525, detail. One of them is asleep.',
      app: 'A quiz in Fairuz with two questions, each with three choices and two hints.',
      project: 'Economics',
      quiz: {
        title: 'Supply and demand',
        /** `right` is the place of the right choice. Why another one is wrong stands under it. */
        questions: [
          {
            right: 0,
            ask: 'The price of coffee doubles. What happens in the market for tea?',
            choices: [
              ['The demand curve for tea shifts to the right'],
              [
                'Tea moves down along its demand curve',
                'That is what happens when tea itself changes its price.',
              ],
              [
                'Nothing, tea has a price of its own',
                'It does, but some of the people who pay it used to drink coffee.',
              ],
            ],
            hints: [
              'What do people order when coffee gets too expensive?',
              'Did the price of tea change, or how many people want it?',
            ],
            why: 'Many people drink tea instead, so more of it is wanted at every price. The whole curve moves.',
          },
          {
            right: 1,
            ask: 'People drink less coffee now. What happens in the market for sugar?',
            choices: [
              [
                'The supply curve of sugar shifts to the left',
                'Nothing has changed for those who make sugar. It is the buyers who want less.',
              ],
              ['The demand curve for sugar shifts to the left'],
              [
                'Sugar gets cheaper, so people buy more of it',
                'It may get cheaper, but only because less of it is wanted.',
              ],
            ],
            hints: [
              'What do people put in their coffee?',
              'Who wants something else than before, those who buy sugar or those who make it?',
            ],
            why: 'Fewer cups, fewer spoons. Less sugar is wanted at every price, so the whole curve moves.',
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
      'What Fairuz costs, which AI is behind it, where your files go, what you can open and what not, and why Windows warns you about the download.',
    heading: 'You have doubts. Good.',
    painting:
      'A print in clear, flat colors. A woman in a dark blue dress sits at an open desk, before a wallpaper with green leaves. She looks down and holds an envelope to her lips to seal it.',
    label: 'Mary Cassatt, <cite>The Letter</cite>, 1890–91. She will have to wait for her answer.',
    /**
     * What somebody asks, and what Fairuz says to that, as “I”. Each has an address of its own, like
     * `/questions/#cost`, so the first word never changes. They stand in two columns, the first of
     * them a little longer: what it is and works with, then whether to trust it, and help.
     */
    list: {
      cost: ['What do you cost?', 'Nothing. And there is nothing to buy inside me either.'],
      ai: [
        'Which AI do I need?',
        'I bring no AI of my own, so you sign in with yours. Gemini works with a normal Google account, ChatGPT and Claude need a paid plan, and what you ask me counts there. <a href="page:get-started#ai">Which one to choose</a>',
      ],
      directly: [
        'Why not ask ChatGPT directly?',
        'You can. But I have your book open beside you, I link to the page I mean, and next year your notes are still at the line they are about.',
      ],
      wrong: [
        'Are you always right?',
        'No. And when I am wrong, I sound just as sure. That is why I link to the page. Look there.',
      ],
      opens: [
        'What can you open?',
        'PDFs, e-books, scans, photos of pages, slides, Word files and web pages.',
      ],
      'opens-not': [
        'What can’t you open?',
        'Copy-protected books, which are most of the books from the Kindle store. Only the store’s own app can open those. And I can’t listen, watch or read spreadsheets.',
      ],
      languages: [
        'Do you speak my language?',
        'I answer in the one you write in, and your books can be in any. My menus are in English, French and Arabic.',
      ],
      phone: [
        'Do you run on my phone?',
        'No, nor on a tablet. I need a computer, with Windows, macOS or Linux.',
      ],
      files: [
        'What do you do with my files?',
        'They stay on your computer. When you ask me for something, the pages it takes go to the AI you chose, and sometimes your notes, highlights, earlier chats, quiz answers, or which pages you had open. In the chat you see which pages I read.',
      ],
      others: [
        'Who else sees my files?',
        'The company behind the AI you chose, under the terms of your account there. Some accounts let it learn from what you send, unless you switch that off. Nobody else does: I have no accounts, and no server that keeps anything. <a href="page:privacy">Everything that goes out</a>',
      ],
      source: [
        'Are you open source?',
        `Yes. Anyone can <a href="${REPO}">read my code</a>, change it and pass it on, under the <a href="${REPO}/blob/main/LICENSE">MIT license</a>.`,
      ],
      abandoned: [
        'What if you are gone one day?',
        'Then your files are still on your computer, and your notes and chats can be saved as plain text that any program opens. My code stays public, so somebody else can go on with me.',
      ],
      warning: [
        'Why does Windows warn me?',
        'It doesn’t know me. A certificate for Windows costs money, and nobody has paid for one. <a href="page:get-started#windows">How to open me anyway</a>. A Mac only asks once before it opens me.',
      ],
      broken: [
        'What if something breaks?',
        `Open the settings and choose Report a problem, at the end of General. If I don’t even open, write to <a href="mailto:${CONTACT}">${CONTACT}</a>. A person reads that, not me.`,
      ],
      name: [
        'Who gave you that name?',
        'Mehdi, who makes me and loves the songs of Fairuz, the Lebanese singer. The word is also Arabic for turquoise, which is what my stone is.',
      ],
    },
  },

  /** The page somebody has beside them while they set Fairuz up. */
  start: {
    title: 'Download Fairuz for Windows, Mac and Linux',
    description:
      'Every step from the download to your first book, on Windows, Mac and Linux, and with the AI you have.',
    heading: 'Get started.',
    lead: 'Keep this page open. It goes with you from the download to your first book.',
    /** In place of the button, when the download began with the page. */
    begun: {
      windows: `<strong>The download has started.</strong> Nothing there? <a href="${download('windows')}">Here is the file</a>`,
      mac: `<strong>The download has started.</strong> It is for a Mac with a chip from Apple. If yours has one from Intel, <a href="${download('macIntel')}">take this file</a> instead. Nothing there? <a href="${download('mac')}">Here it is again</a>`,
    },
    next: 'Next: install it',
    painting:
      'A painting of a girl in a blue dress who points at a line in a book with a long pin. A small child beside her has a finger on the same page.',
    label: 'Jean Siméon Chardin, <cite>The Little Schoolmistress</cite>, after 1740',

    install: {
      title: 'First, install it.',
      /** Read out before the names of the three. */
      systems: 'Your system',
      copy: 'Copy',
      copied: 'Copied',
      /** The names of buttons are those that the systems and the browsers have in that language. */
      windows: {
        ways: [
          {
            steps: [
              [
                'Download it',
                `<a href="${download('windows')}">${FILES.windows}</a> is for Windows 10 and 11.`,
              ],
              [
                'Keep the file',
                'Not many people have it yet, so your browser may hold it back. In Chrome, choose <strong>Download suspicious file</strong>. In Edge, click the three dots beside the file, then <strong>Keep</strong>, <strong>Show more</strong> and <strong>Keep anyway</strong>.',
              ],
              ['Open it', 'It is in your downloads.'],
              [
                'Get past the warning',
                'Windows doesn’t know Fairuz, because nobody has paid for a certificate. Choose <strong>More info</strong>, then <strong>Run anyway</strong>.',
              ],
              [
                'Wait a moment',
                'Fairuz installs itself and opens. There is nothing to choose. From then on, it is in the Start menu.',
              ],
            ],
          },
        ] as Way[],
        notes: [
          [
            'No “Run anyway”?',
            'Then Smart App Control is on, and Windows only lets in apps it knows. While it is on, Fairuz can’t be installed. You find it in Windows Security, under App &amp; browser control.',
          ],
          [
            'New versions',
            'Fairuz tells you when there is one. Press <strong>Download</strong>, then <strong>Restart</strong>, and it installs it.',
          ],
        ] as Part[],
      },
      mac: {
        ways: [
          {
            steps: [
              [
                'Download it',
                `Open the Apple menu and choose <strong>About This Mac</strong>. If the chip is an M1 or later, take <a href="${download('mac')}">the file for Apple chips</a>. If it says Intel, take <a href="${download('macIntel')}">the one for Intel</a>. You need macOS 13 or later.`,
              ],
              [
                'Put it in Applications',
                'Open the file. In its window, drag Fairuz onto Applications.',
              ],
              [
                'Open it',
                'Open Fairuz from Applications. The first time, your Mac asks whether you really want to open an app from the internet. Press <strong>Open</strong>.',
              ],
            ],
          },
        ] as Way[],
        notes: [
          [
            'New versions',
            'Fairuz tells you when there is one. Press <strong>Download</strong>, then <strong>Restart</strong>, and it installs it.',
          ],
        ] as Part[],
      },
      linux: {
        ways: [
          {
            name: 'Ubuntu, Debian, Mint',
            steps: [
              [
                'Download it',
                `Take <a href="${download('deb')}">${FILES.deb}</a>. You need a processor from Intel or AMD.`,
              ],
              [
                'Enter one line',
                'Open a terminal in the folder with the file, and enter this line. It asks for your password, and shows nothing while you type it.',
                LINES.deb,
              ],
              ['Open it', 'Fairuz is now among your apps.'],
            ],
          },
          {
            name: 'Any other Linux',
            steps: [
              [
                'Download it',
                `Take <a href="${download('appImage')}">${FILES.appImage}</a> and move it to a folder where it can stay. It needs a processor from Intel or AMD too.`,
              ],
              ['Open it', 'Open a terminal in that folder, and enter this line.', LINES.appImage],
              [
                'Put it in the menu',
                '<a href="https://github.com/mijorus/gearlever">Gear Lever</a> gives it an icon and a place among your apps.',
              ],
            ],
          },
        ] as Way[],
        notes: [
          [
            'Two things that can go wrong',
            'If there is no such file, the terminal is in another folder. Enter <code>cd ~/Downloads</code> first, or wherever your browser puts its files. And on Ubuntu 24.04 or later, take the .deb: the AppImage opens there too, but without the sandbox that protects you from harmful files.',
          ],
          [
            'New versions',
            'Fairuz tells you when there is one. Press <strong>Download</strong>, then <strong>Restart</strong>, and it installs it.',
          ],
        ] as Part[],
      },
    },

    /** What the systems say about a file they don’t know, to try it out before the real one. */
    practice: {
      windows: {
        about: 'This is the warning. Try it here first.',
        title: 'Windows protected your PC',
        body: 'Microsoft Defender SmartScreen prevented an unrecognized app from starting. Running this app might put your PC at risk.',
        close: 'Close',
        more: 'More info',
        app: 'App:',
        publisher: 'Publisher:',
        unknown: 'Unknown publisher',
        run: 'Run anyway',
        dont: 'Don’t run',
        /** What comes of each button. */
        after: {
          more: 'Now “Run anyway” is there.',
          dont: 'That closes it, and nothing is installed. You would have to open the file again.',
          run: 'That’s it. Fairuz installs itself and opens.',
        },
      },
      mac: {
        about: 'Your Mac asks this once. Try it here first.',
        title: '“Fairuz” is an app downloaded from the Internet. Are you sure you want to open it?',
        cancel: 'Cancel',
        open: 'Open',
        after: {
          cancel: 'Fairuz stays closed. You can open it again whenever you like.',
          open: 'That’s it. Fairuz opens.',
        },
      },
      linux: {
        about: 'This is how it looks.',
        title: 'Terminal',
      },
    },

    book: {
      title: 'Then, give it a book.',
      parts: [
        [
          'How it gets in',
          'Drag it into the window, or press <strong>Choose files</strong>. You can also drop a whole folder or a zip, or paste the link of a web page. More can come later.',
        ],
        [
          'What opens',
          'PDFs, e-books (EPUB), scans, photos, slides, Word files, plain text and web pages, in any language. What doesn’t: copy-protected books, audio, video and spreadsheets.',
        ],
        [
          'Slides and Word files',
          'They need LibreOffice, which is free. If you don’t have it, Fairuz offers to download it, between 210 and 380 MB. You can go on meanwhile.',
        ],
      ] as Part[],
    },

    ai: {
      title: 'Now, choose your AI.',
      lead: 'Fairuz has none of its own. It works with the account you already have, and asks for it once your book is in. Press yours to see what to do.',
      none: 'I have none of these',
      list: {
        gemini: {
          name: 'Gemini',
          lead: 'A Google account of your own is enough, if you are 18 or older. It costs nothing up to a limit, which starts anew every week. With a paid plan, Google AI Pro or larger, there is more.',
          ways: [
            {
              steps: [
                [
                  'Press Gemini',
                  'Fairuz gets Google’s program for it, which is called Antigravity.',
                ],
                [
                  'Sign in',
                  'Your browser opens the page for it. Sign in with your Google account and allow it. If the page then shows a code, copy it and paste it into Fairuz.',
                ],
                [
                  'Go back to Fairuz',
                  'Once it says <strong>Ready</strong>, press <strong>Continue</strong>. All of this is only for the first time.',
                ],
              ],
            },
          ] as Way[],
        },
        claude: {
          name: 'Claude',
          lead: 'You need a paid plan, Pro or larger. What you ask counts toward its limits.',
          ways: [
            {
              steps: [
                [
                  'Press Claude',
                  'Fairuz gets Anthropic’s program for it, which is called Claude Code.',
                ],
                [
                  'Sign in',
                  'Your browser opens the page for it. Sign in with your Claude account and allow it. If the page then shows a code, copy it and paste it into Fairuz.',
                ],
                [
                  'Go back to Fairuz',
                  'Once it says <strong>Ready</strong>, press <strong>Continue</strong>. All of this is only for the first time.',
                ],
              ],
            },
          ] as Way[],
        },
        chatgpt: {
          name: 'ChatGPT',
          lead: 'You need a paid plan, Plus or larger. Free and Go are not enough. What you ask counts toward the limits of your plan.',
          ways: [
            {
              steps: [
                [
                  'Press ChatGPT',
                  'Fairuz gets OpenAI’s program for it, which is called Codex. It is about 200 MB, so on a slow connection it takes ten minutes or more.',
                ],
                [
                  'Sign in',
                  'Your browser opens the page for it. Sign in with your ChatGPT account and allow it. If the page then shows a code, copy it and paste it into Fairuz.',
                ],
                [
                  'Go back to Fairuz',
                  'Once it says <strong>Ready</strong>, press <strong>Continue</strong>. All of this is only for the first time.',
                ],
              ],
            },
          ] as Way[],
        },
        opencode: {
          name: 'OpenCode',
          lead: 'A free app that reaches many services, and models on your own computer. With a key, you pay your service for what you ask. A model of your own costs nothing, but needs a strong computer.',
          ways: [
            {
              name: 'With an API key',
              steps: [
                [
                  'Press OpenCode',
                  'On Mac and Linux, Fairuz gets it, about 130 MB. On Windows, <a href="https://opencode.ai/docs">download its CLI</a> yourself and unpack it into this folder: <code>%USERPROFILE%\\.opencode\\bin</code>',
                ],
                [
                  'Connect your service',
                  'Open a new terminal and enter this line. Choose your service there, and paste the key. Fairuz never sees it.',
                  LINES.openCode,
                ],
                [
                  'Go back to Fairuz',
                  'Press <strong>Check again</strong>, choose a model, then press <strong>Continue</strong>.',
                ],
              ],
            },
            {
              name: 'With a model on your computer',
              steps: [
                [
                  'Start the model',
                  'Get one in Ollama or LM Studio that can use tools, or it can’t look into your files.',
                ],
                [
                  'Give it room',
                  'In the settings of Ollama, set the context length to 64k or more. With less, the model misses most of what Fairuz sends it. In LM Studio, start the server.',
                ],
                [
                  'Press OpenCode in Fairuz',
                  'Fairuz gets it, or you do on Windows, as with a key. Then the model shows up by itself.',
                ],
              ],
            },
          ] as Way[],
        },
        none: {
          name: 'None of these',
          lead: 'Then start with Gemini. A Google account of your own is enough if you are 18 or older, and you may already have one. It costs nothing up to a limit, which starts anew every week.',
          ways: [
            {
              steps: [
                [
                  'Press Gemini',
                  'Fairuz gets Google’s program for it, which is called Antigravity.',
                ],
                [
                  'Sign in',
                  'Your browser opens the page for it. Sign in with your Google account and allow it. If the page then shows a code, copy it and paste it into Fairuz.',
                ],
                [
                  'Go back to Fairuz',
                  'Once it says <strong>Ready</strong>, press <strong>Continue</strong>. Or press <strong>Skip</strong> instead of all this: then you can read and take notes, but nobody answers.',
                ],
              ],
            },
          ] as Way[],
        },
      },
      later:
        'You can change it later, in the settings under <strong>AI</strong>. Your books, notes and chats stay as they are.',
    },

    talk: {
      title: 'Last, say what it is for.',
      steps: [
        [
          'Answer its questions',
          'Fairuz looks through your files, then asks. Press an answer, or write one of your own.',
        ],
        [
          'Read what it proposes',
          'A name for the project, and what it is for. You can change every word of it.',
        ],
        [
          'Choose where to start',
          'The project opens with the book, and your first chat beside it.',
        ],
        [
          'Read, and ask',
          'Select a line you don’t follow, or draw a box around a figure, and ask. In an e-book, click the figure.',
        ],
      ] as Step[],
      hurry:
        'In a hurry? Press <strong>Skip</strong>, and the project opens without any questions.',
      /** Read out before the names of the books. */
      books: 'Try it with',
      over: 'With your own book, the project opens now, and Fairuz answers.',
      again: 'Start over',
      /** What Fairuz says about a book and asks, and for each answer what it proposes. */
      list: {
        gray: {
          title: 'Gray’s Anatomy',
          says: 'This is Gray’s Anatomy, the edition of 1918: the whole body, on 1,402 pages. I doubt you need all of them.',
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
            },
          ],
        },
        quixote: {
          title: 'Don Quixote',
          says: 'Don Quixote, the first volume, in the translation by John Ormsby.',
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
            },
          ],
        },
        young: {
          title: 'A manual of astronomy',
          says: 'A manual of astronomy from 1902. Nobody had seen Pluto yet.',
          asks: 'What brings you to it?',
          answers: [
            {
              say: 'I want to understand the sky',
              reply: 'No exam, so no plan and no quizzes. We could begin with something odd.',
              name: 'The sky',
              purpose: 'Understand what one sees in the sky, out of curiosity.',
              starts: [
                ['Why do planets go in loops?', 'Page 317, with something to try out'],
                ['Read the first chapter with me', 'In parts, as far as you like'],
              ] as Part[],
            },
            {
              say: 'I am taking a class',
              reply:
                'The motions are still right, much of the rest is not. I will say when something has changed since.',
              name: 'Astronomy class',
              purpose: 'Keep up with the class, and see what has changed since 1902.',
              starts: [
                ['Go over how the planets move', 'With the figures open'],
                ['Ask me about what I read', 'Questions from the pages you had open'],
              ] as Part[],
            },
            {
              say: 'I like old science',
              reply: 'Then what they got wrong is the best part of it.',
              name: 'Astronomy in 1902',
              purpose: 'See what was known in 1902, and what was not.',
              starts: [
                ['What did they think about Mars?', 'With the pages, and what we know now'],
                ['Read the first chapter with me', 'As somebody would have in 1902'],
              ] as Part[],
            },
          ],
        },
      },
    },

    stuck: {
      title: 'Stuck somewhere?',
      body: `Write to <a href="mailto:${CONTACT}">${CONTACT}</a> and say what you did and what you see. Many answers are already under <a href="page:questions">Questions</a>.`,
    },
  },

  /**
   * What goes out, to whom, and what somebody can do about it. All of it is from `docs/security.md`,
   * and what the companies do is from their own pages. When something there changes, it changes here,
   * and with it the day under `lookedUp`.
   */
  privacy: {
    title: 'Fairuz and your privacy',
    description:
      'What leaves your computer when you use Fairuz and who gets it, whether an AI learns from it, and how to delete everything.',
    heading: 'Who reads over your shoulder?',
    lead: 'Nobody at Fairuz. Only the AI you chose, when you ask it for something.',
    /** Over links to the parts of the page. */
    hurry: 'In a hurry?',
    painting:
      'A painting of a young woman who writes a letter at a table. Another one leans on her chair and reads along, a third looks at us, and a small dog on a stool watches.',
    label: 'Gerard ter Borch, <cite>Curiosity</cite>, about 1660',

    /** Somebody with a book, and what goes out meanwhile. */
    story: {
      app: 'Page 9 of Don Quixote in Fairuz. A line on it is highlighted, and in the chat beside it Fairuz answers a question about that line.',
      chat: 'Begging pardon for pigs',
      first:
        'I’ve looked through it: a knight, an inn he takes for a castle, and a narrator who enjoys both. Where do you want to start?',
      asks: 'Why would he apologize for pigs?',
      query: 'begging pardon before saying pigs Spain 1600s',
      /** As the app says it, with those words. */
      searched: 'Searched the web for “{query}”',
      says: '<p>Because polite people did. Pigs were not a thing to name in good company, so one begged pardon first.</p><p>The narrator refuses, right outside the inn that Don Quixote takes for a castle <span class="app-link">p. 9</span>.</p>',
      /** What somebody does, what goes out then, and more about that. */
      steps: {
        starts: [
          'You start a project.',
          'The pages of your book go out.',
          'Your AI looks through them, so that you two can agree on what you want to learn. That can be all of them.',
        ],
        reads: [
          'You read, highlight and take notes.',
          'Nothing.',
          'All of that is kept in a folder on your computer. A file that you add later stays there too, until you ask something that needs it.',
        ],
        asks: [
          'You ask about a line.',
          'Your question, the line and page 9.',
          'If it takes more to answer, also other pages, notes, highlights, earlier chats or quiz answers. In the chat you see which pages were read.',
        ],
        searches: [
          'Your AI looks something up.',
          'The words of the search.',
          'The chat shows them, word for word. The AI is told to put nothing personal in them.',
        ],
        closes: [
          'You close Fairuz.',
          'Nothing.',
          'All you have is in this folder. What your AI got is with the company behind it, and <a href="#learns">some of them learn from it</a>.',
        ],
      },
      /** What is in that folder, beside the names of the files. */
      folder: {
        library: 'Your files',
        database: 'Your notes, chats, highlights and quizzes',
        profile: 'What you told Fairuz about yourself',
        plugins: 'Plugins you added',
        logs: 'Errors, without your words or the names of your files',
      },
    },

    /** All of it, each with when, what, and who gets it. */
    out: {
      title: 'Everything that goes out',
      when: 'When',
      what: 'What goes out',
      who: 'Who gets it',
      groups: {
        itself: {
          name: 'By itself',
          rows: [
            [
              'A minute after it starts, then every four hours',
              'The question whether there is a new version. You decide when to download it',
              'GitHub',
            ],
            [
              'Once for each language whose spelling it checks, on Windows and Linux',
              'The download of a dictionary',
              'Google',
            ],
          ],
        },
        you: {
          name: 'When you do something',
          rows: [
            ['You start a project', 'The pages of its files, up to all of them', 'Your AI'],
            [
              'You ask something',
              'What you wrote, which page you have open, what you told Fairuz about yourself, and what else it takes to answer: pages, and sometimes notes, highlights, earlier chats, quiz answers or how long pages were open',
              'Your AI',
            ],
            [
              'Your AI looks something up',
              'The words of the search, which the chat shows',
              'The company behind your AI. With OpenCode, a search service such as Exa',
            ],
            ['You add a web page', 'A visit to it, without your cookies', 'That website'],
            [
              'You set up an AI, or open your first slides or Word file',
              'A download',
              'The company behind that AI, or LibreOffice',
            ],
            [
              'You search the web from the search in Fairuz',
              'What you typed, in your browser',
              'DuckDuckGo',
            ],
            [
              'You report a problem or suggest an idea',
              'What you see in that window before you press Send',
              'Mehdi, by email, through Cloudflare',
            ],
            [
              'You turn on a plugin from somebody else',
              'Anything it likes. So only turn on those you trust',
              'Whoever made it',
            ],
          ],
        },
      },
    },

    /** Whether the company behind an AI learns from what it gets, and how to stop that. */
    learns: {
      title: 'Does it learn from you?',
      which: 'Your AI',
      lookedUp: 'Looked up on 27 December 2026.',
      list: {
        gemini: {
          short: 'Yes, unless you switch it off.',
          says: [
            'Google uses what goes through Antigravity, the program behind Gemini in Fairuz, to improve its products. People who work for Google may read it, and Google itself asks you not to send anything confidential.',
          ],
          steps: [
            [
              'Open a terminal',
              'Type this line. It starts Antigravity, which Fairuz has installed.',
              LINES.antigravity,
            ],
            ['Open its settings', 'Type <code>/settings</code> and look for “telemetry”.'],
            [
              'Switch it off',
              'It is called <strong>Enable Telemetry</strong>, and counts for your whole account.',
            ],
          ] as Step[],
          pages: [
            ['Google’s terms', 'https://antigravity.google/terms'],
            ['About the switch', 'https://antigravity.google/docs/settings'],
          ],
        },
        chatgpt: {
          short: 'Yes, unless you switch it off.',
          says: [
            'With a plan of your own, such as Plus or Pro, OpenAI trains its models on what you send. With one from a school or a company it does not.',
          ],
          steps: [
            ['Open ChatGPT', 'In your browser, with the account you use in Fairuz.'],
            [
              'Go to its settings',
              'Choose <strong>Settings</strong>, then <strong>Data controls</strong>.',
            ],
            ['Switch it off', 'It is called <strong>Improve the model for everyone</strong>.'],
          ] as Step[],
          pages: [
            ['What OpenAI says', 'https://help.openai.com/en/articles/7730893-data-controls-faq'],
          ],
        },
        claude: {
          short: 'Only while a switch is on.',
          says: [
            'Have a look at how yours stands. With it on, Anthropic trains its models on what you send and keeps that for five years. With it off, it keeps it for 30 days.',
          ],
          steps: [
            [
              'Open the settings of Claude',
              'They are <a href="https://claude.ai/settings/data-privacy-controls">on this page</a>, in your browser.',
            ],
            ['Switch it off', 'It is called <strong>Help improve our AI models</strong>.'],
          ] as Step[],
          pages: [
            ['What Anthropic says', 'https://code.claude.com/docs/en/data-usage'],
            [
              'About the switch',
              'https://privacy.claude.com/en/articles/12109829-how-do-i-change-my-model-improvement-privacy-settings',
            ],
          ],
        },
        key: {
          short: 'Mostly not.',
          says: [
            'OpenAI and Anthropic do not train on what comes with a key, unless you allow it. Google does when the key is free, and then people may read it. It doesn’t if you pay, or live in the European Economic Area, Switzerland or the United Kingdom.',
            'With any other service, read its terms first. The free models of OpenCode are not in Fairuz, because some of them learn from what they get.',
          ],
          steps: [] as Step[],
          pages: [['Google’s terms for keys', 'https://aistudio.google.com/docs/terms']],
        },
        local: {
          short: 'No. Your pages stay with you.',
          says: [
            'The model runs on your computer, so nobody else gets your pages or your questions.',
            'Only the words of a web search go out, to a search service. If you switch searching off in OpenCode, it is off in Fairuz too.',
          ],
          steps: [] as Step[],
          pages: [] as string[][],
        },
      },
    },

    delete: {
      title: 'Delete everything',
      body: 'There is no account to close. If you made a backup, it is where you put it, and it has no password.',
      windows: [
        ['Remove Fairuz', 'In the settings of Windows, under <strong>Apps</strong>.'],
        [
          'Delete its folder',
          'Paste this into the address bar of a folder. You then see one that is called <strong>Fairuz</strong>. Your files, notes and chats are all in it.',
          FOLDERS.windows,
        ],
        [
          'Delete it at your AI',
          'Its program has a copy of each chat in a folder of its own on your computer. And the company behind it keeps what it got for as long as its terms say, unless you have it deleted there.',
        ],
      ] as Step[],
      mac: [
        ['Remove Fairuz', 'Drag it from Applications to the Trash.'],
        [
          'Delete its folder',
          'In the Finder, open the menu <strong>Go</strong>, choose <strong>Go to Folder</strong> and paste this. You then see a folder that is called <strong>Fairuz</strong>. Your files, notes and chats are all in it.',
          FOLDERS.mac,
        ],
        [
          'Delete it at your AI',
          'Its program has a copy of each chat in a folder of its own on your computer. And the company behind it keeps what it got for as long as its terms say, unless you have it deleted there.',
        ],
      ] as Step[],
      linux: [
        [
          'Remove Fairuz',
          'Delete the AppImage. If you installed the .deb, type <code>sudo apt remove fairuz</code> into a terminal.',
        ],
        [
          'Delete its folder',
          'In most file managers, press Ctrl and L and paste this. You then see a folder that is called <strong>Fairuz</strong>. Your files, notes and chats are all in it.',
          FOLDERS.linux,
        ],
        [
          'Delete it at your AI',
          'Its program has a copy of each chat in a folder of its own on your computer. And the company behind it keeps what it got for as long as its terms say, unless you have it deleted there.',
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
        `<p>It doesn’t count its visitors, and it loads nothing from anywhere else. When you choose a language, only your browser remembers it.</p><p>It is at Cloudflare, and the downloads and <a href="${REPO}">the code</a> are at GitHub. Like any website, both see the address that your computer has on the internet.</p>`,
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
          economics: 'Last week',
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
        'Start your AI in that folder, such as Claude Code or Codex, and give it the line you copied.',
      ],
      [
        'Turn it on.',
        'Your plugin is in the settings now, and says <strong>New</strong>. Want it different? Just tell your AI.',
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
          conjunction: [
            'Conjunction',
            'The Moon and the Sun stand in the same direction, at new moon.',
          ],
          month: ['Synodic month', 'From one new moon to the next: about 29½ days.'],
          libration: ['Libration', 'A slight rocking, so that we see a little around the edge.'],
          gibbous: ['Gibbous', 'More than half of the lit side is in sight, but not all of it.'],
          terminator: ['Terminator', 'The line between the dark part and the bright one.'],
          shine: ['Earth-shine', 'Sunlight that the Earth throws onto the dark part of the Moon.'],
        },
      },
      first: {
        title: 'Before chapter VII, The Moon',
        know: 'I know this',
        goOver: 'Go over it with me',
        subjects: [
          ['Ellipse', 'An oval. The Moon’s orbit is one, so it is not always equally far away.'],
          ['Degrees on the sky', 'How far apart two things look. The Moon is half a degree wide.'],
          ['The ecliptic', 'The path the Sun seems to take among the stars in a year.'],
          ['Rotation and revolution', 'Turning on itself, and going around something else.'],
        ],
      },
      plan: {
        title: 'The Moon, by {day}',
        start: 'Start',
        steps: {
          orbit: 'The month and the orbit',
          size: 'How far, how large, how heavy',
          phases: 'Rotation and phases',
          quiz: 'What you know so far',
          surface: 'What there is on it',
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
          'With <a href="https://nodejs.org">Node.js</a> 26.15.1 or later, and <a href="https://pnpm.io">pnpm</a> 10.',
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

  /**
   * Pages of nothing but words: a heading, and parts with one each. An id is for a link to that part.
   * Links inside the site are written `page:get-started`, and get the address for their language.
   */
  pages: {
    pictures: {
      title: 'Where the pictures hang',
      description: 'The paintings on this website, and the museums that have them.',
      heading: 'Where the pictures hang',
      parts: {},
    },
  },
  /** The work, and who has it. */
  owners: {
    fragonard: ['Young Girl Reading', 'National Gallery of Art, Washington'],
    scroll: ['Reading a Sutra by Moonlight', 'The Metropolitan Museum of Art, New York'],
    euclid: ['The School of Athens', 'Vatican Museums'],
    buffalo: [
      'Chinese Sage Reading While Riding on a Buffalo',
      'The Metropolitan Museum of Art, New York',
    ],
    astronomer: ['The Astronomer', 'Musée du Louvre, Paris'],
    babel: ['The Tower of Babel', 'Kunsthistorisches Museum, Vienna'],
    clock: ['The Elephant Clock', 'The Metropolitan Museum of Art, New York'],
    shelves: ['Books and Scholars’ Accoutrements', 'The Cleveland Museum of Art'],
    school: ['Laila and Majnun in School', 'The Metropolitan Museum of Art, New York'],
    emir: ['A Young Emir Studying', 'Louvre Abu Dhabi'],
    chair: ['Gauguin’s Chair', 'Van Gogh Museum, Amsterdam'],
    student: ['The Sleeping Student', 'Nationalmuseum, Stockholm'],
    nobleman: ['A Nobleman Reading', 'The Metropolitan Museum of Art, New York'],
    schoolmistress: ['The Little Schoolmistress', 'National Gallery of Art, Washington'],
    letter: ['The Letter', 'The Art Institute of Chicago'],
    curiosity: ['Curiosity', 'The Metropolitan Museum of Art, New York'],
  } satisfies Record<PaintingName, [work: string, owner: string]>,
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
