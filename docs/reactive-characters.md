# Reactive characters

Characters that change with the money on the board: **neutral**, **happy**, **worried**, **sad**.

## Using them

- INSERT tab → **Characters / Figures**: drag the Investor, Saver, Founder or Sentiment gauge onto a node to attach it, or onto empty canvas to place it free. (The older cartoon Trader and Piggy bank are still in the Properties picker.)
- The figures are pencil on a light board and chalk on a dark one. Inside a node's badge they are framed from the knees up; turn the badge off to show the whole figure.
- A node's Properties → **Reactive character**: pick or import one, set mood, size and badge.
- A free character follows nothing until you pick a node under **Reacts to** (or set its mood by hand).

## What Auto reacts to

| Node | Happy | Worried | Sad |
| --- | --- | --- | --- |
| Account / Yield | money comes in; balance at its goal (own goal, or a wired Progress Graph's) | a payout is waiting; under 25% of the most it has held | zero after being funded, or overdrawn |
| Debt | the amount owed goes down | the amount owed goes up | overdue |
| Market Agent | equity 2%+ above its start | equity 2%+ below, or price within 15% of the margin call | margin call, liquidated, equity gone |
| Order Book | price 2%+ above the open | price 2%+ below | price 20%+ below |

Other nodes react to the first of these wired to them. Gains and setbacks show for about 1.8 seconds of running time; standing conditions last as long as they are true.

## Overriding

Priority: **mood picked in Properties** > **Command wire** > **Auto**.

For a voiceover cue: Time → Sensor → Command → the node. Pick a `Mood: …` verb on the Command; *Hold while the condition is true* or *Switch once and keep it*. A Command can target an Account, Yield, Debt, Sink, Order Book, Market Agent, Gate or Source.

## Making your own SVG

Start from [reactive-svg-example.svg](reactive-svg-example.svg).

```xml
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 262">
  <!-- shared artwork: drawn in every mood -->
  <g id="state-neutral">…</g>
  <g id="state-happy">…</g>
  <g id="state-worried">…</g>
  <g id="state-sad">…</g>
</svg>
```

- A layer is any element (normally a `<g>`) with an `id`, `data-name` or `inkscape:label` of `state-happy`, or `data-state="happy"`. So naming layers `state-happy` etc. in Figma, Illustrator or Inkscape works.
- Layers may be hidden in your editor; the one being shown is unhidden. Hide with the layer's own `display`/`visibility`/`style`, not a CSS class.
- To follow the board theme, draw lines with `currentColor` and use the exact colour `#fdfcf8` for fills that should hide what is behind them. Other colours stay as they are.
- Draw each figure standing on the bottom edge: motion pivots there.
- Give the file a `viewBox`. Leave a little headroom for the happy bounce.
- A missing layer borrows the closest: sad → worried → neutral, worried → sad → neutral, happy → neutral.
- The file is loaded as an image: scripts, SVG/CSS animation timing, web fonts and links to other files won't be reliable. Embed what you use. The movement comes from FluxBoard.

Separate files work too: import each, then choose one per mood under **Picture per mood** (PNGs allowed).

Imported pictures live in the app-wide library, not inside the project file.
