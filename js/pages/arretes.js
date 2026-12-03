/* Arrêtés préfectoraux (Documents → onglet Arrêtés).
   Chaque arrêté est une ligne de la table Grist « Arretes » : numéro, date,
   objet, montant, publication au RAA, source, suivi, et l'original en pièce
   jointe. La table se crée depuis le portail, avec les actes du recueil. */
import * as M from '../model.js';
import { act, fieldsFor, uploadAttachment, openAttachment, attachmentIds } from '../grist.js';
import { esc, attr, icon, fmt, badge, empty, openDrawer, patchDrawer, closeDrawer, drawerOpen, drawerId, toast, field, select, formData, confirmDialog, flash, downloadCsv } from '../ui.js';
import { author, render as rerender } from '../main.js';

const st = {q: '', cat: '', suivi: ''};
const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const suiviTone = s => ({'Traité': 'good', 'Encaissé': 'good', 'Encaissement à vérifier': 'info', 'Sans suite': 'neutral'}[s] || 'warn');
const hasOriginal = a => attachmentIds(a.file).length > 0;
const dateIso = d => d ? fmt.iso(d) : '';
const monthKey = d => d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` : '0';
const monthLabel = k => k === '0' ? 'Sans date' : new Date(`${k}-01T00:00:00`).toLocaleDateString('fr-FR', {month: 'long', year: 'numeric'});

function filtered(list) {
  const words = norm(st.q).split(/\s+/).filter(Boolean);
  return list.filter(a => (!st.cat || a.category === st.cat) && (!st.suivi || a.suivi.includes(st.suivi)) &&
    (!words.length || words.every(w => norm(`${a.numero} ${a.objet} ${a.beneficiaire} ${a.raa} ${a.service} ${a.notes}`).includes(w))));
}

function rowHtml(a) {
  const cat = M.arrCategory(a.category);
  return `<button class="arr-row" data-arr="${a.rowId}">
    <span class="date-tile"><b>${a.date ? a.date.getDate() : '—'}</b><span>${a.date ? esc(a.date.toLocaleDateString('fr-FR', {month: 'short'})) : ''}</span></span>
    <span class="row-main"><b>${esc(a.objet)}</b>
      <span class="arr-meta"><span class="arr-num">${esc(a.numero || 'Sans numéro')}</span>${a.raa ? `<span>${esc(a.raa)}${a.pages ? `, p. ${esc(a.pages)}` : ''}</span>` : ''}${a.beneficiaire && a.beneficiaire !== 'CADEMA' ? `<span>${esc(a.beneficiaire)}</span>` : ''}</span></span>
    <span class="arr-side">
      ${a.montant !== null ? `<b class="num arr-amt ${/^(Dépense|Reprise)/.test(a.sens) ? 'is-out' : a.sens === 'Recette' ? 'is-in' : ''}">${/^(Dépense|Reprise)/.test(a.sens) ? '−' : a.sens === 'Recette' ? '+' : ''}${esc(fmt.eurc(a.montant))}</b>` : ''}
      <span class="arr-badges">${badge(a.category, cat.tone)}${hasOriginal(a) ? `<span class="arr-orig on" title="Original joint">${icon('file', 13)}Original</span>` : '<span class="arr-orig" title="Original non joint">Original manquant</span>'}</span>
    </span>
  </button>`;
}

function listHtml(list) {
  if (!list.length) return empty('Aucun arrêté', st.q || st.cat || st.suivi ? 'Aucun arrêté ne correspond à ces critères.' : 'Ajoutez le premier arrêté.');
  const groups = new Map();
  for (const a of list) { const k = monthKey(a.date); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(a); }
  return [...groups.entries()].map(([k, l]) => `<section class="arr-month"><h3 class="month-name">${esc(monthLabel(k))}</h3>${l.map(rowHtml).join('')}</section>`).join('');
}

function welcome() {
  return `<section class="ct-hero arr-hero">
    <div class="ct-hero-txt"><p class="ph-eyebrow">Nouveau</p><h1>Les arrêtés de fiscalité et de dotations, au même endroit</h1>
      <p class="ph-lede">DGF, DGD, FPIC, FCTVA, compensations fiscales, dotations d’investissement : chaque arrêté de la préfecture qui touche les ressources de la CADEMA a sa fiche, avec sa publication au recueil des actes administratifs, son montant, sa source et son original en pièce jointe.</p>
      <div class="btn-row"><button class="btn btn-primary" data-arr-create="seed">${icon('table', 16)}Créer la table et importer les ${M.ARR_SEED.length} actes connus</button>
        <button class="btn" data-arr-create="empty">Créer une table vide</button></div>
      <p class="muted ct-hero-note">Ajoute une table « Arretes » au document Grist. Rien n’est modifié ailleurs. Actes importés : l’arrêté 2026-SG-1068 (DGD) du recueil du 2 décembre 2026, les deux compensations de CFE 2026 (arrêtés 2026-SG-426 et 2026-SG-427) et le FPIC 2026 (arrêté 2026-SG-635).</p></div>
    <div class="arr-hero-demo" aria-hidden="true">${[...M.ARR_SEED.filter(s => s.Date_Arrete), {Numero: 'à rechercher', Date_Arrete: '2026-04-05', Objet: 'Notification de la DGF 2026'}, {Numero: 'à rechercher', Date_Arrete: '2026-06-15', Objet: 'Répartition du FPIC 2026'}].map(s => {
      const d = new Date(`${s.Date_Arrete}T00:00:00`);
      return `<div class="arr-row is-demo"><span class="date-tile"><b>${d.getDate()}</b><span>${esc(d.toLocaleDateString('fr-FR', {month: 'short'}))}</span></span>
        <span class="row-main"><b>${esc(s.Objet)}</b><span class="arr-meta"><span class="arr-num">${esc(s.Numero)}</span></span></span></div>`;
    }).join('')}</div>
  </section>`;
}

export function render() {
  if (!M.arretesReady()) return welcome();
  const all = M.arretes();
  const list = filtered(all);
  const out = M.arretesOutOfScope();
  const notified = all.filter(a => a.sens !== 'Dépense' && a.montant).reduce((s, a) => s + a.montant, 0);
  const withOrig = all.filter(hasOriginal).length;
  const toCheck = all.filter(a => /vérifier/.test(a.suivi)).length;
  const missing = M.arretesToImport();
  const fix = M.arretesToFix();
  const watch = M.arretesWatch(all);
  const toFind = watch.filter(w => !w.found.length).length;
  const cats = M.ARR_CATEGORIES.filter(c => all.some(a => a.category === c.key));
  return `
  <section class="ph">
    <div><p class="ph-eyebrow">Arrêtés · fiscalité et dotations</p><h1>${all.length} arrêté${all.length > 1 ? 's' : ''} de fiscalité et de dotations</h1>
      <p class="ph-lede">Actes de la préfecture de Mayotte qui touchent les ressources de la CADEMA (dotations, péréquation, fiscalité), avec leur publication au recueil des actes administratifs (RAA) et leur original.</p></div>
    <div class="ph-actions">
      <a class="btn" href="${attr(M.RAA_ARCHIVE)}" target="_blank" rel="noopener noreferrer">${icon('external', 15)}Archives RAA 2026</a>
      <button class="btn" data-arr-csv>${icon('download', 15)}Exporter</button>
      <button class="btn btn-primary" data-arr-new>${icon('plus', 16)}Nouvel arrêté</button>
    </div>
  </section>
  ${out.length ? `<div class="dupe-note card arr-out">
    <span class="check-ic tone-info">${icon('info', 16)}</span>
    <span class="row-main"><b>${out.length} arrêté${out.length > 1 ? 's' : ''} hors fiscalité et dotations dans la table</b>
      <span>${esc(out.map(o => o.numero || o.objet).join(' · '))} — masqué${out.length > 1 ? 's' : ''} ici.</span></span>
    <button class="btn btn-sm" data-arr-purge>${icon('trash', 14)}Les retirer de la table</button>
  </div>` : ''}
  ${fix.length ? `<div class="dupe-note card arr-fix">
    <span class="check-ic tone-warn">${icon('alert', 16)}</span>
    <span class="row-main"><b>${fix.length} ligne${fix.length > 1 ? 's' : ''} à mettre à jour d’après les arrêtés officiels</b>
      <span>${esc(fix.map(f => `${f.seed.Numero} : ${fmt.eur(M.num(f.row.Montant) ?? 0)} → ${fmt.eur(f.seed.Montant)}`).join(' · '))}</span></span>
    <button class="btn btn-sm btn-primary" data-arr-fix>${icon('check', 14)}Mettre à jour</button>
  </div>` : ''}
  ${missing.length ? `<div class="dupe-note card arr-import">
    <span class="check-ic tone-info">${icon('download', 16)}</span>
    <span class="row-main"><b>${missing.length} arrêté${missing.length > 1 ? 's' : ''} connu${missing.length > 1 ? 's' : ''} ne figure${missing.length > 1 ? 'nt' : ''} pas encore dans la table</b>
      <span>${esc(missing.map(s => s.Numero).join(' · '))}</span></span>
    <button class="btn btn-sm btn-primary" data-arr-import>${icon('plus', 14)}L${missing.length > 1 ? 'es' : '’'} ajouter</button>
  </div>` : ''}

  <section class="grid g-4">
    <div class="card kpi"><span class="kpi-label">Montants notifiés</span><span class="kpi-value">${esc(fmt.short(notified))}</span><span class="kpi-meta">${all.filter(a => a.montant).length} arrêté(s) avec un montant</span></div>
    <div class="card kpi"><span class="kpi-label">Originaux joints</span><span class="kpi-value">${withOrig}<small>/ ${all.length}</small></span>
      <div class="bar"><span style="width:${all.length ? Math.round(withOrig / all.length * 100) : 0}%"></span></div><span class="kpi-meta">${all.length - withOrig} à récupérer</span></div>
    <button class="card kpi kpi-btn" data-arr-suivi="vérifier"><span class="kpi-label">À vérifier</span><span class="kpi-value">${toCheck}</span><span class="kpi-meta">arrêté(s) ou encaissement(s) à contrôler ${icon('arrow', 13)}</span></button>
    <div class="card kpi"><span class="kpi-label">Notifications à rechercher</span><span class="kpi-value">${toFind}<small>/ ${watch.length}</small></span><span class="kpi-meta">DGF, FPIC, FCTVA, compensations, investissement</span></div>
  </section>

  <section class="grid g-main mt">
    <article class="card">
      <div class="toolbar card-toolbar">
        <label class="search-field">${icon('search', 16)}<input class="input" type="search" placeholder="Numéro, objet, RAA…" value="${attr(st.q)}" data-keep="arr-q" aria-label="Rechercher un arrêté"></label>
        <span class="toolbar-gap"></span><span class="muted result-count" data-arr-count>${list.length} / ${all.length}</span>
      </div>
      <div class="chips-row" role="group" aria-label="Catégorie">
        <button class="chip" aria-pressed="${!st.cat}" data-arr-cat="">Toutes <span class="chip-n">${all.length}</span></button>
        ${cats.map(c => `<button class="chip" aria-pressed="${st.cat === c.key}" data-arr-cat="${attr(c.key)}" title="${attr(c.hint)}"><span class="chip-dot tone-${c.tone}"></span>${esc(c.key)} <span class="chip-n">${all.filter(a => a.category === c.key).length}</span></button>`).join('')}
        ${st.suivi ? `<button class="chip" aria-pressed="true" data-arr-suivi-x>À vérifier ${icon('x', 12)}</button>` : ''}
      </div>
      <div class="arr-list" data-arr-body>${listHtml(list)}</div>
    </article>
    <aside class="stack">
      <article class="card">
        <div class="card-head"><div><p class="card-eyebrow">Veille</p><h2>Notifications à rechercher</h2><p class="card-sub">Attendues chaque année : chacune se coche dès que son arrêté est ajouté</p></div></div>
        <div class="rows" style="margin-top:8px">${watch.map(w => `<div class="row">
          <span class="check-ic tone-${w.found.length ? 'good' : 'warn'}">${icon(w.found.length ? 'check' : 'search', 14)}</span>
          <span class="row-main"><b>${esc(w.label)}</b><span>${w.found.length ? esc(w.found.map(a => a.numero).join(', ')) : 'Aucun arrêté trouvé'}</span></span>
        </div>`).join('')}</div>
        <div class="card-foot"><span class="muted">Une absence ici ne prouve pas une absence de versement.</span><a class="link" href="${attr(M.RAA_ARCHIVE)}" target="_blank" rel="noopener noreferrer">RAA ${icon('external', 13)}</a></div>
      </article>
      <article class="card card-pad">
        <p class="card-eyebrow">Source</p><h2 class="card-title">${esc(M.ARR_RECUEIL.label)}</h2>
        <p class="card-sub" style="margin-top:6px">${esc(M.ARR_RECUEIL.limits)}</p>
      </article>
    </aside>
  </section>`;
}

/* ── Fiche d'un arrêté ─────────────────────────────────────────────── */
function fiche(rowId) {
  const a = M.arretes().find(x => x.rowId === rowId);
  if (!a) return null;
  const cat = M.arrCategory(a.category);
  const ids = attachmentIds(a.file);
  const fact = (l, v) => v ? `<div><span class="kpi-label">${l}</span><b>${v}</b></div>` : '';
  const title = esc(a.objet);
  const subtitle = `${badge(a.category, cat.tone)}<span class="num">${esc(a.numero || 'Sans numéro')}</span>${a.date ? `<span>du ${esc(fmt.date(a.date))}</span>` : ''}${badge(a.suivi, suiviTone(a.suivi))}`;
  const body = `
    <div class="arr-facts">
      ${a.montant !== null ? `<div class="arr-fact-amt"><span class="kpi-label">${esc(a.sens || 'Montant')}</span><b class="num ${/^(Dépense|Reprise)/.test(a.sens) ? 'is-out' : a.sens === 'Recette' ? 'is-in' : ''}">${esc(fmt.eurc(a.montant))}</b>${a.beneficiaire ? `<span>${/^(Dépense|Reprise)/.test(a.sens) ? 'au profit de' : 'bénéficiaire :'} ${esc(a.beneficiaire)}</span>` : ''}</div>` : ''}
      ${fact('Autorité', esc([a.autorite, a.service].filter(Boolean).join(' — ')))}
      ${fact('Publication', a.raa ? esc(`${a.raa}${a.pages ? `, pages ${a.pages}` : ''}`) : '')}
      ${fact('Référence', esc(a.reference))}
    </div>

    <p class="form-section">Original de l’arrêté</p>
    <div class="piece-line">
      <span class="piece-ic${ids.length ? ' on' : ''}">${icon('file', 18)}</span>
      <span class="row-main"><b>${ids.length ? 'Original joint' : 'Original non récupéré'}</b><span>${ids.length ? 'Pièce jointe Grist (Arretes.Fichier)' : 'Déposez le PDF de l’arrêté ou du recueil qui le contient'}</span></span>
      ${ids.length ? `<button class="btn btn-sm" data-att="${ids[0]}">${icon('external', 14)}Ouvrir</button>` : ''}
      <button class="btn btn-sm${ids.length ? '' : ' btn-primary'}" data-arr-up>${icon('upload', 14)}${ids.length ? 'Remplacer' : 'Déposer l’original'}</button>
      <input type="file" hidden data-arr-file accept=".pdf,.png,.jpg,.jpeg">
    </div>
    ${a.source ? `<div class="arr-source"><a class="link" href="${attr(a.source)}" target="_blank" rel="noopener noreferrer">${icon('external', 14)}Consulter la source</a><span class="muted">${esc(hostOf(a.source))}</span>
      <a class="link" href="${attr(M.RAA_ARCHIVE)}" target="_blank" rel="noopener noreferrer">${icon('external', 14)}Archives RAA 2026</a></div>` : ''}

    <p class="form-section">Suivi</p>
    <form class="form-grid" id="arr-suivi">
      ${field('État', select('Suivi', M.ARR_SUIVI, a.suivi))}
      <span></span>
      <div class="span-2">${field('Notes', `<textarea name="Notes" rows="4">${esc(a.notes)}</textarea>`, a.sens === 'Recette' ? 'Ex. : encaissement constaté le…, titre n°…' : /^(Dépense|Reprise)/.test(a.sens) ? 'Ex. : mandat émis le…, contestation…' : '')}</div>
      <div class="span-2 form-actions"><span class="muted">${a.author ? `Saisi par ${esc(a.author)}` : ''}</span><button type="submit" class="btn">${icon('check', 15)}Enregistrer le suivi</button></div>
    </form>`;
  const footer = `<button class="btn btn-ghost left" data-arr-del>${icon('trash', 15)}Supprimer</button><button class="btn btn-ghost" data-close>Fermer</button><button class="btn" data-arr-edit>${icon('edit', 15)}Modifier</button>`;
  return {a, title, subtitle, body, footer};
}

function openFiche(rowId) {
  const fc = fiche(rowId);
  if (!fc) { toast('Arrêté introuvable', 'error'); return; }
  if (drawerOpen() && drawerId() === `arr:${rowId}`) { patchDrawer(fc); return; }
  openDrawer({
    id: `arr:${rowId}`, wide: true, title: fc.title, subtitle: fc.subtitle, body: fc.body, footer: fc.footer,
    onClose: () => history.replaceState(null, '', '#/documents?tab=arretes'),
    onMount: el => bindFiche(el, rowId),
  });
}

function bindFiche(el, rowId) {
  const cur = () => M.arretes().find(x => x.rowId === rowId);
  el.addEventListener('click', async e => {
    const att = e.target.closest('[data-att]');
    if (att) { openAttachment(Number(att.dataset.att)).catch(err => toast(err.message, 'error')); return; }
    if (e.target.closest('[data-arr-up]')) { el.querySelector('[data-arr-file]').click(); return; }
    if (e.target.closest('[data-arr-edit]')) { editDrawer(rowId); return; }
    if (e.target.closest('[data-arr-del]')) {
      const a = cur(); if (!a) return;
      const ok = await confirmDialog({title: 'Supprimer cet arrêté ?', message: `« ${a.numero || a.objet} » sera retiré de la table Arretes. Vous pourrez annuler juste après.`, confirm: 'Supprimer', danger: true});
      if (!ok) return;
      const backup = fieldsFor(M.ARR_TABLE, Object.fromEntries(M.ARR_COLUMNS.map(c => [c.id, c.id === 'Fichier' ? (attachmentIds(a.raw.Fichier).length ? ['L', ...attachmentIds(a.raw.Fichier)] : null) : a.raw[c.id] ?? null])));
      try {
        await act([['RemoveRecord', M.ARR_TABLE, rowId]]);
        closeDrawer();
        toast(`Arrêté ${a.numero} supprimé`, 'ok', {action: 'Annuler', timeout: 9000, onAction: async () => {
          try { await act([['AddRecord', M.ARR_TABLE, null, backup]]); toast('Arrêté restauré', 'info'); } catch (err) { toast(err.message, 'error'); }
        }});
      } catch (err) { toast(err.message, 'error'); }
    }
  });
  el.addEventListener('submit', async e => {
    e.preventDefault();
    if (e.target.id !== 'arr-suivi') return;
    const v = formData(e.target);
    const btn = e.target.querySelector('[type="submit"]');
    btn.disabled = true;
    try {
      await act([['UpdateRecord', M.ARR_TABLE, rowId, fieldsFor(M.ARR_TABLE, {Suivi: v.Suivi, Notes: v.Notes, Derniere_MAJ: M.nowSeconds()})]]);
      toast('Suivi enregistré');
      openFiche(rowId);
      flash(document.querySelector(`[data-arr="${rowId}"]`));
    } catch (err) { toast(err.message, 'error'); btn.disabled = false; }
  });
  el.addEventListener('change', async e => {
    if (!e.target.matches('[data-arr-file]')) return;
    const file = e.target.files[0]; e.target.value = '';
    if (!file) return;
    toast(`Envoi de ${file.name}…`, 'info', {timeout: 2500});
    try {
      const id = await uploadAttachment(file);
      await act([['UpdateRecord', M.ARR_TABLE, rowId, fieldsFor(M.ARR_TABLE, {Fichier: ['L', id], Derniere_MAJ: M.nowSeconds()})]]);
      toast(`${file.name} joint à l’arrêté`);
      openFiche(rowId);
      flash(document.querySelector(`[data-arr="${rowId}"]`));
    } catch (err) { toast(err.message, 'error'); }
  });
}

/* ── Saisie ─────────────────────────────────────────────────────────── */
function editDrawer(rowId = null) {
  const a = rowId ? M.arretes().find(x => x.rowId === rowId) : null;
  openDrawer({
    id: `arr-edit:${rowId || 'new'}`, wide: true,
    title: a ? `Modifier ${esc(a.numero || 'l’arrêté')}` : 'Nouvel arrêté', subtitle: 'Table Arretes du document Grist',
    body: `<form class="form-grid" id="arr-form">
      ${field('Numéro', `<input name="Numero" value="${attr(a?.numero || '')}" placeholder="ex. 2026-SG-1068" autofocus>`)}
      ${field('Date de l’arrêté', `<input type="date" name="Date_Arrete" value="${attr(dateIso(a?.date))}">`)}
      <div class="span-2">${field('Objet', `<input name="Objet" value="${attr(a?.objet === 'Arrêté sans objet' ? '' : a?.objet || '')}" required>`)}</div>
      ${field('Catégorie', select('Categorie', M.ARR_CATEGORIES.map(c => [c.key, `${c.key} — ${c.hint}`]), M.arrInScope(a?.category) ? a.category : 'Dotation'))}
      ${field('Effet financier', select('Sens', ['Recette', 'Reprise ou prélèvement', ['', 'Aucun']], a ? a.sens : 'Recette'))}
      ${field('Montant (€)', `<input name="Montant" inputmode="decimal" value="${attr(a?.montant ?? '')}">`)}
      ${field('Bénéficiaire', `<input name="Beneficiaire" value="${attr(a ? a.beneficiaire : 'CADEMA')}">`)}
      ${field('Autorité', `<input name="Autorite" value="${attr(a?.autorite || 'Préfecture de Mayotte')}">`)}
      ${field('Service', `<input name="Service" value="${attr(a?.service || '')}" placeholder="ex. DRCL">`)}
      ${field('Publication au RAA', `<input name="RAA" value="${attr(a?.raa || '')}" placeholder="ex. RAA n° 219 du 18/11/2026">`)}
      ${field('Pages', `<input name="Pages" value="${attr(a?.pages || '')}" placeholder="ex. 40 à 42">`)}
      ${field('Référence', `<input name="Reference" value="${attr(a?.reference || '')}">`)}
      ${field('Suivi', select('Suivi', M.ARR_SUIVI, a?.suivi || 'Encaissement à vérifier'))}
      <div class="span-2">${field('Lien vers la source', `<input name="Source_URL" value="${attr(a?.source || '')}" placeholder="https://…">`)}</div>
      <div class="span-2">${field('Notes', `<textarea name="Notes" rows="3">${esc(a?.notes || '')}</textarea>`)}</div>
    </form>`,
    footer: `<button class="btn btn-ghost" data-close>Annuler</button><button class="btn btn-primary" data-arr-save>${icon('check', 16)}Enregistrer</button>`,
    onMount(el) {
      el.querySelector('[data-arr-save]').addEventListener('click', async e => {
        const btn = e.currentTarget;
        const v = formData(el.querySelector('#arr-form'));
        if (!v.Objet.trim()) { toast('Indiquez l’objet de l’arrêté', 'error'); return; }
        const url = v.Source_URL.trim();
        if (url && !/^https?:\/\//i.test(url)) { toast('Le lien doit commencer par https://', 'error'); return; }
        const fields = fieldsFor(M.ARR_TABLE, {
          ...v, Objet: v.Objet.trim(), Numero: v.Numero.trim(), Source_URL: url, Montant: M.num(v.Montant),
          Date_Arrete: v.Date_Arrete ? M.toGristDate(new Date(`${v.Date_Arrete}T00:00:00`)) : null, Derniere_MAJ: M.nowSeconds(),
        });
        btn.disabled = true;
        try {
          let id = rowId;
          if (a) await act([['UpdateRecord', M.ARR_TABLE, rowId, fields]]);
          else id = (await act([['AddRecord', M.ARR_TABLE, null, {...fields, ...fieldsFor(M.ARR_TABLE, {Ajoute_Par: author()})}]]))[0];
          toast(a ? 'Arrêté mis à jour' : 'Arrêté ajouté');
          history.replaceState(null, '', `#/documents?tab=arretes&a=${id}`);
          openFiche(id);
          flash(document.querySelector(`[data-arr="${id}"]`));
        } catch (err) { toast(err.message, 'error'); btn.disabled = false; }
      });
    },
  });
}

const seedRow = s => fieldsFor(M.ARR_TABLE, {...s, Date_Arrete: s.Date_Arrete ? M.toGristDate(new Date(`${s.Date_Arrete}T00:00:00`)) : null, Ajoute_Par: author(), Derniere_MAJ: M.nowSeconds()});
const bulkAdd = list => ['BulkAddRecord', M.ARR_TABLE, list.map(() => null),
  Object.fromEntries(M.ARR_COLUMNS.filter(c => list.some(r => c.id in r)).map(c => [c.id, list.map(r => r[c.id] ?? null)]))];

async function createTable(btn, withSeed) {
  btn.disabled = true;
  try {
    /* La table vient d'être créée : toutes ses colonnes existent. */
    const seed = withSeed ? M.ARR_SEED.map(s => ({...s, Date_Arrete: s.Date_Arrete ? M.toGristDate(new Date(`${s.Date_Arrete}T00:00:00`)) : null, Ajoute_Par: author(), Derniere_MAJ: M.nowSeconds()})) : [];
    await act([['AddTable', M.ARR_TABLE, M.ARR_COLUMNS.map(c => ({id: c.id, type: c.type, isFormula: false}))], ...(seed.length ? [bulkAdd(seed)] : [])], [M.ARR_TABLE]);
    toast(withSeed ? `Table créée : ${seed.length} arrêté${seed.length > 1 ? 's' : ''} importé${seed.length > 1 ? 's' : ''}` : 'Table des arrêtés créée', 'ok', {timeout: 5000});
    if (!withSeed) setTimeout(() => editDrawer(), 150);
  } catch (err) { toast(err.message, 'error'); btn.disabled = false; }
}

async function importMissing(btn) {
  const list = M.arretesToImport();
  if (!list.length) return;
  btn.disabled = true;
  try {
    const ret = await act([bulkAdd(list.map(seedRow))]);
    const ids = (ret[0] || []).filter(Number.isInteger);
    toast(`${list.length} arrêté${list.length > 1 ? 's' : ''} ajouté${list.length > 1 ? 's' : ''}`, 'ok', {action: 'Annuler', timeout: 9000, onAction: async () => {
      try { await act(ids.map(id => ['RemoveRecord', M.ARR_TABLE, id])); toast('Ajout annulé', 'info'); } catch (err) { toast(err.message, 'error'); }
    }});
  } catch (err) { toast(err.message, 'error'); btn.disabled = false; }
}

async function purgeOut(btn) {
  const out = M.arretesOutOfScope();
  if (!out.length) return;
  const ok = await confirmDialog({title: `Retirer ${out.length} arrêté${out.length > 1 ? 's' : ''} hors périmètre ?`,
    message: `${out.map(o => o.numero || o.objet).join(', ')} : ces lignes ne relèvent ni de la fiscalité ni des dotations. Elles seront supprimées de la table Arretes. Vous pourrez annuler juste après.`, confirm: 'Retirer'});
  if (!ok) return;
  const backup = out.map(o => fieldsFor(M.ARR_TABLE, Object.fromEntries(M.ARR_COLUMNS.map(c => [c.id, c.id === 'Fichier' ? (attachmentIds(o.raw.Fichier).length ? ['L', ...attachmentIds(o.raw.Fichier)] : null) : o.raw[c.id] ?? null]))));
  btn.disabled = true;
  try {
    await act(out.map(o => ['RemoveRecord', M.ARR_TABLE, o.rowId]));
    toast(`${out.length} arrêté${out.length > 1 ? 's' : ''} retiré${out.length > 1 ? 's' : ''}`, 'ok', {action: 'Annuler', timeout: 9000, onAction: async () => {
      try { await act(backup.map(b => ['AddRecord', M.ARR_TABLE, null, b])); toast('Arrêtés restaurés', 'info'); } catch (err) { toast(err.message, 'error'); }
    }});
  } catch (err) { toast(err.message, 'error'); btn.disabled = false; }
}

async function fixMonthly(btn) {
  const fix = M.arretesToFix();
  if (!fix.length) return;
  /* Champs repris de l'arrêté ; le suivi, l'original et les liens saisis restent. */
  const KEYS = ['Numero', 'Date_Arrete', 'Objet', 'Categorie', 'Montant', 'Autorite', 'Service', 'Notes'];
  const fresh = s => ({...Object.fromEntries(KEYS.map(k => [k, s[k]])), Date_Arrete: M.toGristDate(new Date(`${s.Date_Arrete}T00:00:00`))});
  const undo = fix.map(f => ['UpdateRecord', M.ARR_TABLE, f.rowId, fieldsFor(M.ARR_TABLE, Object.fromEntries(KEYS.map(k => [k, f.row[k] ?? null])))]);
  btn.disabled = true;
  try {
    await act(fix.map(f => ['UpdateRecord', M.ARR_TABLE, f.rowId, fieldsFor(M.ARR_TABLE, {...fresh(f.seed), Derniere_MAJ: M.nowSeconds()})]));
    toast(`${fix.length} arrêté${fix.length > 1 ? 's' : ''} mis à jour`, 'ok', {action: 'Annuler', timeout: 9000, onAction: async () => {
      try { await act(undo); toast('Correction annulée', 'info'); } catch (err) { toast(err.message, 'error'); }
    }});
  } catch (err) { toast(err.message, 'error'); btn.disabled = false; }
}

function exportCsv() {
  const list = filtered(M.arretes());
  downloadCsv(`arretes-cadema-${new Date().toLocaleDateString('fr-CA')}.csv`,
    ['Numéro', 'Date', 'Objet', 'Catégorie', 'Effet', 'Montant', 'Bénéficiaire', 'Autorité', 'Service', 'Publication', 'Pages', 'Référence', 'Original joint', 'Suivi', 'Source', 'Notes'],
    list.map(a => [a.numero, a.date ? fmt.date(a.date) : '', a.objet, a.category, a.sens, a.montant, a.beneficiaire, a.autorite, a.service, a.raa, a.pages, a.reference, hasOriginal(a) ? 'oui' : 'non', a.suivi, a.source, a.notes]));
  toast(`${list.length} arrêté${list.length > 1 ? 's' : ''} exporté${list.length > 1 ? 's' : ''}`);
}

export function mount(root, params) {
  const redraw = (fade = false) => {
    const body = root.querySelector('[data-arr-body]');
    if (!body) return;
    const all = M.arretes(), list = filtered(all);
    body.innerHTML = listHtml(list);
    if (fade) body.animate?.([{opacity: .3}, {opacity: 1}], {duration: 180, easing: 'ease-out'});
    root.querySelector('[data-arr-count]').textContent = `${list.length} / ${all.length}`;
  };
  root.querySelector('[data-keep="arr-q"]')?.addEventListener('input', e => { st.q = e.target.value; redraw(); });
  const want = Number(params?.get?.('a'));
  if (want && M.arretesReady() && !(drawerOpen() && drawerId() === `arr:${want}`)) openFiche(want);
  if (root.dataset.arrBound) return;
  root.dataset.arrBound = '1';
  root.addEventListener('click', e => {
    const cr = e.target.closest('[data-arr-create]');
    if (cr) { createTable(cr, cr.dataset.arrCreate === 'seed'); return; }
    const fx = e.target.closest('[data-arr-fix]');
    if (fx) { fixMonthly(fx); return; }
    const pg = e.target.closest('[data-arr-purge]');
    if (pg) { purgeOut(pg); return; }
    const imp = e.target.closest('[data-arr-import]');
    if (imp) { importMissing(imp); return; }
    if (e.target.closest('[data-arr-new]')) { editDrawer(); return; }
    if (e.target.closest('[data-arr-csv]')) { exportCsv(); return; }
    const cat = e.target.closest('[data-arr-cat]');
    if (cat) { st.cat = cat.dataset.arrCat; root.querySelectorAll('[data-arr-cat]').forEach(b => b.setAttribute('aria-pressed', b === cat)); redraw(true); return; }
    const su = e.target.closest('[data-arr-suivi]');
    if (su) { st.suivi = su.dataset.arrSuivi; rerender({keepScroll: true}); document.querySelector('[data-arr-body]')?.scrollIntoView?.({behavior: 'smooth', block: 'start'}); return; }
    if (e.target.closest('[data-arr-suivi-x]')) { st.suivi = ''; rerender({keepScroll: true}); return; }
    const row = e.target.closest('[data-arr]');
    if (row) { history.replaceState(null, '', `#/documents?tab=arretes&a=${row.dataset.arr}`); openFiche(Number(row.dataset.arr)); }
  });
}
