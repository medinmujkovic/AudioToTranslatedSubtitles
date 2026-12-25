// How much of the free daily allowances this browser used today (the allowances themselves are counted by the services).
// Cloudflare's free Workers AI allowance is 10,000 neurons a day for the whole account, so it is shared by everyone using the site.
export const CF_NEURONS_DAY = 10000;
export const CF_NEURONS_PER_MIN = 46.63;          // whisper-large-v3-turbo, Cloudflare's price list (checked in the docs, may change)
export const CF_MIN_DAY = Math.floor(CF_NEURONS_DAY / CF_NEURONS_PER_MIN);
export const utcDay = (ms = Date.now()) => new Date(ms).toISOString().slice(0, 10);

// usage: {day, cloudflare: seconds, groq: seconds, local: seconds}; a new UTC day starts from zero
export function addUsage(usage, engine, secs, now = Date.now()) {
  const day = utcDay(now), u = usage && usage.day === day ? { ...usage } : { day };
  u[engine] = Math.round(((+u[engine] || 0) + Math.max(0, +secs || 0)) * 10) / 10;
  return u;
}
export function todayUsage(usage, now = Date.now()) {
  return usage && usage.day === utcDay(now) ? usage : { day: utcDay(now) };
}
// what an engine card shows: minutes used here today, and for Cloudflare the shared daily allowance and when it is back
export function engineStatus(id, usage, coolUntil, now = Date.now()) {
  const u = todayUsage(usage, now), min = Math.round((+u[id] || 0) / 6) / 10;
  const resting = coolUntil && coolUntil > now ? coolUntil : 0;
  return { id, usedMin: min, limitMin: id === "cloudflare" ? CF_MIN_DAY : null, resting, share: id === "cloudflare" ? Math.min(1, min / CF_MIN_DAY) : null };
}
