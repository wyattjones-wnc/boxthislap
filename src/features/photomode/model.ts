export interface Photo {
  id: string;
  gameId: string;
  game: string;
  title: string;
  alt: string;
  platform: string;
  originalUrl?: string;
  captured: string;
  tags: string[];
  spoiler: boolean;
  featured: boolean;
  state: string;
  width: number;
  height: number;
  bytes: number;
}
export interface Collection {
  photos: Photo[];
  next: string | null;
}
export function galleryParams(hash = window.location.hash) {
  return new URLSearchParams(hash.split("?")[1] || "");
}
export function galleryHash(params: URLSearchParams) {
  return `#photomode${params.size ? `?${params}` : ""}`;
}
export function justifiedRows(
  photos: Photo[],
  width: number,
  target: number,
  gap = 8,
) {
  const rows: { photos: Photo[]; height: number; widths: number[] }[] = [];
  let pending: Photo[] = [],
    sum = 0;
  const flush = (last = false) => {
    const available = Math.max(1, width - gap * (pending.length - 1));
    const height = Math.min(last ? target : target * 1.35, available / sum);
    rows.push({
      photos: pending,
      height,
      widths: pending.map((p) => (height * p.width) / p.height),
    });
    pending = [];
    sum = 0;
  };
  for (const p of photos) {
    pending.push(p);
    sum += p.width / p.height;
    if (sum * target + gap * (pending.length - 1) >= width) flush();
  }
  if (pending.length) flush(true);
  return rows;
}
