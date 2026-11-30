/* Taux votés (#/taux) : taux en vigueur depuis la création de la CADEMA,
   évolutions proposées pour 2027 et produit GEMAPI. Un clic sur un taux
   ouvre sa fiche : historique, source, délibération en PDF.
   Un taux « proposé » le reste tant que le taux voté n'est pas saisi
   dans la table Taxes pour l'exercice. */
import * as M from '../model.js';
import { act, fieldsFor, rows, uploadAttachment, openAttachment, attachmentIds } from '../grist.js';
import { esc, attr, icon, fmt, badge, openDrawer, closeDrawer, toast, confirmDialog } from '../ui.js';
import { author } from '../main.js';

const pct = r => r === null || r === undefined ? '—' : `${r.toLocaleString('fr-FR', {minimumFractionDigits: 2, maximumFractionDigits: 2})} %`;
const RATE_COLOR = {TFPB: 'var(--info)', TFPNB: 'var(--warn)', THRS: 'var(--serious)'};
const color = code => RATE_COLOR[code] || `var(--s${M.taxByCode(code)?.slot || 1})`;
const span = p => p.from === p.to ? `${p.from}` : `${p.from}–${p.to}`;
const CURRENT = ['CFE', 'TEOM', 'VM'];
const PROPOSAL_ROWS = ['TEOM', 'TFPB', 'TFPNB', 'THRS', 'GEMAPI', 'CFE'];

function summary(code, current, horizon) {
  const hist = M.rateHistory(code, horizon);
  const cur = hist.find(p => p.from <= current && p.to >= current) || hist[hist.length - 1];
  const next = hist.find(p => p.from > current && p.proposed) || null;
  /* Périodes déjà en vigueur : une période qui déborde sur l'exercice proposé compte aussi. */
  const known = hist.filter(p => p.rate !== null && !p.proposed && p.from <= current);
  const gap = hist.find(p => p.rate === null && !p.absent && p.from <= current);
  return {hist, cur, next, changes: known.length - 1, gap, instituted: known[0]?.from ?? null, since: cur.rate !== null ? cur.from : null};
}

function rateCard(code, current, horizon) {
  const r = summary(code, current, horizon);
  const ceil = M.rateCeiling(code);
  return `<article class="card rate-card" data-rate="${code}" role="button" tabindex="0" aria-label="Fiche du taux ${attr(code)}">
    <span class="rate-top"><span class="sw" style="background:${color(code)}"></span><b>${esc(code)}</b>
      ${r.next ? badge(`Hausse proposée ${r.next.from}`, 'warn') : r.cur.rate === null ? badge('À compléter', 'warn') : r.changes === 0 && !r.gap ? badge('Inchangé', 'good') : badge(`${r.changes + 1} taux successifs`, 'info')}</span>
    <span class="rate-value">${esc(pct(r.cur.rate))}</span>
    <span class="rate-label">${esc(M.RATE_INFO[code].label)}</span>
    <span class="rate-meta">${r.since ? `En vigueur depuis ${r.cur.effect ? esc(r.cur.effect) : r.since}` : 'Taux en vigueur non renseigné'}${r.changes > 0 && r.instituted ? ` · institué en ${r.instituted}` : ''}</span>
    ${r.next ? `<span class="rate-next">${icon('right', 14)}<b>${esc(pct(r.next.rate))}</b> proposé pour ${r.next.from} · vote du ${esc(M.PROPOSAL.vote)}</span>` : ''}
    ${ceil ? `<span class="rate-meta">Plafond ${esc(pct(ceil.rate))} : ${esc(ceil.note)}${ceil.toConfirm ? ` ${badge('À confirmer', 'warn')}` : ''}</span>` : ''}
    <span class="rate-open">Historique et délibération ${icon('right', 14)}</span>
  </article>`;
}

function proposalCard(current) {
  const y = M.PROPOSAL.year;
  const total = M.proposalTotal();
  const g = M.gemapiProduct(current);
  const row = code => {
    if (code === 'GEMAPI') return `<tr data-href="#gemapi"><td><span class="cell-name"><span class="sw" style="background:var(--accent)"></span><span><span class="strong">GEMAPI</span><span class="sub">Produit voté, pas de taux</span></span></span></td>
      <td class="num">${esc(fmt.eur(g?.amount ?? null))}</td><td class="num">Reconduction</td><td class="num muted">0 €</td><td>${badge('Hypothèse', 'neutral')}</td></tr>`;
    const now = M.rateFor(code, current), nxt = M.rateFor(code, y);
    const changed = nxt && nxt.rate !== (now?.rate ?? null);
    const gain = M.proposalGain(code);
    return `<tr data-rate="${code}"><td><span class="cell-name"><span class="sw" style="background:${color(code)}"></span><span><span class="strong">${esc(code)}${M.RATE_INFO[code].additional ? ' additionnelle' : ''}</span><span class="sub">${esc(M.RATE_INFO[code].label)}</span></span></span></td>
      <td class="num">${now?.rate == null ? '0 %' : esc(pct(now.rate))}</td>
      <td class="num"><b>${esc(pct(nxt?.rate ?? now?.rate))}</b></td>
      <td class="num">${gain ? `<span class="delta up">+ ${esc(fmt.eur(gain))}</span>` : '<span class="muted">0 €</span>'}</td>
      <td>${!changed ? badge('Inchangé', 'neutral') : nxt.proposed ? badge('Proposé', 'warn') : badge('Voté', 'good')}</td></tr>`;
  };
  return `<article class="card mt" id="propositions">
    <div class="card-head"><div><p class="card-eyebrow">Pacte financier et fiscal</p><h2>Les mesures soumises au vote</h2>
      <p class="card-sub">Soumises au conseil communautaire du ${esc(M.PROPOSAL.vote)} : ce sont des propositions tant que le vote n’a pas eu lieu.</p></div>
      ${badge(`+ ${fmt.short(total)} attendus`, 'good')}</div>
    <div class="table-wrap"><table class="t">
      <thead><tr><th>Mesure</th><th class="num">${current}</th><th class="num">${y} proposé</th><th class="num">Recette nouvelle</th><th>État</th></tr></thead>
      <tbody>${PROPOSAL_ROWS.map(row).join('')}</tbody>
      <tfoot><tr><td>Total</td><td></td><td></td><td class="num">+ ${esc(fmt.eur(total))}</td><td></td></tr></tfoot>
    </table></div>
    <div class="card-foot"><span class="muted">Estimations à base constante (bases prévisionnelles ${current}), sous réserve du vote et des bases définitives de l’état 1259 de ${y}. Source : ${esc(M.PROPOSAL.source)}.</span></div>
  </article>`;
}

function gemapiCard(current) {
  const hist = M.gemapiHistory(current);
  const cur = M.gemapiProduct(current);
  const prev24 = M.gemapiProduct(2024);
  const cap = M.gemapiCeiling();
  const max = Math.max(cap.ceiling, ...hist.map(h => h.amount || 0));
  const hy = M.GEMAPI.hypothesis;
  const voted = M.gemapiProduct(hy.year);
  const used = cur ? cur.amount / cap.ceiling : 0;
  const drop = cur && prev24 ? cur.amount - prev24.amount : null;
  return `<article class="card mt" id="gemapi">
    <div class="card-head"><div><p class="card-eyebrow">Taxe GEMAPI</p><h2>${cur ? `${esc(fmt.eur(cur.amount))} votés pour ${current}` : 'Produit non renseigné'}</h2>
      <p class="card-sub">Gestion des milieux aquatiques et prévention des inondations. Pas de taux : le conseil arrête chaque année un produit, avant le 15 avril (art. 1530 bis et 1639 A du CGI).</p></div>
      ${badge('Reconduit · aucune hausse programmée', 'neutral')}</div>
    <div class="card-body">
      <div class="gemapi-kpis">
        <div><span>Par habitant</span><b>${cur ? esc((cur.amount / cap.population.value).toLocaleString('fr-FR', {minimumFractionDigits: 2, maximumFractionDigits: 2})) : '—'} €</b><em>plafond légal ${M.GEMAPI.ceilingPerHabitant} €</em></div>
        <div><span>Plafond légal</span><b>${esc(fmt.eur(cap.ceiling))}</b><em>${esc(fmt.pct(used))} utilisé</em></div>
        <div><span>Marge restante</span><b>${esc(fmt.eur(cur ? cap.ceiling - cur.amount : null))}</b><em>sous le plafond par habitant</em></div>
      </div>
      <div class="gemapi-cap" aria-hidden="true"><span style="width:${(Math.min(1, used) * 100).toFixed(1)}%"></span></div>
      <p class="muted gemapi-note">Calculé sur ${esc(fmt.int(cap.population.value))} habitants, ${esc(cap.population.label)}${cap.population.detail ? ` (${esc(cap.population.detail)})` : ''}.${cap.population.year ? ` C’est la population qui fait foi pour le plafond (art. L. 2334-2 CGCT). Le recensement INSEE de 2026 (${esc(fmt.int(M.GEMAPI.population.value))} habitants en population municipale) n’y est pas encore intégré : une fois authentifié, il devrait relever le plafond à partir de ${cap.population.year + 1}, à environ ${esc(fmt.eur(M.GEMAPI.population.value * M.GEMAPI.ceilingPerHabitant))} au moins.` : ''}${cap.population.fromGrist ? '' : ` Avant le recensement, ${esc(fmt.int(cap.population.previous))} habitants donnaient un plafond de ${esc(fmt.eur(cap.previousCeiling))}. Le plafond légal se calcule sur la population DGF (art. L. 2334-2 CGCT), un peu supérieure : saisissez-la dans Parametres (clé POPULATION_DGF) dès sa notification.`} Le produit reste aussi plafonné par le coût prévisionnel de la compétence GEMAPI.</p>
      <p class="menu-label" style="padding:18px 0 8px">Produit voté par exercice</p>
      <div class="gemapi-bars">${hist.map(h => `<div class="gb${h.year === current ? ' on' : ''}"><em>${esc(fmt.short(h.amount))}</em><span style="height:${h.amount ? (h.amount / max * 100).toFixed(1) : 0}%"></span><b>${h.year}</b></div>`).join('')}
        <div class="gb is-next"><em>${voted ? esc(fmt.short(voted.amount)) : 'à arrêter'}</em><span style="height:${((voted?.amount ?? hy.amount) / max * 100).toFixed(1)}%"></span><b>${hy.year}</b></div></div>
      <p class="muted gemapi-note">${hy.year} : ${voted ? `produit saisi (${esc(fmt.eur(voted.amount))})` : `hypothèse « ${esc(hy.label.toLowerCase())} » (${esc(fmt.eur(hy.amount))}). ${esc(hy.note)}`}</p>
      ${drop ? `<div class="notice notice-warn mt">${icon('alert', 16)}<span><b>Point d’attention sur le projet de Pacte :</b> un « rétablissement de la taxe GEMAPI au niveau de 2024 » (${esc(fmt.eur(prev24.amount))}) serait une <b>baisse de ${esc(fmt.eur(drop))} par an</b> (${esc(fmt.delta(-drop / cur.amount))}) par rapport au produit actuel, et non une recette supplémentaire. La formulation est à revoir.</span></div>` : ''}
    </div>
  </article>`;
}


/* ── Points à confirmer ───────────────────────────────────────────── */
function checksCard() {
  const list = M.rateChecks();
  if (!list.length) return `<div class="notice notice-good mt">${icon('check', 16)}<span>Aucun taux ni plafond en attente de confirmation.</span></div>`;
  return `<details class="card mt checks-card" id="a-confirmer">
    <summary class="checks-sum">${icon('alert', 16)}<b>${list.length} chiffre${list.length > 1 ? 's' : ''} à confirmer</b><span class="muted">avant de les présenter comme sûrs</span><span class="checks-more">Voir ${icon('chevron', 14)}</span></summary>
    <p class="card-sub checks-intro">Ces valeurs ne reposent pas encore sur une pièce officielle. Chaque point disparaît dès qu’il est confirmé dans Grist.</p>
    <ul class="checks-list">${list.map(c => `<li><span class="checks-code">${esc(c.code)}</span><span class="row-main"><b>${esc(c.title)}</b><span>${esc(c.detail || '')}</span><span class="checks-how">${icon('right', 13)}${esc(c.how)}</span></span></li>`).join('')}</ul>
  </details>`;
}

/* ── Simulateur ───────────────────────────────────────────────────── */
const sim = {rates: null};
function simDefaults(current) {
  const y = M.PROPOSAL.year;
  return Object.fromEntries(M.SIM_CODES.map(c => { const n = M.rateFor(c, y); return [c, n && !n.absent && n.rate !== null ? n.rate : 0]; }));
}
function simBody(current) {
  const r = M.simulate(sim.rates, current);
  const prop = M.simulate(simDefaults(current), current);
  return `<div class="table-wrap"><table class="t sim-table">
      <thead><tr><th>Taxe</th><th class="num">Base</th><th class="num">Taux ${current}</th><th class="num">Taux simulé</th><th class="num">Produit simulé</th><th class="num">Écart</th></tr></thead>
      <tbody>${r.lines.map(l => `<tr${l.overCeiling ? ' class="is-over"' : ''}>
        <td><span class="cell-name"><span class="sw" style="background:${color(l.code)}"></span><span><span class="strong">${esc(l.code)}</span><span class="sub">${esc(M.RATE_INFO[l.code].label)}</span></span></span></td>
        <td class="num">${esc(fmt.short(l.base))}${l.baseFromGrist ? '' : '<sup>*</sup>'}</td>
        <td class="num">${esc(pct(l.current))}</td>
        <td class="num"><input class="input sim-input" type="number" inputmode="decimal" step="0.01" min="0" max="100" value="${attr(String(l.rate))}" data-sim="${l.code}" aria-label="Taux simulé ${attr(l.code)}"> %
          ${l.overCeiling ? `<span class="sub late">au-dessus du plafond ${esc(pct(l.ceiling))}</span>` : ''}</td>
        <td class="num">${esc(fmt.eur(l.product))}</td>
        <td class="num">${l.gain ? `<span class="delta ${l.gain > 0 ? 'up' : 'down'}">${l.gain > 0 ? '+ ' : '− '}${esc(fmt.eur(Math.abs(l.gain)))}</span>` : '<span class="muted">0 €</span>'}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td>Total</td><td></td><td></td><td></td><td class="num">${esc(fmt.eur(r.product))}</td><td class="num"><b>${r.gain >= 0 ? '+ ' : '− '}${esc(fmt.eur(Math.abs(r.gain)))}</b></td></tr></tfoot>
    </table></div>
    <p class="sim-compare">${Math.abs(r.gain - prop.gain) < 1 ? 'Ce scénario correspond aux propositions soumises au vote.' : `Écart avec les propositions soumises au vote : <b>${r.gain - prop.gain >= 0 ? '+ ' : '− '}${esc(fmt.eur(Math.abs(r.gain - prop.gain)))}</b>.`}</p>`;
}
function simCard(current) {
  if (!sim.rates) sim.rates = simDefaults(current);
  const estimated = M.SIM_CODES.some(c => !M.simBase(c).fromGrist);
  return `<article class="card mt" id="simulateur">
    <div class="card-head"><div><p class="card-eyebrow">Simulateur</p><h2>Et si on votait d’autres taux ?</h2>
      <p class="card-sub">Changez un taux : le produit et l’écart avec ${current} se recalculent. Le scénario de départ est celui soumis au vote du ${esc(M.PROPOSAL.vote)}.</p></div>
      <button class="btn btn-sm" data-sim-reset>${icon('refresh', 14)}Revenir aux propositions</button></div>
    <div data-sim-body>${simBody(current)}</div>
    <div class="card-foot"><span class="muted">${estimated ? '* Base déduite des simulations DGFiP du projet de Pacte (recette ÷ écart de taux) : ordre de grandeur, pas une base notifiée. Saisissez la base de l’état 1259 dans Parametres (BASE_CFE, BASE_TEOM…) pour la remplacer. ' : ''}Calcul à base constante : n’intègre ni l’évolution des bases, ni les exonérations, ni les règles de lien entre taux (art. 1636 B sexies du CGI). Seuls les plafonds connus sont contrôlés.</span></div>
  </article>`;
}

/* ── Référentiel ──────────────────────────────────────────────────── */
export function refCard() {
  const inGrist = M.refInGrist();
  const n = rows(M.REF_TABLE).length;
  const missingParams = M.paramSeed();
  if (inGrist && !missingParams.length) return `<div class="notice mt">${icon('check', 16)}<span>Taux de référence lus dans Grist (table <b>Referentiel_Taux</b>, ${n} ligne${n > 1 ? 's' : ''}). Gains attendus, plafonds et bases du simulateur se corrigent dans <b>Parametres</b>. Un taux saisi dans la table Taxes pour un exercice l’emporte toujours.</span></div>`;
  return `<article class="card mt" id="referentiel">
    <div class="card-head"><div><p class="card-eyebrow">Référentiel</p><h2>${inGrist ? 'Compléter les paramètres dans Grist' : 'Corriger les taux sans attendre une mise à jour'}</h2>
      <p class="card-sub">${inGrist ? `La table Referentiel_Taux existe. Il manque ${missingParams.length} paramètre${missingParams.length > 1 ? 's' : ''} (gains attendus, plafonds, bases du simulateur) dans Parametres.`
        : 'Aujourd’hui, les taux historiques, les plafonds et les gains attendus sont écrits dans le code du portail : les corriger demande une mise à jour. Un clic les copie dans Grist ; l’équipe les corrige ensuite directement dans le document, et le portail suit.'}</p></div></div>
    <div class="card-body"><ul class="ref-what">
      ${inGrist ? '' : `<li>Nouvelle table <b>Referentiel_Taux</b> : ${M.referenceSeed().length} lignes (Code, A_partir_de, Taux, Statut, Effet, Source). Statut : ${M.REF_STATUSES.map(esc).join(', ')}.</li>`}
      ${missingParams.length ? `<li>${missingParams.length} ligne${missingParams.length > 1 ? 's' : ''} ajoutée${missingParams.length > 1 ? 's' : ''} dans <b>Parametres</b> : ${missingParams.map(p => esc(p.Cle)).join(', ')}.</li>` : ''}
      <li>Rien n’est modifié ni supprimé dans les tables existantes.</li></ul></div>
    <div class="card-foot"><span class="muted">Nécessite l’accès complet du widget.</span><button class="btn btn-primary" data-ref-create>${icon('table', 15)}${inGrist ? 'Ajouter les paramètres' : 'Copier le référentiel dans Grist'}</button></div>
  </article>`;
}

export async function createRef(btn) {
  const inGrist = M.refInGrist();
  const params = M.paramSeed();
  const ok = await confirmDialog({title: inGrist ? 'Ajouter les paramètres ?' : 'Copier le référentiel dans Grist ?',
    message: `${inGrist ? '' : `La table Referentiel_Taux sera créée avec ${M.referenceSeed().length} lignes. `}${params.length} paramètre(s) seront ajoutés dans Parametres. Aucune donnée existante n’est modifiée.`, confirm: inGrist ? 'Ajouter' : 'Copier dans Grist'});
  if (!ok) return;
  btn.disabled = true;
  try {
    const actions = [];
    if (!inGrist) {
      actions.push(['AddTable', M.REF_TABLE, M.REF_COLUMNS.map(c => ({id: c.id, type: c.type, isFormula: false}))]);
      const seed = M.referenceSeed();
      actions.push(['BulkAddRecord', M.REF_TABLE, seed.map(() => null), Object.fromEntries(M.REF_COLUMNS.map(c => [c.id, seed.map(r => r[c.id])]))]);
    }
    if (params.length) {
      const cols = Object.keys(fieldsFor('Parametres', params[0]));
      actions.push(['BulkAddRecord', 'Parametres', params.map(() => null), Object.fromEntries(cols.map(k => [k, params.map(p => p[k])]))]);
    }
    await act(actions, [M.REF_TABLE, 'Parametres']);
    toast(inGrist ? 'Paramètres ajoutés dans Grist' : 'Référentiel copié dans Grist : les corrections se font désormais dans le document', 'ok', {timeout: 7000});
  } catch (err) { toast(err.message, 'error'); btn.disabled = false; }
}

function calendarCard() {
  const steps = [
    ['30 novembre 2026', 'Conseil communautaire : vote du taux de TEOM et des taux additionnels (TFPB, TFPNB, THRS) applicables à compter de 2027.'],
    ['Début 2027', 'Point avec le service GEMAPI sur ses besoins, pour arrêter le produit 2027.'],
    ['Avant le 15 avril 2027', 'Vote du produit GEMAPI 2027 ; retour de l’état 1259 signé à la DRFiP avec les taux votés.'],
    ['Second semestre 2027', 'Émission des rôles et premiers encaissements des nouvelles recettes.'],
    ['À partir de 2028', 'Rien n’est décidé. Repères à réexaminer après bilan : taux d’équilibre de la TEOM à 22,14 % (13,2 M€) ; option haute des taxes additionnelles à 7,38 M€ (TFPB 9,52 %, TFPNB 4,42 %, THRS 15,91 %).'],
  ];
  return `<article class="card mt"><div class="card-head"><div><p class="card-eyebrow">Calendrier</p><h2>Prochaines étapes</h2></div></div>
    <div class="card-body"><ol class="rate-steps">${steps.map(([d, t], i) => `<li${i === steps.length - 1 ? ' class="is-later"' : ''}><b>${esc(d)}</b><span>${esc(t)}</span></li>`).join('')}</ol></div></article>`;
}

const TABS = [
  ['taux', 'Taux en vigueur', 'target'],
  ['2027', `Propositions ${M.PROPOSAL.year}`, 'chart'],
  ['gemapi', 'GEMAPI', 'landmark'],
];
const taxTabs = tab => `<div class="toolbar"><nav class="tabs" aria-label="Vues">${TABS.map(([k, l, ic]) =>
  `<a href="#/taux${k === 'taux' ? '' : `?tab=${k}`}"${tab === k ? ' aria-current="page"' : ''}>${icon(ic, 15)}${esc(l)}${k === 'taux' && M.rateChecks().length ? ` <span class="count">${M.rateChecks().length}</span>` : ''}</a>`).join('')}</nav></div>`;

export function render({year, params}) {
  const current = Math.max(year, new Date().getFullYear());
  const horizon = M.rateHorizon(current);
  const first = M.FIRST_FISCAL_YEAR;
  const codes = [...CURRENT, 'TFPB', 'TFPNB', 'THRS'];
  const tab = TABS.some(t => t[0] === params?.get?.('tab')) ? params.get('tab') : 'taux';
  const head = {
    taux: ['Taux votés', 'Les taux en vigueur depuis la création de la CADEMA (31 décembre 2015). Cliquez un taux pour son historique, sa source et sa délibération.'],
    2027: [`Évolutions proposées pour ${M.PROPOSAL.year}`, `Ce qui est soumis au conseil du ${M.PROPOSAL.vote}, ce que ça rapporterait, et un simulateur pour tester d’autres taux.`],
    gemapi: ['Taxe GEMAPI', 'Produit voté chaque année, plafond légal et marge restante.'],
  }[tab];
  const body = {
    taux: () => `
  <section class="grid g-3 rate-grid">${CURRENT.map(c => rateCard(c, current, horizon)).join('')}</section>
  ${checksCard()}
  <article class="card mt rate-timeline-card">
    <div class="card-head"><div><p class="card-eyebrow">Trajectoire</p><h2>${first} – ${horizon}</h2>
      <p class="card-sub">Une bande par taxe ; chaque segment est une période à taux constant. Les segments rayés sont proposés au vote, non encore adoptés.</p></div></div>
    <div class="card-body">
      ${codes.map(code => { const h = M.rateHistory(code, horizon); return `<div class="rate-row">
        <span class="rate-row-name"><span class="sw" style="background:${color(code)}"></span>${esc(code)}</span>
        <span class="rate-line">${h.map(p => `<span class="rate-seg${p.absent ? ' is-absent' : p.rate === null ? ' is-unknown' : ''}${p.toConfirm ? ' is-unsure' : ''}${p.proposed ? ' is-proposed' : ''}" style="flex:${p.to - p.from + 1}${p.rate === null ? '' : `;--seg:${color(code)}`}" data-tip="${attr(`<b>${esc(code)} ${esc(span(p))}</b> · ${p.absent ? 'non institué' : p.rate === null ? 'taux non renseigné' : esc(pct(p.rate))}${p.proposed ? ' · proposé' : ''}${p.toConfirm ? ' · à confirmer' : ''}${p.source ? `<br>${esc(p.source)}` : ''}`)}">${p.absent ? 'Non institué' : p.rate === null ? 'Non renseigné' : esc(pct(p.rate))}</span>`).join('')}</span>
      </div>`; }).join('')}
      <div class="rate-axis"><span>${first}</span><span>${horizon}</span></div>
      <div class="legend mt"><span><span class="hatch"></span> proposé, non encore voté</span><span class="muted">Bande claire : taux à confirmer sur délibération</span></div>
    </div>
  </article>
  <p class="muted tab-note">${icon('info', 14)} Un taux voté se saisit dans <b>Recettes</b> (colonne Taux de l’exercice) : il l’emporte sur la référence. Le référentiel des taux se gère dans <a class="link" href="#/equipe">Équipe &amp; paramètres</a>.</p>`,
    2027: () => `${proposalCard(current)}${simCard(current)}${calendarCard()}`,
    gemapi: () => `${gemapiCard(current)}
  <p class="muted tab-note">${icon('info', 14)} Le produit GEMAPI voté se saisit dans la table Taxes avec le code <b>GEMAPI</b> ; la population DGF, dans Parametres (POPULATION_DGF).</p>`,
  }[tab]();
  return `
  <section class="ph">
    <div><p class="ph-eyebrow">Fiscalité</p><h1>${esc(head[0])}</h1><p class="ph-lede">${esc(head[1])}</p></div>
    <div class="ph-actions"><button class="btn btn-primary" data-rates-print>${icon('download', 16)}Imprimer (PDF)</button></div>
  </section>
  ${taxTabs(tab)}
  ${body}`;
}

function rateDrawer(code) {
  const current = new Date().getFullYear();
  const {hist, cur, next} = summary(code, current, M.rateHorizon(current));
  const info = M.RATE_INFO[code];
  const docs = M.rateDocs(code);
  openDrawer({
    title: `${code} · ${pct(cur.rate)}${next ? ` → ${pct(next.rate)} proposé` : ''}`, subtitle: esc(info.label),
    body: `<dl class="rate-facts">
        <div><dt>Assiette</dt><dd>${esc(info.base)}</dd></div>
        <div><dt>Redevables</dt><dd>${esc(info.payer)}</dd></div>
        <div><dt>En vigueur depuis</dt><dd>${cur.absent ? 'Non institué' : cur.rate === null ? 'Non renseigné' : cur.from}</dd></div>
      </dl>
      ${next ? `<div class="notice notice-warn mt">${icon('alert', 16)}<span><b>${esc(pct(next.rate))} proposé pour ${next.from}</b>, soumis au conseil communautaire du ${esc(M.PROPOSAL.vote)}${M.proposalGain(code) ? ` : recette nouvelle estimée à ${esc(fmt.eur(M.proposalGain(code)))} à base constante` : ''}. Saisissez le taux voté dans Recettes pour le confirmer.</span></div>` : ''}
      <p class="menu-label" style="padding:18px 0 8px">Historique</p>
      <div class="rate-periods">${[...hist].reverse().map(p => `<div class="rate-period${p.rate === null && !p.absent ? ' is-unknown' : ''}">
        <span class="rate-period-y">${esc(span(p))}</span><b>${p.absent ? 'Non institué' : p.rate === null ? 'Non renseigné' : esc(pct(p.rate))}</b>
        <span class="muted">${p.rate === null && !p.absent ? 'Saisir le taux de ces exercices dans Recettes.' : esc([p.effect ? `Depuis le ${p.effect}` : '', p.source].filter(Boolean).join(' · '))}${p.proposed ? ' ' + badge('Proposé', 'warn') : ''}${p.toConfirm ? ' ' + badge('À confirmer', 'warn') : ''}${p.fromGrist ? ' ' + badge('Grist', 'neutral') : ''}</span></div>`).join('')}</div>
      <p class="menu-label" style="padding:18px 0 8px">Délibération</p>
      ${docs.length ? docs.map(d => {
        const ids = attachmentIds(d.file);
        return `<div class="doc"><span class="doc-ic">${icon('file', 18)}</span><span class="row-main"><b>${esc(d.title)}</b><span>${esc([d.year ? `exercice ${d.year}` : '', fmt.size(d.size)].filter(Boolean).join(' · '))}</span></span>
          ${ids.length ? `<button class="btn btn-sm" data-att="${ids[0]}">${icon('download', 14)}PDF</button>` : d.link ? `<a class="btn btn-sm" href="${attr(d.link)}" target="_blank" rel="noopener noreferrer">${icon('external', 14)}Lien</a>` : ''}
          <a class="icon-btn" href="#/documents?doc=${d.rowId}" aria-label="Modifier, remplacer ou supprimer ${attr(d.title)}" data-tip="Modifier ou remplacer">${icon('edit', 15)}</a></div>`;
      }).join('') : `<div class="notice">${icon('info', 16)}<span>Aucune délibération ${esc(code)} n’est encore déposée. Déposez le PDF : il sera rangé dans Documents et proposé ici à toute l’équipe.</span></div>`}
      <input type="file" accept="application/pdf,.pdf" hidden data-rate-file>`,
    footer: `<button class="btn btn-ghost" data-close>Fermer</button><button class="btn btn-primary" data-rate-upload>${icon('upload', 16)}${docs.length ? 'Ajouter une délibération' : 'Déposer la délibération (PDF)'}</button>`,
    onMount(el) {
      el.addEventListener('click', e => {
        const att = e.target.closest('[data-att]');
        if (att) openAttachment(Number(att.dataset.att)).catch(err => toast(err.message, 'error'));
        if (e.target.closest('[data-rate-upload]')) el.querySelector('[data-rate-file]').click();
      });
      el.querySelector('[data-rate-file]').addEventListener('change', async e => {
        const file = e.target.files[0]; e.target.value = '';
        if (!file) return;
        try {
          toast(`Envoi de ${file.name}…`, 'info');
          const attId = await uploadAttachment(file);
          const k = Math.max(0, ...rows('Documents_Fiscaux').map(r => Number(String(r.Document_ID || '').replace(/\D/g, '')) || 0)) + 1;
          await act([['AddRecord', 'Documents_Fiscaux', null, fieldsFor('Documents_Fiscaux', {
            Document_ID: `doc-${k}`, Titre: `Délibération ${code} — ${file.name.replace(/\.pdf$/i, '')}`, Type_Document: 'Délibérations',
            Exercice: next ? next.from : cur.rate === null ? current : cur.from, Module: code, Fichier: ['L', attId], Confidentialite: 'Équipe',
            Ajoute_Par: author(), Date_Ajout: M.nowSeconds(), Version: '1.0', Statut: 'Classé', Taille_Octets: file.size,
          })]]);
          closeDrawer(); toast(`Délibération ${code} classée`); rateDrawer(code);
        } catch (err) { toast(err.message, 'error'); }
      });
    },
  });
}

export function mount(root, {year} = {}) {
  const current = Math.max(year || 0, new Date().getFullYear());
  const open = el => rateDrawer(el.dataset.rate);
  const simBox = root.querySelector('[data-sim-body]');
  root.addEventListener('input', e => {
    if (!simBox) return;
    const inp = e.target.closest('[data-sim]');
    if (!inp) return;
    const v = Number(String(inp.value).replace(',', '.'));
    if (!Number.isFinite(v) || v < 0 || v > 100) return;
    sim.rates[inp.dataset.sim] = v;
    /* Recalcule sans reconstruire les champs : le curseur reste en place. */
    const tmp = document.createElement('div'); tmp.innerHTML = simBody(current);
    simBox.querySelectorAll('tbody tr').forEach((tr, i) => {
      const fresh = tmp.querySelectorAll('tbody tr')[i];
      tr.className = fresh.className;
      [4, 5].forEach(k => { tr.children[k].innerHTML = fresh.children[k].innerHTML; });
      const sub = fresh.children[3].querySelector('.sub'); tr.children[3].querySelector('.sub')?.remove(); if (sub) tr.children[3].appendChild(sub);
    });
    simBox.querySelector('tfoot').innerHTML = tmp.querySelector('tfoot').innerHTML;
    simBox.querySelector('.sim-compare').innerHTML = tmp.querySelector('.sim-compare').innerHTML;
  });
  root.addEventListener('click', e => {
    if (e.target.closest('[data-sim-reset]') && simBox) { sim.rates = simDefaults(current); simBox.innerHTML = simBody(current); return; }
    const card = e.target.closest('[data-rate]');
    if (card) { open(card); return; }
    const jump = e.target.closest('tr[data-href="#gemapi"]');
    if (jump) { location.hash = '#/taux?tab=gemapi'; return; }
    if (e.target.closest('[data-rates-print]')) {
      const title = document.title;
      document.title = `Taux votés CADEMA ${new Date().getFullYear()}`;
      addEventListener('afterprint', () => { document.title = title; }, {once: true});
      try { print(); } catch { toast('Impression bloquée ici : ouvrez le portail dans un onglet pour enregistrer le PDF.', 'info', {timeout: 7000}); }
    }
  });
  root.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-rate]')) { e.preventDefault(); open(e.target); } });
}
