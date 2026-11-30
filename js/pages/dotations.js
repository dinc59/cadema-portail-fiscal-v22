/* Finances › Dotations & indicateurs : la fiche « dotations-gfp » de l'OFGL
   (données DGCL) lue pour la CADEMA. L'essentiel d'abord (DGF, population,
   CIF, potentiel fiscal), puis la DGF année par année, la comparaison avec
   les EPCI de Mayotte, et toutes les données repliées en bas.
   Mise à jour : un export CSV de l'OFGL importé dans la table OFGL_Dotations. */
import * as M from '../model.js';
import { act, rows, db } from '../grist.js';
import { esc, attr, icon, fmt, badge, toast, confirmDialog, downloadCsv } from '../ui.js';

const V = (v, y) => M.ofglValue(v, y);
const pctTxt = v => v === null ? '—' : `${(v * 100).toLocaleString('fr-FR', {maximumFractionDigits: 1})} %`;
const eurH = v => v === null ? '—' : `${Math.round(v).toLocaleString('fr-FR')} €`;
const delta = (a, b) => a !== null && b ? a / b - 1 : null;
const pill = d => d === null ? '' : `<span class="delta ${d >= 0 ? 'up' : 'down'}">${esc(fmt.delta(d))}</span>`;
/* Dernière valeur connue d'une moyenne nationale (toutes ne sont pas publiées chaque année). */
function lastKnown(variable, upTo) {
  const s = M.ofglSeries(variable).filter(p => p.value !== null && p.year <= upTo);
  return s.at(-1) || null;
}
const fmtVal = (v, unit) => v === null || v === undefined ? '' : /pourcent/i.test(unit) ? pctTxt(v) : /^taux$/i.test(unit) ? `${(v * 100).toLocaleString('fr-FR', {maximumFractionDigits: 2})} %`
  : /habitants$/.test(unit) ? Math.round(v).toLocaleString('fr-FR') : /par habitant/.test(unit) ? eurH(v) : /euros/.test(unit) ? fmt.eur(v) : String(v);

/* Barres empilées dotation de base + péréquation, total DGF au-dessus. */
function dgfChart(years, active) {
  const W = 760, H = 250, top = 26, bottom = 30, ch = H - top - bottom;
  const data = years.map(y => ({y, base: V('Montant Dotation de base', y) || 0, per: V('Montant Dotation de péréquation', y) || 0, dgf: V('Montant DGF', y),
    adj: (V('Garantie', y) || 0) - (V('Plafonnement', y) || 0) - (V('Ecrêtement', y) || 0)}));
  const max = Math.max(1, ...data.map(d => Math.max(d.base + d.per, d.dgf || 0)));
  const gw = W / data.length, bw = Math.min(54, gw - 22);
  return `<svg class="dot-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="DGF par exercice">
    <line x1="0" x2="${W}" y1="${top + ch}" y2="${top + ch}" class="dc-axis"/>
    ${data.map((d, i) => {
      const x = i * gw + (gw - bw) / 2, hb = d.base / max * ch, hp = d.per / max * ch;
      const tip = `<b>DGF ${d.y} · ${esc(fmt.eur(d.dgf))}</b><br>Dotation de base <span class="tip-v">${esc(fmt.eur(d.base))}</span><br>Dotation de péréquation <span class="tip-v">${esc(fmt.eur(d.per))}</span>${d.adj ? `<br>${d.adj > 0 ? 'Garantie' : 'Plafonnement / écrêtement'} <span class="tip-v">${d.adj > 0 ? '+' : '−'} ${esc(fmt.eur(Math.abs(d.adj)))}</span>` : ''}`;
      return `<g class="dc-g${d.y === active ? ' on' : ''}" data-tip="${attr(tip)}">
        <rect x="${x.toFixed(1)}" y="${(top + ch - hb - hp).toFixed(1)}" width="${bw}" height="${hp.toFixed(1)}" rx="3" class="dc-per"/>
        <rect x="${x.toFixed(1)}" y="${(top + ch - hb).toFixed(1)}" width="${bw}" height="${hb.toFixed(1)}" class="dc-base"/>
        <text x="${(x + bw / 2).toFixed(1)}" y="${(top + ch - (d.dgf || 0) / max * ch - 7).toFixed(1)}" text-anchor="middle" class="dc-v">${esc(fmt.short(d.dgf))}</text>
        <text x="${(x + bw / 2).toFixed(1)}" y="${H - 9}" text-anchor="middle" class="dc-y">${d.y}</text>
        <rect x="${(i * gw).toFixed(1)}" y="0" width="${gw.toFixed(1)}" height="${H}" fill="transparent"/></g>`;
    }).join('')}</svg>`;
}


/* ── DGF décortiquée : cascade de l'année précédente à l'année ─────── */
function waterfall(d) {
  const W = 680, H = 210, top = 22, bottom = 40, ch = H - top - bottom;
  const steps = [
    {label: `DGF ${d.year - 1}`, start: 0, end: d.from, kind: 'total'},
    {label: 'Population', start: d.from, end: d.from + d.pop, kind: 'step'},
    {label: 'CIF', start: d.from + d.pop, end: d.from + d.pop + d.cif, kind: 'step'},
    {label: 'Autres effets', start: d.from + d.pop + d.cif, end: d.to, kind: 'step'},
    {label: `DGF ${d.year}`, start: 0, end: d.to, kind: 'total'},
  ];
  const lo = Math.min(...steps.map(x => Math.min(x.start, x.end)).filter((v, i) => steps[i].kind === 'step')) * 0.97;
  const min = Math.max(0, Math.min(lo, d.from * 0.8)), max = Math.max(d.to, d.from) * 1.02;
  const sy = v => top + ch - (v - min) / (max - min) * ch;
  const gw = W / steps.length, bw = Math.min(86, gw - 28);
  return `<svg class="dot-chart wf" viewBox="0 0 ${W} ${H}" role="img" aria-label="Évolution de la DGF par effet">
    <line x1="0" x2="${W}" y1="${top + ch}" y2="${top + ch}" class="dc-axis"/>
    ${steps.map((st, i) => {
      const x = i * gw + (gw - bw) / 2, a = st.kind === 'total' ? min : st.start, b = st.end;
      const y = sy(Math.max(a, b)), h = Math.max(2, Math.abs(sy(a) - sy(b)));
      const v = st.kind === 'total' ? st.end : st.end - st.start;
      const cls = st.kind === 'total' ? 'wf-tot' : v >= 0 ? 'wf-up' : 'wf-down';
      return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw}" height="${h.toFixed(1)}" rx="3" class="${cls}"/>
        ${i < steps.length - 1 ? `<line x1="${(x + bw).toFixed(1)}" x2="${((i + 1) * gw + (gw - bw) / 2).toFixed(1)}" y1="${sy(st.end).toFixed(1)}" y2="${sy(st.end).toFixed(1)}" class="wf-link"/>` : ''}
        <text x="${(x + bw / 2).toFixed(1)}" y="${(y - 6).toFixed(1)}" text-anchor="middle" class="dc-v">${st.kind === 'total' ? '' : v >= 0 ? '+ ' : '− '}${esc(fmt.short(Math.abs(v)))}</text>
        <text x="${(x + bw / 2).toFixed(1)}" y="${H - 18}" text-anchor="middle" class="dc-y">${esc(st.label)}</text>`;
    }).join('')}</svg>`;
}

function dgfCard(y) {
  const d = M.dgfDrivers(y);
  if (!d) return '';
  const ys = M.ofgl().years.filter(x => x > M.ofgl().years[0]);
  const hist = ys.map(M.dgfDrivers).filter(Boolean);
  const pts = v => `${(v * 100).toLocaleString('fr-FR', {maximumFractionDigits: 1})} %`;
  const sgn = v => `${v >= 0 ? '+ ' : '− '}${fmt.short(Math.abs(v))}`;
  return `<article class="card mt" id="dgf-decortiquee">
    <div class="card-head"><div><p class="card-eyebrow">La DGF décortiquée</p><h2>${esc(sgn(d.delta))} entre ${y - 1} et ${y} : d’où ça vient ?</h2>
      <p class="card-sub">La dotation se calcule par habitant et elle est multipliée par le CIF. La hausse se répartit donc entre l’effet population, l’effet CIF et le reste.</p></div></div>
    <div class="card-body dot-split">
      <div>${waterfall(d)}</div>
      <ul class="dot-facts">
        <li><span class="sw wf-sw-pop"></span><b>Population : ${esc(sgn(d.pop))}</b><span>${esc(Math.round(d.popFrom).toLocaleString('fr-FR'))} → ${esc(Math.round(d.popTo).toLocaleString('fr-FR'))} habitants DGF (${esc(fmt.delta(d.popTo / d.popFrom - 1))}). Le recensement de 2026 n’y est pas encore.</span></li>
        <li><span class="sw wf-sw-cif"></span><b>CIF : ${esc(sgn(d.cif))}</b><span>${esc(pts(d.cifFrom))} → ${esc(pts(d.cifTo))}${d.cifTo > M.CIF_CAP || d.cifFrom > M.CIF_CAP ? `, mais la DGF ne retient que 60 % au maximum : effet calculé sur ${esc(pts(d.effFrom))} → ${esc(pts(d.effTo))}` : ''}. Le détail du CIF est juste en dessous.</span></li>
        <li><span class="sw wf-sw-oth"></span><b>Autres effets : ${esc(sgn(d.other))}</b><span>Écart de potentiel fiscal et de revenu avec la moyenne, valeur nationale du point, garanties ou plafonnements.</span></li>
        <li class="muted">Dotation de base ${esc(fmt.short(d.base[0]))} → ${esc(fmt.short(d.base[1]))} · péréquation ${esc(fmt.short(d.perequation[0]))} → ${esc(fmt.short(d.perequation[1]))}.</li>
      </ul>
    </div>
    <details class="dot-more"><summary>Toutes les années ${icon('chevron', 14)}</summary>
      <div class="table-wrap"><table class="t">
        <thead><tr><th>Année</th><th class="num">DGF</th><th class="num">Évolution</th><th class="num">Effet population</th><th class="num">Effet CIF</th><th class="num">Autres effets</th></tr></thead>
        <tbody>${hist.map(h => `<tr${h.year === y ? ' class="is-me"' : ''}><td class="strong">${h.year}${h.adjusted ? ' <span class="muted" data-tip="Garantie, plafonnement ou écrêtement cette année-là ou la précédente : lecture plus fragile">*</span>' : ''}</td><td class="num">${esc(fmt.short(h.to))}</td>
          <td class="num">${pill(h.to / h.from - 1)}</td><td class="num">${esc(sgn(h.pop))}</td><td class="num">${esc(sgn(h.cif))}</td><td class="num">${esc(sgn(h.other))}</td></tr>`).join('')}</tbody>
      </table></div>
      <p class="muted dot-note">Décomposition en ordre de grandeur (méthode logarithmique) : population et CIF se multiplient, leurs effets ne s’additionnent pas exactement. * Année avec garantie, plafonnement ou écrêtement.</p>
    </details>
  </article>`;
}

/* ── Le CIF expliqué ──────────────────────────────────────────────── */
function cifCard(y) {
  const b = M.cifBreakdown(y), dr = M.cifDrivers(y);
  if (!b) return '';
  const avg = lastKnown('CIF moyen des CA (FPU)', y);
  const max = b.den;
  const seg = (list, cls) => list.map(x => `<span class="${cls}" style="flex:${x.amount}" data-tip="${attr(`<b>${esc(x.label)}</b> · ${esc(fmt.eur(x.amount))}`)}"></span>`).join('');
  const hist = M.ofglSeries('CIF').filter(p => p.value !== null);
  const W = 520, H = 170, xs = i => 24 + i / (hist.length - 1) * (W - 48);
  const vals = [...hist.map(p => p.value), avg?.value, M.CIF_CAP].filter(v => v != null);
  const mn = Math.max(0, Math.min(...vals) - 0.06), mx = Math.max(...vals) + 0.05;
  const ys = v => H - 26 - (v - mn) / (mx - mn) * (H - 46);
  const pts2 = v => `${(v * 100).toLocaleString('fr-FR', {maximumFractionDigits: 1})} pt`;
  return `<article class="card mt" id="cif">
    <div class="card-head"><div><p class="card-eyebrow">Le coefficient d’intégration fiscale</p><h2>CIF ${y} : ${esc(pctTxt(b.published ?? b.computed))}</h2>
      <p class="card-sub">Il mesure la part de la fiscalité du territoire que lève la CADEMA plutôt que ses communes, déduction faite de ce qu’elle leur reverse. Pour la DGF, il est <b>plafonné à 60 %</b> (art. L. 5211-29 du CGCT) : au-delà, il ne rapporte plus rien.</p></div>
      ${(b.published ?? b.computed) >= M.CIF_CAP ? badge('Au plafond de 60 %', 'good') : badge(`${((M.CIF_CAP - (b.published ?? b.computed)) * 100).toLocaleString('fr-FR', {maximumFractionDigits: 1})} pt sous le plafond`, 'warn')}</div>
    <div class="card-body">
      <div class="cif-formula">
        <div class="cif-row"><span class="cif-l">Ressources de la CADEMA<br><small>moins les transferts aux communes</small></span>
          <span class="cif-bar" style="width:${(b.num / max * 100).toFixed(1)}%">${seg(b.epci, 'cif-e')}<span class="cif-t" style="flex:0"></span></span><b class="num">${esc(fmt.short(b.num))}</b></div>
        <div class="cif-div">÷</div>
        <div class="cif-row"><span class="cif-l">Ressources du territoire<br><small>CADEMA + communes et syndicats</small></span>
          <span class="cif-bar" style="width:100%">${seg(b.epci, 'cif-e')}${seg(b.communes, 'cif-c')}</span><b class="num">${esc(fmt.short(b.den))}</b></div>
        <div class="cif-eq">= <b>${esc(pctTxt(b.computed))}</b>${b.published !== null && Math.abs(b.computed - b.published) > 0.001 ? ` <span class="muted">(publié : ${esc(pctTxt(b.published))})</span>` : ''}</div>
        <div class="legend"><span><span class="sw cif-sw-e"></span>Fiscalité de la CADEMA ${esc(fmt.short(b.epciTotal))}</span><span><span class="sw cif-sw-c"></span>Fiscalité des communes et syndicats ${esc(fmt.short(b.communesTotal))}</span><span>Transferts déduits ${esc(fmt.short(b.transfers))}</span></div>
      </div>
      <div class="dot-split mt">
        ${dr ? `<div><p class="menu-label">Ce qui l’a fait bouger depuis ${y - 1} (${dr.change >= 0 ? '+' : '−'} ${esc(pts2(Math.abs(dr.change)))})</p>
          <ul class="cif-drivers">${dr.list.slice(0, 6).map(x => `<li><span class="cif-dv ${x.effect >= 0 ? 'up' : 'down'}">${x.effect >= 0 ? '+' : '−'} ${esc(pts2(Math.abs(x.effect)))}</span>
            <span class="row-main"><b>${esc(x.label)} ${x.side === 'Communes' ? '(communes)' : '(CADEMA)'}</b><span>${esc(fmt.short(x.from))} → ${esc(fmt.short(x.to))}${x.side === 'Communes' ? (x.to < x.from ? ' : les communes lèvent moins, la part de la CADEMA monte' : ' : les communes lèvent plus, la part de la CADEMA baisse') : x.v === 'Dépenses de transfert' ? (x.to < x.from ? ' : moins de reversements, le CIF monte' : ' : plus de reversements, le CIF baisse') : ''}</span></span></li>`).join('')}</ul></div>` : ''}
        <div><p class="menu-label">Évolution depuis ${hist[0]?.year}</p>
          <svg class="dot-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="CIF par année">
            ${avg ? `<line x1="0" x2="${W}" y1="${ys(avg.value).toFixed(1)}" y2="${ys(avg.value).toFixed(1)}" class="cif-avg"/><text x="${W - 4}" y="${(ys(avg.value) + 16).toFixed(1)}" text-anchor="end" class="dc-y">moyenne des CA ${esc(pctTxt(avg.value))}</text>` : ''}
            <line x1="0" x2="${W}" y1="${ys(M.CIF_CAP).toFixed(1)}" y2="${ys(M.CIF_CAP).toFixed(1)}" class="cif-cap"/><text x="4" y="${(ys(M.CIF_CAP) - 5).toFixed(1)}" class="dc-y">plafond DGF 60 %</text>
            <polyline points="${hist.map((p, i) => `${xs(i).toFixed(1)},${ys(p.value).toFixed(1)}`).join(' ')}" class="cif-line"/>
            ${hist.map((p, i) => `<circle cx="${xs(i).toFixed(1)}" cy="${ys(p.value).toFixed(1)}" r="${p.year === y ? 5 : 3}" class="cif-dot" data-tip="${attr(`<b>${p.year}</b> · ${esc(pctTxt(p.value))}`)}"/>
              <text x="${xs(i).toFixed(1)}" y="${(ys(p.value) - 10).toFixed(1)}" text-anchor="middle" class="dc-v cif-lbl">${esc((p.value * 100).toFixed(0))}</text>
              <text x="${xs(i).toFixed(1)}" y="${H - 4}" text-anchor="middle" class="dc-y">${String(p.year).slice(2)}</text>`).join('')}
          </svg>
          <p class="muted dot-note">Attention : une hausse due à une baisse des ressources des communes ou des reversements n’est pas forcément durable. Tant que le CIF reste au-dessus de 60 %, une baisse ne coûte rien ; en dessous, chaque point perdu réduit la DGF d’environ 1,7 %.</p></div>
      </div>
    </div>
  </article>`;
}

export function render({year}) {
  const d = M.ofgl();
  if (!d.years.length) return `<article class="card card-pad">Aucune donnée OFGL.</article>`;
  const y = d.years.includes(year) ? year : d.years.at(-1), first = d.years[0];
  const dgf = V('Montant DGF', y), dgfPrev = V('Montant DGF', y - 1), dgfFirst = V('Montant DGF', first);
  const pop = V('Population DGF', y), popPrev = V('Population DGF', y - 1), popFirst = V('Population DGF', first);
  const cif = V('CIF', y), pf = V('Potentiel fiscal/habitant', y), per = V('Montant Dotation de péréquation', y);
  const cifAvg = lastKnown('CIF moyen des CA (FPU)', y), pfAvg = lastKnown('Potentiel fiscal moyen par habitant des CA (FPU)', y);
  const series = M.ofglSeries('Montant DGF');

  /* Comparaison avec les EPCI de Mayotte, pour l'exercice. */
  const peers = d.peers.map(p => {
    const g = M.ofglValue('Montant DGF', y, p.siren), pp = M.ofglValue('Population DGF', y, p.siren);
    return {name: p.name, me: p.siren === M.CADEMA_SIREN, dgf: g, pop: pp, perHab: g && pp ? g / pp : null, cif: M.ofglValue('CIF', y, p.siren), pf: M.ofglValue('Potentiel fiscal/habitant', y, p.siren)};
  }).filter(p => p.dgf !== null).sort((a, b) => (b.dgf || 0) - (a.dgf || 0));
  const maxPerHab = Math.max(1, ...peers.map(p => p.perHab || 0));

  /* Ce que la DGCL retient de la fiscalité : bases et produits principaux. */
  const FISC = [
    ['Bases brutes FB', 'Bases foncier bâti'], ['Base brutes CFE', 'Bases CFE'], ['Bases brutes FNB', 'Bases foncier non bâti'], ['Bases brutes de TH (THRS depuis 2022)', 'Bases THRS'],
    ['Produit CFE EPCI', 'Produit CFE (CADEMA)'], ['TEOM EPCI', 'Produit TEOM (CADEMA)'], ['Produit net de TVA EPCI - compensation CVAE', 'Fraction de TVA (ex-CVAE)'],
    ['Produit TASCOM', 'TASCOM'], ['Produit des IFER', 'IFER'], ['Potentiel fiscal', 'Potentiel fiscal'],
  ];
  const fy = d.years.filter(x => x <= y).slice(-5);

  return `
  <section class="grid g-4 dot-kpis">
    <article class="card kpi dot-hero">
      <span class="kpi-label">${icon('landmark', 14)}DGF ${y}</span>
      <span class="kpi-value">${esc(fmt.short(dgf))}</span>
      <span class="kpi-meta">${pill(delta(dgf, dgfPrev))} vs ${y - 1} · <b>×${(dgf / dgfFirst).toLocaleString('fr-FR', {maximumFractionDigits: 1})}</b> depuis ${first}</span>
      <span class="kpi-meta muted">${esc(fmt.eur(dgf))} notifiés</span>
    </article>
    <article class="card kpi">
      <span class="kpi-label">${icon('users', 14)}Population DGF ${y}</span>
      <span class="kpi-value">${esc(Math.round(pop).toLocaleString('fr-FR'))}</span>
      <span class="kpi-meta">${pill(delta(pop, popPrev))} vs ${y - 1} · ${pill(delta(pop, popFirst))} depuis ${first}</span>
      <span class="kpi-meta muted">soit ${esc(eurH(dgf / pop))} de DGF par habitant</span>
    </article>
    <article class="card kpi">
      <span class="kpi-label">${icon('target', 14)}Coefficient d’intégration fiscale</span>
      <span class="kpi-value">${esc(pctTxt(cif))}</span>
      <span class="kpi-meta">${cifAvg ? `moyenne des CA : <b>${esc(pctTxt(cifAvg.value))}</b> (${cifAvg.year})` : ''}</span>
      <span class="kpi-meta muted">${cif >= M.CIF_CAP ? `au plafond : la DGF ne retient que 60 %` : `la DGF le retient jusqu’à 60 %`}</span>
    </article>
    <article class="card kpi">
      <span class="kpi-label">${icon('coins', 14)}Potentiel fiscal par habitant</span>
      <span class="kpi-value">${esc(eurH(pf))}</span>
      <span class="kpi-meta">${pfAvg ? `moyenne des CA : <b>${esc(eurH(pfAvg.value))}</b> · <b>${(pfAvg.value / pf).toLocaleString('fr-FR', {maximumFractionDigits: 1})} fois moins</b>` : ''}</span>
      <span class="kpi-meta muted">c’est ce qui déclenche la péréquation</span>
    </article>
  </section>

  <section class="grid g-main mt">
    <article class="card">
      <div class="card-head"><div><p class="card-eyebrow">Dotation globale de fonctionnement</p><h2>De ${esc(fmt.short(dgfFirst))} en ${first} à ${esc(fmt.short(dgf))} en ${y}</h2>
        <p class="card-sub">La DGF de la CADEMA est entièrement sa dotation d’intercommunalité : une part de base et une part de péréquation. Elle n’a pas de dotation de compensation.</p></div></div>
      <div class="card-body">${dgfChart(d.years, y)}
        <div class="legend mt"><span><span class="sw dc-sw-per"></span>Dotation de péréquation</span><span><span class="sw dc-sw-base"></span>Dotation de base</span><span class="muted">Survolez une année pour le détail, garanties et plafonnements compris</span></div>
      </div>
    </article>
    <article class="card card-pad dot-why">
      <h2 class="card-title">Ce qu’il faut retenir</h2>
      <ul>
        <li><b>${esc(pctTxt(per / dgf))} de la DGF ${y} vient de la péréquation</b> (${esc(fmt.short(per))}). Elle compense une richesse fiscale très faible : ${esc(eurH(pf))} de potentiel fiscal par habitant${pfAvg ? `, contre ${esc(eurH(pfAvg.value))} en moyenne pour les communautés d’agglomération` : ''}.</li>
        <li><b>Un CIF de ${esc(pctTxt(cif))}</b>${cifAvg ? `, bien au-dessus de la moyenne des CA (${esc(pctTxt(cifAvg.value))})` : ''}. ${cif >= M.CIF_CAP ? `Il dépasse le plafond de 60 % retenu pour la DGF : l’augmenter encore ne rapporte rien. L’enjeu est de <b>rester au-dessus de 60 %</b> (marge : ${esc(((cif - M.CIF_CAP) * 100).toLocaleString('fr-FR', {maximumFractionDigits: 1}))} point${cif - M.CIF_CAP >= 0.02 ? 's' : ''}).` : `La DGF le retient jusqu’à 60 % : chaque point gagné d’ici là augmente la dotation.`}</li>
        <li><b>La population DGF a gagné ${esc(Math.round(pop - popFirst).toLocaleString('fr-FR'))} habitants depuis ${first}</b> (${esc(fmt.delta(pop / popFirst - 1))}). Le recensement de 2026 n’y est pas encore intégré : s’il est confirmé, il jouera à la hausse.</li>
        ${dgfPrev ? `<li><b>${esc(fmt.short(dgf - dgfPrev))} de plus qu’en ${y - 1}</b> (${esc(fmt.delta(dgf / dgfPrev - 1))}).</li>` : ''}
      </ul>
    </article>
  </section>

  ${dgfCard(y)}
  ${cifCard(y)}

  <article class="card mt">
    <div class="card-head"><div><p class="card-eyebrow">Mayotte</p><h2>Les ${peers.length} intercommunalités de l’île en ${y}</h2>
      <p class="card-sub">Classées par montant de DGF. La barre compare la DGF par habitant.</p></div></div>
    <div class="table-wrap"><table class="t dot-peers">
      <thead><tr><th>Intercommunalité</th><th class="num">DGF</th><th class="num">Population DGF</th><th>DGF par habitant</th><th class="num">CIF</th><th class="num">Potentiel fiscal / hab.</th></tr></thead>
      <tbody>${peers.map(p => `<tr${p.me ? ' class="is-me"' : ''}><td><span class="strong">${esc(p.name)}</span>${p.me ? ` ${badge('CADEMA', 'accent')}` : ''}</td>
        <td class="num strong">${esc(fmt.short(p.dgf))}</td><td class="num">${p.pop ? esc(Math.round(p.pop).toLocaleString('fr-FR')) : '—'}</td>
        <td><span class="dot-bar"><span style="width:${((p.perHab || 0) / maxPerHab * 100).toFixed(1)}%"></span></span><span class="num">${esc(eurH(p.perHab))}</span></td>
        <td class="num">${esc(pctTxt(p.cif))}</td><td class="num">${esc(eurH(p.pf))}</td></tr>`).join('')}</tbody>
    </table></div>
  </article>

  <article class="card mt">
    <div class="card-head"><div><p class="card-eyebrow">Fiscalité vue par la DGCL</p><h2>Bases et produits retenus pour le calcul des dotations</h2>
      <p class="card-sub">Montants de l’année précédant chaque exercice de dotation, tels que la DGCL les utilise. Ils peuvent différer des états 1259.</p></div></div>
    <div class="table-wrap"><table class="t">
      <thead><tr><th></th>${fy.map(x => `<th class="num${x === y ? ' year-col' : ''}">${x}</th>`).join('')}<th class="num">Évolution</th></tr></thead>
      <tbody>${FISC.map(([v, l]) => { const vals = fy.map(x => V(v, x)); if (vals.every(x => !x)) return ''; const a = vals.find(x => x), b = vals.at(-1);
        return `<tr><td class="strong">${esc(l)}</td>${vals.map((x, i) => `<td class="num${fy[i] === y ? ' year-col' : ''}">${x ? esc(fmt.short(x)) : '<span class="muted">—</span>'}</td>`).join('')}<td class="num">${pill(a && b ? b / a - 1 : null)}</td></tr>`; }).join('')}</tbody>
    </table></div>
  </article>

  <details class="card mt dot-all">
    <summary class="dot-all-sum">${icon('table', 16)}<b>Toutes les données de la fiche</b><span class="muted">${d.vars.length} indicateurs · ${d.years[0]}–${d.years.at(-1)}</span><span class="checks-more">Afficher ${icon('chevron', 14)}</span></summary>
    <div class="toolbar card-toolbar"><label class="search-field">${icon('search', 16)}<input class="input" type="search" placeholder="Chercher un indicateur (ex. CIF, TEOM, population)…" data-dot-q aria-label="Chercher un indicateur"></label>
      <span class="toolbar-gap"></span><button class="btn btn-sm" data-dot-csv>${icon('download', 14)}Exporter (CSV)</button></div>
    <div class="table-wrap"><table class="t dot-table">
      <thead><tr><th>Indicateur</th>${d.years.map(x => `<th class="num">${x}</th>`).join('')}</tr></thead>
      <tbody>${d.vars.map(v => `<tr data-k="${attr(`${v.cat} ${v.variable}`.toLowerCase())}"><td><span class="strong">${esc(v.variable)}</span>${v.cat ? `<span class="sub">${esc(v.cat)}</span>` : ''}</td>${v.values.map(x => `<td class="num">${esc(fmtVal(x, v.unit))}</td>`).join('')}</tr>`).join('')}</tbody>
    </table></div>
  </details>

  <div class="dot-source mt">${icon('info', 14)}<span>Source : ${esc(d.source)}. Les montants sont ceux notifiés par l’État ; ils ne remplacent pas la notification officielle.</span>
    <button class="btn btn-sm" data-dot-import>${icon('upload', 14)}Mettre à jour (export CSV de l’OFGL)</button>
    <input type="file" accept=".csv,text/csv" hidden data-dot-file></div>`;
}

/* ── Import d'un export OFGL ───────────────────────────────────────── */
const normH = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z]/g, '');
export function parseOfglCsv(textIn) {
  const textv = textIn.replace(/^﻿/, '');
  const first = textv.slice(0, textv.indexOf('\n'));
  const sep = (first.match(/;/g) || []).length >= (first.match(/,/g) || []).length ? ';' : ',';
  /* Découpe CSV simple, guillemets compris. */
  const out = []; let row = [], cur = '', q = false;
  for (let i = 0; i < textv.length; i++) {
    const c = textv[i];
    if (q) { if (c === '"') { if (textv[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === sep) { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && textv[i + 1] === '\n') i++; row.push(cur); out.push(row); row = []; cur = ''; }
    else cur += c;
  }
  if (cur || row.length) { row.push(cur); out.push(row); }
  const head = out.shift().map(normH);
  const col = (...keys) => head.findIndex(h => keys.some(k => h === k || h.includes(k)));
  const ix = {year: col('exercice'), siren: col('codesirencollectivite', 'siren'), name: col('nomcollectivite', 'nomepci'), dep: col('codedepartement', 'dep'),
    cat: col('categorie'), unit: col('unite'), variable: col('variable'), value: col('valeur')};
  if ([ix.year, ix.siren, ix.variable, ix.value].some(i => i < 0)) throw new Error('Ce fichier ne ressemble pas à un export « dotations-gfp » de l’OFGL (colonnes Exercice, Siren, Variable, Valeur introuvables).');
  return out.filter(r => r.length > 3).map(r => ({
    Siren: String(r[ix.siren]).trim(), Collectivite: ix.name >= 0 ? r[ix.name].trim() : '', dep: ix.dep >= 0 ? String(r[ix.dep]).trim() : '',
    Exercice: Number(r[ix.year]), Categorie: ix.cat >= 0 ? r[ix.cat].trim() : '', Unite: ix.unit >= 0 ? r[ix.unit].trim() : '',
    Variable: r[ix.variable].trim(), Valeur: r[ix.value] === '' ? null : Number(String(r[ix.value]).replace(/\s/g, '').replace(',', '.')),
  })).filter(r => r.Exercice && r.Variable && (r.dep === '976' || r.Siren === M.CADEMA_SIREN));
}

async function importCsv(file) {
  let list;
  try { list = parseOfglCsv(await file.text()); } catch (err) { toast(err.message, 'error', {timeout: 8000}); return; }
  if (!list.some(r => r.Siren === M.CADEMA_SIREN)) { toast('Aucune ligne de la CADEMA (Siren 200060457) dans ce fichier.', 'error', {timeout: 7000}); return; }
  const ys = [...new Set(list.map(r => r.Exercice))].sort((a, b) => a - b);
  const epcis = new Set(list.map(r => r.Siren)).size;
  const ok = await confirmDialog({title: 'Mettre à jour les dotations ?', message: `${list.length.toLocaleString('fr-FR')} valeurs pour ${epcis} intercommunalité(s) de Mayotte, exercices ${ys[0]} à ${ys.at(-1)}. Elles remplacent les données OFGL actuelles du portail (table Grist OFGL_Dotations).`, confirm: 'Mettre à jour'});
  if (!ok) return;
  try {
    const actions = [];
    if (db.tables[M.OFGL_TABLE] !== undefined) { if (rows(M.OFGL_TABLE).length) actions.push(['BulkRemoveRecord', M.OFGL_TABLE, rows(M.OFGL_TABLE).map(r => r.id)]); }
    else actions.push(['AddTable', M.OFGL_TABLE, M.OFGL_COLUMNS.map(c => ({id: c.id, type: c.type, isFormula: false}))]);
    for (let i = 0; i < list.length; i += 2000) {
      const part = list.slice(i, i + 2000);
      actions.push(['BulkAddRecord', M.OFGL_TABLE, part.map(() => null), Object.fromEntries(M.OFGL_COLUMNS.map(c => [c.id, part.map(r => r[c.id])]))]);
    }
    await act(actions, [M.OFGL_TABLE]);
    toast(`Dotations mises à jour : ${ys[0]}–${ys.at(-1)}`);
  } catch (err) { toast(err.message, 'error', {timeout: 8000}); }
}

export function mount(root) {
  const q = root.querySelector('[data-dot-q]');
  q?.addEventListener('input', () => {
    const w = q.value.toLowerCase().trim();
    root.querySelectorAll('.dot-table tbody tr').forEach(tr => { tr.hidden = w && !tr.dataset.k.includes(w); });
  });
  root.addEventListener('click', e => {
    if (e.target.closest('[data-dot-import]')) { root.querySelector('[data-dot-file]').click(); return; }
    if (e.target.closest('[data-dot-csv]')) {
      const d = M.ofgl();
      downloadCsv('dotations-cadema-ofgl.csv', ['Catégorie', 'Indicateur', 'Unité', ...d.years.map(String)], d.vars.map(v => [v.cat, v.variable, v.unit, ...v.values.map(x => x === null ? '' : String(x).replace('.', ','))]));
      toast('Fichier prêt : il s’ouvre dans Excel');
    }
  });
  root.querySelector('[data-dot-file]')?.addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if (f) importCsv(f); });
}
