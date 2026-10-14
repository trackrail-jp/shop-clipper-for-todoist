// notices.js - the 「TrackRail からのお知らせ」 slot on the done screen (v2.2.0).
// Data and pure functions only: no chrome.*, no DOM, no network. popup.js shows
// the pick and nothing else imports this file.
// ⛔ Never in a Chrome notification (CWS Spam and Abuse), never opened by itself
// on install or update, never chosen from the page or the product the user is
// on (Limited Use). The wording ships inside the extension and changes only
// with a new version; nothing is fetched.

// { id, text, linkText, url }. url: https only, with no query string and no
// fragment - no tracking parameters, no affiliate codes (test/notices.test.js).
// ⛔ No donation link here (Go decided 2026-10-14): ShopClip stays a non-trader
// on the store, so donations are asked for only in the README (GitHub Sponsors).
export const NOTICES = Object.freeze([
  Object.freeze({
    id: 'android',
    text: 'Android 版もあります。スマホの「共有」から、同じ形で Todoist に登録できます。',
    linkText: 'Android 版を見る',
    url: 'https://github.com/trackrail-jp/shop-clipper-for-todoist-android',
  }),
]);

const DAY_MS = 24 * 60 * 60 * 1000;

// One notice per calendar day (local date), in list order. Only the date
// decides: nothing about the page or the product is passed in, so nothing about
// them can steer the pick. null when there is nothing to show.
export function pickNotice(notices = NOTICES, now = new Date()) {
  if (!notices.length) return null;
  const day = Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / DAY_MS);
  return notices[day % notices.length];
}
