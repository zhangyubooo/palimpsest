import type { Camera } from '../render/camera';
import type { Organism, SimConfig, World } from '../sim';

/**
 * The director moves the camera when nobody else is. It cycles through a
 * few kinds of shot so that the piece can be left running, or recorded:
 *
 *   wide     the whole world
 *   elder    close on the oldest living body, to be there when it dies
 *   crowd    a middle distance over the busiest neighbourhood
 *   newborn  close on the youngest body
 *
 * It only ever sets camera targets; the camera's own easing makes the moves.
 */
type Shot = 'wide' | 'elder' | 'crowd' | 'newborn';
const ORDER: Shot[] = ['wide', 'elder', 'crowd', 'newborn'];
const SECONDS: Record<Shot, number> = { wide: 9, elder: 16, crowd: 10, newborn: 10 };

export class Director {
  private index = -1;
  private until = 0;
  private subjectId: number | null = null;
  /** Where the subject was last seen, so the camera stays on a death. */
  private lastX = 0;
  private lastY = 0;

  constructor(private readonly config: SimConfig) {}

  /** Label for the HUD. */
  get shot(): string {
    return this.index < 0 ? '' : ORDER[this.index].toUpperCase();
  }

  /** Id of the body being followed, if the shot has one. */
  get subject(): number | null {
    return this.subjectId;
  }

  /** Forget the current shot, so the next update starts a fresh one. */
  reset(): void {
    this.until = 0;
  }

  update(world: World, camera: Camera, seconds: number): void {
    if (seconds >= this.until) this.cut(world, camera, seconds);
    const shot = ORDER[this.index];

    if (shot === 'wide') {
      camera.setTargetZoom(camera.minZoom);
      return;
    }
    if (shot === 'crowd') return; // a fixed frame, set at the cut

    const subject = world.organisms.find((o) => o.id === this.subjectId);
    if (subject) {
      this.lastX = subject.x;
      this.lastY = subject.y;
    }
    // If the subject has died the camera holds on the spot and watches it sink.
    camera.track(this.lastX, this.lastY, shot === 'elder' ? 6.5 : 5);
  }

  private cut(world: World, camera: Camera, seconds: number): void {
    this.index = (this.index + 1) % ORDER.length;
    let shot = ORDER[this.index];
    if (world.organisms.length === 0) shot = 'wide';
    this.until = seconds + SECONDS[shot];
    this.subjectId = null;
    camera.release();
    if (shot === 'wide') return;

    const pick = (score: (o: Organism) => number): Organism =>
      world.organisms.reduce((best, o) => (score(o) > score(best) ? o : best));

    if (shot === 'elder') {
      // Closest to the end of its natural life.
      const lifespan = (o: Organism) => this.config.baseLifespan * (0.7 + 0.6 * o.genome.resilience);
      const subject = pick((o) => o.age / lifespan(o));
      this.subjectId = subject.id;
      [this.lastX, this.lastY] = [subject.x, subject.y];
    } else if (shot === 'newborn') {
      const subject = pick((o) => -o.age);
      this.subjectId = subject.id;
      [this.lastX, this.lastY] = [subject.x, subject.y];
    } else {
      // The body with the most neighbours marks the busiest place.
      const reach = 24;
      const subject = pick((o) => {
        let near = 0;
        for (const other of world.organisms) {
          if (Math.abs(camera.delta(o.x, other.x)) < reach && Math.abs(camera.delta(o.y, other.y)) < reach) near++;
        }
        return near;
      });
      camera.lookAt(subject.x, subject.y, 2.6);
    }
  }
}
