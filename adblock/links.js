// Tracking codes removed from addresses. Affiliate tags are left alone: they pay a site you may want to support.
const COMMON = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'utm_id', 'utm_name', 'utm_reader', 'utm_brand', 'utm_social', 'utm_source_platform', 'utm_creative_format', 'utm_marketing_tactic',
  'fbclid', 'gclid', 'gclsrc', 'dclid', 'gbraid', 'wbraid', 'gad_source', 'gad_campaignid', 'msclkid', 'yclid', 'ttclid', 'twclid', 'li_fat_id', 'igshid', 'igsh', 'mc_cid', 'mc_eid', 'mkt_tok', '_hsenc', '_hsmi', 'hsCtaTracking', 'vero_id', 'oly_enc_id', 'oly_anon_id', 's_cid', 'srsltid', '_openstat', 'rb_clickid', 'wickedid', 'ml_subscriber', 'ml_subscriber_hash'];
const AMAZON = ['pd_rd_i', 'pd_rd_r', 'pd_rd_w', 'pd_rd_wg', 'pf_rd_i', 'pf_rd_m', 'pf_rd_p', 'pf_rd_r', 'pf_rd_s', 'pf_rd_t', 'ref_', 'qid', 'sprefix', 'crid', 'content-id', 'dib', 'dib_tag'];
const AMAZON_SITES = ['ae', 'com', 'co.uk', 'de', 'sa', 'co.jp', 'fr', 'it', 'es', 'in', 'ca', 'eg', 'com.au', 'com.tr', 'nl', 'pl', 'se', 'sg'].map(t => `amazon.${t}`);
const YOUTUBE = ['si', 'pp', 'feature'];
const rx = l => `[?&](${l.map(p => p.replace(/[-]/g, '\\-')).join('|')})=`;
// The regex means a rule only fires when a code is really there, so it never gets in the way of a block rule.
// Chrome limits how big one regex can be, hence the chunks.
const chunks = (l, n) => Array.from({ length: Math.ceil(l.length / n) }, (_, i) => l.slice(i * n, i * n + n));
const sets = [...chunks(COMMON, 6).map(p => ({ find: p, drop: COMMON })), ...chunks(AMAZON, 6).map(p => ({ find: p, drop: [...AMAZON, ...COMMON], on: AMAZON_SITES })), { find: YOUTUBE, drop: [...YOUTUBE, ...COMMON], on: ['youtube.com', 'youtu.be'] }];
export const LINK_RULES = sets.map((s, i) => ({ id: 10 + i, priority: 1000000,
  action: { type: 'redirect', redirect: { transform: { queryTransform: { removeParams: s.drop } } } },
  condition: { regexFilter: rx(s.find), isUrlFilterCaseSensitive: true, resourceTypes: ['main_frame'], requestMethods: ['get'], ...(s.on ? { requestDomains: s.on } : {}) } }));
export const LINK_IDS = Array.from({ length: 20 }, (_, i) => 10 + i);
export function cleanLink(href) {
  try {
    let u = new URL(href);
    const h = u.hostname, wrapped = /^(l|lm)\.(facebook|instagram)\.com$/.test(h) ? u.searchParams.get('u') : /(^|\.)google\.[a-z.]+$/.test(h) && u.pathname === '/url' ? u.searchParams.get('q') || u.searchParams.get('url') : /(^|\.)youtube\.com$/.test(h) && u.pathname === '/redirect' ? u.searchParams.get('q') : '';
    if (/^https?:/.test(wrapped || '')) u = new URL(wrapped);
    const on = l => l.some(d => u.hostname === d || u.hostname.endsWith('.' + d));
    const drop = [...COMMON, ...(on(AMAZON_SITES) ? AMAZON : []), ...(on(['youtube.com', 'youtu.be']) ? YOUTUBE : [])];
    if (drop.some(p => u.searchParams.has(p))) drop.forEach(p => u.searchParams.delete(p));
    return u.href;
  } catch { return href; }
}
