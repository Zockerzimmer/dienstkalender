// Brücke zum Gerät: in der Android-App über window.Android, im Browser mit Ersatz.
const A = window.Android;
export const isAndroid = !!A;

export const load = () => { const s = A ? A.load() : localStorage.getItem('dienstkalender'); return s ? JSON.parse(s) : null; };
export function save(data) {
  const s = JSON.stringify(data);
  if (A) A.save(s); else localStorage.setItem('dienstkalender', s);
}
export const setAlarms = (list) => A?.setAlarms(JSON.stringify(list));
export const takeLink = () => A?.takeLink?.() || '';
export const setWidget = (plan) => A?.setWidget?.(JSON.stringify(plan));
export const pinWidget = (month) => !!(month ? A?.pinMonthWidget?.() : A?.pinWidget?.());
// Automatische Sicherungen am Handy
export const canBackup = !!A?.backup;
export const backup = (json, downloads) => A.backup(json, downloads);
export const listBackups = () => (A?.listBackups ? JSON.parse(A.listBackups()) : []);
export const readBackup = (name) => A.readBackup(name);
export const alarmStatus = () => (A ? JSON.parse(A.alarmStatus()) : null);
export const openSetting = (which) => A?.openSetting(which);
export const testAlarm = (vib, snooze, soft) => A?.testAlarm(!!vib, snooze, !!soft);
// Meldet Änderungen in geteilten Plänen, auch wenn die App zu ist
export const canWatch = !!A?.watchPlans;
export const watchPlans = (list) => A?.watchPlans?.(JSON.stringify(list));
// Weckton: Name des gewählten Tons; pickTone öffnet Androids Auswahl, done(ok) meldet das Ergebnis
export const toneName = () => A?.toneName?.() || '';
export function pickTone(done) { window.onTone = done; A?.pickTone(); }
export const appVersion = () => A?.version?.() || 0; // interne Nummer zum Vergleichen
export const versionName = () => A?.versionName?.() || String(appVersion()); // zum Anzeigen, z. B. 1.0.0
// Neue Version laden und die Installation öffnen; onState(stand, wert) meldet den Fortschritt
export function installUpdate(onState) {
  if (!A?.installUpdate) return false;
  window.onUpdate = onState;
  A.installUpdate();
  return true;
}
// Druckt, was gerade in #print steht (in Android auch „Als PDF speichern“)
export const print = (name, portrait) => (!A ? window.print() : portrait ? A.printPortrait?.(name) : A.print?.(name));
export const openUrl = (url) => (A ? A.openUrl(url) : window.open(url, '_blank'));

// Googles Texterkennung: je Bild der gelesene Text; null, wenn es sie hier nicht gibt
let ocrId = 0;
const waiting = new Map(); // mehrere Anfragen können gleichzeitig laufen (Foto gedreht, während noch gelesen wird)
const ask = (run) => new Promise((resolve) => {
  const id = ++ocrId;
  const finish = (result) => { clearTimeout(timer); waiting.delete(id); resolve(result); };
  const timer = setTimeout(() => finish(null), 60000);
  waiting.set(id, finish);
  window.onOcr = (got, result) => waiting.get(got)?.(result);
  run(id);
});
export const recognize = (images) => (A?.recognize ? ask((id) => A.recognize(id, JSON.stringify(images))) : Promise.resolve(null));
// ganzes Foto: [{ text, x, y, w, h }]
export const recognizePage = (image) => (A?.recognizePage ? ask((id) => A.recognizePage(id, image)) : Promise.resolve(null));

export function pickBackup(queries) {
  return new Promise((resolve, reject) => {
    if (!A) return reject(new Error('Die Übernahme aus Shifter geht nur in der Android-App.'));
    window.onBackup = (json, error) => (error ? reject(new Error(error)) : resolve(JSON.parse(json)));
    A.pickBackup(JSON.stringify(queries));
  });
}

export async function shareText(text) {
  if (A) return A.shareText(text);
  if (navigator.share) return navigator.share({ text });
  await navigator.clipboard.writeText(text);
}

// Bild an WhatsApp übergeben (Android) oder teilen/herunterladen (Browser). true = geöffnet.
export async function shareImage(dataUrl, phone, text) {
  if (A) return A.shareImage(dataUrl, phone || '', text || '');
  const blob = await (await fetch(dataUrl)).blob();
  const file = new File([blob], 'dienstplan.png', { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], text }); return true; }
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = 'dienstplan.png';
  a.click();
  return true;
}

export function saveFile(name, content, mime = 'application/json') {
  if (A) return A.saveFile(name, mime, content);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type: mime }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

export function pickFile(accept) {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => resolve(input.files[0] || null);
    input.click();
  });
}
