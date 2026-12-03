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

/* Modèle : le recueil contient cinq arrêtés, aucun n'est encore une DGF. */
assert.equal(M.ARR_SEED.length, 5);
assert.equal(M.arretesReady(), false);

const page = await import(`${repo}/js/pages/documents.js`);
const root = document.createElement('main'); document.body.appendChild(root);
const ctx = {year: 2026, params: new URLSearchParams('tab=arretes')};
const show = () => { root.innerHTML = page.render(ctx); page.mount(root, ctx); };
show();
assert.match(clean(root.textContent), /Pièces fiscales/);
assert.match(clean(root.textContent), /arrêtés préfectoraux de la CADEMA/);

/* Création de la table avec le recueil. */
root.querySelector('[data-arr-create="seed"]').click(); await wait(80);
assert.equal(sent[0][0], 'AddTable'); assert.equal(sent[0][1], 'Arretes');
assert.ok(sent[0][2].some(c => c.id === 'Fichier' && c.type === 'Attachments'));
assert.equal(sent[1][0], 'BulkAddRecord'); assert.equal(sent[1][2].length, 5);
assert.ok(M.arretesReady()); assert.equal(M.arretes().length, 5);
const dgd = M.arretes().find(a => a.numero === '2026-SG-1068');
assert.equal(dgd.montant, 7000); assert.equal(dgd.sens, 'Recette'); assert.equal(dgd.date.getDate(), 13);
assert.equal(M.arretes()[0].numero, '2026-SG-1068', 'le plus récent en tête');

show();
let t = clean(root.textContent);
assert.match(t, /5 arrêtés concernant la CADEMA/);
assert.match(t, /Recettes notifiées/); assert.match(t, /7 000/);
assert.match(t, /Dépenses imposées/); assert.match(t, /646/);
assert.match(t, /Originaux joints 0\/ 5|0 ?\/ ?5/);
assert.equal(root.querySelectorAll('.arr-row').length, 5);
assert.match(t, /Actes encore à rechercher/); assert.match(t, /FCTVA/);
assert.equal(root.querySelector('.arr-import'), null, 'rien à importer');

/* Filtre par catégorie, puis recherche. */
root.querySelector('[data-arr-cat="Réglementation"]').click(); await wait(10);
assert.equal(root.querySelectorAll('.arr-row').length, 2);
root.querySelector('[data-arr-cat=""]').click(); await wait(10);
const q = root.querySelector('[data-keep="arr-q"]'); q.value = 'enzo'; q.dispatchEvent(new Event('input'));
assert.equal(root.querySelectorAll('.arr-row').length, 1);
q.value = ''; q.dispatchEvent(new Event('input'));

/* Fiche : faits, source, suivi. */
root.querySelector(`[data-arr="${dgd.rowId}"]`).click(); await wait(30);
const dr = () => document.querySelector('[role="dialog"]');
let d = clean(dr().textContent);
assert.match(d, /2026-SG-1068/); assert.match(d, /7 000,00/); assert.match(d, /RAA n° 219 du 18\/11\/2026, pages 40 à 42/);
assert.match(d, /Original non récupéré/); assert.match(d, /pappers\.fr/);
assert.ok(dr().querySelector('a[href^="https://politique.pappers.fr/"][target="_blank"][rel*="noopener"]'));
const f = dr().querySelector('#arr-suivi'); f.querySelector('[name="Suivi"]').value = 'Traité'; f.querySelector('[name="Notes"]').value = 'Encaissé le 20/11/2026';
f.dispatchEvent(new Event('submit', {bubbles: true, cancelable: true})); await wait(60);
const up = sent.filter(a => a[0] === 'UpdateRecord').at(-1);
assert.equal(up[1], 'Arretes'); assert.equal(up[3].Suivi, 'Traité'); assert.equal(up[3].Notes, 'Encaissé le 20/11/2026');
assert.match(clean(dr().textContent), /Traité/);
document.querySelector('[data-close]').click(); await wait(250);

/* Un arrêté retiré du tableau redevient importable. */
store.Arretes = store.Arretes.filter(r => r.Numero !== '2026-SG-865'); db.tables.Arretes = db.tables.Arretes.filter(r => r.Numero !== '2026-SG-865');
show();
assert.match(clean(root.querySelector('.arr-import').textContent), /2026-SG-865/);
root.querySelector('[data-arr-import]').click(); await wait(60);
assert.equal(M.arretes().length, 5);

/* Nouvel arrêté : la DGF trouvée coche la veille. */
show();
root.querySelector('[data-arr-new]').click(); await wait(30);
const form = document.querySelector('#arr-form');
form.querySelector('[name="Numero"]').value = '2026-SG-0400';
form.querySelector('[name="Date_Arrete"]').value = '2026-04-10';
form.querySelector('[name="Objet"]').value = 'Notification de la dotation globale de fonctionnement 2026';
form.querySelector('[name="Categorie"]').value = 'Dotation & recette';
form.querySelector('[name="Sens"]').value = 'Recette';
form.querySelector('[name="Montant"]').value = '9 570 165';
form.querySelector('[name="Source_URL"]').value = 'javascript:alert(1)';
document.querySelector('[data-arr-save]').click(); await wait(40);
assert.ok(!sent.some(a => a[0] === 'AddRecord' && a[1] === 'Arretes'), 'un lien non http est refusé');
form.querySelector('[name="Source_URL"]').value = '';
document.querySelector('[data-arr-save]').click(); await wait(60);
const add = sent.filter(a => a[0] === 'AddRecord' && a[1] === 'Arretes').at(-1);
assert.equal(add[3].Montant, 9570165); assert.equal(add[3].Numero, '2026-SG-0400'); assert.ok(add[3].Date_Arrete > 0);
assert.ok(M.arretesWatch().find(w => w.key === 'DGF').found.length === 1);
document.querySelector('[data-close]').click(); await wait(250);

/* Onglet Pièces fiscales toujours là. */
const ctx2 = {year: 2026, params: new URLSearchParams()};
root.innerHTML = page.render(ctx2); page.mount(root, ctx2);
assert.match(clean(root.textContent), /Arrêtés préfectoraux 6/);

assert.deepEqual(errors, []);
console.log('arretes: ok');
