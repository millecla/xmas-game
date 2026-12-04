// All user-facing text, English and Danish. Shared by server (require) and browser (<script src="/i18n.js">).
// The host picks the language; every client follows the `lang` field in the game state.
(function (root) {
  'use strict';

  const STRINGS = {
    en: {
      appTitle: 'Sleigh Race',
      tagline: 'A Christmas sleigh race for the whole team',

      // index
      introTitle: 'How to play',
      intro1: 'Scan the QR code on the shared screen, or open the link on your PC.',
      intro2: 'Pick a name and a character, then wait for the host.',
      intro3: 'Tap left and right alternately as fast as you can. Watch out for obstacles!',
      joinRace: 'Join the race',

      // join
      yourName: 'Your name',
      namePlaceholder: 'e.g. Rudolph',
      pickAvatar: 'Pick your character',
      joinBtn: 'Join',
      err_name: 'Please enter a name (1–20 characters).',
      err_full: 'Sorry, the game is full (max 12 players).',
      err_generic: 'Something went wrong. Please try again.',

      // lobby / waiting
      youreIn: "You're in!",
      waitHost: 'Waiting for the host to start…',
      lookAtScreen: 'Keep this screen open – the race happens here.',
      changeAvatar: 'Change character',
      leave: 'Not you? Leave the game',
      leaveConfirm: 'Leave the game? Your points will be lost.',
      heatRunning: 'A heat is running right now.',
      joinNext: "You'll join from the next heat.",

      // countdown / race
      getReady: 'Get ready!',
      go: 'GO!',
      hintTouch: 'Tap LEFT and RIGHT alternately',
      hintKeys: 'Press A and L alternately (or ← →), or click the buttons',
      left: 'LEFT',
      right: 'RIGHT',
      rankOf: 'No. {rank} of {of}',
      finished: 'Finished! 🎉',
      finishedWait: 'Waiting for the others…',
      frozen: 'Frozen! ❄️',
      frozenWrong: 'Wrong one – wait a moment…',
      obstacleTitle: 'Obstacle!',
      obstaclePick: 'Tap {target}!',
      timeUp: "Time's up!",

      // player results
      practiceResults: 'Practice heat',
      heatResults: 'Heat {n} of {total}',
      yourPlace: 'You finished no. {place}',
      reachedPct: 'You reached {pct}% of the track',
      pointsEarned: '+{points} points',
      pointsEarned1: '+1 point',
      totalPoints: 'Total: {total} points',
      totalPoints1: 'Total: 1 point',
      noPoints: 'Practice – no points',
      waitNext: 'Waiting for the host…',
      notInHeat: 'You were not in this heat.',
      finalTitle: 'Final standings',
      yourFinal: 'You finished no. {place} overall',
      merryXmas: 'Merry Christmas! 🎄',

      // hard mode
      difficultyLabel: 'Difficulty',
      normal: 'Normal',
      hard: 'Hard',
      hardHint: 'Hard: jump over rolling snowballs, trickier obstacles',
      hardTag: '🔥 Hard mode',
      snowballTitle: 'Snowball!',
      snowballHelp: 'Jump when it is in the green zone!',
      jumpBtn: 'JUMP!',
      jumpGetReady: 'Get ready…',
      jumpInAir: 'Wheee!',
      jumpWait: 'Wait…',
      snowballHelp2: 'Too early? You land – wait for the button, then jump again. Mashing locks it.',
      jumpKeys: 'Space or ↑',
      jumpOk: 'Nice jump! 🎉',
      crashed: 'Crash! 💥',
      crashedText: 'You hit the snowball…',
      arrowsTitle: 'Press the arrows in order!',
      arrowsKeys: 'Arrow keys or W A S D',
      crashTag: '💥 crash',
      introHard: 'Hard mode: jump over rolling snowballs (Space / ↑ / JUMP) and solve trickier obstacles.',

      // connection
      connecting: 'Connecting…',
      reconnecting: 'Connection lost – reconnecting…',
      kicked: 'You were removed from the game by the host.',
      replaced: 'The game was opened in another tab or window.',
      rejoin: 'Join again',

      // host
      hostKeyTitle: 'Host key required',
      hostKeyHelp: 'Open this page as /host?key=YOUR_KEY, or type the key below.',
      hostKeyPlaceholder: 'Host key',
      hostKeyBtn: 'Unlock',
      hostDenied: 'Wrong host key.',
      scanToJoin: 'Scan to join',
      orOpen: 'or open',
      playersCount: 'Players {n}/{max}',
      noPlayersYet: 'Nobody has joined yet…',
      heatsLabel: 'Heats',
      langLabel: 'Language',
      obstaclesLabel: 'Obstacles',
      on: 'On',
      off: 'Off',
      startHeat: 'Start heat {n}',
      practice: 'Practice heat',
      practiceHint: 'no points',
      abort: 'Abort heat',
      reset: 'Reset game',
      resetConfirm: 'Reset the game? All points are cleared, players stay.',
      kick: 'Remove',
      kickConfirm: 'Remove {name} from the game?',
      heatOf: 'Heat {n} of {total}',
      practiceHeat: 'Practice heat',
      seconds: '{s} s',
      nextHeat: 'Start heat {n}',
      showFinal: 'Show final standings',
      newGame: 'New game',
      colPlace: '#',
      colPlayer: 'Player',
      colResult: 'Result',
      colHeat: 'Heat',
      colTotal: 'Total',
      standings: 'Overall standings',
      winnerIs: '{name} wins the Sleigh Race!',
      needPlayers: 'At least one connected player is needed.',
      frozenTag: '❄️ frozen',
      offline: 'offline',
      nextHeatTag: 'next heat',
      connected: 'Connected',
      disconnected: 'Disconnected – reconnecting…',
    },

    da: {
      appTitle: 'Kanerace',
      tagline: 'Et juleræs med kaner for hele holdet',

      introTitle: 'Sådan spiller du',
      intro1: 'Scan QR-koden på den delte skærm, eller åbn linket på din PC.',
      intro2: 'Vælg et navn og en figur, og vent på værten.',
      intro3: 'Tryk skiftevis venstre og højre så hurtigt du kan. Pas på forhindringerne!',
      joinRace: 'Vær med i racet',

      yourName: 'Dit navn',
      namePlaceholder: 'f.eks. Rudolf',
      pickAvatar: 'Vælg din figur',
      joinBtn: 'Deltag',
      err_name: 'Skriv et navn (1–20 tegn).',
      err_full: 'Desværre, spillet er fuldt (max 12 spillere).',
      err_generic: 'Noget gik galt. Prøv igen.',

      youreIn: 'Du er med!',
      waitHost: 'Vent på værten …',
      lookAtScreen: 'Hold denne skærm åben – racet foregår her.',
      changeAvatar: 'Skift figur',
      leave: 'Ikke dig? Forlad spillet',
      leaveConfirm: 'Forlad spillet? Dine point forsvinder.',
      heatRunning: 'Der kører et heat lige nu.',
      joinNext: 'Du er med fra næste heat.',

      getReady: 'Gør klar!',
      go: 'KØR!',
      hintTouch: 'Tryk skiftevis VENSTRE og HØJRE',
      hintKeys: 'Tryk A og L skiftevis (eller ← →), eller klik på knapperne',
      left: 'VENSTRE',
      right: 'HØJRE',
      rankOf: 'Nr. {rank} af {of}',
      finished: 'I mål! 🎉',
      finishedWait: 'Venter på de andre …',
      frozen: 'Frossen! ❄️',
      frozenWrong: 'Forkert – vent et øjeblik …',
      obstacleTitle: 'Forhindring!',
      obstaclePick: 'Tryk på {target}!',
      timeUp: 'Tiden er gået!',

      practiceResults: 'Prøveheat',
      heatResults: 'Heat {n} af {total}',
      yourPlace: 'Du blev nr. {place}',
      reachedPct: 'Du nåede {pct}% af banen',
      pointsEarned: '+{points} point',
      pointsEarned1: '+1 point',
      totalPoints: 'I alt: {total} point',
      totalPoints1: 'I alt: 1 point',
      noPoints: 'Prøveheat – ingen point',
      waitNext: 'Venter på værten …',
      notInHeat: 'Du var ikke med i dette heat.',
      finalTitle: 'Samlet stilling',
      yourFinal: 'Du blev samlet nr. {place}',
      merryXmas: 'Glædelig jul! 🎄',

      // svær
      difficultyLabel: 'Sværhedsgrad',
      normal: 'Normal',
      hard: 'Svær',
      hardHint: 'Svær: hop over rullende snebolde, sværere forhindringer',
      hardTag: '🔥 Svær',
      snowballTitle: 'Snebold!',
      snowballHelp: 'Hop når den er i den grønne zone!',
      jumpBtn: 'HOP!',
      jumpGetReady: 'Gør klar …',
      jumpInAir: 'Wiii!',
      jumpWait: 'Vent …',
      snowballHelp2: 'For tidligt? Du lander – vent på knappen og hop igen. Hamrer du løs, låser den.',
      jumpKeys: 'Mellemrum eller ↑',
      jumpOk: 'Flot hop! 🎉',
      crashed: 'Bang! 💥',
      crashedText: 'Du ramte snebolden …',
      arrowsTitle: 'Tryk pilene i rækkefølge!',
      arrowsKeys: 'Piletasterne eller W A S D',
      crashTag: '💥 styrt',
      introHard: 'Svær: hop over rullende snebolde (mellemrum / ↑ / HOP) og løs sværere forhindringer.',

      connecting: 'Forbinder …',
      reconnecting: 'Forbindelsen er tabt – forbinder igen …',
      kicked: 'Værten har fjernet dig fra spillet.',
      replaced: 'Spillet blev åbnet i en anden fane eller et andet vindue.',
      rejoin: 'Deltag igen',

      hostKeyTitle: 'Værtsnøgle påkrævet',
      hostKeyHelp: 'Åbn siden som /host?key=DIN_NØGLE, eller skriv nøglen herunder.',
      hostKeyPlaceholder: 'Værtsnøgle',
      hostKeyBtn: 'Lås op',
      hostDenied: 'Forkert værtsnøgle.',
      scanToJoin: 'Scan for at være med',
      orOpen: 'eller åbn',
      playersCount: 'Spillere {n}/{max}',
      noPlayersYet: 'Ingen er med endnu …',
      heatsLabel: 'Heats',
      langLabel: 'Sprog',
      obstaclesLabel: 'Forhindringer',
      on: 'Til',
      off: 'Fra',
      startHeat: 'Start heat {n}',
      practice: 'Prøveheat',
      practiceHint: 'ingen point',
      abort: 'Afbryd heat',
      reset: 'Nulstil spil',
      resetConfirm: 'Nulstil spillet? Alle point slettes, spillerne bliver.',
      kick: 'Fjern',
      kickConfirm: 'Fjern {name} fra spillet?',
      heatOf: 'Heat {n} af {total}',
      practiceHeat: 'Prøveheat',
      seconds: '{s} s',
      nextHeat: 'Start heat {n}',
      showFinal: 'Vis samlet stilling',
      newGame: 'Nyt spil',
      colPlace: '#',
      colPlayer: 'Spiller',
      colResult: 'Resultat',
      colHeat: 'Heat',
      colTotal: 'I alt',
      standings: 'Samlet stilling',
      winnerIs: '{name} vinder Kaneracet!',
      needPlayers: 'Der skal være mindst én forbundet spiller.',
      frozenTag: '❄️ frossen',
      offline: 'offline',
      nextHeatTag: 'næste heat',
      connected: 'Forbundet',
      disconnected: 'Afbrudt – forbinder igen …',
    },
  };

  const LANGS = ['en', 'da'];
  const DEFAULT_LANG = 'en';

  function t(lang, key, vars) {
    const table = STRINGS[lang] || STRINGS[DEFAULT_LANG];
    let s = table[key] ?? STRINGS[DEFAULT_LANG][key] ?? key;
    if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? String(vars[k]) : m));
    return s;
  }

  /** Fill every [data-i18n] / [data-i18n-placeholder] / [data-i18n-aria] element under `scope`. */
  function apply(lang, scope) {
    if (typeof document === 'undefined') return;
    const el = scope || document;
    el.querySelectorAll('[data-i18n]').forEach((n) => { n.textContent = t(lang, n.dataset.i18n); });
    el.querySelectorAll('[data-i18n-placeholder]').forEach((n) => { n.placeholder = t(lang, n.dataset.i18nPlaceholder); });
    el.querySelectorAll('[data-i18n-aria]').forEach((n) => { n.setAttribute('aria-label', t(lang, n.dataset.i18nAria)); });
    if (!scope) document.documentElement.lang = lang;
  }

  const api = { STRINGS, LANGS, DEFAULT_LANG, t, apply };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.I18N = api;
})(typeof self !== 'undefined' ? self : this);
