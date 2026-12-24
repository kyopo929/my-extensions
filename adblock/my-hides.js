// Applies the things you hid yourself with "Hide something on this page".
chrome.runtime.sendMessage({ what: 'myHides' }).then(list => {
  if (!list?.length) return;
  chrome.runtime.sendMessage({ what: 'insertCSS', css: list.map(s => `${s}{display:none!important}`).join('\n') });
}).catch(() => {});
