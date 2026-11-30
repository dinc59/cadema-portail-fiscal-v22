// Lancer : node tests/dotations.mjs "$PWD"
import assert from 'node:assert/strict';
const repo = process.argv[2];
const { errors } = await import('./dom-setup.mjs');
const {db} = await import(`${repo}/js/grist.js`);
const M = await import(`${repo}/js/model.js`);
const wait = ms => new Promise(r => setTimeout(r, ms));
const clean = s => s.replace(/\s+/g, ' ').replace(/[  ]/g, ' ');
const store = {Parametres: [], Taxes: [], Documents_Fiscaux: [], Entreprises_RS: [], Suivi_RS_Annuel: [], FPIC_Repartition: [], DGF_Detail: [], Utilisateurs: [], Taches: [], Plans_Actions: [], Calendrier_Fiscal: []};
db.status = 'ready'; db.tables = structuredClone(store);
const sent = []; const cols = {};
const columnar = (rs, n) => { const o = {id: rs.map(r => r.id)}; for (const k of new Set([...(cols[n] || []), ...rs.flatMap(r => Object.keys(r))])) if (k !== 'id') o[k] = rs.map(r => r[k] ?? null); return o; };
window.grist = globalThis.grist = {docApi: {
  async applyUserActions(a) { sent.push(...a); for (const x of a) {
    if (x[0] === 'AddTable') { store[x[1]] = []; cols[x[1]] = x[2].map(c => c.id); }
    if (x[0] === 'BulkAddRecord') x[2].forEach((_, i) => store[x[1]].push({id: store[x[1]].length + 1, ...Object.fromEntries(Object.keys(x[3]).map(k => [k, x[3][k][i]]))}));
    if (x[0] === 'BulkRemoveRecord') store[x[1]] = store[x[1]].filter(r => !x[2].includes(r.id));
  } return {retValues: []}; },
  async fetchTable(n) { if (!store[n]) throw new Error('KeyError'); return columnar(store[n], n); }}};

/* Copie figée */
assert.deepEqual(M.ofgl().years, [2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026]);
assert.equal(M.ofglValue('Montant DGF', 2026), 11199729); assert.equal(M.ofglValue('Population DGF', 2026), 108029);
assert.equal(M.ofgl().peers.length, 5);
for (const y of M.ofgl().years) {
  const b = M.ofglValue('Montant Dotation de base', y), p = M.ofglValue('Montant Dotation de péréquation', y), g = M.ofglValue('Garantie', y) || 0, pl = M.ofglValue('Plafonnement', y) || 0, e = M.ofglValue('Ecrêtement', y) || 0;
  assert.ok(Math.abs(b + p + g - pl - e - M.ofglValue('Montant DGF', y)) < 2, `base + péréquation ± ajustements = DGF ${y}`);
}
/* CIF reconstitué et effets */
for (const y of M.ofgl().years) { const b = M.cifBreakdown(y); assert.ok(Math.abs(b.computed - b.published) < 0.005, `CIF ${y} reconstitué (${b.computed} / ${b.published})`); }
const dd = M.dgfDrivers(2026); assert.ok(Math.abs(dd.pop + dd.cif + dd.other - dd.delta) < 1); assert.ok(dd.cif > dd.pop && dd.pop > 300000);
assert.equal(dd.effTo, 0.6, 'CIF retenu plafonné à 60 %'); assert.ok(Math.round(dd.cif) === 606618);
const cd = M.cifDrivers(2026); assert.equal(cd.list[0].label, 'Redevance assainissement'); assert.equal(cd.list[0].side, 'Communes');
/* Page */
const fin = await import(`${repo}/js/pages/finances.js`);
const root = document.createElement('main'); document.body.appendChild(root);
const ctx = {year: 2026, params: new URLSearchParams('tab=dotations')};
root.innerHTML = fin.render(ctx); fin.mount(root, ctx);
const t = clean(root.textContent);
assert.match(t, /DGF 2026 11,2 M€/); assert.match(t, /×2,1 depuis 2018/); assert.match(t, /108 029/); assert.match(t, /61,9 %/); assert.match(t, /moyenne des CA : 39,6 % \(2024\)/);
assert.match(t, /128 €/); assert.match(t, /3,6 fois moins/); assert.match(t, /89,5 % de la DGF 2026 vient de la péréquation/);
assert.match(t, /Les 5 intercommunalités de l’île en 2026/);
assert.match(t, /\+ 1,6 M€ entre 2025 et 2026 : d’où ça vient/); assert.match(t, /CIF 2026 : 61,9 %/); assert.match(t, /Au plafond de 60 %/); assert.match(t, /rester au-dessus de 60 %/); assert.match(t, /\+ 607 k€/); assert.match(t, /Redevance assainissement \(communes\)/); assert.ok(root.querySelector('svg.wf')); assert.ok(root.querySelector('.dot-peers tr.is-me'));
assert.equal(root.querySelectorAll('.dc-g').length, 9);
const q = root.querySelector('[data-dot-q]'); q.value = 'cif'; q.dispatchEvent(new Event('input'));
assert.ok([...root.querySelectorAll('.dot-table tbody tr')].filter(r => !r.hidden).length >= 2);
assert.ok(!/NaN|undefined|Infinity|\[object/.test(root.innerHTML));
/* Accueil */
const acc = await import(`${repo}/js/pages/accueil.js`);
const a = acc.render({year: 2026, app: {profile: ''}});
assert.match(clean(a), /DGF 2026 \(dotations de l’État\)/); assert.match(a, /href="#\/finances\?tab=dotations"/);
/* Import CSV */
const {parseOfglCsv} = await import(`${repo}/js/pages/dotations.js`);
const csv = '﻿Exercice;Strate population;Nature juridique;Champ géographique;Code Région;Nom Région;Code Département;Nom Département;Code Siren Collectivité;Nom Collectivité;Catégorie;Unité;Variable;Valeur\n'
  + '2027;x;x;x;06;MAYOTTE;976;MAYOTTE;200060457;CA DEMBENI/MAMOUDZOU (976);Général;euros;Montant DGF;12000000\n'
  + '2027;x;x;x;06;MAYOTTE;976;MAYOTTE;200060457;CA DEMBENI/MAMOUDZOU (976);Dotation d\'intercommunalité;habitants;Population DGF;115500\n'
  + '2027;x;x;x;84;X;63;PUY;246300701;AUTRE;Général;euros;Montant DGF;1\n';
const parsed = parseOfglCsv(csv);
assert.equal(parsed.length, 2, 'seules les lignes de Mayotte sont gardées'); assert.equal(parsed[0].Valeur, 12000000);
assert.throws(() => parseOfglCsv('a;b\n1;2\n'), /ne ressemble pas/);
const file = {text: async () => csv};
const input = root.querySelector('[data-dot-file]');
Object.defineProperty(input, 'files', {value: [file], configurable: true});
input.dispatchEvent(new Event('change')); await wait(30);
document.querySelector('.modal button.btn-primary').click(); await wait(80);
assert.equal(sent[0][0], 'AddTable'); assert.equal(sent[0][1], 'OFGL_Dotations'); assert.equal(sent[1][0], 'BulkAddRecord');
assert.equal(M.ofgl().fromGrist, true); assert.equal(M.ofglValue('Montant DGF', 2027), 12000000); assert.equal(M.gemapiPopulation().value, 115500, 'la population DGF importée sert au plafond GEMAPI');
assert.deepEqual(errors, []);
console.log('dotations OK');
