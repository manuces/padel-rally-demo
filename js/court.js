// Court geometry and wall materials. World units are metres.
// x: 0..10 across the court, y: 0..20 along it (side 0 = near, y < 10), z: height.

export const W = 10;
export const L = 20;
export const NET_Y = 10;
export const BALL_R = 0.033;
export const WAIST = 1.0;          // max contact height for an underarm serve
export const SERVICE_LINE = 6.95;  // distance from the net

export const sideOf = (y) => (y < NET_Y ? 0 : 1);

// Net sags in the middle: 0.88 m at the centre, 0.92 m at the posts.
export function netHeight(x) {
  const t = (x - W / 2) / (W / 2);
  return 0.88 + 0.04 * t * t;
}

// Back walls: 3 m of glass with 1 m of wire mesh on top. Above that the ball is out.
export function backWallMat(z) {
  return z < 3 ? 'glass' : z < 4 ? 'mesh' : null;
}

// Side walls: glass near the back walls (3 m, then a 2 m step), mesh in the middle.
export const SIDE_SEGMENTS = [
  { y0: 0, y1: 2, glass: 3, top: 4 },
  { y0: 2, y1: 4, glass: 2, top: 3 },
  { y0: 4, y1: 16, glass: 0, top: 3 },
  { y0: 16, y1: 18, glass: 2, top: 3 },
  { y0: 18, y1: 20, glass: 3, top: 4 },
];

export function sideWallMat(y, z) {
  const seg = SIDE_SEGMENTS.find((s) => y >= s.y0 && y < s.y1) || SIDE_SEGMENTS[y < NET_Y ? 0 : 4];
  return z < seg.glass ? 'glass' : z < seg.top ? 'mesh' : null;
}

// Does the server stand on the high-x half? Side 0 faces +y, so its right is +x.
export const serverHalfHigh = (side, fromRight) => (side === 0 ? fromRight : !fromRight);

// Diagonally opposite service box for a serve.
export function serviceBox(server, fromRight) {
  const high = !serverHalfHigh(server, fromRight);
  const x0 = high ? W / 2 : 0;
  const x1 = high ? W : W / 2;
  const y0 = server === 0 ? NET_Y : NET_Y - SERVICE_LINE;
  const y1 = server === 0 ? NET_Y + SERVICE_LINE : NET_Y;
  return { x0, x1, y0, y1 };
}

// Lines are in: allow the ball radius.
export const inBox = (b, x, y) =>
  x >= b.x0 - BALL_R && x <= b.x1 + BALL_R && y >= b.y0 - BALL_R && y <= b.y1 + BALL_R;
