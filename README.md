# Bloom Burst

A chain-reaction garden puzzle. Every drop of water adds a petal to a bud. At four petals the flower bursts and flings a petal up, down, left and right. Each one lands on the first bud in its path, which can make that one burst too. Set off chains and clear the whole garden.

![Bloom Burst](docs/screenshot.png)

## Modes

- **Puzzle gardens:** 26 hand-shaped beds (hearts, rings, islands, a hedge maze, a snail shell) from 6×6 to 10×10. Clear every bud before the water runs out. Match the gardener's best for 3 stars, or beat it. Undo and restart any time.
- **Endless garden:** start with 8 drops. A chain of 4 or more bursts earns extra drops, and clearing a garden gives a bonus and a fresh bed. Keep going as long as you can.

Petals fly over empty soil and gaps, but stones block them.

## How it's made

- TypeScript and an HTML canvas, built with [Vite](https://vite.dev). No libraries.
- `src/sim.ts` holds the rules. `scripts/make-levels.ts` (`npm run levels`) makes the puzzle gardens: it fills each bed with random buds, then uses an exact search (up to 3 drops) or a beam search to find the gardener's best, keeping boards that match the target difficulty.
- Sounds are made in code with the Web Audio API. Stars and best scores are saved with `localStorage`.
- Made with AI (Claude) for [Tinkerbin](https://tinkerbin.co.uk).

## Licence

MIT
