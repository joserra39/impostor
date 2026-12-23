/*
 * Lógica del juego: funciones puras, sin DOM.
 * El estado solo cambia mediante Game.reduce(state, action, categories, rng),
 * que devuelve un estado nuevo. `rng` se inyecta para poder probarlo.
 */
const Game = (() => {
  const MIN_PLAYERS = 3;
  const MAX_PLAYERS = 12;
  const MAX_IMPOSTORS = 3;
  const DURATIONS = [0, 1, 2, 3, 5]; // minutos; 0 = sin límite

  /* ---------- Utilidades ---------- */

  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

  /** Fisher-Yates: todas las permutaciones son igual de probables. */
  function shuffle(list, rng = Math.random) {
    const result = [...list];
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }

  /** La mitad menos uno, entre 1 y 3. Con 3 jugadores la fórmula da 0: se deja en 1. */
  function maxImpostors(playerCount) {
    return clamp(Math.floor(playerCount / 2) - 1, 1, MAX_IMPOSTORS);
  }

  /** Rellena los nombres vacíos y numera los repetidos ("Ana", "Ana (2)"). */
  function resolveNames(names) {
    const taken = new Set();
    return names.map((raw, i) => {
      const base = raw.trim().replace(/\s+/g, " ") || `Jugador ${i + 1}`;
      let name = base;
      for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base} (${n})`;
      taken.add(name.toLowerCase());
      return name;
    });
  }

  /** Quita tildes, mayúsculas, signos, espacios y el artículo inicial. */
  function normalize(text) {
    return text
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim()
      .replace(/^(el|la|los|las|un|una|unos|unas) (?=.)/, "")
      .replace(/ /g, "");
  }

  function isCorrectGuess(guess, secret) {
    const attempt = normalize(guess);
    return attempt !== "" && [secret.word, ...secret.aliases].some((w) => normalize(w) === attempt);
  }

  /**
   * Elige una palabra no usada en la sesión. Si se agotan las de las categorías
   * elegidas se vuelve a empezar, evitando siempre la última.
   */
  function pickWord(categories, selectedIds, used, rng = Math.random) {
    const pool = categories
      .filter((c) => selectedIds.includes(c.id))
      .flatMap((c) =>
        c.words.map(([word, hint, ...aliases]) => ({ word, hint, aliases, category: c.name }))
      );
    const last = used[used.length - 1];
    let options = pool.filter((entry) => !used.includes(entry.word));
    let history = used;
    if (options.length === 0) {
      options = pool.filter((entry) => entry.word !== last);
      const poolWords = pool.map((entry) => entry.word);
      history = used.filter((word) => !poolWords.includes(word));
    }
    const secret = options[Math.floor(rng() * options.length)];
    return { secret, used: [...history, secret.word] };
  }

  /** Recuento ordenado de mayor a menor y lista de los más votados. */
  function tallyVotes(votes, candidates) {
    const counts = candidates
      .map((player) => ({ player, votes: votes.filter((v) => v === player).length }))
      .sort((a, b) => b.votes - a.votes);
    const top = counts[0].votes;
    return { counts, leaders: counts.filter((c) => c.votes === top).map((c) => c.player) };
  }

  /* ---------- Estado ---------- */

  function createState(categories) {
    return {
      screen: "home",
      config: {
        playerCount: 4,
        names: Array(MAX_PLAYERS).fill(""),
        impostorCount: 1,
        categories: categories.map((c) => c.id),
        minutes: 3,
        showHint: false,
        voteMode: "secret" // "secret" | "direct"
      },
      used: [],
      ...emptyMatch()
    };
  }

  function emptyMatch() {
    return {
      players: [], // nombres; el resto del estado se refiere a ellos por índice
      impostors: [],
      secret: null, // { word, hint, aliases, category }
      active: [], // jugadores que siguen en la partida
      turn: 0,
      round: 1,
      order: [],
      votes: [],
      candidates: [],
      ballotRound: 1,
      tally: null,
      accused: null,
      lastGuess: null,
      winner: null, // "group" | "impostors"
      reason: null // "caught" | "innocent" | "guessed"
    };
  }

  const isInMatch = (state) => !["home", "help", "config", "final"].includes(state.screen);
  const remainingImpostors = (state) => state.impostors.filter((p) => state.active.includes(p));

  function startMatch(state, categories, rng) {
    const { config } = state;
    if (config.categories.length === 0) return state;
    const players = resolveNames(config.names.slice(0, config.playerCount));
    const indexes = players.map((_, i) => i);
    const { secret, used } = pickWord(categories, config.categories, state.used, rng);
    return {
      ...state,
      ...emptyMatch(),
      screen: "pass",
      players,
      active: indexes,
      impostors: shuffle(indexes, rng).slice(0, config.impostorCount),
      secret,
      used
    };
  }

  const startDebate = (state, rng) => ({
    ...state,
    screen: "debate",
    order: shuffle(state.active, rng)
  });

  function startVoting(state, candidates, ballotRound) {
    const screen = state.config.voteMode === "direct" ? "accuse" : "votePass";
    return { ...state, screen, turn: 0, votes: [], tally: null, candidates, ballotRound };
  }

  function castVote(state, target) {
    const voter = state.active[state.turn];
    if (target === voter || !state.candidates.includes(target)) return state;
    const votes = [...state.votes, target];
    if (votes.length < state.active.length) {
      return { ...state, votes, screen: "votePass", turn: state.turn + 1 };
    }
    return { ...state, votes, screen: "tally", tally: tallyVotes(votes, state.candidates) };
  }

  const finish = (state, winner, reason) => ({ ...state, screen: "final", winner, reason });
  const reveal = (state, accused) => ({ ...state, screen: "reveal", accused });

  /** Intento del impostor expulsado. `guess` vacío equivale a rendirse. */
  function resolveGuess(state, guess) {
    if (!state.impostors.includes(state.accused)) return state;
    const next = { ...state, lastGuess: guess.trim() };
    if (isCorrectGuess(guess, state.secret)) return finish(next, "impostors", "guessed");
    next.active = state.active.filter((p) => p !== state.accused);
    if (remainingImpostors(next).length === 0) return finish(next, "group", "caught");
    return { ...next, screen: "continue" };
  }

  function updateConfig(state, changes) {
    const config = { ...state.config, ...changes };
    config.playerCount = clamp(config.playerCount, MIN_PLAYERS, MAX_PLAYERS);
    config.impostorCount = clamp(config.impostorCount, 1, maxImpostors(config.playerCount));
    return { ...state, config };
  }

  /* ---------- Máquina de estados ---------- */

  // Desde qué pantallas es válida cada acción; el resto se ignora.
  const ALLOWED = {
    HELP: ["home"],
    CONFIG: ["home", "help", "final"],
    SET_CONFIG: ["config"],
    SET_NAME: ["config"],
    TOGGLE_CATEGORY: ["config"],
    START: ["config", "final"],
    SHOW_ROLE: ["pass"],
    NEXT_ROLE: ["role"],
    COVER: ["role", "ballot"],
    VOTE: ["debate"],
    SHOW_BALLOT: ["votePass"],
    CAST_VOTE: ["ballot"],
    ACCUSE: ["accuse"],
    REVOTE: ["tally"],
    BREAK_TIE: ["tally"],
    REVEAL: ["tally"],
    GUESS: ["reveal"],
    FINISH: ["reveal"],
    NEXT_ROUND: ["continue"]
  };

  function reduce(state, action, categories, rng = Math.random) {
    if (action.type === "HOME") return { ...state, ...emptyMatch(), screen: "home" };
    if (!ALLOWED[action.type]?.includes(state.screen)) return state;

    switch (action.type) {
      case "HELP":
        return { ...state, screen: "help" };
      case "CONFIG":
        return { ...state, ...emptyMatch(), screen: "config" };
      case "SET_CONFIG":
        return updateConfig(state, action.changes);
      case "SET_NAME":
        return updateConfig(state, {
          names: state.config.names.map((n, i) => (i === action.index ? action.name : n))
        });
      case "TOGGLE_CATEGORY": {
        const current = state.config.categories;
        return updateConfig(state, {
          categories: current.includes(action.id)
            ? current.filter((id) => id !== action.id)
            : [...current, action.id]
        });
      }
      case "START":
        return startMatch(state, categories, rng);

      case "SHOW_ROLE":
        return { ...state, screen: "role" };
      case "COVER":
        return { ...state, screen: state.screen === "role" ? "pass" : "votePass" };
      case "NEXT_ROLE":
        return state.turn + 1 < state.players.length
          ? { ...state, screen: "pass", turn: state.turn + 1 }
          : startDebate(state, rng);

      case "VOTE":
        return startVoting(state, state.active, 1);
      case "SHOW_BALLOT":
        return { ...state, screen: "ballot" };
      case "CAST_VOTE":
        return castVote(state, action.target);
      case "ACCUSE":
        return state.candidates.includes(action.target) ? reveal(state, action.target) : state;
      case "REVOTE":
        return state.tally.leaders.length > 1
          ? startVoting(state, state.tally.leaders, state.ballotRound + 1)
          : state;
      case "BREAK_TIE":
        return reveal(state, shuffle(state.tally.leaders, rng)[0]);
      case "REVEAL":
        return state.tally.leaders.length === 1 ? reveal(state, state.tally.leaders[0]) : state;

      case "GUESS":
        return resolveGuess(state, action.guess);
      case "FINISH":
        return state.impostors.includes(state.accused)
          ? state
          : finish(state, "impostors", "innocent");
      case "NEXT_ROUND":
        return startDebate({ ...state, round: state.round + 1, accused: null }, rng);
      default:
        return state;
    }
  }

  return {
    MIN_PLAYERS, MAX_PLAYERS, MAX_IMPOSTORS, DURATIONS,
    shuffle, maxImpostors, resolveNames, normalize, isCorrectGuess, pickWord, tallyVotes,
    createState, isInMatch, remainingImpostors, reduce
  };
})();

if (typeof module !== "undefined") module.exports = Game;
