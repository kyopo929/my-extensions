// Answers cookie pop-ups with "reject", using DuckDuckGo's autoconsent rules. Never clicks accept.
// esbuild turns this into consent.js at build time.
import { filterCompactRules, evalSnippets } from '@duckduckgo/autoconsent';
let rules;
const load = () => (rules ||= fetch(chrome.runtime.getURL('consent/rules.json')).then(r => r.json()));
const CONFIG = { enabled: true, autoAction: 'optOut', enablePrehide: true, enableCosmeticRules: true, enableGeneratedRules: true, enableHeuristicDetection: true, heuristicMode: 'reject', detectRetries: 20 };
export async function onConsent(m, sender) {
  const tabId = sender.tab?.id, frameId = sender.frameId, url = sender.url || sender.origin + '/';
  if (tabId == null) return;
  const answer = x => chrome.tabs.sendMessage(tabId, x, { frameId }).catch(() => {});
  if (m.type === 'init') {
    if (frameId === 0) await chrome.storage.session.remove(`consent.${tabId}`);
    return answer({ type: 'initResp', config: CONFIG, rules: { autoconsent: [], compact: filterCompactRules(await load(), { url, mainFrame: frameId === 0 }) } });
  }
  if (m.type === 'eval') {
    let result = false;
    if (Object.hasOwn(evalSnippets, m.snippetId)) try { [{ result }] = await chrome.scripting.executeScript({ target: { tabId, frameIds: [frameId] }, world: 'MAIN', func: evalSnippets[m.snippetId] }); } catch {}
    return answer({ type: 'evalResp', id: m.id, result });
  }
  if (m.type === 'autoconsentDone') return chrome.storage.session.set({ [`consent.${tabId}`]: m.isCosmetic ? 'hidden' : 'rejected' });
}
