/** Round country flags, one for each currency the app knows. Each is painted
 * on a square from -1 to 1 and cropped to a circle. Fine detail (the Mexican
 * eagle, the Hong Kong flower) is simplified to what reads at badge size. */

type Ctx = CanvasRenderingContext2D;
type Paint = (g: Ctx) => void;

function rect(g: Ctx, color: string, x: number, y: number, w: number, h: number): void {
  g.fillStyle = color;
  g.fillRect(x, y, w, h);
}

function disc(g: Ctx, color: string, x: number, y: number, r: number): void {
  g.fillStyle = color;
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
}

function poly(g: Ctx, color: string, points: [number, number][]): void {
  g.fillStyle = color;
  g.beginPath();
  points.forEach(([x, y], i) => (i === 0 ? g.moveTo(x, y) : g.lineTo(x, y)));
  g.closePath();
  g.fill();
}

function line(g: Ctx, color: string, width: number, points: [number, number][]): void {
  g.strokeStyle = color;
  g.lineWidth = width;
  g.lineCap = 'butt';
  g.lineJoin = 'miter';
  g.beginPath();
  points.forEach(([x, y], i) => (i === 0 ? g.moveTo(x, y) : g.lineTo(x, y)));
  g.stroke();
}

/** `turn` rotates it; 0 points up. */
function star(g: Ctx, color: string, x: number, y: number, r: number, turn = 0, points = 5, inner = 0.382): void {
  poly(
    g,
    color,
    Array.from({ length: points * 2 }, (_, i): [number, number] => {
      const a = turn - Math.PI / 2 + (i * Math.PI) / points;
      const d = i % 2 === 0 ? r : r * inner;
      return [x + Math.cos(a) * d, y + Math.sin(a) * d];
    }),
  );
}

/** Equal horizontal stripes, top to bottom. */
function stripes(g: Ctx, colors: string[]): void {
  colors.forEach((c, i) => rect(g, c, -1, -1 + (i * 2) / colors.length, 2, 2 / colors.length + 0.01));
}

/** Equal vertical bands, hoist to fly. */
function bands(g: Ctx, colors: string[]): void {
  colors.forEach((c, i) => rect(g, c, -1 + (i * 2) / colors.length, -1, 2 / colors.length + 0.01, 2));
}

const unionJack: Paint = (g) => {
  const blue = '#012169';
  const red = '#c8102e';
  rect(g, blue, -1, -1, 2, 2);
  line(g, '#ffffff', 0.4, [[-1, -1], [1, 1]]);
  line(g, '#ffffff', 0.4, [[1, -1], [-1, 1]]);
  // The red diagonals sit off-center, turning the same way in each arm.
  for (let arm = 0; arm < 4; arm++) {
    g.save();
    g.rotate((arm * Math.PI) / 2);
    line(g, red, 0.133, [[-0.047, 0.047], [-1.047, -0.953]]);
    g.restore();
  }
  rect(g, '#ffffff', -0.33, -1, 0.66, 2);
  rect(g, '#ffffff', -1, -0.33, 2, 0.66);
  rect(g, red, -0.2, -1, 0.4, 2);
  rect(g, red, -1, -0.2, 2, 0.4);
};

/** The Union Jack in the top hoist quarter. */
function canton(g: Ctx): void {
  g.save();
  g.translate(-0.5, -0.5);
  g.scale(0.5, 0.5);
  g.beginPath();
  g.rect(-1, -1, 2, 2);
  g.clip();
  unionJack(g);
  g.restore();
}

function crescent(g: Ctx, color: string, ground: string, x: number, y: number, r: number, shift: number): void {
  disc(g, color, x, y, r);
  disc(g, ground, x + shift, y, r * 0.8);
}

const FLAGS = {
  Us: { name: 'United States', paint: (g: Ctx) => {
    stripes(g, Array.from({ length: 13 }, (_, i) => (i % 2 ? '#ffffff' : '#b22234')));
    rect(g, '#3c3b6e', -1, -1, 1.1, 14 / 13);
    for (let row = 0; row < 4; row++) for (let col = 0; col < 4; col++) star(g, '#ffffff', -0.76 + col * 0.24, -0.76 + row * 0.23, 0.085);
  } },
  Ph: { name: 'Philippines', paint: (g: Ctx) => {
    stripes(g, ['#0038a8', '#ce1126']);
    poly(g, '#ffffff', [[-1, -1], [0.45, 0], [-1, 1]]);
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      line(g, '#fcd116', 0.07, [[-0.45, 0], [-0.45 + Math.cos(a) * 0.33, Math.sin(a) * 0.33]]);
    }
    disc(g, '#fcd116', -0.45, 0, 0.18);
    star(g, '#fcd116', -0.7, -0.56, 0.12);
    star(g, '#fcd116', -0.7, 0.56, 0.12);
    star(g, '#fcd116', 0.17, 0, 0.12);
  } },
  Eu: { name: 'European Union', paint: (g: Ctx) => {
    rect(g, '#003399', -1, -1, 2, 2);
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6;
      star(g, '#ffcc00', Math.sin(a) * 0.6, -Math.cos(a) * 0.6, 0.13);
    }
  } },
  Gb: { name: 'United Kingdom', paint: unionJack },
  Jp: { name: 'Japan', paint: (g: Ctx) => {
    rect(g, '#ffffff', -1, -1, 2, 2);
    disc(g, '#bc002d', 0, 0, 0.58);
  } },
  Cn: { name: 'China', paint: (g: Ctx) => {
    rect(g, '#de2910', -1, -1, 2, 2);
    star(g, '#ffde00', -0.42, -0.3, 0.36);
    for (const [x, y] of [[0.02, -0.66], [0.24, -0.42], [0.24, -0.12], [0.02, 0.1]] as const) star(g, '#ffde00', x, y, 0.12);
  } },
  Ch: { name: 'Switzerland', paint: (g: Ctx) => {
    rect(g, '#da291c', -1, -1, 2, 2);
    rect(g, '#ffffff', -0.2, -0.62, 0.4, 1.24);
    rect(g, '#ffffff', -0.62, -0.2, 1.24, 0.4);
  } },
  Au: { name: 'Australia', paint: (g: Ctx) => {
    rect(g, '#012169', -1, -1, 2, 2);
    canton(g);
    star(g, '#ffffff', -0.45, 0.45, 0.28, 0, 7, 0.45);
    for (const [x, y] of [[0.46, -0.58], [0.46, 0.58], [0.2, -0.08], [0.74, -0.2]] as const) star(g, '#ffffff', x, y, 0.14, 0, 7, 0.45);
    star(g, '#ffffff', 0.58, 0.14, 0.08);
  } },
  Nz: { name: 'New Zealand', paint: (g: Ctx) => {
    rect(g, '#012169', -1, -1, 2, 2);
    canton(g);
    for (const [x, y, r] of [[0.46, -0.5, 0.14], [0.2, -0.02, 0.15], [0.72, -0.12, 0.13], [0.46, 0.55, 0.17]] as const) {
      star(g, '#ffffff', x, y, r * 1.35);
      star(g, '#c8102e', x, y, r);
    }
  } },
  Ca: { name: 'Canada', paint: (g: Ctx) => {
    rect(g, '#ffffff', -1, -1, 2, 2);
    rect(g, '#d80621', -1, -1, 0.46, 2);
    rect(g, '#d80621', 0.54, -1, 0.46, 2);
    const half: [number, number][] = [[0.1, -0.38], [0.23, -0.44], [0.18, -0.1], [0.34, -0.28], [0.38, -0.18], [0.52, -0.21], [0.44, 0.04], [0.52, 0.08], [0.24, 0.3], [0.28, 0.4], [0.03, 0.36], [0.04, 0.62]];
    poly(g, '#d80621', [[0, -0.58], ...half, ...half.map(([x, y]): [number, number] => [-x, y]).reverse()]);
  } },
  Hk: { name: 'Hong Kong', paint: (g: Ctx) => {
    rect(g, '#de2910', -1, -1, 2, 2);
    for (let i = 0; i < 5; i++) {
      g.save();
      g.rotate((i * Math.PI * 2) / 5);
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.moveTo(0, 0);
      g.bezierCurveTo(-0.3, -0.18, -0.34, -0.68, 0.06, -0.7);
      g.bezierCurveTo(0.3, -0.66, -0.02, -0.46, 0.1, -0.2);
      g.closePath();
      g.fill();
      star(g, '#de2910', -0.07, -0.42, 0.065);
      g.restore();
    }
  } },
  Sg: { name: 'Singapore', paint: (g: Ctx) => {
    stripes(g, ['#ed2939', '#ffffff']);
    crescent(g, '#ffffff', '#ed2939', -0.42, -0.46, 0.34, 0.14);
    for (let i = 0; i < 5; i++) {
      const a = (i * Math.PI * 2) / 5;
      star(g, '#ffffff', -0.08 + Math.sin(a) * 0.2, -0.46 - Math.cos(a) * 0.2, 0.085);
    }
  } },
  Th: { name: 'Thailand', paint: (g: Ctx) => stripes(g, ['#a51931', '#f4f5f8', '#2d2a4a', '#2d2a4a', '#f4f5f8', '#a51931']) },
  Kr: { name: 'South Korea', paint: (g: Ctx) => {
    rect(g, '#ffffff', -1, -1, 2, 2);
    const tilt = Math.atan(2 / 3);
    g.save();
    g.rotate(tilt);
    disc(g, '#0047a0', 0, 0, 0.46);
    g.fillStyle = '#cd2e3a';
    g.beginPath();
    g.arc(0, 0, 0.46, Math.PI, 0);
    g.fill();
    disc(g, '#cd2e3a', -0.23, 0, 0.23);
    disc(g, '#0047a0', 0.23, 0, 0.23);
    g.restore();
    // The four trigrams; true = a broken bar.
    const trigrams: [number, boolean[]][] = [
      [Math.PI + tilt, [false, false, false]],
      [-tilt, [true, false, true]],
      [Math.PI - tilt, [false, true, false]],
      [tilt, [true, true, true]],
    ];
    for (const [angle, bars] of trigrams) {
      g.save();
      g.rotate(angle);
      bars.forEach((broken, i) => {
        const x = 0.62 + i * 0.11;
        if (broken) {
          rect(g, '#000000', x, -0.2, 0.07, 0.18);
          rect(g, '#000000', x, 0.02, 0.07, 0.18);
        } else rect(g, '#000000', x, -0.2, 0.07, 0.4);
      });
      g.restore();
    }
  } },
  In: { name: 'India', paint: (g: Ctx) => {
    stripes(g, ['#ff9933', '#ffffff', '#138808']);
    g.strokeStyle = '#000080';
    g.lineWidth = 0.06;
    g.beginPath();
    g.arc(0, 0, 0.27, 0, Math.PI * 2);
    g.stroke();
    for (let i = 0; i < 24; i++) {
      const a = (i * Math.PI) / 12;
      line(g, '#000080', 0.022, [[0, 0], [Math.cos(a) * 0.27, Math.sin(a) * 0.27]]);
    }
    disc(g, '#000080', 0, 0, 0.06);
  } },
  Id: { name: 'Indonesia', paint: (g: Ctx) => stripes(g, ['#ce1126', '#ffffff']) },
  My: { name: 'Malaysia', paint: (g: Ctx) => {
    stripes(g, Array.from({ length: 14 }, (_, i) => (i % 2 ? '#ffffff' : '#cc0001')));
    rect(g, '#010066', -1, -1, 1.35, 8 / 7);
    crescent(g, '#ffcc00', '#010066', -0.5, -0.43, 0.34, 0.13);
    star(g, '#ffcc00', -0.1, -0.43, 0.27, 0, 14, 0.45);
  } },
  Vn: { name: 'Vietnam', paint: (g: Ctx) => {
    rect(g, '#da251d', -1, -1, 2, 2);
    star(g, '#ffff00', 0, 0.02, 0.62);
  } },
  Br: { name: 'Brazil', paint: (g: Ctx) => {
    rect(g, '#009c3b', -1, -1, 2, 2);
    poly(g, '#ffdf00', [[-0.88, 0], [0, -0.66], [0.88, 0], [0, 0.66]]);
    disc(g, '#002776', 0, 0, 0.38);
    g.save();
    g.beginPath();
    g.arc(0, 0, 0.38, 0, Math.PI * 2);
    g.clip();
    g.strokeStyle = '#ffffff';
    g.lineWidth = 0.09;
    g.beginPath();
    g.arc(-0.14, 0.72, 0.74, -Math.PI * 0.78, -Math.PI * 0.2);
    g.stroke();
    g.restore();
  } },
  Mx: { name: 'Mexico', paint: (g: Ctx) => {
    bands(g, ['#006847', '#ffffff', '#ce1126']);
    g.strokeStyle = '#4a7c2f';
    g.lineWidth = 0.07;
    g.beginPath();
    g.arc(0, 0, 0.27, Math.PI * 0.1, Math.PI * 0.9);
    g.stroke();
    poly(g, '#8c5a2b', [[-0.24, -0.1], [-0.08, -0.08], [0, -0.24], [0.14, -0.2], [0.08, -0.1], [0.24, -0.14], [0.13, 0.12], [-0.1, 0.12]]);
  } },
  Za: { name: 'South Africa', paint: (g: Ctx) => {
    stripes(g, ['#e03c31', '#001489']);
    for (const [color, width] of [['#ffffff', 0.68], ['#007749', 0.42]] as const) {
      line(g, color, width, [[-1, -1], [0, 0], [1.1, 0]]);
      line(g, color, width, [[-1, 1], [0, 0]]);
    }
    poly(g, '#ffb81c', [[-1, -0.66], [-0.34, 0], [-1, 0.66]]);
    poly(g, '#000000', [[-1, -0.5], [-0.5, 0], [-1, 0.5]]);
  } },
  Tr: { name: 'Turkey', paint: (g: Ctx) => {
    rect(g, '#e30a17', -1, -1, 2, 2);
    crescent(g, '#ffffff', '#e30a17', -0.2, 0, 0.48, 0.12);
    star(g, '#ffffff', 0.4, 0, 0.24, -Math.PI / 2);
  } },
  Ru: { name: 'Russia', paint: (g: Ctx) => stripes(g, ['#ffffff', '#0039a6', '#d52b1e']) },
  Il: { name: 'Israel', paint: (g: Ctx) => {
    rect(g, '#ffffff', -1, -1, 2, 2);
    rect(g, '#0038b8', -1, -0.68, 2, 0.18);
    rect(g, '#0038b8', -1, 0.5, 2, 0.18);
    for (const turn of [0, Math.PI]) {
      const corner = (i: number): [number, number] => {
        const a = turn - Math.PI / 2 + (i * Math.PI * 2) / 3;
        return [Math.cos(a) * 0.35, Math.sin(a) * 0.35];
      };
      line(g, '#0038b8', 0.075, [corner(0), corner(1), corner(2), corner(0), corner(1)]);
    }
  } },
  Ng: { name: 'Nigeria', paint: (g: Ctx) => bands(g, ['#008751', '#ffffff', '#008751']) },
  Ae: { name: 'United Arab Emirates', paint: (g: Ctx) => {
    stripes(g, ['#00732f', '#ffffff', '#000000']);
    rect(g, '#ff0000', -1, -1, 0.55, 2);
  } },
  Sa: { name: 'Saudi Arabia', paint: (g: Ctx) => {
    rect(g, '#006c35', -1, -1, 2, 2);
    // Drawn at 100x and scaled down: fonts under 1px do not render.
    g.save();
    g.scale(0.01, 0.01);
    g.fillStyle = '#ffffff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '700 30px "Segoe UI", Tahoma, sans-serif';
    g.fillText('لا إله إلا الله', 0, -30);
    g.fillText('محمد رسول الله', 0, 6);
    g.restore();
    line(g, '#ffffff', 0.08, [[-0.58, 0.42], [0.5, 0.42]]);
    line(g, '#ffffff', 0.08, [[0.38, 0.3], [0.38, 0.54]]);
  } },
  Pl: { name: 'Poland', paint: (g: Ctx) => stripes(g, ['#ffffff', '#dc143c']) },
  Se: { name: 'Sweden', paint: (g: Ctx) => {
    rect(g, '#006aa7', -1, -1, 2, 2);
    rect(g, '#fecc00', -0.46, -1, 0.34, 2);
    rect(g, '#fecc00', -1, -0.17, 2, 0.34);
  } },
} satisfies Record<string, { name: string; paint: Paint }>;

type Country = keyof typeof FLAGS;
export type FlagIconKey = `flag${Country}`;

const countries = Object.keys(FLAGS) as Country[];
export const FLAG_KEYS: FlagIconKey[] = countries.map((c) => `flag${c}` as FlagIconKey);

function table<T>(value: (country: Country) => T): Record<FlagIconKey, T> {
  return Object.fromEntries(countries.map((c) => [`flag${c}`, value(c)])) as Record<FlagIconKey, T>;
}

export const flagDrawFns = table((c) => (ctx: Ctx, cx: number, cy: number, size: number): void => {
  // A little wider than other glyphs, so a flag fills its badge.
  const r = size * 0.6;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(r, r);
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, 1, 0, Math.PI * 2);
  ctx.clip();
  FLAGS[c].paint(ctx);
  ctx.restore();
  // A faint rim, so a white flag still has an edge on a white badge.
  ctx.strokeStyle = 'rgba(0,0,0,0.22)';
  ctx.lineWidth = 0.05;
  ctx.beginPath();
  ctx.arc(0, 0, 1, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
});
export const flagColors = table(() => '#1f2430');
export const flagLabels = table((c) => `Flag ${FLAGS[c].name}`);
