# FluxBoard reference (script & storyboard)

From the code on branch `feat/sim-speed-cues`, 2026-12-08, including the new tank node.

Liquid and stacked cost tanks are the `tank` node (section 1). There is no AutoCAD path style; for a schematic look use `edgeSkin.style: "trace"` + `routeKind: "pcb"` + `canvasBackground: "white"`, `"blueprint"` or `"dark"`.

---

## 1. Recent Upgrades & New Features

None of the chamber features has a new cue action. A chamber accepts only `do:wipe` and `do:reset`.

### Tank: `kind: "tank"`
Rises as packets arrive, drains as it sends packets out. Height eases over about 300 ms.

| `config` | Meaning (default) |
|---|---|
| `tankMode` | `liquid` (glass beaker) or `stacked` (colour slices per `itemType`) (`liquid`) |
| `title` | label above the tank |
| `capacity` | top of the scale, in units (100); a full tank refuses packets |
| `initialLevel` | starting fill (0) |
| `unitLabel` | readout unit: `"$"` goes before the number, `"¢"`, `"mL"` after |
| `unitPerItem` | units one non-money packet adds (1); a money packet adds its value |
| `drainEvery` | seconds between packets sent out, `0` = hold (1) |
| `drainAmount` | units per packet sent out (`unitPerItem`) |
| `fillColor` | liquid colour, and the starting fill (`#10b981`) |
| `segmentColors` | `{itemType: hex}`; key order is the stack order, bottom first |
| `showRuler` | tick marks (true) |
| `silhouetteIcon` | stacked only: a drawn id such as `egg` or `bread`, filled with the same slices |
| `numberStyle.countMode` | `odometer`, `diminish` or `instant` (`odometer`) |

Default slice colours: `opex` `#1e3a8a`, `transport` `#06b6d4`, `feeds` `#d946ef`, `vaccines` `#22c55e`, `wastage` `#eab308`, `markup` `#ef4444`. Draining takes from the top slice first. Outlines are dark slate on light boards, light on dark ones.

Cues: `do:level` (with `value`, in units), `do:pop`, `do:pop-hold`, `do:wipe` (clears packets on its paths), `do:reset` (back to `initialLevel`).

```json
{ "id": "cost", "kind": "tank", "config": { "tankMode": "stacked", "capacity": 80, "unitLabel": "¢", "silhouetteIcon": "egg", "segmentColors": { "opex": "#1e3a8a", "feeds": "#d946ef" } } }
{ "id": "c1", "atSec": 6, "target": "cost", "action": "do:level", "value": 45 }
```

### Chambers: `kind: "station"`
| `sector` | Default rule | Needs worker |
|---|---|---|
| `residential` | money 100 → money 100 (home of one worker) | no |
| `commercial` | 1 goods → money 100 | yes |
| `industrial` | 2 goods → 1 `product` | yes |
| `office`, `payroll` | money 100 → money 100 | yes |
| `agricultural` | nothing → 1 `crop` | yes |
| `storage` | holds items | no |
| `elevator` | lift shaft for stacked rooms | no |

Config: `sector`, `takes`/`gives` (`nothing`\|`money`\|`goods`), `takeQty`, `giveQty` (money in whole units), `giveItem`, `needsWorker`, `workSec`, `tasks` (homes only: chamber ids the worker visits, in order), `doorStyle` (`sliding`\|`swing`), `itemIcon`, `currencyLabel`. Storage adds `capacity` (default 20) and `accepts` (`any`\|`goods`\|`crop`\|`product`\|`money`).

```json
{ "id": "store", "kind": "station", "config": { "sector": "storage", "capacity": 20, "accepts": "crop" } }
{ "id": "home", "kind": "station", "config": { "sector": "residential", "tasks": ["farm", "fac"], "doorStyle": "swing" } }
```

### Other recent additions
- **Workers and paths:** annotation `kind: "walkway"`; workers walk it between chamber positions. `walkway`: `points`, `people`, `style` (`picto`\|`line`), `height`, `pace`, `surface` (`standard`, `sidewalk`, `crosswalk`, `queue`), `bothWays`, `showInVideo`.
- **Office scene:** annotation `kind: "office"`; `office`: `desks`, `workSec`, `height`, `title`.
- **Buildings:** rooms other than agricultural snap together (up to 4 wide, 4 floors) and move as one.
- **SkyCity:** `settings.skyCity: true`, or the SkyCity template.
- **Two-lane routes:** the second edge carries `"laneOf": "<first edge id>"`.
- **Route icons:** `crop` = wheat, `box`/`goods` = crate, `product` = gear, money = bill. Override with `edgeSkin.itemIcon` or the chamber's `itemIcon`.
- **People packs:** `picto-` and `line-` + `stand`, `walk`, `sit`, `think`.
- **Node sounds:** `nodeSkin.<id>.sound` (`pop`, `chime`, `cash`, `bubble`, `tap`, `morse`), `soundVolume`; settings `nodeSounds`, `nodeSoundVolume`, `nodeSoundFollowCamera`, `nodeSoundUnderVoice`.
- **Transition sounds:** settings `sceneSound` (`off` default, `whoosh`, `chime`, `click`), `sceneSoundVolume` (0..1, default 0.7); a scene's `muteTransition: true` silences its change. Ducked by `nodeSoundUnderVoice`.
- **Currency exchange:** `kind: "fx"`, cues `do:rate` and `do:break`.
- **Glow flows:** `edgeSkin.style: "glow"`.
- **Number effects:** cues `do:pop`, `do:pop-hold`; `numberStyle.countMode` (`instant`\|`diminish`\|`odometer`).
- **Earlier recent:** speed cues, wipe/fire cues, agree/disagree gestures, circle callouts, timed image/GIF/video overlays, smart camera scenes, safe-zone guide, fast offline MP4 export.

---

## 2. All Node Types (`kind`)

Money amounts in config are whole units. Common money fields: `currencyLabel`, `itemType`, `showTokenValue`. Per-output maps are keyed by source port number (`"0"`, `"2"`).

| `kind` | Does | `config` |
|---|---|---|
| `source` | Spawns items | `cooldown`, `itemType`, `spawnLimitEnabled`, `spawnLimit`, `burst`, `burstMax`, `randomSeed` |
| `distributor` | Splits items | `mode` (`roundRobin`\|`weighted`\|`broadcast`), `weights` |
| `merger` | Joins flows | none |
| `sorter` | Routes by type | `rules` [`{itemType, outputPort}`], `defaultPort`, `unmatchedPolicy` (`drop` or hold) |
| `mixer` | Combines inputs | `recipe` {port: type}, `outputType`, `outputPort`, `bufferCapacity` |
| `buffer` | Queues (silo) | `capacity`, `overflowPolicy` (`block`, otherwise spills), `overflowPort`, `outputPort` |
| `sink` | Consumes | none |
| `gate` | Valve | `manualOpen` |
| `sensor` | Watches, signals | `metric` (`queueLength`, `count`, `timeValue`, `spawnedCount`, `price`, `tradedUnits`, `marginCall`), `comparator` (`gte`,`lte`,`gt`,`lt`,`eq`), `threshold` |
| `command` | Acts on a signal | `verb`, `duration` (`latch`\|`pulse`) |
| `counter` | Counts passing items | none to set |
| `transform` | Renames item type | `inputType`, `outputType` |
| `time` | Timer | `mode` (`countdown`\|`countup`), `duration` |
| `operation` | Add / subtract two readings | `operation` (`add`\|`subtract`), `portA`, `portB` |
| `salary` | Pays periodically | `amount`, `periodPreset` (`weekly`\|`semimonthly`\|`monthly`\|`custom`), `customDays`, `startDay`, `firstPayday` (`now`\|`later`\|`period`), `payDay`, `burst` |
| `allocator` | Splits money by weight | `weights` |
| `deductive` | Fixed amount per output | `amounts` |
| `account` | Holds balance, pays out | `schedules` {port: `{kind: "every"\|"monthday", days, day, monthDays, amount, amounts}`}, `payoutOrder` (`independent` or strict), `allowOverdraft`, `overdraftLimit` |
| `yield` | Earns interest | `rate`, `rateInput` (`monthly`, else annual), `withdrawMode` (`amount`\|`percent`\|`all`), `withdrawAmount`, `withdrawPercent` |
| `price` | Turns objects into money | `price`, `defaultPrice`, `prices` {type: n}, `inputType` |
| `debt` | Loan | `loanAmount`, `rate`, `rateInput`, `termMonths`, `lendAtStart` |
| `fx` | Currency exchange | `base`, `quote`, `rate`, `mode` (`set`\|`pressure`\|`peg`), `stepPct`, `reserves`, `breakJumpPct`, `sides` {edge id: `base`\|`quote`}, `baseItemType`, `quoteItemType` |
| `agent` | Trader | `role` (`retail`,`trader`,`company`,`noise`,`dumper`,`whale`), `behavior` (`buyer`,`seller`,`trend`,`value`,`maker`,`noise`,`dump`,`pump`), `mode` (`manual`\|`auto`), `startCash`, `startShares`, `orderQty`, `periodTicks`, `restLevels`, `restSides`, `spreadPct`, `targetPrice`, `bandPct`, `trendPct`, `lookbackTicks`, `startAfter`, `maxTurns`, `maintenancePct` |
| `desk` | Trading desk | none |
| `orderbook` | Market chart + ladder | `title`, `symbol`, `startPrice`, `chartStyle` (`candles`\|`line`), `candleTicks`, `cardView` (`ladder`\|`both`), `ladderStyle` (`blocks`\|`bars`), `ladderLayout` (`vertical`\|`horizontal`), `showDepth`, `cardWidth`, `cardHeight`, `cardSide`, `pace`, `slowPace`, `simulator`, `simIntensity`, `seed`, `signalShock`, `shockUnits`, `itemUnits` |
| `progress` | Balance graph | `title`, `chartStyle` (`passbook`\|`flow`\|`line`\|`bar`), `windowDays`, `flowPeriod`, `format`, `currencySymbol`, `showTotal`, `seriesStyles` |
| `station` | Chamber | see section 1 |
| `tank` | Liquid or stacked level | see section 1 |

`currencyLabel`: dollar, peso, euro, pound, yen, yuan, franc, aud, nzd, cad, hkd, sgd, baht, won, rupee, rupiah, ringgit, dong, real, mxn, rand, lira, ruble, shekel, naira, dirham, riyal, zloty, krona.

---

## 3. Edges, Packets & Styling

**Edge (logic):** `source`, `target`, `sourcePort`, `targetPort`, `flowRate`, `active`, `speedLocked` + `lockedSpeed`, `edgeKind` (`item`\|`signal`\|`dock`), `twoWay` (refused items return), `exchange` {`itemType`, `count`}, `laneOf`.

**Shape (`edgeGeometry`):** `routeKind` `"pcb"` (angled circuit trace) or `"arc"`; omit for bezier. Also `bow`, `sourceAnchor`, `targetAnchor`, `interiorPoints`, `segmentBows`. Chamber routes attach to ceiling ports and route themselves.

**Look (`edgeSkin`):** `style` = `transparent`, `conveyor`, `glassTube`, `trace`, `glow`, `copper` (applied automatically to signal wires). Also `color`, `strokeWidth`, `itemOrientation` (`static`\|`parallel`\|`circling`), `spinSpeed`, `itemIcon`, `glowLook` (`bright`\|`crisp`), `glowGuide`.

**Packet types (`itemType` / `itemIcon`):**
- Basic: `item` (dot), `goods`, `services`, `money`, `coin-<currency>`
- Papers: `coin`, `bill`, `paper`, `contract`
- Livestock and food: `cattle`, `pig`, `chicken`, `fish`, `rice`, `bread`, `fruit`, `vegetable`, `egg`
- Commodities and fuel: `wheat`, `coffee`, `oil`, `cookingOil`, `petrol`, `gas`, `coal`
- Metals: `gold`, `silver`, `copper`, `steel`, `minerals`, `diamond`, `lithium`
- Goods: `crate`, `gear`, `clothing`, `phone`, `car`
- Services: `repair`, `health`, `delivery`, `lesson`
- People: `picto-stand|walk|sit|think`, `line-stand|walk|sit|think`

**Custom `objectTypes`:** `{id, name, shape: circle|square|triangle|icon|<drawn id>, size, color, icon}`.

**`settings.canvasBackground`:** `white`, `dark`, `blueprint`, `blackboard`, `greenscreen`.

**Node icons** (`nodeSkin.<id>.icon`) include `bank`, `buildings`, `factory`, `house`, `farm`, `person`, `worker`, `piggyBank`, `moneyStack`, `envelope`, and animated `machineGear`, `machinePress`, `machineConveyor`, `machineFurnace`, `machineSmokestack`, `machineDrill`, `machineRobotArm`, `machineMixer`, `machineTank`, `machinePump`, `machineFan`, `machineCrane`.

**Characters** (`nodeSkin.<id>.character.character`): `builtin-picto-*`, `builtin-line-*`, `builtin-architectural-*`, `builtin-editorial-*` and `builtin-studio-*` (people; studio presets `builtin-studio-stand` (investor), `-analyst`, `-founder`, `-saver`; editorial presets `builtin-editorial-stand` (borrower), `-banker`, `-worker`, `-advisor`), `builtin-company`, `builtin-bank`, `builtin-exchange`, `builtin-gauge`.

**Character actions** (jointed figures only: `builtin-picto-*`, `builtin-line-*`): `idle`, `walk`, `run`, `jump`, `dance`, `celebrate`, `think`, `point`. Priority: Timeline cue, then Camera Scene, then the character's default, then the mood's posture. The default and `facing` (`left`\|`right`) sit beside `mood` (`nodeSkin.<id>.character` or an annotation's `reactive`); a node's badge also takes `fullBody` (walk, run, jump and dance show the whole body without it). A Camera Scene sets one with `layout.actions.<node id or a:annotation id>`. Annotations of kind `custom` take `motion` (living motion), as nodes do.

**Figure look** (opt-in, `look: { ink, top, bottom, hands, feet, depth, outfit, role, hair, wash, persona, skin, hairColor }`; colours `#rrggbb`; `outfit` is `casual`, `commuter` or `analyst` and applies to architectural figures, `role` (`borrower`, `banker`, `worker`, `advisor`), `hair` (`sidePart`, `crop`, `ponytail`, `bun`) and `wash` to editorial figures, `persona` (`investor`, `analyst`, `founder`, `saver`), `top`, `bottom`, `skin`, `hairColor` and `hair` to studio figures, `ink` to all four, the rest to pictograms. Walkway `style` is `picto`, `line`, `architectural`, `editorial` or `studio`; object shapes include `architectural-*`, `editorial-*` and `studio-*` with poses `stand/walk/sit/think`): on a character (beside `mood`), a walkway (`walkway.look`) or a `picto-*`, `architectural-*`, `editorial-*` or `studio-*` object type (`objectTypes[].look`, whose `color` is the ink).

**Annotations:** `kind` = `text`, `icon`, `custom`, `calendar`, `callout`, `media`, `walkway`, `office`. Text: `anchorMode` (`board`\|`screen`\|`world`), `screenPreset` (`top`\|`center`\|`bottom-third`), `timing` (`always`\|`timeline`), `startTimeSec`, `endTimeSec`, `animIn` (`none`\|`fade`\|`typewriter`\|`slide`\|`pop`\|`zoom`), `animDir` (slide only: `bottom` default, `top`, `left`, `right`), `animExit` (`stay`\|`animate`\|`cut`), `bindNodeId`, `numberStyle`. Media frames (`kind: frame`) take the same `timing`, `animIn` (no `typewriter`), `animDir`, `animExit`, `animDurationMs`, `animDelayMs`; text and frames can follow camera scenes with `sceneIds` instead of start/end times.

---

## 4. Timeline Cues & Camera

`cues`: `[{ "id", "atSec", "target", "action", "value"? }]`
`target`: a node id, `a:<annotation id>`, `e:<edge id>`, `@all` or `@sim`.

| `action` | Target |
|---|---|
| `power:on`, `power:off` | source, salary, account, yield, debt |
| `do:emit`, `do:burst` (3 items) | source, salary, account |
| `do:wipe` | any node, `e:` path, `@all` |
| `do:reset` (wipe + balance 0; tank: back to `initialLevel`) | any node |
| `do:level` (needs `value`) | tank |
| `speed:0.1`, `0.2`, `0.25`, `0.5`, `1`, `2`, `3`, `4`, `5` | `@sim` |
| `mood:auto`, `neutral`, `happy`, `worried`, `sad` | node or annotation with a character |
| `gesture:agree`, `gesture:disagree` | same |
| `do:idle`, `do:walk`, `do:run`, `do:jump`, `do:dance`, `do:celebrate`, `do:think`, `do:point` (optional `durationMs`, default 3000) | node or annotation with a jointed figure |
| `do:pop`, `do:pop-hold` | counter, buffer, time, operation, salary, account, yield, debt, progress, orderbook, agent, fx, tank, text |
| `do:rate` (needs `value`), `do:break` | fx |
| `view:ladder`, `view:both`, `style:blocks`, `style:bars`, `layout:vertical`, `layout:horizontal`, `pace:slow`, `pace:normal`, `auto:on`, `auto:off`, `do:step` | orderbook |
| `do:buy`, `do:sell`, `do:step`, `auto:on`, `auto:off` | agent |
| `do:reveal`, `do:hide` | any node, `a:` annotation, `e:` path |
| `do:cascade` | node (draws what is hidden downstream of it) |

Only `do:level` and `do:rate` take a `value`. No cue sets an account balance.

```json
"cues": [
  { "id": "c1", "atSec": 2, "target": "pay", "action": "do:emit" },
  { "id": "c2", "atSec": 5, "target": "@sim", "action": "speed:0.5" },
  { "id": "c3", "atSec": 8, "target": "bank", "action": "mood:worried" },
  { "id": "c4", "atSec": 12, "target": "fx1", "action": "do:rate", "value": 150 }
]
```

**Reveal and hide.** Set `"initiallyHidden": true` on a node, edge or annotation to keep it off the board until a cue shows it (absent = shown). For a two-lane route, set it on the outgoing lane.

| Field on a reveal cue | Default |
|---|---|
| `durationMs` | 450 (`do:hide`: 300) |
| `easing`: `linear`, `easeIn`, `easeOut`, `easeInOut` | `easeOut` (`do:hide`: `easeInOut`) |
| `edgeDelayMs` (cascade): node shown to its routes starting | 120 |
| `nodePopDelayMs` (cascade): route arriving to the node popping in | 0 |
| `glowTip`: light on the drawing end of a route | true |

A route draws from its source; a node or annotation pops 0 → 1.06 → 1 while fading in. This changes only what is drawn: the sim runs hidden things too, so pair a reveal with `power:on` if money should not move before it. A build without these actions drops the cues when it loads a project.

**`command` node verbs** (signal-driven, not timeline): gate `open`/`close`; source `activate`/`deactivate`/`reset`; agent `trigger`/`buy`/`sell`/`autoOn`/`autoOff`; orderbook also `shock`/`slowOn`/`slowOff`; moods `moodHappy`/`moodNeutral`/`moodWorried`/`moodSad`/`moodAuto`.

**`cameraScenes`:** `{id, name, x, y, zoom, transitionKind: instant|smooth, transitionSpeed: slow|normal|fast (900/500/250 ms), delayMs, mode}`

| `mode` | Settings |
|---|---|
| `static` | none |
| `glide` | `glide`: `zoomPct` (-60 to 150), `panXPct`, `panYPct` |
| `focus` | `focus`: `nodeIds`, `padding`, `maxZoom`, `spotlight`, `dim` |
| `follow` | `follow`: `source` {`kind`: `edge`\|`node`, `id`}, `smoothing` (`tight`\|`smooth`\|`loose`), `rideOn` |

```json
{ "id": "s1", "name": "Push in", "x": 0, "y": 0, "zoom": 1.5, "transitionKind": "smooth", "transitionSpeed": "normal", "delayMs": 3000, "mode": "focus", "focus": { "nodeIds": ["store"], "spotlight": true } }
```
