/**
 * A 2D camera over a world that wraps at its edges.
 *
 * `x`, `y` is the world point at the centre of the view. At `zoom` 1 the view
 * is as wide as the world; at 8 it shows an eighth of that. The view has the
 * shape of the window, so on a wide screen it is a band across the world, not
 * the whole square. The world has no edges, so nothing is lost by that.
 *
 * The camera eases towards its targets, so every cut is a glide. Once it has
 * caught up with a moving subject it locks on and stays exactly with it.
 */
export class Camera {
  x: number;
  y: number;
  zoom = 1;
  targetX: number;
  targetY: number;
  targetZoom = 1;
  /** Higher is snappier. Roughly: fraction of the remaining distance covered per second. */
  ease = 2.2;
  /** Width / height of the view. Set from the window every frame. */
  aspect = 1;
  /** True once the camera has caught up with the subject it is tracking. */
  private locked = false;

  static readonly MAX_ZOOM = 10;

  /** The furthest out the camera goes: the view never shows the same place twice. */
  get minZoom(): number {
    return Math.max(1, 1 / this.aspect);
  }

  private clampZoom(zoom: number): number {
    return Math.min(Camera.MAX_ZOOM, Math.max(this.minZoom, zoom));
  }

  constructor(readonly size: number) {
    this.x = this.targetX = size / 2;
    this.y = this.targetY = size / 2;
  }

  /** Shortest signed distance from a to b along one axis of the wrapping world. */
  delta(from: number, to: number): number {
    let d = (to - from) % this.size;
    if (d > this.size / 2) d -= this.size;
    else if (d < -this.size / 2) d += this.size;
    return d;
  }

  private wrap(v: number): number {
    const r = v % this.size;
    return r < 0 ? r + this.size : r;
  }

  /** Glide to a place. */
  lookAt(x: number, y: number, zoom?: number): void {
    this.locked = false;
    this.targetX = this.wrap(x);
    this.targetY = this.wrap(y);
    if (zoom !== undefined) this.targetZoom = this.clampZoom(zoom);
  }

  /** Follow something that moves. Call every frame with its position. */
  track(x: number, y: number, zoom?: number): void {
    this.targetX = this.wrap(x);
    this.targetY = this.wrap(y);
    if (zoom !== undefined) this.targetZoom = this.clampZoom(zoom);
    if (this.locked) {
      this.x = this.targetX;
      this.y = this.targetY;
    }
  }

  /** Stop following; the camera stays where it is. */
  release(): void {
    this.locked = false;
  }

  setTargetZoom(zoom: number): void {
    this.targetZoom = this.clampZoom(zoom);
  }

  /** Moves without easing. For the first frame and for dragging. */
  jumpTo(x: number, y: number, zoom = this.zoom): void {
    this.x = this.targetX = this.wrap(x);
    this.y = this.targetY = this.wrap(y);
    this.zoom = this.targetZoom = this.clampZoom(zoom);
    this.locked = false;
  }

  update(dtSeconds: number): void {
    const k = 1 - Math.exp(-this.ease * Math.min(dtSeconds, 0.1));
    this.targetZoom = this.clampZoom(this.targetZoom);
    this.x = this.wrap(this.x + this.delta(this.x, this.targetX) * k);
    this.y = this.wrap(this.y + this.delta(this.y, this.targetY) * k);
    const off = Math.hypot(this.delta(this.x, this.targetX), this.delta(this.y, this.targetY));
    if (off < this.spanX * 0.02) this.locked = true;
    // Zoom eases in log space so that 1 -> 2 takes as long as 4 -> 8.
    this.zoom *= Math.exp(Math.log(this.targetZoom / this.zoom) * k);
  }

  /** World units across the view. */
  get spanX(): number {
    return this.size / this.zoom;
  }
  /** World units down the view. */
  get spanY(): number {
    return this.spanX / this.aspect;
  }

  /** A world point as a fraction of the view: (0, 0) top-left, (1, 1) bottom-right. Can fall outside. */
  toView(x: number, y: number): [number, number] {
    return [this.delta(this.x, x) / this.spanX + 0.5, this.delta(this.y, y) / this.spanY + 0.5];
  }

  /** A view fraction back to a world point. */
  toWorld(u: number, v: number): [number, number] {
    return [this.wrap(this.x + (u - 0.5) * this.spanX), this.wrap(this.y + (v - 0.5) * this.spanY)];
  }

  /** Zooms by `factor` while keeping the world point under view fraction (u, v) where it is. */
  zoomAt(u: number, v: number, factor: number): void {
    const [wx, wy] = this.toWorld(u, v);
    const zoom = this.clampZoom(this.zoom * factor);
    const spanX = this.size / zoom;
    this.jumpTo(wx - (u - 0.5) * spanX, wy - ((v - 0.5) * spanX) / this.aspect, zoom);
  }
}
