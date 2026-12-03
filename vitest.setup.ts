// Tests run in plain Node, which has no canvas APIs. The icon modules
// build Path2D objects at import time, so provide an inert stand-in.
class Path2DStub {
  addPath(): void {}
  arc(): void {}
  arcTo(): void {}
  bezierCurveTo(): void {}
  closePath(): void {}
  ellipse(): void {}
  lineTo(): void {}
  moveTo(): void {}
  quadraticCurveTo(): void {}
  rect(): void {}
  roundRect(): void {}
}

if (typeof globalThis.Path2D === 'undefined') {
  (globalThis as unknown as { Path2D: unknown }).Path2D = Path2DStub;
}
