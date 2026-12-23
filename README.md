# El impostor

Juego social de pasa-y-juega para 3 a 12 personas con un solo móvil. Todos conocen la palabra secreta menos el impostor, que tiene que disimular.

HTML, CSS y JavaScript sin dependencias, sin compilación y sin almacenamiento: al cerrar la pestaña no queda nada.

## Jugar en local

Abre `index.html` en el navegador. No hace falta servidor.

## Desplegar en GitHub Pages

1. Sube el contenido del repositorio a la rama `main`.
2. En GitHub, entra en **Settings → Pages**.
3. En **Build and deployment → Source**, elige **Deploy from a branch**.
4. Selecciona la rama **main** y la carpeta **/ (root)**, y pulsa **Save**.
5. En uno o dos minutos estará en `https://<usuario>.github.io/<repositorio>/`.

Todas las rutas son relativas, así que funciona en un subdirectorio.

## Reglas que aplica el juego

- **Impostores:** hasta la mitad de los jugadores menos uno, con un máximo de 3. Con 3 jugadores esa fórmula da 0, así que se juega con 1.

  | Jugadores | Impostores como máximo |
  | --- | --- |
  | 3 a 5 | 1 |
  | 6 y 7 | 2 |
  | 8 a 12 | 3 |

- **Varios impostores:** hay que cazarlos a todos, uno por ronda. Cada impostor expulsado puede intentar adivinar la palabra. Si acierta, ganan los impostores. Si falla, deja la partida y se abre otro debate.
- **Expulsar a un inocente** da la victoria a los impostores.
- **Votación:** secreta (el móvil pasa por todos y nadie puede votarse a sí mismo) o a mano alzada (se marca a la persona más votada).
- **Empate:** se vota de nuevo solo entre los empatados. Si se repite, también se puede decidir al azar.
- **Adivinar:** no importan tildes, mayúsculas, signos, espacios ni el artículo inicial. Algunas palabras aceptan sinónimos (móvil o celular).
- **Palabras:** no se repite ninguna en la sesión hasta agotar las categorías elegidas.

## Estructura

```
index.html          Página y diálogo de salida
assets/img/         Fondos, logo, cartas, personajes e iconos
css/styles.css      Estilos
js/words.js         Categorías, palabras, pistas y sinónimos
js/game.js          Reglas: funciones puras y máquina de estados, sin DOM
js/app.js           Pantallas, eventos, temporizador y sonido
tests/game.test.js  Pruebas de las reglas
```

El estado solo cambia con `Game.reduce(state, action, categories, rng)`, y cada pantalla tiene su función en `SCREENS` (`js/app.js`).

Se usan scripts clásicos en lugar de `type="module"` porque los navegadores bloquean los módulos al abrir un archivo local.

### Añadir palabras

En `js/words.js`, cada entrada es `["Palabra", "Pista", "Sinónimo opcional", ...]`. Para añadir una categoría, copia un bloque y dale un `id` nuevo: aparecerá sola en la configuración. La prueba del banco exige 30 palabras por categoría y ninguna repetida.

## Pruebas

Con Node 20 o posterior, sin instalar nada:

```
node --test
```

## Casos límite comprobados

Con pruebas automáticas de las reglas:

- 3 jugadores: reparto, votación y final completos.
- Empate a tres, desempate solo entre empatados, empate repetido y sorteo.
- Nombres vacíos, con espacios o duplicados, también si solo cambian las mayúsculas o si chocan con un nombre ya numerado.
- Impostores máximos de 3 a 12 jugadores, y ajuste al reducir jugadores.
- 8 jugadores con 3 impostores hasta cazarlos a todos.
- Intentos vacíos, con tildes, mayúsculas, artículo o sinónimo.
- Categoría agotada sin repetir la última palabra.
- Ninguna categoría elegida: no se puede empezar.
- Acciones fuera de su pantalla: se ignoran.

En navegador (Chromium):

- Partidas completas de 3 y de 12 jugadores, sin errores de consola.
- Doble toque en «Ocultar y pasar»: no revela el rol siguiente.
- Cambiar de app con el rol a la vista: se tapa.
- Pantalla de 320 px con nombres largos y caracteres HTML, y todas las palabras dentro de la tarjeta.
- Móvil en horizontal, movimiento reducido e inicio con teclado.
- Fin del temporizador con aviso, pausa, y confirmación al salir o recargar.
- Servido desde un subdirectorio y abierto como archivo local.

## Mejoras futuras

- **PWA:** manifiesto y service worker para instalarlo y jugar sin conexión.
- **Modo online:** una sala con código y cada jugador en su móvil. Necesita un servidor.
- **Más categorías:** música, marcas, personajes o packs por país, y palabras propias escritas antes de la partida.
- **Marcador:** puntos por jugador a lo largo de la sesión.
- **Variante con palabra parecida:** el impostor recibe otra palabra y no sabe que lo es.
