// 자른 장면을 다시 돌릴 수 있는 파일로 저장해요. 그림이 있으면 그림도 조각마다 잘라요.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { Grid } from '../core/coords.ts';
import type { CutPlan, Piece } from '../core/cut.ts';
import { placeSprite } from '../core/order-check.ts';
import { anchorPoint } from '../core/order.ts';
import { drawBoxes } from '../core/raster.ts';
import { newImage, writePng, type Image } from './png.ts';
import type { Scene, SceneObject } from './scene.ts';

/** 그림의 점마다 어느 조각 것인지 정해요. 상자 안의 점은 그 자리에서 가장 앞에 보이는 조각, 상자 밖의 점은 가장 가까운 조각이에요. */
export function splitSprite(g: Grid, o: SceneObject, pieces: Piece[]): { image: Image; anchor: [number, number] }[] {
  const P = placeSprite(g, o), { width: w, height: h, data } = o.sprite!.image, owner = new Int16Array(w * h).fill(-1), best = new Float64Array(w * h).fill(-Infinity);
  pieces.forEach((p, n) => { const L = drawBoxes(g, p.boxes, [0, 0, 0]); for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) { const X = x + L.x - P.x, Y = y + L.y - P.y, z = L.depth[y * L.w + x]; if (z === -Infinity || X < 0 || Y < 0 || X >= w || Y >= h) continue; const i = Y * w + X; if (z > best[i]) { best[i] = z; owner[i] = n; } } });
  let edge: number[] = []; for (let i = 0; i < w * h; i++) if (owner[i] >= 0) edge.push(i);
  if (!edge.length) owner.fill(0);
  while (edge.length) { const next: number[] = []; for (const i of edge) { const x = i % w; for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < w * h && owner[j] < 0) { owner[j] = owner[i]; next.push(j); } } edge = next; }
  const [ax, ay] = anchorPoint(g, o.boxes);
  return pieces.map((p, n) => {
    let x0 = w, y0 = h, x1 = -1, y1 = -1; for (let i = 0; i < w * h; i++) if (owner[i] === n && data[i * 4 + 3]) { const x = i % w, y = (i / w) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    if (x1 < 0) { x0 = y0 = 0; x1 = y1 = 0; }
    const image = newImage(x1 - x0 + 1, y1 - y0 + 1); for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const i = y * w + x; if (owner[i] === n) image.data.set(data.subarray(i * 4, i * 4 + 4), ((y - y0) * image.width + x - x0) * 4); }
    // 원래 그림이 놓이던 자리에 그대로 놓이도록 기준점을 조각의 앞 꼭짓점으로 옮겨요
    const [bx, by] = anchorPoint(g, p.boxes); return { image, anchor: [o.sprite!.anchor[0] + bx - ax - x0, o.sprite!.anchor[1] + by - ay - y0] };
  });
}

/** 파일에 쓸 수 없는 글자를 바꾸고, 이미 쓴 이름이면 번호를 붙여요. 맥과 윈도우는 대소문자를 가리지 않아서 소문자로 견줘요. */
export function freeName(id: string, taken: Set<string>): string {
  const base = id.replace(/[\\/:*?"<>|\0]/g, '-'); let name = base; for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base}-${n}`; taken.add(name.toLowerCase()); return `${name}.png`;
}

const tidy = (v: number) => +v.toFixed(9);

/** 자른 장면 파일을 쓰고 경로를 돌려줘요. 원래 장면은 건드리지 않아요. */
export function writeCutScene(scene: Scene, plan: CutPlan, out: string): string[] {
  const files: string[] = [], taken = new Set<string>(), raw = structuredClone(scene.raw), next: unknown[] = []; mkdirSync(out, { recursive: true });
  for (const o of raw.objects) {
    const src = scene.objects.find(s => s.id === o.id)!, pieces = plan.pieces.filter(p => p.owner === o.id);
    // 타일셋 한 장에서 오려 낸 그림은 따로 저장해요
    if (!pieces.length) { if (o.sprite && scene.raw.tiles) { const file = freeName(o.id, taken); writePng(join(out, file), src.sprite!.image); files.push(join(out, file)); o.sprite.file = file; } else if (o.sprite) o.sprite.file = relative(out, src.sprite!.path); next.push(o); continue; }
    const cut = src.sprite ? splitSprite(scene.grid, src, pieces) : null;
    pieces.forEach((p, n) => {
      const item: any = { id: p.id, at: o.at, boxes: p.boxes.map(b => ({ from: b.lo.map((v, k) => tidy(v - src.at[k])), size: b.hi.map((v, k) => tidy(v - b.lo[k])) })) };
      if (cut) { const file = freeName(p.id, taken); writePng(join(out, file), cut[n].image); files.push(join(out, file)); item.sprite = { file, anchor: cut[n].anchor.map(tidy) }; }
      next.push(item);
    });
  }
  raw.objects = next; delete raw.tiles; const path = join(out, 'cut.json'); writeFileSync(path, JSON.stringify(raw, null, 2)); return [path, ...files];
}
