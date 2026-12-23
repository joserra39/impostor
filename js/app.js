/*
 * Interfaz: una función de render por pantalla, eventos delegados y temporizador.
 * Las reglas viven en game.js; aquí solo se pinta el estado y se despachan acciones.
 */
(() => {
  const app = document.getElementById("app");
  const live = document.getElementById("live");
  const exitDialog = document.getElementById("exit-dialog");

  // Tras cambiar de pantalla se ignoran las pulsaciones un instante: un doble toque
  // en "Ocultar y pasar" no debe revelar el rol del jugador siguiente.
  const TAP_GUARD_MS = 450;
  let enteredAt = -Infinity;

  let state = Game.createState(WORD_CATEGORIES);

  /* ---------- Imágenes ---------- */

  const IMG = "assets/img/";
  const ART = {
    logo: [`${IMG}ui/logo-impostor.webp`, 1200, 1200, "Logo: casco de astronauta con un ojo de neón en el visor"],
    cardBack: [`${IMG}ui/card-back.webp`, 1152, 1536, "Carta boca abajo con un signo de interrogación"],
    impostor: [`${IMG}characters/impostor-card.webp`, 1024, 1024, "Astronauta de traje oscuro con una sonrisa siniestra en el visor"],
    crew: [`${IMG}characters/crew-card.webp`, 1024, 1024, "Astronauta de traje blanco con el visor iluminado"]
  };

  /** Todas con medidas reservadas; en diferido salvo la carta, que es crítica. */
  const picture = (name) => {
    const [src, width, height, alt] = ART[name];
    return `<img src="${src}" width="${width}" height="${height}" alt="${alt}"
      ${name === "cardBack" ? "" : `loading="lazy"`} draggable="false">`;
  };
  const icon = (name) =>
    `<img class="icon" src="${IMG}icons/icon-${name}.webp" width="144" height="144" alt="" aria-hidden="true" loading="lazy">`;

  // Se descargan antes de necesitarlas. Las dos cartas van siempre juntas: si una
  // tardase más en aparecer, delataría el rol.
  const warmed = new Map();
  function warmUp(...sources) {
    for (const src of sources) {
      if (warmed.has(src)) continue;
      const image = new Image();
      image.src = src;
      warmed.set(src, image);
    }
  }
  const WARM_UP = {
    home: [ART.cardBack[0]],
    config: [ART.impostor[0], ART.crew[0], `${IMG}bg/bg-reveal.webp`],
    debate: [`${IMG}bg/bg-result-win.webp`, `${IMG}bg/bg-result-lose.webp`]
  };

  /** Fondo de cada pantalla; el CSS lo resuelve con body[data-bg]. */
  function backgroundOf({ screen, winner }) {
    if (screen === "pass" || screen === "role") return "reveal";
    if (screen === "final") return winner === "group" ? "win" : "lose";
    return "main";
  }

  /* ---------- Ayudas de plantilla ---------- */

  const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  const esc = (text) => String(text).replace(/[&<>"']/g, (c) => ESCAPES[c]);
  const nameOf = (player) => esc(state.players[player]);
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const joinNames = (players) =>
    players.map(nameOf).join(", ").replace(/, ([^,]*)$/, " y $1");
  const button = (label, action, style = "primary", attrs = "") =>
    `<button type="button" class="btn btn-${style}" data-action="${action}" ${attrs}>${label}</button>`;

  const screen = ({ title, body = "", actions = "", kind = "", eyebrow = "" }) => `
    <section class="screen ${kind}">
      <header class="bar">
        ${Game.isInMatch(state)
          ? `<span>${esc(eyebrow)}</span><button type="button" class="exit" data-action="EXIT">Salir</button>`
          : ""}
      </header>
      <div class="content">
        <h1 tabindex="-1">${title}</h1>
        ${body}
      </div>
      ${actions ? `<div class="actions">${actions}</div>` : ""}
    </section>`;

  const progress = (current, total) =>
    `<p class="progress">Jugador ${current + 1} de ${total}</p>`;

  /* ---------- Pantallas ---------- */

  const SCREENS = {
    home: () => screen({
      kind: "home",
      title: "El impostor",
      body: `
        <p class="lead">Todos conocen la palabra.<br>Menos uno.</p>
        <div class="logo">${picture("logo")}</div>`,
      actions: button("Jugar", "CONFIG") + button("Cómo se juega", "HELP", "ghost")
    }),

    help: () => screen({
      title: "Cómo se juega",
      body: `
        <ol class="steps">
          <li><strong>Mira tu rol en secreto.</strong> El móvil pasa de mano en mano. Todos ven la misma palabra, salvo el impostor, que solo ve la categoría.</li>
          <li><strong>Di una pista por turnos.</strong> Una palabra relacionada basta. Si es muy obvia, ayudas al impostor. Si es muy rara, sospecharán de ti.</li>
          <li><strong>Votad.</strong> El más votado queda expulsado y se descubre si era el impostor.</li>
          <li><strong>Última oportunidad.</strong> Si cazáis al impostor, puede intentar adivinar la palabra. Si acierta, gana.</li>
        </ol>
        <h2>Quién gana</h2>
        <p><strong>El grupo</strong>, si expulsa al impostor y este no acierta la palabra.</p>
        <p><strong>El impostor</strong>, si se expulsa a un inocente o si acierta la palabra.</p>
        <p>Con varios impostores hay que cazarlos a todos, uno por ronda. Entre ellos no se conocen.</p>`,
      actions: button("Jugar", "CONFIG") + button("Volver", "HOME", "ghost")
    }),

    config: () => {
      const c = state.config;
      const max = Game.maxImpostors(c.playerCount);
      const radios = (name, options, selected) => `
        <div class="segments">
          ${options.map(([value, label, disabled]) => `
            <label>
              <input type="radio" name="${name}" id="${name}-${value}" value="${value}"
                ${value === selected ? "checked" : ""} ${disabled ? "disabled" : ""}>
              <span>${label}</span>
            </label>`).join("")}
        </div>`;

      return screen({
        kind: "config",
        title: "Nueva partida",
        body: `
          <fieldset>
            <legend>${icon("players")}Jugadores</legend>
            <div class="stepper">
              <button type="button" id="count-minus" data-action="COUNT" data-step="-1" aria-label="Quitar un jugador"
                ${c.playerCount === Game.MIN_PLAYERS ? "disabled" : ""}>−</button>
              <output>${c.playerCount}</output>
              <button type="button" id="count-plus" data-action="COUNT" data-step="1" aria-label="Añadir un jugador"
                ${c.playerCount === Game.MAX_PLAYERS ? "disabled" : ""}>+</button>
            </div>
            <div class="names">
              ${c.names.slice(0, c.playerCount).map((name, i) => `
                <input type="text" id="name-${i}" data-name="${i}" value="${esc(name)}" maxlength="16"
                  placeholder="Jugador ${i + 1}" aria-label="Nombre del jugador ${i + 1}"
                  autocomplete="off" autocapitalize="words" spellcheck="false" enterkeyhint="next">`).join("")}
            </div>
            <p class="note">Si dejas un nombre vacío se usará «Jugador 1», «Jugador 2»… Los repetidos se numeran.</p>
          </fieldset>

          <fieldset>
            <legend>Impostores</legend>
            ${radios("impostorCount", [1, 2, 3].map((n) => [n, n, n > max]), c.impostorCount)}
            <p class="note">${max === Game.MAX_IMPOSTORS
              ? "Con varios impostores hay que cazarlos a todos."
              : `Con ${c.playerCount} jugadores, ${max} como máximo.`}</p>
          </fieldset>

          <fieldset>
            <legend>${icon("categories")}Categorías</legend>
            <div class="chips">
              ${WORD_CATEGORIES.map(({ id, name }) => `
                <label>
                  <input type="checkbox" id="cat-${id}" data-category="${id}" ${c.categories.includes(id) ? "checked" : ""}>
                  <span>${esc(name)}</span>
                </label>`).join("")}
            </div>
            <div class="links">
              <button type="button" id="cat-all" data-action="CATEGORIES" data-all="1">Elegir todas</button>
              <button type="button" id="cat-none" data-action="CATEGORIES">Quitar todas</button>
            </div>
          </fieldset>

          <fieldset>
            <legend>Duración del debate</legend>
            ${radios("minutes", Game.DURATIONS.map((m) => [m, m ? `${m} min` : "Sin límite"]), c.minutes)}
          </fieldset>

          <fieldset>
            <legend>Votación</legend>
            ${radios("voteMode", [["secret", "Secreta"], ["direct", "A mano alzada"]], c.voteMode)}
            <p class="note">${c.voteMode === "secret"
              ? "El móvil pasa por todos y cada uno vota en secreto."
              : "Decidís en voz alta y marcáis a la persona más votada."}</p>
          </fieldset>

          <label class="switch">
            <span>${icon("hint")}El impostor ve una pista</span>
            <input type="checkbox" role="switch" id="hint" ${c.showHint ? "checked" : ""}>
          </label>`,
        actions: `
          ${c.categories.length ? "" : `<p class="error" role="alert">Elige al menos una categoría para empezar.</p>`}
          ${button("Volver", "HOME", "ghost")}
          ${button("Repartir roles", "START", "primary", c.categories.length ? "" : "disabled")}`
      });
    },

    pass: () => dealScreen("Pasa el dispositivo a", button("Ver mi rol", "SHOW_ROLE")),

    // El rol solo existe en el DOM en esta pantalla. Ambos roles comparten marco,
    // disposición y animación para no delatar a nadie a distancia.
    role: () => {
      const { word, hint, category } = state.secret;
      const impostor = state.impostors.includes(state.turn);
      const note = !impostor
        ? "Que no se te escape."
        : state.config.showHint ? `Pista: ${esc(hint)}` : "Que no se te note.";
      return dealScreen("Solo para", button("Ocultar y pasar", "HIDE_ROLE"), `
        <div class="face front ${impostor ? "" : "is-crew"}">
          ${picture(impostor ? "impostor" : "crew")}
          <div class="card-text">
            <p>${impostor ? "Eres el" : "La palabra es"}</p>
            <p class="card-word">${impostor ? "IMPOSTOR" : esc(word)}</p>
            <p>Categoría: ${esc(category)}</p>
            <p class="card-note">${note}</p>
          </div>
        </div>`);
    },

    debate: () => {
      const [first, ...rest] = state.order;
      return screen({
        kind: "debate",
        eyebrow: state.round > 1 ? `Debate, ronda ${state.round}` : "Debate",
        title: `<small>Empieza</small> ${nameOf(first)}`,
        body: `
          ${state.config.minutes ? `
            <div class="timer" id="timer">
              <svg viewBox="0 0 120 120" aria-hidden="true">
                <circle cx="60" cy="60" r="54"/>
                <circle cx="60" cy="60" r="54" pathLength="1" class="timer-left"/>
              </svg>
              ${icon("timer")}
              <span class="timer-digits" role="timer"></span>
              <button type="button" class="timer-toggle" data-action="TIMER">Pausar</button>
            </div>` : ""}
          <p>Cada uno dice una pista en este orden. Dad las vueltas que queráis.</p>
          <ol class="order">
            <li class="first">${nameOf(first)}</li>
            ${rest.map((p) => `<li>${nameOf(p)}</li>`).join("")}
          </ol>`,
        actions: button(`${icon("vote")}Ir a votación`, "VOTE")
      });
    },

    votePass: () => screen({
      kind: "locked pass",
      eyebrow: state.ballotRound > 1 ? "Desempate" : "Votación",
      title: `<small>Pasa el dispositivo a</small> ${nameOf(state.active[state.turn])}`,
      body: `${progress(state.turn, state.active.length)}
        <p>${state.ballotRound > 1
          ? `Hay que desempatar entre ${joinNames(state.candidates)}.`
          : "Tu voto es secreto."}</p>`,
      actions: button(`${icon("vote")}Votar`, "SHOW_BALLOT")
    }),

    ballot: () => {
      const voter = state.active[state.turn];
      return ballotForm({
        title: `<small>${nameOf(voter)}, vota</small> ¿Quién es el impostor?`,
        options: state.candidates.filter((p) => p !== voter),
        submit: "Confirmar voto"
      });
    },

    accuse: () => ballotForm({
      title: "<small>Decidid en voz alta</small> ¿A quién expulsáis?",
      options: state.candidates,
      submit: "Expulsar"
    }),

    tally: () => {
      const { counts, leaders } = state.tally;
      const tie = leaders.length > 1;
      return screen({
        eyebrow: "Recuento",
        title: tie ? "Empate" : `<small>El grupo expulsa a</small> ${nameOf(leaders[0])}`,
        body: `
          <ul class="tally">
            ${counts.map(({ player, votes }) => `
              <li class="${leaders.includes(player) ? "leader" : ""}">
                <span>${nameOf(player)}</span>
                <span>${plural(votes, "voto", "votos")}</span>
                <i style="--share:${votes / counts[0].votes}"></i>
              </li>`).join("")}
          </ul>
          ${tie ? `<p>${joinNames(leaders)} tienen los mismos votos. Se vota de nuevo solo entre ellos.</p>` : ""}`,
        actions: tie
          ? button("Votar el desempate", "REVOTE") +
            (state.ballotRound > 1 ? button("Decidir al azar", "BREAK_TIE", "ghost") : "")
          : button("Descubrir su rol", "REVEAL")
      });
    },

    reveal: () => {
      const caught = state.impostors.includes(state.accused);
      const title = (text) => `<small>${nameOf(state.accused)} era</small> ${text}`;
      if (!caught) {
        return screen({
          kind: "reveal",
          eyebrow: "Resultado",
          title: title("Inocente"),
          body: "<p>El grupo se ha equivocado de persona.</p>",
          actions: button("Ver el resultado", "FINISH")
        });
      }
      return `<form data-form="GUESS">${screen({
        kind: "reveal is-impostor",
        eyebrow: "Resultado",
        title: title("Impostor"),
        body: `
          <div class="portrait">${picture("impostor")}</div>
          <p>Le queda una oportunidad. Si acierta la palabra, gana.</p>
          <label class="guess">
            <span>¿Cuál es la palabra? Categoría: ${esc(state.secret.category)}</span>
            <input type="text" name="guess" id="guess" maxlength="40" required
              autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="done">
          </label>
          <p class="note">Da igual si faltan tildes o mayúsculas.</p>`,
        actions: `<button class="btn btn-primary" disabled>Comprobar</button>` +
          button("No lo sé", "GIVE_UP", "ghost")
      })}</form>`;
    },

    continue: () => {
      const left = Game.remainingImpostors(state).length;
      return screen({
        eyebrow: "Resultado",
        title: `<small>Impostor fuera</small> ${left === 1 ? "Queda uno" : `Quedan ${left}`}`,
        body: `
          <p>${state.lastGuess ? `«${esc(state.lastGuess)}» no es la palabra.` : "No ha intentado adivinar la palabra."}
          ${nameOf(state.accused)} deja la partida.</p>
          <p>Siguen jugando ${joinNames(state.active)}.</p>`,
        actions: button("Seguir debatiendo", "NEXT_ROUND")
      });
    },

    final: () => {
      const groupWins = state.winner === "group";
      const many = state.impostors.length > 1;
      const reasons = {
        caught: many ? "Habéis cazado a todos y ninguno acertó la palabra." : "Lo habéis cazado y no acertó la palabra.",
        innocent: `${state.accused === null ? "" : nameOf(state.accused)} no tenía nada que ver.`,
        guessed: `${state.accused === null ? "" : nameOf(state.accused)} acertó la palabra en el último momento.`
      };
      return screen({
        kind: `final ${groupWins ? "" : "is-impostor"}`,
        title: groupWins
          ? "<small>Gana</small> El grupo"
          : many ? "<small>Ganan</small> Los impostores" : "<small>Gana</small> El impostor",
        body: `
          <p>${reasons[state.reason]}</p>
          <dl>
            <dt>La palabra</dt>
            <dd>${esc(state.secret.word)} <span>${esc(state.secret.category)}</span></dd>
            <dt>${many ? "Los impostores" : "El impostor"}</dt>
            <dd>${joinNames(state.impostors)}</dd>
          </dl>`,
        actions: button("Repetir con los mismos jugadores", "START") +
          button("Nueva configuración", "CONFIG", "ghost") + button("Menú", "HOME", "ghost")
      });
    }
  };

  /** Pantalla de reparto: el dorso siempre está; la cara, solo al ver el rol. */
  function dealScreen(lead, actions, front = "") {
    return screen({
      kind: "locked deal",
      eyebrow: "Reparto de roles",
      title: `<small>${lead}</small> ${nameOf(state.turn)}`,
      body: `
        <p class="progress">Jugador ${state.turn + 1} de ${state.players.length}. Que nadie mire.</p>
        <div class="card-area">
          <div class="card ${front ? "is-open" : ""}">
            <div class="face back" ${front ? `aria-hidden="true"` : ""}>${picture("cardBack")}</div>
            ${front}
          </div>
        </div>`,
      actions
    });
  }

  function ballotForm({ title, options, submit }) {
    return `<form data-form="BALLOT">${screen({
      eyebrow: state.ballotRound > 1 ? "Desempate" : "Votación",
      title,
      body: `
        <div class="suspects" role="radiogroup" aria-label="Sospechosos">
          ${options.map((p) => `
            <label><input type="radio" name="target" value="${p}"><span>${nameOf(p)}</span></label>`).join("")}
        </div>`,
      actions: `<button class="btn btn-primary" disabled>${submit}</button>`
    })}</form>`;
  }

  /* ---------- Render y despacho ---------- */

  function render(screenChanged) {
    const focusedId = document.activeElement?.id;
    const loaded = new Map([...app.querySelectorAll("img")].map((img) => [img.src, img]));
    app.innerHTML = SCREENS[state.screen]();
    // Se conservan las imágenes ya pintadas para que no parpadeen al repintar.
    app.querySelectorAll("img").forEach((img) => {
      const previous = loaded.get(img.src);
      if (previous) img.replaceWith(previous);
    });
    document.body.dataset.bg = backgroundOf(state);
    warmUp(...(WARM_UP[state.screen] ?? []));
    document.body.classList.toggle("no-scroll", !!app.querySelector(".locked"));

    if (screenChanged) {
      app.firstElementChild.classList.add("enter");
      window.scrollTo(0, 0);
      app.querySelector("h1").focus({ preventScroll: true });
    } else if (focusedId) {
      const target = document.getElementById(focusedId);
      // Si el botón +/− se acaba de desactivar, el foco pasa al contrario.
      (target?.disabled ? target.parentElement.querySelector("button:enabled") : target)
        ?.focus({ preventScroll: true });
    }
  }

  function dispatch(action, { silent = false } = {}) {
    const previous = state;
    state = Game.reduce(state, action, WORD_CATEGORIES);
    if (state === previous || silent) return;
    const screenChanged = state.screen !== previous.screen;
    if (screenChanged) {
      enteredAt = performance.now();
      timer.stop();
    }
    render(screenChanged);
    if (screenChanged && state.screen === "debate") timer.start(state.config.minutes * 60);
  }

  const isGuarded = () => performance.now() - enteredAt < TAP_GUARD_MS;

  /* ---------- Sonido (Web Audio, sin archivos) ---------- */

  const sound = {
    context: null,
    // Los navegadores exigen un gesto del usuario para activar el audio.
    unlock() {
      const AudioCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtor) return;
      this.context ??= new AudioCtor();
      if (this.context.state !== "running") this.context.resume().catch(() => {});
    },
    beep(frequency, delay = 0, length = 0.15) {
      if (!this.context) return;
      const start = this.context.currentTime + delay;
      const oscillator = this.context.createOscillator();
      const gain = this.context.createGain();
      oscillator.type = "triangle";
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.4, start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
      oscillator.connect(gain).connect(this.context.destination);
      oscillator.start(start);
      oscillator.stop(start + length + 0.05);
    },
    tick() { this.beep(660, 0, 0.08); },
    alarm() { [0, 0.25, 0.5, 0.9].forEach((t, i) => this.beep(i === 3 ? 1175 : 880, t, i === 3 ? 0.6 : 0.18)); }
  };

  /* ---------- Temporizador ---------- */

  const timer = {
    total: 0,
    left: 0, // segundos restantes al pausar
    endsAt: 0,
    interval: null,
    shown: null,
    wakeLock: null,

    start(seconds) {
      if (!seconds) return;
      this.total = this.left = seconds;
      this.shown = null;
      this.resume();
    },
    resume() {
      // Se calcula contra el reloj: los intervalos se retrasan en segundo plano.
      this.endsAt = Date.now() + this.left * 1000;
      this.interval = setInterval(() => this.update(), 200);
      this.keepAwake();
      this.update();
    },
    pause() {
      this.left = Math.max(0, (this.endsAt - Date.now()) / 1000);
      this.stop();
    },
    stop() {
      clearInterval(this.interval);
      this.interval = null;
      this.wakeLock?.release().catch(() => {});
      this.wakeLock = null;
    },
    toggle(toggleButton) {
      const running = this.interval !== null;
      if (running) this.pause();
      else this.resume();
      toggleButton.textContent = running ? "Reanudar" : "Pausar";
    },
    // Con la pantalla apagada no se oiría el aviso.
    async keepAwake() {
      try {
        const lock = await navigator.wakeLock?.request("screen");
        if (this.interval === null) lock?.release();
        else this.wakeLock = lock ?? null;
      } catch { /* No disponible o denegado: el temporizador funciona igual. */ }
    },
    update() {
      const element = document.getElementById("timer");
      const left = Math.max(0, (this.endsAt - Date.now()) / 1000);
      const seconds = Math.ceil(left);
      element.style.setProperty("--left", left / this.total);
      if (seconds === this.shown) return;

      const firstPaint = this.shown === null;
      this.shown = seconds;
      element.querySelector(".timer-digits").textContent =
        seconds ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}` : "¡Tiempo!";
      element.classList.toggle("ending", seconds <= 10);
      if (firstPaint) return;
      if (seconds === 60) live.textContent = "Queda un minuto";
      if (seconds === 10) live.textContent = "Quedan 10 segundos";
      if (seconds > 0 && seconds <= 5) sound.tick();
      if (seconds === 0) {
        this.stop();
        sound.alarm();
        live.textContent = "Se acabó el tiempo. Toca votar.";
        element.classList.add("done");
        element.querySelector(".timer-toggle").remove();
      }
    }
  };

  /* ---------- Eventos ---------- */

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  /** Da la vuelta a la carta y solo entonces pasa al jugador siguiente. */
  function hideRole(hideButton) {
    hideButton.disabled = true;
    app.querySelector(".card").classList.add("closing");
    setTimeout(() => dispatch({ type: "NEXT_ROLE" }), reducedMotion.matches ? 150 : 320);
  }

  const HANDLERS = {
    HIDE_ROLE: hideRole,
    EXIT: () => exitDialog.showModal(),
    TIMER: (el) => timer.toggle(el),
    GIVE_UP: () => dispatch({ type: "GUESS", guess: "" }),
    COUNT: (el) => dispatch({
      type: "SET_CONFIG",
      changes: { playerCount: state.config.playerCount + Number(el.dataset.step) }
    }),
    CATEGORIES: (el) => dispatch({
      type: "SET_CONFIG",
      changes: { categories: el.dataset.all ? WORD_CATEGORIES.map((c) => c.id) : [] }
    })
  };

  document.addEventListener("click", (event) => {
    sound.unlock();
    const el = event.target.closest("[data-action]");
    if (!el || isGuarded()) return;
    const { action } = el.dataset;
    if (HANDLERS[action]) HANDLERS[action](el);
    else dispatch({ type: action });
  });

  app.addEventListener("submit", (event) => {
    event.preventDefault();
    if (isGuarded()) return;
    const data = new FormData(event.target);
    if (event.target.dataset.form === "GUESS") {
      if (data.get("guess").trim()) dispatch({ type: "GUESS", guess: data.get("guess") });
    } else if (data.has("target")) {
      dispatch({
        type: state.screen === "accuse" ? "ACCUSE" : "CAST_VOTE",
        target: Number(data.get("target"))
      });
    }
  });

  app.addEventListener("input", ({ target }) => {
    if (target.dataset.name) {
      // Sin render: se perdería el cursor mientras se escribe.
      dispatch({ type: "SET_NAME", index: Number(target.dataset.name), name: target.value }, { silent: true });
    } else if (target.id === "guess") {
      target.form.querySelector(".btn-primary").disabled = !target.value.trim();
    }
  });

  app.addEventListener("change", ({ target }) => {
    if (target.name === "target") {
      target.form.querySelector(".btn-primary").disabled = false;
    } else if (target.dataset.category) {
      dispatch({ type: "TOGGLE_CATEGORY", id: target.dataset.category });
    } else if (target.id === "hint") {
      dispatch({ type: "SET_CONFIG", changes: { showHint: target.checked } });
    } else if (target.type === "radio") {
      const value = target.name === "voteMode" ? target.value : Number(target.value);
      dispatch({ type: "SET_CONFIG", changes: { [target.name]: value } });
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    // Mantener Enter pulsado no debe encadenar pantallas.
    if (event.repeat) event.preventDefault();
    else if (event.target.dataset?.name) {
      const next = document.getElementById(`name-${Number(event.target.dataset.name) + 1}`);
      if (next) next.focus();
      else event.target.blur();
    }
  });

  // Si una imagen falla se oculta y queda el color sólido de su contenedor.
  // `error` no burbujea: hay que escucharlo en captura.
  app.addEventListener("error", ({ target }) => {
    if (target.tagName === "IMG") target.dataset.failed = "";
  }, true);

  exitDialog.addEventListener("close", () => {
    if (exitDialog.returnValue === "leave") dispatch({ type: "HOME" });
    exitDialog.returnValue = "";
  });

  // Al cambiar de app o bloquear el móvil se tapa lo que sea secreto.
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) dispatch({ type: "COVER" });
    else if (timer.interval !== null) timer.keepAwake();
  });

  // Aviso del navegador al cerrar, recargar o volver atrás con una partida en curso.
  window.addEventListener("beforeunload", (event) => {
    if (Game.isInMatch(state)) event.preventDefault();
  });

  render(true);
})();
