// The project of the new editor: media files, tracks of items on one timeline, captions with their style and languages.
// Times are seconds on the timeline. Positions and sizes on the picture are fractions of the frame (0..1).

export type MediaKind = "video" | "image" | "audio";
export type Media = {
  id: string; kind: MediaKind; name: string; size: number; mime: string;
  dur: number; w: number; h: number; hasAudio: boolean; added: number;
  thumb?: string;          // a small JPEG data URL for the library and the timeline
  credit?: string; page?: string;   // for free material from Pexels or Freesound: the author and the page it came from
};

export type TrackKind = "video" | "audio" | "text" | "captions" | "fx";

export type Box = { x: number; y: number; w: number; h: number; rot?: number };   // centre and size, fractions of the frame
export type Crop = { l: number; t: number; r: number; b: number };

export type TextStyle = {
  font: string; size: number; color: string; outline: number; outlineColor: string;
  box: boolean; boxColor: string; boxOpacity: number;
};

export type Item = {
  id: string; start: number; dur: number; name?: string;
  // a piece of a media file (video, picture, sound)
  media?: string; in?: number; speed?: number;
  box?: Box; fit?: "contain" | "cover" | "fill"; crop?: Crop; opacity?: number;
  filter?: string; filterAmt?: number; kb?: "none" | "in" | "out"; vin?: string; vout?: string;
  removeBg?: boolean; flip?: boolean; radius?: number;
  volume?: number; fadeIn?: number; fadeOut?: number;
  // a title or an element on the picture
  text?: string; style?: TextStyle; x?: number; y?: number; anim?: string; out?: string;
  kind?: "text" | "sticker" | "image"; st?: string; img?: string; rot?: number;
  // a caption: the spoken text, the translations (by language code) and the real times of the spoken words
  src?: string; trs?: Record<string, string>; w?: [number, number][]; own?: Partial<CaptionStyle>;
  // an effect over the picture for a time range
  fx?: string; amount?: number;
  // the sound of a video taken out to its own item on a sound track (link: the id of the video item)
  link?: string; detached?: boolean;
};
export type Clip = { id: string; name: string; a: number; b: number };

export type Track = { id: string; kind: TrackKind; name: string; items: Item[]; hidden?: boolean; muted?: boolean; locked?: boolean };

export type CaptionStyle = {
  font: string; size: number; textColor: string; hlColor: string; outlineColor: string; outline: number; shadow: number;
  box: boolean; boxColor: string; boxOpacity: number; anim: string; bottom: number; chars: number; x?: number; yFree?: boolean;
};

export type Format = "9:16" | "1:1" | "4:5" | "16:9" | "original";

export type Project = {
  v: 2; id: string; name: string; created: number; updated: number;
  format: Format; srcW: number; srcH: number;            // srcW/srcH: the size of the first video (for the "original" format)
  bg: { color: string; blur: boolean };
  safe: string;                                            // the platform zone shown over a 9:16 frame
  media: Media[]; tracks: Track[];
  captions: { style: CaptionStyle; lang: string; show: string; langs: string[] };   // show: "src" or a language code
  range?: [number, number] | null;                         // the part to export (null: everything)
  clips?: Clip[];                                          // named parts to export as separate videos
  thumb?: string; thumbS?: string; template?: string; brand?: boolean;
};
