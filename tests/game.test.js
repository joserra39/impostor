// Pruebas de la lógica, sin dependencias: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const Game = require("../js/game.js");
const WORDS = require("../js/words.js");

const run = (state, ...actions) =>
  actions.reduce((s, a) => Game.reduce(s, typeof a === "string" ? { type: a } : a, WORDS), state);

/** Partida llevada hasta el debate con la configuración indicada. */
function toDebate(changes = {}) {
  let s = run(Game.createState(WORDS), "CONFIG", { type: "SET_CONFIG", changes }, "START");
  while (s.screen === "pass") s = run(s, "SHOW_ROLE", "NEXT_ROLE");
  return s;
}
/** Cada jugador activo vota a quien indique choose(votante). */
function vote(s, choose) {
  while (s.screen === "votePass") {
    s = run(s, "SHOW_BALLOT", { type: "CAST_VOTE", target: choose(s.active[s.turn]) });
  }
  return s;
}
const accuse = (s, target) => run(s, "VOTE", { type: "ACCUSE", target });
const innocentOf = (s) => s.active.find((p) => !s.impostors.includes(p));

test("banco: 10 categorías o más, 30 palabras únicas con pista que no delata", () => {
  assert.ok(WORDS.length >= 10);
  assert.equal(new Set(WORDS.map((c) => c.id)).size, WORDS.length);
  const all = WORDS.flatMap((c) => c.words);
  WORDS.forEach((c) => assert.equal(c.words.length, 30, c.name));
  assert.equal(new Set(all.map(([w]) => Game.normalize(w))).size, all.length);
  for (const [word, hint] of all) {
    assert.ok(word && hint, word);
    assert.ok(!Game.normalize(hint).includes(Game.normalize(word)), `${word}: ${hint}`);
  }
});

test("Fisher-Yates: conserva los elementos y reparte de forma uniforme", () => {
  const counts = {};
  for (let i = 0; i < 60000; i++) {
    const key = Game.shuffle([1, 2, 3]).join("");
    counts[key] = (counts[key] || 0) + 1;
  }
  assert.equal(Object.keys(counts).length, 6);
  Object.values(counts).forEach((n) => assert.ok(Math.abs(n - 10000) < 600, String(n)));
});

test("impostores máximos para cada número de jugadores", () => {
  const expected = { 3: 1, 4: 1, 5: 1, 6: 2, 7: 2, 8: 3, 9: 3, 10: 3, 11: 3, 12: 3 };
  for (const [n, max] of Object.entries(expected)) assert.equal(Game.maxImpostors(Number(n)), max);
});

test("al quitar jugadores se recortan los impostores", () => {
  let s = run(Game.createState(WORDS), "CONFIG", {
    type: "SET_CONFIG", changes: { playerCount: 8, impostorCount: 3 }
  });
  assert.equal(s.config.impostorCount, 3);
  s = run(s, { type: "SET_CONFIG", changes: { playerCount: 6 } });
  assert.equal(s.config.impostorCount, 2);
  s = run(s, { type: "SET_CONFIG", changes: { playerCount: 1 } });
  assert.deepEqual([s.config.playerCount, s.config.impostorCount], [3, 1]);
  s = run(s, { type: "SET_CONFIG", changes: { playerCount: 99 } });
  assert.equal(s.config.playerCount, 12);
});

test("nombres vacíos y duplicados", () => {
  assert.deepEqual(
    Game.resolveNames(["  ", "Ana", "ana ", "Ana (2)", "Jugador 1"]),
    ["Jugador 1", "Ana", "ana (2)", "Ana (2) (2)", "Jugador 1 (2)"]
  );
});

test("adivinar: ignora tildes, mayúsculas, signos y artículo; acepta sinónimos", () => {
  const lion = { word: "León", aliases: [] };
  for (const g of ["leon", "LEÓN", " el león ", "¡León!"]) assert.ok(Game.isCorrectGuess(g, lion), g);
  for (const g of ["", "  ", "el", "leona", "🦁"]) assert.ok(!Game.isCorrectGuess(g, lion), g);
  assert.ok(Game.isCorrectGuess("spiderman", { word: "Spider-Man", aliases: [] }));
  assert.ok(Game.isCorrectGuess("espana", { word: "España", aliases: [] }));
  assert.ok(Game.isCorrectGuess("celular", { word: "Móvil", aliases: ["Celular"] }));
});

test("no se repite palabra hasta agotar la categoría, ni en partidas consecutivas", () => {
  let used = [];
  let previous = null;
  for (let i = 0; i < 95; i++) {
    const pick = Game.pickWord(WORDS, ["animales"], used);
    assert.notEqual(pick.secret.word, previous);
    previous = pick.secret.word;
    used = pick.used;
    if (i === 29) assert.equal(new Set(used).size, 30);
  }
});

test("3 jugadores: reparto completo y victoria del grupo", () => {
  let s = toDebate({ playerCount: 3 });
  assert.equal(s.screen, "debate");
  assert.equal(s.impostors.length, 1);
  assert.deepEqual([...s.order].sort(), [0, 1, 2]);
  const [bad] = s.impostors;
  const other = innocentOf(s);
  s = vote(run(s, "VOTE"), (voter) => (voter === bad ? other : bad));
  assert.deepEqual(s.tally.leaders, [bad]);
  s = run(s, "REVEAL", { type: "GUESS", guess: "no es esto" });
  assert.deepEqual([s.screen, s.winner, s.reason], ["final", "group", "caught"]);
});

test("empate: se vuelve a votar solo entre empatados y tras repetirse se puede sortear", () => {
  let s = vote(run(toDebate({ playerCount: 3 }), "VOTE"), (v) => (v + 1) % 3);
  assert.equal(s.tally.leaders.length, 3);
  assert.equal(run(s, "REVEAL"), s, "con empate no se revela");

  s = toDebate({ playerCount: 4 });
  const pairs = { 0: 1, 1: 0, 2: 0, 3: 1 };
  s = run(vote(run(s, "VOTE"), (v) => pairs[v]), "REVOTE");
  assert.deepEqual([[...s.candidates].sort(), s.ballotRound], [[0, 1], 2]);
  s = run(s, "SHOW_BALLOT");
  assert.equal(run(s, { type: "CAST_VOTE", target: 3 }), s, "3 ya no es candidato");
  assert.equal(run(s, { type: "CAST_VOTE", target: 0 }), s, "nadie se vota a sí mismo");
  s = vote(run(s, "COVER"), (v) => pairs[v]);
  s = run(s, "BREAK_TIE");
  assert.equal(s.screen, "reveal");
  assert.ok([0, 1].includes(s.accused));
});

test("expulsar a un inocente o acertar la palabra da la victoria al impostor", () => {
  let s = toDebate({ voteMode: "direct" });
  s = run(accuse(s, innocentOf(s)), "FINISH");
  assert.deepEqual([s.winner, s.reason], ["impostors", "innocent"]);

  s = toDebate({ voteMode: "direct" });
  s = accuse(s, s.impostors[0]);
  assert.equal(run(s, "FINISH"), s, "el impostor siempre puede adivinar");
  s = run(s, { type: "GUESS", guess: s.secret.word.toUpperCase() });
  assert.deepEqual([s.winner, s.reason], ["impostors", "guessed"]);
});

test("8 jugadores y 3 impostores: hay que cazarlos a todos", () => {
  let s = toDebate({ playerCount: 8, impostorCount: 3, voteMode: "direct" });
  assert.equal(new Set(s.impostors).size, 3);
  for (let i = 0; i < 3; i++) {
    s = run(accuse(s, s.impostors[i]), { type: "GUESS", guess: "" });
    if (i < 2) {
      assert.equal(s.screen, "continue");
      s = run(s, "NEXT_ROUND");
      assert.equal(s.order.length, 7 - i);
      assert.ok(!s.order.includes(s.impostors[i]));
    }
  }
  assert.deepEqual([s.screen, s.winner], ["final", "group"]);
});

test("repetir mantiene jugadores y cambia la palabra; sin categorías no se empieza", () => {
  let s = toDebate({ voteMode: "direct" });
  const word = s.secret.word;
  s = run(accuse(s, innocentOf(s)), "FINISH", "START");
  assert.equal(s.screen, "pass");
  assert.equal(s.players.length, 4);
  assert.notEqual(s.secret.word, word);

  s = run(Game.createState(WORDS), "CONFIG", { type: "SET_CONFIG", changes: { categories: [] } });
  assert.equal(run(s, "START"), s);
});

test("las acciones fuera de su pantalla se ignoran", () => {
  const s = Game.createState(WORDS);
  for (const a of ["NEXT_ROLE", "VOTE", "REVEAL", "START", "GUESS", "INVENTADA"]) assert.equal(run(s, a), s);
});
