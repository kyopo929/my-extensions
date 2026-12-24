// Update checker: compares this build with the newest GitHub release.
const REPO = 'kyopo929/my-extensions';
const FILES = { adblock: 'adios-ad-blocker.zip', drops: 'drops-helper.zip' };
export const downloadUrl = app => `https://github.com/${REPO}/releases/latest/download/${FILES[app]}`;

export const newer = (a, b) => {
  const x = String(a).replace(/^v/, '').split('.').map(Number), y = String(b).split('.').map(Number);
  for (let i = 0; i < 4; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
};

export async function checkUpdate(force = false) {
  const { update = {} } = await chrome.storage.local.get('update');
  const mine = chrome.runtime.getManifest().version;
  if (!force && Date.now() - (update.checked || 0) < 12 * 3600e3)
    return { ...update, available: !!update.latest && newer(update.latest, mine) };
  const next = { checked: Date.now(), latest: update.latest || '', error: '' };
  try {
    const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { cache: 'no-store' });
    if (r.status === 404) next.error = 'No release published yet';
    else if (!r.ok) next.error = `GitHub answered ${r.status}`;
    else next.latest = (await r.json()).tag_name.replace(/^v/, '');
  } catch { next.error = 'Could not reach GitHub'; }
  await chrome.storage.local.set({ update: next });
  return { ...next, available: !!next.latest && newer(next.latest, mine) };
}
