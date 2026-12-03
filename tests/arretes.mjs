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
assert.deepEqual(M.ARR_SEED.map(s => s.Numero), ['2026-SG-1068', 'ADR 197', 'ADR 197', '']);
assert.deepEqual(M.ARR_SEED.map(s => s.Montant), [7000, 264456, 230136, 1283928]);
assert.equal(M.ARR_SEED[1].Montant, 12 * 22038); assert.equal(M.ARR_SEED[2].Montant, 12 * 19178);
assert.equal(M.ARR_SEED[3].Categorie, 'Péréquation'); assert.equal(M.ARR_SEED[3].Suivi, 'À vérifier');
assert.ok(M.arrInScope('Dotation') && M.arrInScope('Péréquation') && M.arrInScope('Fiscalité'));
assert.ok(M.arrInScope('Dotation & recette'), 'libellé de la première version ramené à « Dotation »');
assert.ok(!M.arrInScope('Mandatement d’office') && !M.arrInScope('Réglementation') && !M.arrInScope('Gouvernance'));
assert.equal(M.arretesReady(), false);

show();
let t = clean(root.textContent);
assert.match(t, /Pièces fiscales/); assert.match(t, /Arrêtés : fiscalité et dotations/);
assert.match(t, /arrêtés de fiscalité et de dotations, au même endroit/);
assert.match(t, /2026-SG-1068 \(DGD\)/); assert.match(t, /compensations de CFE/);

/* Création de la table avec l'arrêté du recueil. */
root.querySelector('[data-arr-create="seed"]').click(); await wait(80);
assert.equal(sent[0][0], 'AddTable'); assert.equal(sent[0][1], 'Arretes');
assert.ok(sent[0][2].some(c => c.id === 'Fichier' && c.type === 'Attachments'));
assert.equal(sent[1][0], 'BulkAddRecord'); assert.equal(sent[1][2].length, 4);
assert.deepEqual(sent[1][3].Date_Arrete.map(v => v === null), [false, true, true, false], 'pas de date inventée');
assert.equal(M.arretes().length, 4);
const dgd = M.arretes().find(x => x.numero === '2026-SG-1068');
assert.equal(dgd.numero, '2026-SG-1068'); assert.equal(dgd.montant, 7000); assert.equal(dgd.category, 'Dotation'); assert.equal(dgd.date.getDate(), 13);

show();
t = clean(root.textContent);
assert.match(t, /4 arrêtés de fiscalité et de dotations/);
assert.match(t, /Montants notifiés/); assert.match(t, /1,8 M€/);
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

const comp = store.Arretes.filter(r => r.Numero === 'ADR 197').map(r => r.id);
store.Arretes = store.Arretes.filter(r => r.Numero !== 'ADR 197'); db.tables.Arretes = db.tables.Arretes.filter(r => r.Numero !== 'ADR 197');
assert.equal(M.arretesToImport().length, 2);
show();
assert.match(clean(root.querySelector('.arr-import').textContent), /2 arrêtés connus ne figurent pas encore/);
root.querySelector('[data-arr-import]').click(); await wait(80);
assert.equal(M.arretesToImport().length, 0); assert.equal(M.arretes().filter(x => x.numero === 'ADR 197').length, 2);
assert.ok(comp.length === 2);

/* Table créée en 22.31 avec les douzièmes : pas de doublon, correction proposée. */
for (const s of M.ARR_SEED.filter(x => x._mensuel)) store.Arretes = store.Arretes.filter(r => r.Montant !== s.Montant);
db.tables.Arretes = structuredClone(store.Arretes);
for (const [mens, obj] of [[22038, 'Compensation de l’abattement de 50 % de CFE (EPCI) — octobre 2026'], [19178, 'Compensation de la CFE hors zone d’activité économique — octobre 2026']]) {
  const id = next++; const r = {id, Numero: 'ADR 197', Objet: obj, Categorie: 'Fiscalité', Sens: 'Recette', Montant: mens, Suivi: 'En cours'}; store.Arretes.push(r); db.tables.Arretes.push({...r});
}
assert.equal(M.arretesToImport().length, 0, 'les lignes mensuelles ne déclenchent pas de nouvel import');
assert.equal(M.arretesToFix().length, 2);
show();
assert.match(clean(root.querySelector('.arr-fix').textContent), /22 038 € → 264 456 € sur l’année/);
root.querySelector('[data-arr-fix]').click(); await wait(80);
assert.equal(M.arretesToFix().length, 0);
const fixed = M.arretes().filter(x => x.numero === 'ADR 197').map(x => x.montant).sort((p, q) => p - q);
assert.deepEqual(fixed, [230136, 264456]);
assert.ok(M.arretes().filter(x => x.numero === 'ADR 197').every(x => x.suivi === 'En cours'), 'le suivi saisi est conservé');

assert.deepEqual(errors, []);
console.log('arretes: ok');
