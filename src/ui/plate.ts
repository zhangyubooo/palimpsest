import { FAMILY_NAME, familyOf } from '../render/morphology';
import type { Genome } from '../sim';
import { drawPortrait } from './portrait';

/**
 * The plate: what a visitor takes away. One picture of one lifeform, with the
 * one sentence the piece is about, as an image that can be saved or sent.
 * It is also where a visit ends.
 */

export interface PlateData {
  id: number;
  genome: Genome;
  generation: number;
  lifespan: number;
  descendants: number;
  influence: number;
  /** World tick at which the numbers were read: they go on growing after. */
  tick: number;
  /** Address of its page in the shared archive, if it has one. */
  url: string | null;
  mine: boolean;
}

const W = 1080;
const H = 1350;

function wrapText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, width: number, lineHeight: number): number {
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > width && line) {
      ctx.fillText(line, x, y);
      y += lineHeight;
      line = word;
    } else line = next;
  }
  if (line) ctx.fillText(line, x, y);
  return y + lineHeight;
}

function paint(canvas: HTMLCanvasElement, d: PlateData): void {
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const font = getComputedStyle(document.body).fontFamily;
  const number = `No. ${String(d.id).padStart(4, '0')}`;
  ctx.fillStyle = '#040706';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(227, 226, 216, 0.22)';
  ctx.lineWidth = 2;
  ctx.strokeRect(36, 36, W - 72, H - 72);

  const text = (size: number, color: string, spacing = 0) => {
    ctx.font = `${size}px ${font}`;
    ctx.fillStyle = color;
    ctx.letterSpacing = `${spacing}px`;
  };
  ctx.textBaseline = 'alphabetic';

  text(22, 'rgba(227, 226, 216, 0.6)', 5);
  ctx.fillText('PALIMPSEST', 84, 112);
  ctx.textAlign = 'right';
  ctx.fillText('AN ECOLOGY OF MEMORY', W - 84, 112);
  ctx.textAlign = 'left';

  drawPortrait(ctx, d.genome, W / 2, 500, 330, { particles: 5600, dead: true });

  text(76, '#e3e2d8', 1);
  ctx.fillText(number, 84, 960);
  text(24, 'rgba(199, 172, 119, 0.95)', 3);
  ctx.fillText(
    `${FAMILY_NAME[familyOf(d.genome)].toUpperCase()}  /  GENERATION ${String(d.generation).padStart(2, '0')}  /  LIVED ${d.lifespan.toLocaleString('en-US')} TICKS`,
    84,
    1006,
  );

  text(32, '#e3e2d8', 0.5);
  const sentence =
    d.influence === 0 && d.descendants === 0
      ? 'It left no line, and the ground has not yet passed it on.'
      : `By blood it reached ${d.descendants}. Through the ground it changed ${d.influence} that were never its own.`;
  const after = wrapText(ctx, sentence, 84, 1082, W - 168, 46);

  text(20, 'rgba(227, 226, 216, 0.5)', 2);
  ctx.fillText(`AS OF TICK ${d.tick.toLocaleString('en-US')}. IT IS STILL CHANGING.`, 84, after + 14);
  ctx.fillText((d.url ?? location.origin + location.pathname).replace(/^https?:\/\//, ''), 84, H - 84);
  ctx.letterSpacing = '0px';
}

export interface PlatePanel {
  open(data: PlateData): void;
  close(): void;
  isOpen(): boolean;
}

export function createPlatePanel(root: HTMLDivElement, onClose: () => void, onAgain: () => void): PlatePanel {
  root.innerHTML = `
    <div class="plate-inner">
      <canvas class="plate-canvas"></canvas>
      <div class="plate-side">
        <div class="panel-title">WHAT REMAINS</div>
        <p class="plate-note"></p>
        <button class="primary plate-save">SAVE THE PLATE</button>
        <button class="plate-link">COPY ITS ADDRESS</button>
        <button class="plate-again">CREATE ANOTHER</button>
        <button class="plate-stay">STAY AND WATCH</button>
      </div>
    </div>`;
  const canvas = root.querySelector<HTMLCanvasElement>('.plate-canvas')!;
  const note = root.querySelector<HTMLParagraphElement>('.plate-note')!;
  const link = root.querySelector<HTMLButtonElement>('.plate-link')!;
  let current: PlateData | null = null;

  const close = () => {
    if (root.hidden) return;
    root.hidden = true;
    onClose();
  };
  root.querySelector<HTMLButtonElement>('.plate-stay')!.addEventListener('click', close);
  root.addEventListener('click', (e) => {
    if (e.target === root) close();
  });
  root.querySelector<HTMLButtonElement>('.plate-again')!.addEventListener('click', () => {
    close();
    onAgain();
  });

  root.querySelector<HTMLButtonElement>('.plate-save')!.addEventListener('click', () => {
    if (!current) return;
    const name = `palimpsest-${String(current.id).padStart(4, '0')}.png`;
    canvas.toBlob(async (blob) => {
      if (!blob) return;
      const file = new File([blob], name, { type: 'image/png' });
      // On a phone, hand it to the share sheet, where "save image" lives.
      if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: 'PALIMPSEST' });
          return;
        } catch {
          // Cancelled or refused: fall through to a plain download.
        }
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }, 'image/png');
  });

  link.addEventListener('click', () => {
    if (!current?.url) return;
    void navigator.clipboard?.writeText(current.url).then(
      () => (link.textContent = 'COPIED'),
      () => (link.textContent = current?.url ?? ''),
    );
  });

  return {
    open(data) {
      current = data;
      paint(canvas, data);
      note.textContent = data.mine
        ? 'Your lifeform is gone, and what it left is still at work. This plate is yours to keep. Come back later and the numbers will have grown.'
        : 'This one was not yours, but its plate can be kept all the same.';
      link.hidden = !data.url;
      link.textContent = 'COPY ITS ADDRESS';
      root.hidden = false;
    },
    close,
    isOpen: () => !root.hidden,
  };
}
