// Plans and limits. The administrator changes them in the admin panel; they are kept in the settings table.
export type Plan = { asrMin: number; maxProjects: number | null; maxHeight: number; watermark: boolean; aiDay: number };
export type Config = { free: Plan; pro: Plan; proEnabled: boolean; guestMin: number; guestAi: number; registrationOpen: boolean };

export const DEFAULT_CONFIG: Config = {
  free: { asrMin: 15, maxProjects: 20, maxHeight: 1080, watermark: false, aiDay: 20 },
  pro: { asrMin: 120, maxProjects: null, maxHeight: 1080, watermark: false, aiDay: 200 },   // aiDay: requests a day to the server language model; the editor exports up to 1080p
  proEnabled: false,      // the Pro plan is ready but not offered until the administrator turns it on
  guestMin: 5,            // minutes of server speech recognition a day for people without an account (counted per network address)
  guestAi: 3,             // requests a day to the server's language model for people without an account
  registrationOpen: true,
};

const num = (v: unknown, d: number, lo: number, hi: number) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : d; };
function cleanPlan(p: any, d: Plan): Plan {
  p = p && typeof p === "object" ? p : {};
  return {
    asrMin: num(p.asrMin, d.asrMin, 0, 1440),
    maxProjects: p.maxProjects === null ? null : p.maxProjects === undefined ? d.maxProjects : num(p.maxProjects, d.maxProjects ?? 1000, 0, 100000),
    maxHeight: [720, 1080, 1440, 2160].includes(Number(p.maxHeight)) ? Number(p.maxHeight) : d.maxHeight,
    watermark: typeof p.watermark === "boolean" ? p.watermark : d.watermark,
    aiDay: num(p.aiDay, d.aiDay, 0, 10000),
  };
}
export function cleanConfig(c: any): Config {
  c = c && typeof c === "object" ? c : {};
  return {
    free: cleanPlan(c.free, DEFAULT_CONFIG.free),
    pro: cleanPlan(c.pro, DEFAULT_CONFIG.pro),
    proEnabled: typeof c.proEnabled === "boolean" ? c.proEnabled : DEFAULT_CONFIG.proEnabled,
    guestMin: num(c.guestMin, DEFAULT_CONFIG.guestMin, 0, 1440),
    guestAi: num(c.guestAi, DEFAULT_CONFIG.guestAi, 0, 1000),
    registrationOpen: typeof c.registrationOpen === "boolean" ? c.registrationOpen : DEFAULT_CONFIG.registrationOpen,
  };
}
// a user's own limits (set by the administrator) over the limits of their plan
export function userPlan(cfg: Config, plan: string, own: string | null): Plan {
  const base = plan === "pro" ? cfg.pro : cfg.free;
  let o: any = null;
  try { o = own ? JSON.parse(own) : null; } catch { o = null; }
  return o ? cleanPlan({ ...base, ...o }, base) : base;
}

export async function getConfig(db: D1Database): Promise<Config> {
  const r = await db.prepare("SELECT v FROM settings WHERE k = 'config'").first<{ v: string }>();
  try { return cleanConfig(r ? JSON.parse(r.v) : null); } catch { return DEFAULT_CONFIG; }
}
export async function setConfig(db: D1Database, c: any) {
  const clean = cleanConfig(c);
  await db.prepare("INSERT INTO settings (k, v) VALUES ('config', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(JSON.stringify(clean)).run();
  return clean;
}
