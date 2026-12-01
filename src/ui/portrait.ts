import { buildBody } from '../render3d/bodies';
import type { Genome } from '../sim';

/**
 * A still picture of a body, drawn on a 2D canvas from the same particles the
 * world uses. Seen from above and a little to one side, head up, at rest.
 */
export function drawPortrait(
  ctx: CanvasRenderingContext2D,
  genome: Genome,
  cx: number,
  cy: number,
  radius: number,
  options: { particles?: number; dead?: boolean } = {},
): void {
  const body = buildBody(genome, options.particles ?? 3000);
  const n = body.size.length;
  const tilt = 0.4;
  const xs = new Float32Array(n);
  const ys = new Float32Array(n);
  let reach = 0.001;
  let midX = 0;
  let midY = 0;
  for (let i = 0; i < n; i++) {
    const x = body.rest[i * 3];
    const y = body.rest[i * 3 + 1];
    const z = body.rest[i * 3 + 2];
    xs[i] = z;
    ys[i] = -x * Math.cos(tilt) - y * Math.sin(tilt);
    midX += xs[i] / n;
    midY += ys[i] / n;
  }
  // Fit the body to the space, ignoring the few farthest points of its dust.
  const far: number[] = [];
  for (let i = 0; i < n; i++) far.push(Math.hypot(xs[i] - midX, ys[i] - midY));
  far.sort((a, b) => a - b);
  reach = far[Math.floor(n * 0.97)] || 1;
  const scale = radius / reach;
  const dot = Math.max(0.5, radius / 190);

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < n; i++) {
    const size = body.size[i];
    let r = body.color[i * 3];
    let g = body.color[i * 3 + 1];
    let b = body.color[i * 3 + 2];
    if (options.dead) {
      // The dead are shown in the colour of the ground they went into.
      const light = (r + g + b) / 3;
      r = r * 0.35 + 0.92 * light * 0.65;
      g = g * 0.35 + 0.74 * light * 0.65;
      b = b * 0.35 + 0.42 * light * 0.65;
    }
    ctx.fillStyle = `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${0.22 + 0.55 * Math.min(1, size)})`;
    ctx.beginPath();
    ctx.arc(cx + (xs[i] - midX) * scale, cy + (ys[i] - midY) * scale, dot * (0.7 + 0.9 * Math.min(1.6, size)), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}
