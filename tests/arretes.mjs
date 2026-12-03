// Lancer : node tests/arretes.mjs "$PWD"
import assert from 'node:assert/strict';
const repo = process.argv[2];
const { errors } = await import('./dom-setup.mjs');
const {db} = await import(`${repo}/js/grist.js`);
const M = await import(`${repo}/js/model.js`);
const wait = ms => new Promise(r => setTimeout(r, ms));
const clean = s => s.replace(/\s+/g, ' ').replace(/[  ]/g, ' ');
const store = {Parametres: [], Taxes: [], Documents_Fiscaux: [], Entreprises_RS: [], Suivi_RS_Annuel: []};
db.status = 'ready'; db.tables = structuredClone(store);
const sent = [];
const cols = {};
const columnar = (rows, n) => { const o = {id: rows.map(r => r.id)}; for (const k of cols[n] || []) o[k] = rows.map(r => r[k] ?? null); for (const k of new Set(rows.flatMap(r => Object.keys(r)))) if (k !== 'id') o[k] = rows.map(r => r[k] ?? null); return o; };
let next = 1;
window.grist = globalThis.grist = {docApi: {
  async applyUserActions(a) { const ret = []; sent.push(...a); for (const x of a) {
    if (x[0] === 'AddTable') { store[x[1]] = []; cols[x[1]] = x[2].map(c => c.id); ret.push(null); }
    if (x[0] === 'BulkAddRecord') { const ids = x[2].map((_, i) => { const id = next++; store[x[1]].push({id, ...Object.fromEntries(Object.entries(x[3]).map(([k, v]) => [k, v[i]]))}); return id; }); ret.push(ids); }
    if (x[0] === 'AddRecord') { const id = next++; store[x[1]].push({id, ...x[3]}); ret.push(id); }
    if (x[0] === 'UpdateRecord') { Object.assign(store[x[1]].find(r => r.id === x[2]), x[3]); ret.push(null); }
    if (x[0] === 'RemoveRecord') { store[x[1]] = store[x[1]].filter(r => r.id !== x[2]); ret.push(null); }
  } return {retValues: ret}; },
  async fetchTable(n) { if (!store[n]) throw new Error('KeyError'); return columnar(store[n], n); }}};
const page = await import(`${repo}/js/pages/documents.js`);
const root = document.createElement('main'); document.body.appendChild(root);
const ctx = {year: 2026, params: new URLSearchParams('tab=arretes')};
const show = (c = ctx) => { root.innerHTML = page.render(c); page.mount(root, c); };
const dr = () => document.querySelector('[role="dialog"]');

/* Périmètre : seul l'arrêté DGD du recueil relève de la fiscalité ou des dotations. */
assert.deepEqual(M.ARR_SEED.map(s => s.Numero), ['2026-SG-1068', '2026-SG-426', '2026-SG-427', '2026-SG-635']);
assert.deepEqual(M.ARR_SEED.map(s => s.Montant), [7000, 132229, 115071, 1283928]);
/* Six mensualités de juillet à décembre, quatre pour le FPIC. */
assert.equal(M.ARR_SEED[1].Montant, 22039 + 5 * 22038); assert.equal(M.ARR_SEED[2].Montant, 19181 + 5 * 19178); assert.equal(M.ARR_SEED[3].Montant, 4 * 320982);
assert.equal(M.ARR_SEED[3].Categorie, 'Péréquation');
assert.ok(M.arrInScope('Dotation') && M.arrInScope('Péréquation') && M.arrInScope('Fiscalité'));
assert.ok(M.arrInScope('Dotation & recette'), 'libellé de la première version ramené à « Dotation »');
assert.ok(!M.arrInScope('Mandatement d’office') && !M.arrInScope('Réglementation') && !M.arrInScope('Gouvernance'));
assert.equal(M.arretesReady(), false);

show();
let t = clean(root.textContent);
assert.match(t, /Pièces fiscales/); assert.match(t, /Arrêtés : fiscalité et dotations/);
assert.match(t, /arrêtés de fiscalité et de dotations, au même endroit/);
assert.match(t, /2026-SG-1068 \(DGD\)/); assert.match(t, /compensations de CFE/); assert.match(t, /2026-SG-635/);

/* Création de la table avec l'arrêté du recueil. */
root.querySelector('[data-arr-create="seed"]').click(); await wait(80);
assert.equal(sent[0][0], 'AddTable'); assert.equal(sent[0][1], 'Arretes');
assert.ok(sent[0][2].some(c => c.id === 'Fichier' && c.type === 'Attachments'));
assert.equal(sent[1][0], 'BulkAddRecord'); assert.equal(sent[1][2].length, 4);
assert.ok(sent[1][3].Date_Arrete.every(v => v > 0), 'dates des arrêtés');
assert.ok(!('_legacy' in sent[1][3]), 'pas de champ interne envoyé à Grist');
assert.equal(M.arretes().length, 4);
const dgd = M.arretes().find(x => x.numero === '2026-SG-1068');
assert.equal(dgd.numero, '2026-SG-1068'); assert.equal(dgd.montant, 7000); assert.equal(dgd.category, 'Dotation'); assert.equal(dgd.date.getDate(), 13);

show();
t = clean(root.textContent);
assert.match(t, /4 arrêtés de fiscalité et de dotations/);
assert.match(t, /Montants notifiés/); assert.match(t, /1,5 M€/);
assert.doesNotMatch(t, /Dépenses imposées/);
assert.doesNotMatch(clean(root.querySelector('.arr-list').textContent), /Mandatement|Caribus|commission/);
assert.match(t, /Notifications à rechercher ?3 ?\/ ?5/);
assert.equal(M.arretesWatch().find(w => w.key === 'FPIC').found.length, 1);
assert.equal(M.arretesWatch().find(w => w.key === 'Compensations').found.length, 2);
assert.equal(M.arretesWatch().find(w => w.key === 'FCTVA').found.length, 0);
assert.equal(root.querySelectorAll('.arr-row').length, 4);
assert.equal(root.querySelector('.arr-import'), null); assert.equal(root.querySelector('.arr-out'), null);

/* Fiche : faits, source, suivi de l'encaissement. */
root.querySelector(`[data-arr="${dgd.rowId}"]`).click(); await wait(30);
let d = clean(dr().textContent);
assert.match(d, /2026-SG-1068/); assert.match(d, /7 000,00/); assert.match(d, /RAA n° 219 du 18\/11\/2026, pages 40 à 42/);
assert.match(d, /Encaissement à vérifier/); assert.match(d, /Original non récupéré/); assert.match(d, /pappers\.fr/);
assert.ok(dr().querySelector('a[href^="https://politique.pappers.fr/"][target="_blank"][rel*="noopener"]'));
const f = dr().querySelector('#arr-suivi'); f.querySelector('[name="Suivi"]').value = 'Encaissé'; f.querySelector('[name="Notes"]').value = 'Encaissé le 20/11/2026';
f.dispatchEvent(new Event('submit', {bubbles: true, cancelable: true})); await wait(60);
const up = sent.filter(a => a[0] === 'UpdateRecord').at(-1);
assert.equal(up[1], 'Arretes'); assert.equal(up[3].Suivi, 'Encaissé');
document.querySelector('[data-close]').click(); await wait(250);

/* Lignes d'une version précédente hors périmètre : masquées, puis retirées avec annulation. */
const legacy = [{Numero: '2026-SG-072', Objet: 'Mandatement d’office — collecte des déchets', Categorie: 'Mandatement d’office', Sens: 'Dépense', Montant: 646146.48},
  {Numero: '2026-SG-865', Objet: 'Composition de la commission environnement et patrimoine', Categorie: 'Gouvernance'}];
for (const l of legacy) { const id = next++; store.Arretes.push({id, ...l}); db.tables.Arretes.push({id, ...l}); }
assert.equal(M.arretes().length, 4); assert.equal(M.arretesOutOfScope().length, 2);
show();
assert.match(clean(root.querySelector('.arr-out').textContent), /2 arrêtés hors fiscalité et dotations/);
assert.equal(root.querySelectorAll('.arr-row').length, 4);
root.querySelector('[data-arr-purge]').click(); await wait(30);
document.querySelector('.modal [data-v="1"]').click(); await wait(80);
assert.equal(M.arretesOutOfScope().length, 0); assert.equal(store.Arretes.length, 4);
[...document.querySelectorAll('.toast-act')].at(-1).click(); await wait(80);
assert.equal(M.arretesOutOfScope().length, 2, 'annulation : les lignes reviennent');

/* Nouvel arrêté : la DGF se coche dans la veille. */
show();
root.querySelector('[data-arr-new]').click(); await wait(30);
const form = document.querySelector('#arr-form');
assert.deepEqual([...form.querySelector('[name="Categorie"]').options].map(o => o.value), ['Dotation', 'Péréquation', 'Fiscalité']);
assert.equal(form.querySelector('[name="Sens"]').value, 'Recette'); assert.equal(form.querySelector('[name="Beneficiaire"]').value, 'CADEMA');
form.querySelector('[name="Numero"]').value = '2026-SG-0400';
form.querySelector('[name="Date_Arrete"]').value = '2026-04-10';
form.querySelector('[name="Objet"]').value = 'Notification de la dotation globale de fonctionnement 2026';
form.querySelector('[name="Montant"]').value = '9 570 165';
form.querySelector('[name="Source_URL"]').value = 'javascript:alert(1)';
document.querySelector('[data-arr-save]').click(); await wait(40);
assert.ok(!sent.some(a => a[0] === 'AddRecord' && a[1] === 'Arretes' && a[3].Numero === '2026-SG-0400'), 'un lien non http est refusé');
form.querySelector('[name="Source_URL"]').value = '';
document.querySelector('[data-arr-save]').click(); await wait(60);
const add = sent.filter(a => a[0] === 'AddRecord' && a[1] === 'Arretes').at(-1);
assert.equal(add[3].Montant, 9570165); assert.equal(add[3].Categorie, 'Dotation'); assert.ok(add[3].Date_Arrete > 0);
assert.equal(M.arretesWatch().find(w => w.key === 'DGF').found.length, 1);
document.querySelector('[data-close]').click(); await wait(250);

/* Onglet des pièces : encadré d'accès aux arrêtés. */
show({year: 2026, params: new URLSearchParams()});
assert.match(clean(root.textContent), /Arrêtés : fiscalité et dotations 5/);
assert.match(clean(root.querySelector('.arr-link').textContent), /5 arrêtés/);

/* Table créée avant cette version : les arrêtés manquants s'importent une seule fois. */
const officiels = ['2026-SG-426', '2026-SG-427'];
store.Arretes = store.Arretes.filter(r => !officiels.includes(r.Numero)); db.tables.Arretes = db.tables.Arretes.filter(r => !officiels.includes(r.Numero));
assert.equal(M.arretesToImport().length, 2);
show();
assert.match(clean(root.querySelector('.arr-import').textContent), /2 arrêtés connus ne figurent pas encore/);
root.querySelector('[data-arr-import]').click(); await wait(80);
assert.equal(M.arretesToImport().length, 0); assert.equal(M.arretes().filter(x => officiels.includes(x.numero)).length, 2);

/* Lignes des versions 22.31 (mensualités) et 22.32 (× 12, FPIC sans numéro) :
   pas de doublon, mise à jour d'après les arrêtés, suivi et original conservés. */
const officielsTous = [...officiels, '2026-SG-635'];
store.Arretes = store.Arretes.filter(r => !officielsTous.includes(r.Numero));
const anciennes = [[ 'ADR 197', 22038, 'Compensation de l’abattement de 50 % de CFE (EPCI) — octobre 2026'], ['ADR 197', 230136, 'Compensation de la CFE hors zone d’activité économique — 2026'], ['', 1283928, 'Fonds de péréquation des ressources intercommunales et communales (FPIC) 2026 — part de la CADEMA']];
for (const [n, v, obj] of anciennes) { const id = next++; store.Arretes.push({id, Numero: n, Objet: obj, Categorie: 'Fiscalité', Sens: 'Recette', Montant: v, Suivi: 'En cours', Fichier: ['L', 9], Source_URL: 'https://exemple.fr/source'}); }
db.tables.Arretes = structuredClone(store.Arretes);
assert.equal(M.arretesToImport().length, 0, 'les anciennes lignes ne déclenchent pas de nouvel import');
assert.equal(M.arretesToFix().length, 3);
show();
const banner = clean(root.querySelector('.arr-fix').textContent);
assert.match(banner, /3 lignes à mettre à jour d’après les arrêtés officiels/);
assert.match(banner, /2026-SG-426 : 22 038 € → 132 229 €/); assert.match(banner, /2026-SG-427 : 230 136 € → 115 071 €/);
root.querySelector('[data-arr-fix]').click(); await wait(80);
assert.equal(M.arretesToFix().length, 0); assert.equal(M.arretesToImport().length, 0);
const maj = M.arretes().filter(x => officielsTous.includes(x.numero));
assert.deepEqual(maj.map(x => [x.numero, x.montant]).sort(), [['2026-SG-426', 132229], ['2026-SG-427', 115071], ['2026-SG-635', 1283928]]);
assert.ok(maj.every(x => x.date && x.suivi === 'En cours' && x.source === 'https://exemple.fr/source'), 'date posée ; suivi et lien conservés');
assert.equal(maj.find(x => x.numero === '2026-SG-635').category, 'Péréquation');
assert.ok(store.Arretes.filter(r => officielsTous.includes(r.Numero)).every(r => r.Fichier?.[1] === 9), 'original conservé');
[...document.querySelectorAll('.toast-act')].at(-1).click(); await wait(80);
assert.equal(M.arretesToFix().length, 3, 'annulation : les anciennes valeurs reviennent');

assert.deepEqual(errors, []);
console.log('arretes: ok');
