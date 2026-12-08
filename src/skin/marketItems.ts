/** Things that are traded: livestock, food, commodities, goods and services.
 * Each is a white silhouette on a colored tile, so it reads when tiny and a
 * tile is never mistaken for a round coin. Pictures are painted on a square
 * from -1 to 1; `bg` is the tile's color, for cut-outs. */
import { darkenHex, roundRectPath } from './canvasUtil';

type Ctx = CanvasRenderingContext2D;
type Paint = (g: Ctx, bg: string) => void;

function box(g: Ctx, x: number, y: number, w: number, h: number, r = 0): void {
  roundRectPath(g, x, y, w, h, r);
  g.fill();
}

function oval(g: Ctx, x: number, y: number, rx: number, ry: number, turn = 0): void {
  g.beginPath();
  g.ellipse(x, y, rx, ry, turn, 0, Math.PI * 2);
  g.fill();
}

function poly(g: Ctx, points: [number, number][]): void {
  g.beginPath();
  points.forEach(([x, y], i) => (i === 0 ? g.moveTo(x, y) : g.lineTo(x, y)));
  g.closePath();
  g.fill();
}

function line(g: Ctx, width: number, points: [number, number][]): void {
  g.lineWidth = width;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.beginPath();
  points.forEach(([x, y], i) => (i === 0 ? g.moveTo(x, y) : g.lineTo(x, y)));
  g.stroke();
}

/** Paints in the tile's color, to cut a detail out of a silhouette. */
function cut(g: Ctx, bg: string, paint: () => void): void {
  g.save();
  g.fillStyle = bg;
  g.strokeStyle = bg;
  paint();
  g.restore();
}

/** A short mark pressed into a silhouette. Drawn at 100x and scaled down:
 * fonts under 1px do not render. */
function stamp(g: Ctx, color: string, text: string): void {
  g.save();
  g.scale(0.01, 0.01);
  g.fillStyle = color;
  g.font = '800 66px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 0, 6);
  g.restore();
}

export const MARKET_ITEMS = {
  cattle: { name: 'Cattle', group: 'Livestock', color: '#8a5a3b', paint: (g: Ctx, bg: string) => {
    box(g, -0.74, -0.34, 1.28, 0.72, 0.14);
    for (const x of [-0.72, -0.48, 0.12, 0.36]) box(g, x, 0.24, 0.17, 0.52, 0.04);
    oval(g, -0.17, 0.4, 0.2, 0.15);
    // A broad, low head with a muzzle, and horns that curve up and out.
    box(g, 0.42, -0.5, 0.46, 0.5, 0.14);
    box(g, 0.5, -0.12, 0.44, 0.28, 0.12);
    line(g, 0.11, [[0.52, -0.46], [0.34, -0.56], [0.32, -0.8]]);
    line(g, 0.11, [[0.76, -0.46], [0.94, -0.56], [0.96, -0.8]]);
    line(g, 0.09, [[-0.72, -0.26], [-0.9, -0.06], [-0.9, 0.36]]);
    oval(g, -0.9, 0.46, 0.09, 0.14);
    cut(g, bg, () => {
      oval(g, 0.62, -0.3, 0.055, 0.055);
      oval(g, -0.34, -0.08, 0.2, 0.15, -0.3);
    });
  } },
  pig: { name: 'Pig', group: 'Livestock', color: '#c2577a', paint: (g: Ctx, bg: string) => {
    oval(g, -0.1, 0.02, 0.68, 0.46);
    oval(g, 0.52, -0.1, 0.34, 0.32);
    box(g, 0.74, -0.14, 0.22, 0.26, 0.08);
    poly(g, [[0.34, -0.34], [0.42, -0.66], [0.64, -0.38]]);
    for (const x of [-0.58, -0.32, 0.12, 0.36]) box(g, x, 0.3, 0.17, 0.36, 0.05);
    line(g, 0.09, [[-0.76, -0.08], [-0.92, -0.22], [-0.86, -0.38]]);
    cut(g, bg, () => oval(g, 0.6, -0.16, 0.055, 0.055));
  } },
  chicken: { name: 'Chicken', group: 'Livestock', color: '#d9772b', paint: (g: Ctx, bg: string) => {
    oval(g, -0.08, 0.1, 0.55, 0.42);
    poly(g, [[-0.45, -0.1], [-0.92, -0.5], [-0.8, 0.14]]);
    oval(g, 0.4, -0.34, 0.27, 0.27);
    poly(g, [[0.62, -0.42], [0.96, -0.3], [0.62, -0.2]]);
    for (const x of [0.24, 0.4, 0.54]) oval(g, x, -0.62, 0.1, 0.12);
    line(g, 0.1, [[-0.12, 0.48], [-0.12, 0.78], [0.06, 0.78]]);
    line(g, 0.1, [[0.16, 0.46], [0.18, 0.78], [0.36, 0.78]]);
    cut(g, bg, () => oval(g, 0.46, -0.38, 0.055, 0.055));
  } },
  fish: { name: 'Fish', group: 'Livestock', color: '#1f7a9c', paint: (g: Ctx, bg: string) => {
    g.beginPath();
    g.moveTo(0.9, 0);
    g.bezierCurveTo(0.45, -0.7, -0.25, -0.62, -0.5, -0.06);
    g.lineTo(-0.92, -0.48);
    g.lineTo(-0.92, 0.48);
    g.lineTo(-0.5, 0.06);
    g.bezierCurveTo(-0.25, 0.62, 0.45, 0.7, 0.9, 0);
    g.fill();
    cut(g, bg, () => {
      oval(g, 0.5, -0.1, 0.09, 0.09);
      line(g, 0.07, [[0.24, -0.26], [0.14, 0], [0.24, 0.26]]);
    });
  } },
  rice: { name: 'Rice', group: 'Food', color: '#9a7b4f', paint: (g: Ctx, bg: string) => {
    g.beginPath();
    g.moveTo(-0.34, -0.42);
    g.bezierCurveTo(-0.92, 0.1, -0.84, 0.82, -0.5, 0.8);
    g.lineTo(0.5, 0.8);
    g.bezierCurveTo(0.84, 0.82, 0.92, 0.1, 0.34, -0.42);
    g.closePath();
    g.fill();
    poly(g, [[-0.26, -0.46], [-0.46, -0.84], [0, -0.68], [0.46, -0.84], [0.26, -0.46]]);
    cut(g, bg, () => {
      line(g, 0.09, [[-0.34, -0.45], [0.34, -0.45]]);
      for (const [x, y, t] of [[-0.18, 0.16, -0.6], [0.2, 0.12, 0.6], [0, 0.42, 0]] as const) oval(g, x, y, 0.08, 0.18, t);
    });
  } },
  bread: { name: 'Bread', group: 'Food', color: '#b9722d', paint: (g: Ctx, bg: string) => {
    g.beginPath();
    g.moveTo(-0.7, 0.62);
    g.lineTo(-0.7, -0.02);
    g.bezierCurveTo(-1.05, -0.4, -0.62, -0.7, 0, -0.68);
    g.bezierCurveTo(0.62, -0.7, 1.05, -0.4, 0.7, -0.02);
    g.lineTo(0.7, 0.62);
    g.closePath();
    g.fill();
    cut(g, bg, () => {
      for (const x of [-0.34, 0.04, 0.42]) line(g, 0.1, [[x, -0.42], [x - 0.18, -0.08]]);
    });
  } },
  fruit: { name: 'Fruit', group: 'Food', color: '#c0392b', paint: (g: Ctx) => {
    g.beginPath();
    g.moveTo(0, -0.34);
    g.bezierCurveTo(0.9, -0.76, 1, 0.5, 0.38, 0.76);
    g.bezierCurveTo(0.2, 0.84, 0.12, 0.68, 0, 0.7);
    g.bezierCurveTo(-0.12, 0.68, -0.2, 0.84, -0.38, 0.76);
    g.bezierCurveTo(-1, 0.5, -0.9, -0.76, 0, -0.34);
    g.fill();
    line(g, 0.11, [[0, -0.36], [0.06, -0.8]]);
    oval(g, 0.34, -0.68, 0.26, 0.13, -0.5);
  } },
  vegetable: { name: 'Vegetables', group: 'Food', color: '#3e8e41', paint: (g: Ctx, bg: string) => {
    for (const [x, y, r] of [[-0.44, -0.18, 0.36], [0.44, -0.18, 0.36], [0, -0.42, 0.42]] as const) oval(g, x, y, r, r);
    poly(g, [[-0.42, -0.04], [0.42, -0.04], [0.16, 0.8], [-0.16, 0.8]]);
    cut(g, bg, () => {
      line(g, 0.07, [[0, 0.4], [0, -0.12]]);
      line(g, 0.07, [[0, 0.2], [-0.2, -0.08]]);
      line(g, 0.07, [[0, 0.2], [0.2, -0.08]]);
    });
  } },
  egg: { name: 'Eggs', group: 'Food', color: '#c9981f', paint: (g: Ctx) => {
    oval(g, -0.38, 0.14, 0.4, 0.54, -0.2);
    oval(g, 0.4, 0.06, 0.4, 0.54, 0.24);
  } },
  wheat: { name: 'Wheat', group: 'Commodities', color: '#b8860b', paint: (g: Ctx) => {
    line(g, 0.1, [[0, 0.86], [0, -0.5]]);
    for (const y of [-0.34, 0, 0.34]) {
      oval(g, -0.27, y, 0.13, 0.28, -0.72);
      oval(g, 0.27, y, 0.13, 0.28, 0.72);
    }
    oval(g, 0, -0.66, 0.13, 0.27);
  } },
  oil: { name: 'Crude oil', group: 'Oil & fuel', color: '#55647a', paint: (g: Ctx, bg: string) => {
    box(g, -0.58, -0.8, 1.16, 1.6, 0.18);
    cut(g, bg, () => {
      line(g, 0.09, [[-0.58, -0.44], [0.58, -0.44]]);
      line(g, 0.09, [[-0.58, 0.46], [0.58, 0.46]]);
      g.beginPath();
      g.moveTo(0, -0.28);
      g.bezierCurveTo(0.4, 0.14, 0.26, 0.34, 0, 0.34);
      g.bezierCurveTo(-0.26, 0.34, -0.4, 0.14, 0, -0.28);
      g.fill();
    });
  } },
  gold: { name: 'Gold', group: 'Metals & minerals', color: '#a97c0f', paint: (g: Ctx) => {
    const bar = (x: number, y: number) => poly(g, [[x - 0.43, y + 0.24], [x - 0.27, y - 0.24], [x + 0.27, y - 0.24], [x + 0.43, y + 0.24]]);
    bar(-0.46, 0.4);
    bar(0.46, 0.4);
    bar(0, -0.18);
  } },
  coffee: { name: 'Coffee', group: 'Commodities', color: '#5d4037', paint: (g: Ctx, bg: string) => {
    oval(g, 0, 0, 0.54, 0.8, 0.55);
    cut(g, bg, () => {
      g.lineWidth = 0.13;
      g.beginPath();
      g.moveTo(0.4, -0.62);
      g.bezierCurveTo(-0.28, -0.2, 0.28, 0.2, -0.4, 0.62);
      g.stroke();
    });
  } },
  cookingOil: { name: 'Cooking oil', group: 'Oil & fuel', color: '#a8860a', paint: (g: Ctx, bg: string) => {
    box(g, -0.2, -0.9, 0.4, 0.2, 0.05);
    poly(g, [[-0.16, -0.72], [0.16, -0.72], [0.5, -0.28], [-0.5, -0.28]]);
    box(g, -0.5, -0.34, 1, 1.2, 0.2);
    cut(g, bg, () => {
      g.beginPath();
      g.moveTo(0, -0.1);
      g.bezierCurveTo(0.42, 0.4, 0.28, 0.62, 0, 0.62);
      g.bezierCurveTo(-0.28, 0.62, -0.42, 0.4, 0, -0.1);
      g.fill();
    });
  } },
  petrol: { name: 'Petrol / diesel', group: 'Oil & fuel', color: '#b8452e', paint: (g: Ctx, bg: string) => {
    poly(g, [[-0.66, -0.42], [-0.28, -0.8], [0.66, -0.8], [0.66, 0.84], [-0.66, 0.84]]);
    cut(g, bg, () => {
      box(g, -0.12, -0.62, 0.56, 0.2, 0.08);
      line(g, 0.13, [[-0.36, -0.14], [0.36, 0.56]]);
      line(g, 0.13, [[0.36, -0.14], [-0.36, 0.56]]);
    });
  } },
  gas: { name: 'Natural gas', group: 'Oil & fuel', color: '#1f6fb2', paint: (g: Ctx, bg: string) => {
    g.beginPath();
    g.moveTo(0.04, -0.9);
    g.bezierCurveTo(0.1, -0.4, 0.78, -0.12, 0.68, 0.34);
    g.bezierCurveTo(0.62, 0.96, -0.62, 0.96, -0.68, 0.34);
    g.bezierCurveTo(-0.72, 0, -0.44, -0.22, -0.36, -0.36);
    g.bezierCurveTo(-0.3, -0.14, -0.18, -0.06, -0.08, -0.06);
    g.bezierCurveTo(-0.28, -0.38, -0.22, -0.68, 0.04, -0.9);
    g.fill();
    cut(g, bg, () => {
      g.beginPath();
      g.moveTo(0.02, 0.1);
      g.bezierCurveTo(0.42, 0.46, 0.28, 0.72, 0, 0.72);
      g.bezierCurveTo(-0.28, 0.72, -0.36, 0.44, 0.02, 0.1);
      g.fill();
    });
  } },
  coal: { name: 'Coal', group: 'Oil & fuel', color: '#6b6560', paint: (g: Ctx, bg: string) => {
    g.fillStyle = '#17181b';
    poly(g, [[-0.92, 0.66], [-0.74, 0.08], [-0.3, -0.08], [-0.02, 0.4], [-0.2, 0.72]]);
    poly(g, [[0, 0.72], [0.06, 0.18], [0.52, -0.04], [0.92, 0.34], [0.8, 0.72]]);
    poly(g, [[-0.38, -0.14], [-0.2, -0.66], [0.3, -0.76], [0.56, -0.3], [0.1, 0.1]]);
    cut(g, bg, () => {
      line(g, 0.06, [[-0.18, -0.4], [0.18, -0.52]]);
      line(g, 0.06, [[-0.66, 0.3], [-0.38, 0.18]]);
      line(g, 0.06, [[0.26, 0.28], [0.58, 0.22]]);
    });
  } },
  silver: { name: 'Silver', group: 'Metals & minerals', color: '#7d8794', paint: (g: Ctx, bg: string) => {
    poly(g, [[-0.94, 0.52], [-0.62, -0.52], [0.62, -0.52], [0.94, 0.52]]);
    stamp(g, bg, 'Ag');
  } },
  copper: { name: 'Copper', group: 'Metals & minerals', color: '#b8662f', paint: (g: Ctx) => {
    g.lineWidth = 0.17;
    for (const x of [-0.46, -0.08, 0.3]) {
      g.beginPath();
      g.ellipse(x, 0, 0.25, 0.66, 0.2, 0, Math.PI * 2);
      g.stroke();
    }
    line(g, 0.17, [[0.52, 0.5], [0.92, 0.5]]);
  } },
  steel: { name: 'Iron / steel', group: 'Metals & minerals', color: '#4d6176', paint: (g: Ctx) => {
    poly(g, [[-0.78, -0.76], [0.78, -0.76], [0.78, -0.42], [0.2, -0.42], [0.2, 0.42], [0.78, 0.42], [0.78, 0.76], [-0.78, 0.76], [-0.78, 0.42], [-0.2, 0.42], [-0.2, -0.42], [-0.78, -0.42]]);
  } },
  minerals: { name: 'Minerals', group: 'Metals & minerals', color: '#6a4c9c', paint: (g: Ctx, bg: string) => {
    poly(g, [[-0.3, 0.7], [-0.3, -0.44], [0, -0.88], [0.3, -0.44], [0.3, 0.7]]);
    poly(g, [[-0.38, 0.7], [-0.88, -0.02], [-0.84, -0.4], [-0.52, -0.2], [-0.38, 0.1]]);
    poly(g, [[0.38, 0.7], [0.38, 0.06], [0.6, -0.26], [0.9, -0.2], [0.84, 0.18]]);
    box(g, -0.8, 0.7, 1.6, 0.16, 0.06);
    cut(g, bg, () => line(g, 0.06, [[0, -0.8], [0, 0.62]]));
  } },
  diamond: { name: 'Diamonds', group: 'Metals & minerals', color: '#17859a', paint: (g: Ctx, bg: string) => {
    poly(g, [[-0.5, -0.62], [0.5, -0.62], [0.92, -0.14], [0, 0.8], [-0.92, -0.14]]);
    cut(g, bg, () => {
      line(g, 0.07, [[-0.9, -0.14], [0.9, -0.14]]);
      line(g, 0.07, [[-0.24, -0.6], [-0.4, -0.14], [0, 0.74], [0.4, -0.14], [0.24, -0.6]]);
    });
  } },
  lithium: { name: 'Lithium (battery)', group: 'Metals & minerals', color: '#2e8b6a', paint: (g: Ctx, bg: string) => {
    box(g, -0.22, -0.9, 0.44, 0.22, 0.05);
    box(g, -0.52, -0.72, 1.04, 1.6, 0.16);
    cut(g, bg, () => poly(g, [[0.12, -0.46], [-0.28, 0.14], [-0.02, 0.14], [-0.14, 0.64], [0.3, -0.04], [0.04, -0.04]]));
  } },
  crate: { name: 'Crate (goods)', group: 'Goods', color: '#a8641c', paint: (g: Ctx, bg: string) => {
    box(g, -0.72, -0.72, 1.44, 1.44, 0.08);
    cut(g, bg, () => {
      g.fillRect(-0.5, -0.5, 1, 1);
    });
    line(g, 0.17, [[-0.52, 0.52], [0.52, -0.52]]);
    line(g, 0.17, [[-0.52, -0.52], [0.52, 0.52]]);
  } },
  gear: { name: 'Gear (product)', group: 'Goods', color: '#47688c', paint: (g: Ctx, bg: string) => {
    g.save();
    for (let i = 0; i < 4; i++) {
      box(g, -0.17, -0.88, 0.34, 1.76, 0.07);
      g.rotate(Math.PI / 4);
    }
    g.restore();
    oval(g, 0, 0, 0.6, 0.6);
    cut(g, bg, () => oval(g, 0, 0, 0.26, 0.26));
  } },
  clothing: { name: 'Clothing', group: 'Goods', color: '#4f5bb5', paint: (g: Ctx) => {
    poly(g, [[-0.3, -0.72], [-0.92, -0.38], [-0.68, 0.06], [-0.46, -0.06], [-0.46, 0.76], [0.46, 0.76], [0.46, -0.06], [0.68, 0.06], [0.92, -0.38], [0.3, -0.72], [0, -0.48]]);
  } },
  phone: { name: 'Electronics', group: 'Goods', color: '#2f6f8f', paint: (g: Ctx, bg: string) => {
    box(g, -0.46, -0.86, 0.92, 1.72, 0.18);
    cut(g, bg, () => {
      g.fillRect(-0.31, -0.62, 0.62, 1.12);
      oval(g, 0, 0.68, 0.09, 0.09);
    });
  } },
  car: { name: 'Vehicle', group: 'Goods', color: '#a23b3b', paint: (g: Ctx, bg: string) => {
    poly(g, [[-0.56, -0.06], [-0.34, -0.5], [0.32, -0.5], [0.6, -0.06]]);
    box(g, -0.9, -0.1, 1.8, 0.52, 0.18);
    for (const x of [-0.48, 0.48]) {
      cut(g, bg, () => oval(g, x, 0.42, 0.28, 0.28));
      oval(g, x, 0.42, 0.19, 0.19);
    }
    cut(g, bg, () => poly(g, [[-0.4, -0.1], [-0.26, -0.37], [0.24, -0.37], [0.42, -0.1]]));
  } },
  repair: { name: 'Repair work', group: 'Services', color: '#6d43c0', paint: (g: Ctx, bg: string) => {
    line(g, 0.32, [[-0.56, 0.56], [0.2, -0.2]]);
    oval(g, 0.36, -0.36, 0.42, 0.42);
    cut(g, bg, () => poly(g, [[0.34, -0.5], [0.72, -0.92], [0.94, -0.68], [0.5, -0.32]]));
  } },
  health: { name: 'Health care', group: 'Services', color: '#0f8a7e', paint: (g: Ctx) => {
    box(g, -0.26, -0.78, 0.52, 1.56, 0.08);
    box(g, -0.78, -0.26, 1.56, 0.52, 0.08);
  } },
  delivery: { name: 'Delivery', group: 'Services', color: '#2c64b8', paint: (g: Ctx, bg: string) => {
    box(g, -0.94, -0.52, 1.14, 0.92, 0.08);
    poly(g, [[0.28, -0.22], [0.66, -0.22], [0.94, 0.12], [0.94, 0.4], [0.28, 0.4]]);
    for (const x of [-0.52, 0.54]) {
      cut(g, bg, () => oval(g, x, 0.44, 0.28, 0.28));
      oval(g, x, 0.44, 0.19, 0.19);
    }
  } },
  lesson: { name: 'Education', group: 'Services', color: '#8e3f8e', paint: (g: Ctx) => {
    poly(g, [[0, -0.6], [0.96, -0.18], [0, 0.24], [-0.96, -0.18]]);
    poly(g, [[-0.5, 0.14], [0, 0.38], [0.5, 0.14], [0.5, 0.56], [0, 0.76], [-0.5, 0.56]]);
    line(g, 0.1, [[0.8, -0.1], [0.8, 0.52]]);
  } },
} satisfies Record<string, { name: string; group: string; color: string; paint: Paint }>;

export type MarketShape = keyof typeof MARKET_ITEMS;
export const MARKET_SHAPES = Object.keys(MARKET_ITEMS) as MarketShape[];

export function drawMarketItem(ctx: Ctx, shape: MarketShape, r: number, color: string): void {
  const half = r * 1.3;
  roundRectPath(ctx, -half, -half, half * 2, half * 2, r * 0.5);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = Math.max(1, r * 0.13);
  ctx.strokeStyle = darkenHex(color, 0.35);
  ctx.stroke();
  ctx.save();
  ctx.scale(r * 0.98, r * 0.98);
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#ffffff';
  MARKET_ITEMS[shape].paint(ctx, color);
  ctx.restore();
}
