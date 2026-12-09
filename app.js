/* Mes Prêts — V1.0
 * Application 100 % locale : aucune donnée n'est envoyée à un serveur.
 * Montants stockés en centimes (entiers) pour éviter les erreurs d'arrondi.
 */
(function () {
  'use strict';

  var APP_ID = 'mes-prets';
  var APP_VERSION = '1.1.1';
  var SCHEMA_VERSION = 2; // 2 : ajout des prêts complémentaires (advances)
  var KEY_DATA = 'mesprets.data';
  var KEY_PREV = 'mesprets.data.prev';        // copie de l'état précédent (filet de sécurité)
  var KEY_PRERESTORE = 'mesprets.prerestore'; // état avant la dernière restauration
  var KEY_SETTINGS = 'mesprets.settings';
  var KEY_CORRUPT = 'mesprets.corrupt';       // copie brute de données illisibles (jamais effacée automatiquement)
  var CURRENCIES = ['CHF', 'EUR'];
  var MAX_CENTS = 100000000000; // 1 milliard

  // ---------- Utilitaires ----------
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function uid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function todayISO() { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function isISODate(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    var y = +s.slice(0, 4), m = +s.slice(5, 7), d = +s.slice(8, 10);
    if (y < 1900 || y > 2999 || m < 1 || m > 12 || d < 1) return false;
    var dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  }
  function normName(n) { return String(n || '').normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('fr'); }
  var MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  function fmtDate(iso) {
    if (!iso) return '—';
    var p = iso.slice(0, 10).split('-');
    return parseInt(p[2], 10) + ' ' + MONTHS[parseInt(p[1], 10) - 1] + ' ' + p[0];
  }
  function fmtDateTime(ts) {
    if (!ts) return 'jamais';
    var d = new Date(ts);
    return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear() + ' à ' + pad(d.getHours()) + 'h' + pad(d.getMinutes());
  }
  // Format suisse : 10'000.00 CHF
  function fmtAmount(cents, cur) {
    var neg = cents < 0; cents = Math.abs(Math.round(cents));
    var int = Math.floor(cents / 100), dec = cents % 100;
    var s = String(int).replace(/\B(?=(\d{3})+(?!\d))/g, '’');
    return (neg ? '−' : '') + s + '.' + pad(dec) + (cur ? ' ' + cur : '');
  }
  // Accepte "500", "500.5", "500,50", "1'000.50", "1 000,50"
  function parseAmount(str) {
    if (str == null) return NaN;
    var s = String(str).trim().replace(/[\s  '’`]/g, '');
    if (s === '') return NaN;
    if (s.indexOf(',') >= 0 && s.indexOf('.') < 0) s = s.replace(',', '.');
    else if (s.indexOf(',') >= 0) s = s.replace(/,/g, '');
    if (!/^\d+(\.\d{1,2})?$/.test(s)) return NaN;
    var p = s.split('.');
    var cents = parseInt(p[0], 10) * 100 + (p[1] ? parseInt((p[1] + '0').slice(0, 2), 10) : 0);
    return cents > MAX_CENTS ? NaN : cents;
  }
  function amountToInput(cents) { return cents ? (cents % 100 ? (cents / 100).toFixed(2) : String(cents / 100)) : ''; }
  function pct(repaid, principal) {
    if (principal <= 0) return 0;
    if (repaid >= principal) return 100;
    return Math.floor((repaid / principal) * 100);
  }
  var AV_COLORS = ['#4f46e5', '#0e7490', '#be185d', '#b45309', '#047857', '#7c3aed', '#1d4ed8', '#c2410c'];
  function avatarColor(name) { var h = 0; for (var i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0; return AV_COLORS[h % AV_COLORS.length]; }
  function initials(name) { var p = name.replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean); return ((p[0] || '?')[0] + (p[1] ? p[1][0] : '')).toUpperCase(); }

  var ICONS = {
    gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>',
    lend: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/></svg>',
    person: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2"/><circle cx="9.5" cy="7" r="4"/><path d="M20 8v6M23 11h-6"/></svg>'
  };

  // ---------- Données ----------
  function emptyData() {
    return { app: APP_ID, schemaVersion: SCHEMA_VERSION, loans: [], payments: [], advances: [], meta: { lastExportAt: null, createdAt: new Date().toISOString() } };
  }

  // Migration des anciennes versions de données vers la version courante.
  // Les champs inconnus sont conservés pour rester compatible avec les versions futures.
  function migrate(d) {
    if (!d.schemaVersion) d.schemaVersion = 1;
    if (d.schemaVersion < 2) { if (!Array.isArray(d.advances)) d.advances = []; d.schemaVersion = 2; }
    d.meta = d.meta || {};
    return d;
  }

  // Vérifie la structure complète. Retourne une liste d'erreurs (vide si valide).
  function validateData(d) {
    var errs = [];
    if (!d || typeof d !== 'object' || Array.isArray(d)) return ['Le fichier ne contient pas un objet JSON.'];
    if (d.app !== APP_ID) errs.push('Ce fichier n’est pas une sauvegarde Mes Prêts.');
    if (typeof d.schemaVersion !== 'number' || d.schemaVersion < 1) errs.push('Version de format absente ou invalide.');
    else if (d.schemaVersion > SCHEMA_VERSION) errs.push('Sauvegarde créée par une version plus récente de l’application (format ' + d.schemaVersion + '). Mettez l’application à jour.');
    if (!Array.isArray(d.loans)) errs.push('Liste des prêts absente.');
    if (!Array.isArray(d.payments)) errs.push('Liste des remboursements absente.');
    var advances = d.advances == null && d.schemaVersion < 2 ? [] : d.advances;
    if (!Array.isArray(advances)) errs.push('Liste des prêts complémentaires absente.');
    if (errs.length) return errs;
    var ids = {}, paidByLoan = {}, lentByLoan = {};
    d.loans.forEach(function (l, i) {
      var n = 'Prêt n° ' + (i + 1);
      if (!l || typeof l !== 'object') { errs.push(n + ' : format invalide.'); return; }
      if (typeof l.id !== 'string' || !l.id) errs.push(n + ' : identifiant manquant.');
      else if (ids[l.id]) errs.push(n + ' : identifiant en double.');
      else ids[l.id] = l;
      if (typeof l.borrower !== 'string' || !l.borrower.trim()) errs.push(n + ' : nom de l’emprunteur manquant.');
      if (!Number.isInteger(l.principal) || l.principal <= 0 || l.principal > MAX_CENTS) errs.push(n + ' : montant initial invalide.');
      if (CURRENCIES.indexOf(l.currency) < 0) errs.push(n + ' : devise invalide.');
      if (!Number.isInteger(l.priorRepaid) || l.priorRepaid < 0) errs.push(n + ' : montant déjà remboursé invalide.');
      if (l.date != null && l.date !== '' && !isISODate(l.date)) errs.push(n + ' : date invalide.');
      if (typeof l.archived !== 'boolean') errs.push(n + ' : statut d’archivage invalide.');
      paidByLoan[l.id] = l.priorRepaid || 0;
      lentByLoan[l.id] = Number.isInteger(l.principal) ? l.principal : 0;
    });
    var aids = {};
    advances.forEach(function (a, i) {
      var n = 'Prêt complémentaire n° ' + (i + 1);
      if (!a || typeof a !== 'object') { errs.push(n + ' : format invalide.'); return; }
      if (typeof a.id !== 'string' || !a.id || aids[a.id]) errs.push(n + ' : identifiant manquant ou en double.');
      aids[a.id] = true;
      if (!ids[a.loanId]) errs.push(n + ' : rattaché à un prêt inexistant.');
      if (!Number.isInteger(a.amount) || a.amount <= 0 || a.amount > MAX_CENTS) errs.push(n + ' : montant invalide.');
      if (!isISODate(a.date)) errs.push(n + ' : date invalide.');
      if (ids[a.loanId]) lentByLoan[a.loanId] += a.amount;
    });
    var pids = {};
    d.payments.forEach(function (p, i) {
      var n = 'Remboursement n° ' + (i + 1);
      if (!p || typeof p !== 'object') { errs.push(n + ' : format invalide.'); return; }
      if (typeof p.id !== 'string' || !p.id || pids[p.id]) errs.push(n + ' : identifiant manquant ou en double.');
      pids[p.id] = true;
      if (!ids[p.loanId]) errs.push(n + ' : rattaché à un prêt inexistant.');
      if (!Number.isInteger(p.amount) || p.amount <= 0) errs.push(n + ' : montant invalide.');
      if (!isISODate(p.date)) errs.push(n + ' : date invalide.');
      if (ids[p.loanId]) paidByLoan[p.loanId] += p.amount;
    });
    Object.keys(ids).forEach(function (id) {
      if (Number.isInteger(ids[id].principal) && paidByLoan[id] > lentByLoan[id]) errs.push('Prêt « ' + ids[id].borrower + ' » : total remboursé supérieur au montant prêté.');
    });
    return errs.slice(0, 8);
  }

  var data, settings, storageOk = true;
  var storageLocked = false; // true si aucune donnée locale n'est lisible : rien n'est écrit tant que l'utilisateur n'a pas choisi
  var loadNotice = null;
  var lastGood = null; // dernier état réellement enregistré (ou chargé)

  // Lit une source indépendamment des autres : une erreur sur l'une n'empêche jamais la lecture de l'autre.
  function readSource(key) {
    var raw;
    try { raw = localStorage.getItem(key); } catch (e) { return { state: 'invalid', raw: null }; }
    if (raw == null) return { state: 'absent' };
    try {
      var d = migrate(JSON.parse(raw));
      return validateData(d).length === 0 ? { state: 'ok', data: normalize(d), raw: raw } : { state: 'invalid', raw: raw };
    } catch (e) { return { state: 'invalid', raw: raw }; }
  }
  function quarantine(raw) {
    if (raw == null) return;
    try { if (localStorage.getItem(KEY_CORRUPT) == null) localStorage.setItem(KEY_CORRUPT, raw); } catch (e) {}
  }
  function load() {
    storageLocked = false; loadNotice = null;
    var main = readSource(KEY_DATA);
    if (main.state === 'ok') return main.data;
    var prev = readSource(KEY_PREV);
    if (main.state === 'invalid') {
      quarantine(main.raw);
      if (prev.state === 'ok') { loadNotice = 'recovered'; return prev.data; }
      storageLocked = true; loadNotice = 'locked'; return emptyData();
    }
    // Données principales absentes
    if (prev.state === 'ok') { loadNotice = 'recovered'; return prev.data; }
    if (prev.state === 'invalid') { quarantine(prev.raw); storageLocked = true; loadNotice = 'locked'; return emptyData(); }
    return emptyData();
  }
  // Invariant : un prêt qui présente encore un solde n'est jamais archivé (il reste dans la synthèse).
  function normalize(d) {
    var saved = data; data = d;
    try { d.loans.forEach(function (l) { if (l.archived && stats(l).remaining > 0) l.archived = false; }); }
    finally { data = saved; }
    return d;
  }
  function save() {
    if (storageLocked) { toast('Données locales illisibles : restaurez une sauvegarde avant toute modification.', true); return false; }
    normalize(data);
    data.meta.updatedAt = new Date().toISOString();
    data.meta.appVersion = APP_VERSION;
    try {
      // La copie de secours n'est remplacée que par un état principal valide
      var cur = readSource(KEY_DATA);
      if (cur.state === 'ok') localStorage.setItem(KEY_PREV, cur.raw);
      localStorage.setItem(KEY_DATA, JSON.stringify(data));
      storageOk = true;
      lastGood = JSON.stringify(data);
      requestPersist();
      return true;
    } catch (e) {
      storageOk = false;
      // Rien n'a été perdu : on revient au dernier état réellement enregistré
      if (lastGood) data = JSON.parse(lastGood);
      toast('Échec de l\u2019enregistrement : la modification n\u2019a pas été enregistrée. Vos données précédentes sont intactes.', true);
      return false;
    }
  }
  function loadSettings() { try { return JSON.parse(localStorage.getItem(KEY_SETTINGS) || '{}'); } catch (e) { return {}; } }
  function saveSettings() { try { localStorage.setItem(KEY_SETTINGS, JSON.stringify(settings)); } catch (e) {} }
  var persistAsked = false;
  function requestPersist() {
    if (persistAsked || !navigator.storage || !navigator.storage.persist) return;
    persistAsked = true;
    navigator.storage.persisted().then(function (p) { if (!p) return navigator.storage.persist(); }).catch(function () {});
  }

  // ---------- Calculs ----------
  function loanById(id) { return data.loans.find(function (l) { return l.id === id; }); }
  function paymentsOf(loanId) {
    return data.payments.filter(function (p) { return p.loanId === loanId; })
      .sort(function (a, b) { return b.date < a.date ? -1 : b.date > a.date ? 1 : (b.createdAt || '') < (a.createdAt || '') ? -1 : 1; });
  }
  function byDateDesc(a, b) { return b.date < a.date ? -1 : b.date > a.date ? 1 : (b.createdAt || '') < (a.createdAt || '') ? -1 : 1; }
  function advancesOf(loanId) { return (data.advances || []).filter(function (a) { return a.loanId === loanId; }).sort(byDateDesc); }
  function stats(l) {
    var ps = paymentsOf(l.id);
    var paid = ps.reduce(function (s, p) { return s + p.amount; }, 0);
    var repaid = l.priorRepaid + paid;
    var adv = advancesOf(l.id);
    var lent = l.principal + adv.reduce(function (s, a) { return s + a.amount; }, 0);
    var remaining = Math.max(0, lent - repaid);
    return { payments: ps, advances: adv, lent: lent, repaid: repaid, remaining: remaining, pct: pct(repaid, lent), settled: remaining === 0, lastDate: ps.length ? ps[0].date : null };
  }
  function summary() {
    var out = {};
    data.loans.forEach(function (l) {
      if (l.archived) return;
      var s = stats(l);
      var o = out[l.currency] || (out[l.currency] = { lent: 0, repaid: 0, remaining: 0, count: 0 });
      o.lent += s.lent; o.repaid += s.repaid; o.remaining += s.remaining; o.count++;
    });
    return out;
  }

  // ---------- Toast ----------
  var toastTimer;
  function toast(msg, isErr) {
    var t = $('#toast');
    t.textContent = msg; t.className = 'toast' + (isErr ? ' err' : ''); t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, isErr ? 5000 : 2200);
  }

  // ---------- Feuilles modales (avec gestion du bouton Retour Android) ----------
  var sheetOpen = false, sheetResolve = null;
  function openSheet(html, onMount) {
    var layer = $('#sheet-layer'), sheet = $('#sheet');
    sheet.innerHTML = html;
    layer.hidden = false;
    if (!sheetOpen) { history.pushState({ sheet: true }, ''); }
    sheetOpen = true;
    sheet.scrollTop = 0;
    if (onMount) onMount(sheet);
  }
  function hideSheet() {
    $('#sheet-layer').hidden = true; $('#sheet').innerHTML = ''; sheetOpen = false;
    hideConfirm(false);
  }
  // Ferme la feuille ; la promesse se résout quand l'historique est revenu à l'écran sous-jacent.
  function closeSheet() {
    return new Promise(function (resolve) {
      if (!sheetOpen) return resolve();
      if (history.state && history.state.sheet) { sheetResolve = resolve; history.back(); }
      else { hideSheet(); resolve(); }
    });
  }
  $('#sheet-layer .backdrop').addEventListener('click', function () { closeSheet(); });

  var confirmCb = null;
  function confirmDialog(opts) {
    return new Promise(function (resolve) {
      var c = $('#confirm');
      c.innerHTML = '<h2>' + esc(opts.title) + '</h2><p>' + esc(opts.text) + '</p>' +
        '<div class="row' + (opts.extra ? ' col' : '') + '">' + (opts.info ? '' : '<button class="btn" data-a="no">' + esc(opts.cancel || 'Annuler') + '</button>') +
        (opts.extra ? '<button class="btn" data-a="' + esc(opts.extra.a) + '">' + esc(opts.extra.label) + '</button>' : '') +
        '<button class="btn ' + (opts.danger ? 'btn-danger' : 'btn-primary') + '" data-a="yes">' + esc(opts.ok || 'Confirmer') + '</button></div>';
      $('#confirm-layer').hidden = false;
      confirmCb = resolve;
      c.querySelector(opts.info ? '[data-a="yes"]' : '[data-a="no"]').focus();
    });
  }
  function hideConfirm(val) {
    $('#confirm-layer').hidden = true;
    if (confirmCb) { var cb = confirmCb; confirmCb = null; cb(val); }
  }
  $('#confirm-layer').addEventListener('click', function (e) {
    var b = e.target.closest('[data-a]');
    if (b) hideConfirm(b.dataset.a === 'yes' ? true : b.dataset.a === 'no' ? false : b.dataset.a);
    else if (e.target.classList.contains('backdrop')) hideConfirm(false);
  });

  // ---------- Routage ----------
  function route() {
    var h = location.hash.replace(/^#\/?/, '');
    var m = h.match(/^pret\/(.+)$/);
    if (m) return { name: 'loan', id: decodeURIComponent(m[1]) };
    return { name: 'home' };
  }
  var cameFromHome = false;
  function go(hash) {
    cameFromHome = route().name === 'home' && hash.indexOf('#/pret/') === 0;
    if (location.hash !== hash) location.hash = hash; else render();
  }

  window.addEventListener('popstate', function () {
    if (sheetOpen) {
      hideSheet();
      if (sheetResolve) { var r = sheetResolve; sheetResolve = null; r(); }
    }
    hideConfirm(false);
    render();
  });

  // ---------- Rendu ----------
  var showArchived = false, showSettled = true;

  function renderLocked() {
    $('#topbar').innerHTML = '<h1>Mes Prêts</h1>';
    $('#bottombar').innerHTML = '';
    $('#view').innerHTML = '<div class="empty"><div class="em">⚠️</div><h2>Données locales illisibles</h2><p>Les données enregistrées sur ce téléphone sont endommagées et aucune copie de secours n\u2019est exploitable. Elles n\u2019ont pas été effacées.</p></div>' +
      '<button class="btn btn-primary btn-block" id="lk-restore" style="margin-bottom:10px">Restaurer depuis un fichier de sauvegarde…</button>' +
      '<button class="btn btn-block" id="lk-raw" style="margin-bottom:10px">Télécharger les données endommagées</button>' +
      '<button class="btn btn-danger btn-block" id="lk-reset">Repartir d\u2019un registre vide</button>';
    $('#view').onclick = null;
    $('#lk-restore').onclick = function () { $('#file-input').value = ''; $('#file-input').click(); };
    $('#lk-raw').onclick = function () {
      var raw = null; try { raw = localStorage.getItem(KEY_CORRUPT) || localStorage.getItem(KEY_DATA); } catch (e) {}
      var blob = new Blob([raw || ''], { type: 'text/plain' }), url = URL.createObjectURL(blob);
      var a = document.createElement('a'); a.href = url; a.download = 'mes-prets-donnees-endommagees.txt'; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    };
    $('#lk-reset').onclick = function () {
      confirmDialog({ title: 'Repartir d\u2019un registre vide ?', text: 'Le registre actuel, illisible, sera remplacé par un registre vide. Une copie brute reste conservée sur le téléphone.', ok: 'Repartir de zéro', danger: true }).then(function (ok) {
        if (!ok) return;
        storageLocked = false; data = emptyData(); save(); render();
      });
    };
  }

  function render() {
    applyTheme();
    if (storageLocked) return renderLocked();
    var r = route();
    if (r.name === 'loan') {
      var l = loanById(r.id);
      if (!l) { history.replaceState(null, '', '#/'); return renderHome(); }
      return renderLoan(l);
    }
    renderHome();
  }

  function progressBar(p, settled) {
    return '<div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + p + '"><div class="track"><div class="fill' + (settled ? ' done' : '') + '" style="width:' + p + '%"></div></div></div>';
  }

  function loanCard(l) {
    var s = stats(l);
    var chip = l.archived ? ' <span class="chip chip-muted">Archivé</span>' : s.settled ? ' <span class="chip chip-ok">Soldé ✓</span>' : '';
    return '<button class="card card-tap" data-open="' + esc(l.id) + '">' +
      '<div class="loan-head"><div class="avatar" style="background:' + avatarColor(l.borrower) + '">' + esc(initials(l.borrower)) + '</div>' +
      '<div style="flex:1;min-width:0"><div class="loan-name">' + esc(l.borrower) + chip + '</div>' +
      '<div class="loan-sub num">Prêté : ' + fmtAmount(s.lent, l.currency) + '</div></div>' +
      '<div class="loan-amount"><small>Reste</small><div class="big num">' + fmtAmount(s.remaining, l.currency) + '</div></div></div>' +
      progressBar(s.pct, s.settled) +
      '<div class="loan-meta"><span>Remboursé <b class="num">' + fmtAmount(s.repaid, l.currency) + '</b> · <b>' + s.pct + ' %</b></span>' +
      '<span>Dernier : ' + (s.lastDate ? fmtDate(s.lastDate) : '—') + '</span></div>' +
      '</button>';
  }

  function renderHome() {
    $('#topbar').innerHTML = '<h1>Mes Prêts</h1><button class="icon-btn" id="btn-settings" aria-label="Réglages et sauvegarde">' + ICONS.gear + '</button>';
    $('#btn-settings').onclick = openSettings;

    var html = '';
    var loans = data.loans;
    if (!loans.length) {
      html = '<div class="empty"><div class="em">🤝</div><h2>Aucun prêt pour l’instant</h2><p>Ajoutez votre premier prêt avec le bouton « Prêt » en bas de l’écran.</p></div>' +
        '<div class="info warn">Vos données restent uniquement sur ce téléphone. Pensez à exporter régulièrement une sauvegarde (⚙︎ en haut à droite).</div>';
    } else {
      // Rappel de sauvegarde si aucune export depuis 30 jours
      var last = data.meta.lastExportAt ? new Date(data.meta.lastExportAt).getTime() : 0;
      if (Date.now() - last > 30 * 864e5) {
        html += '<div class="banner"><span>💾 ' + (last ? 'Dernière sauvegarde exportée le ' + fmtDateTime(data.meta.lastExportAt) + '.' : 'Aucune sauvegarde exportée pour l’instant.') + '</span><button id="btn-quick-export">Exporter</button></div>';
      }
      var sum = summary();
      CURRENCIES.forEach(function (c) {
        var o = sum[c]; if (!o) return;
        var p = pct(o.repaid, o.lent);
        html += '<section class="hero ' + c.toLowerCase() + '"><div class="label"><span>Reste à récupérer · ' + c + '</span><span>' + o.count + ' prêt' + (o.count > 1 ? 's' : '') + '</span></div>' +
          '<div class="big num">' + fmtAmount(o.remaining, c) + '</div>' +
          '<div class="row"><div><small>Prêté</small><b class="num">' + fmtAmount(o.lent, c) + '</b></div><div><small>Récupéré · ' + p + ' %</small><b class="num">' + fmtAmount(o.repaid, c) + '</b></div></div>' +
          progressBar(p, false) + '</section>';
      });
      var active = [], settled = [], archived = [];
      loans.forEach(function (l) { if (l.archived) archived.push(l); else if (stats(l).settled) settled.push(l); else active.push(l); });
      active.sort(function (a, b) { return stats(b).remaining - stats(a).remaining; });
      var byName = function (a, b) { return a.borrower.localeCompare(b.borrower, 'fr'); };
      settled.sort(byName); archived.sort(byName);

      html += '<div class="section-title"><span>En cours (' + active.length + ')</span></div>';
      html += active.length ? active.map(loanCard).join('') : '<div class="card" style="text-align:center;color:var(--muted)">Aucun prêt en cours 🎉</div>';
      if (settled.length) {
        html += '<div class="section-title"><span>Soldés (' + settled.length + ')</span><button data-toggle="settled">' + (showSettled ? 'Masquer' : 'Afficher') + '</button></div>';
        if (showSettled) html += settled.map(loanCard).join('');
      }
      if (archived.length) {
        html += '<div class="section-title"><span>Archivés (' + archived.length + ')</span><button data-toggle="archived">' + (showArchived ? 'Masquer' : 'Afficher') + '</button></div>';
        if (showArchived) html += archived.map(loanCard).join('');
      }
    }
    var view = $('#view');
    view.innerHTML = html;
    view.onclick = function (e) {
      var o = e.target.closest('[data-open]');
      if (o) return go('#/pret/' + encodeURIComponent(o.dataset.open));
      var t = e.target.closest('[data-toggle]');
      if (t) { if (t.dataset.toggle === 'archived') showArchived = !showArchived; else showSettled = !showSettled; renderHome(); }
      if (e.target.id === 'btn-quick-export') exportData();
    };

    $('#bottombar').innerHTML =
      '<button class="btn btn-side" id="btn-new-loan" aria-label="Nouveau prêt">' + ICONS.person + '<span>Prêt</span></button>' +
      '<button class="btn btn-primary" id="btn-pay">+ Remboursement</button>';
    $('#btn-new-loan').onclick = function () { openLoanForm(null); };
    $('#btn-pay').onclick = function () { openPaymentForm(null, null); };
  }

  function renderLoan(l) {
    var s = stats(l);
    $('#topbar').innerHTML = '<button class="icon-btn" id="btn-back" aria-label="Retour">' + ICONS.back + '</button><h1>' + esc(l.borrower) + '</h1>';
    $('#btn-back').onclick = function () { if (cameFromHome) history.back(); else { history.replaceState(null, '', '#/'); render(); } };

    var status = l.archived ? '<span class="chip chip-muted">Archivé</span>' : s.settled ? '<span class="chip chip-ok">Soldé ✓</span>' : '<span class="chip chip-muted">En cours</span>';
    var html = '<section class="card detail-hero">' +
      '<div class="label">Reste à récupérer</div><div class="big num" id="d-remaining">' + fmtAmount(s.remaining, l.currency) + '</div>' + status +
      progressBar(s.pct, s.settled) +
      '<div class="stats">' +
      '<div class="stat"><small>Prêté au total</small><b class="num" id="d-lent">' + fmtAmount(s.lent, l.currency) + '</b></div>' +
      '<div class="stat"><small>Total remboursé</small><b class="num" id="d-repaid">' + fmtAmount(s.repaid, l.currency) + '</b></div>' +
      '<div class="stat"><small>Progression</small><b class="num" id="d-pct">' + s.pct + ' %</b></div>' +
      '<div class="stat"><small>Dernier remboursement</small><b>' + (s.lastDate ? fmtDate(s.lastDate) : '—') + '</b></div>' +
      '<div class="stat"><small>Prêt initial' + (l.date ? ' · ' + fmtDate(l.date) : '') + '</small><b class="num">' + fmtAmount(l.principal, l.currency) + '</b></div>' +
      '<div class="stat"><small>Remboursé avant suivi</small><b class="num">' + fmtAmount(l.priorRepaid, l.currency) + '</b></div>' +
      '</div>' + (l.comment ? '<div class="note">' + esc(l.comment) + '</div>' : '') + '</section>';

    var events = s.payments.map(function (p) { return { k: 'pay', x: p, date: p.date, createdAt: p.createdAt }; })
      .concat(s.advances.map(function (a) { return { k: 'adv', x: a, date: a.date, createdAt: a.createdAt }; })).sort(byDateDesc);
    html += '<div class="section-title"><span>Historique (' + events.length + ')</span></div><div class="list" id="history">';
    events.forEach(function (ev) {
      var p = ev.x;
      if (ev.k === 'pay') {
        html += '<button class="item" data-pay="' + esc(p.id) + '"><div class="dot">+</div><div class="grow"><div class="t">' + fmtDate(p.date) + '</div>' +
          '<div class="s">' + (p.comment ? esc(p.comment) : 'Remboursement · toucher pour modifier') + '</div></div><div class="amt num">+' + fmtAmount(p.amount, l.currency) + '</div></button>';
      } else {
        html += '<button class="item" data-adv="' + esc(p.id) + '"><div class="dot dot-adv">↗</div><div class="grow"><div class="t">Nouveau prêt</div>' +
          '<div class="s">' + fmtDate(p.date) + (p.comment ? ' · ' + esc(p.comment) : '') + '</div></div><div class="amt amt-adv num">' + fmtAmount(p.amount, l.currency) + '</div></button>';
      }
    });
    if (l.principal) html += '<div class="item static"><div class="dot dot-adv">↗</div><div class="grow"><div class="t">' + (l.date ? fmtDate(l.date) + ' · ' : '') + 'Prêt initial</div><div class="s">Montant de départ</div></div><div class="amt amt-adv num">' + fmtAmount(l.principal, l.currency) + '</div></div>';
    if (l.priorRepaid > 0) {
      html += '<div class="item static"><div class="dot" style="background:var(--surface-2);color:var(--muted)">↺</div><div class="grow"><div class="t">Avant le suivi</div><div class="s">Montant déjà remboursé à la création</div></div><div class="amt num" style="color:var(--muted)">' + fmtAmount(l.priorRepaid, l.currency) + '</div></div>';
    }
    html += '</div>';

    html += '<div class="actions"><button class="btn" id="btn-edit">Modifier</button><button class="btn" id="btn-archive">' + (l.archived ? 'Désarchiver' : 'Archiver') + '</button>' +
      '<button class="btn btn-danger" id="btn-delete">Supprimer le prêt</button></div>';

    var view = $('#view');
    view.innerHTML = html;
    view.onclick = function (e) {
      var p = e.target.closest('[data-pay]');
      if (p) return openPaymentForm(l.id, p.dataset.pay);
      var a = e.target.closest('[data-adv]');
      if (a) openAdvanceForm(l.id, a.dataset.adv);
    };
    $('#btn-edit').onclick = function () { openLoanForm(l.id); };
    $('#btn-archive').onclick = function () {
      if (!l.archived && !s.settled) return toast('Archivage impossible : il reste ' + fmtAmount(s.remaining, l.currency) + ' à récupérer.', true);
      l.archived = !l.archived; l.updatedAt = new Date().toISOString();
      if (save()) toast(l.archived ? 'Prêt archivé' : 'Prêt désarchivé');
      render();
    };
    $('#btn-delete').onclick = function () {
      var n = s.payments.length + s.advances.length;
      confirmDialog({ title: 'Supprimer ce prêt ?', text: 'Le prêt de « ' + l.borrower + ' » et ' + (n ? 'ses ' + n + ' opération' + (n > 1 ? 's' : '') + ' (remboursements, prêts complémentaires)' : 'son historique') + ' seront définitivement supprimés.\nCette action est irréversible.', ok: 'Supprimer', danger: true })
        .then(function (ok) {
          if (!ok) return;
          data.loans = data.loans.filter(function (x) { return x.id !== l.id; });
          data.payments = data.payments.filter(function (x) { return x.loanId !== l.id; });
          data.advances = data.advances.filter(function (x) { return x.loanId !== l.id; });
          if (save()) toast('Prêt supprimé');
          history.replaceState(null, '', '#/');
          render();
        });
    };

    var canPay = !l.archived && !s.settled;
    $('#bottombar').innerHTML = canPay
      ? '<button class="btn btn-side" id="btn-lend" aria-label="Prêter à nouveau">' + ICONS.lend + '<span>Prêter</span></button><button class="btn btn-primary" id="btn-pay">+ Remboursement</button>'
      : '<button class="btn btn-primary" id="btn-lend">+ Prêter à nouveau</button>';
    var bp = $('#btn-pay'); if (bp) bp.onclick = function () { openPaymentForm(l.id, null); };
    $('#btn-lend').onclick = function () { openAdvanceForm(l.id, null); };
  }

  // ---------- Formulaire prêt ----------
  function openLoanForm(loanId) {
    var l = loanId ? loanById(loanId) : null;
    var cur = l ? l.currency : (settings.lastCurrency || 'CHF');
    var paidAfter = l ? stats(l).repaid - l.priorRepaid : 0;
    var advSum = l ? stats(l).lent - l.principal : 0;
    var curLocked = !!l && (stats(l).payments.length + stats(l).advances.length) > 0;
    var html = '<h2>' + (l ? 'Modifier le prêt' : 'Nouveau prêt') + '</h2><form id="loan-form" novalidate autocomplete="off">' +
      '<div class="field"><label for="f-name">Emprunteur (nom ou surnom)</label><input class="input" id="f-name" maxlength="60" required value="' + esc(l ? l.borrower : '') + '" placeholder="Ex. : Cousin Marc"></div>' +
      '<div class="field"><span class="lbl">Devise</span><div class="seg" id="f-cur">' + CURRENCIES.map(function (c) { return '<button type="button" data-cur="' + c + '" aria-pressed="' + (c === cur) + '"' + (curLocked && c !== cur ? ' disabled' : '') + '>' + c + '</button>'; }).join('') + '</div>' +
      (curLocked ? '<div class="hint">Devise verrouillée : ce prêt comporte déjà des opérations en ' + cur + '.</div>' : '') + '</div>' +
      '<div class="field"><label for="f-amount">' + (l ? 'Montant du prêt initial' : 'Montant prêté') + '</label><div class="amount-wrap"><input class="input input-amount num" id="f-amount" inputmode="decimal" placeholder="0.00" value="' + (l ? amountToInput(l.principal) : '') + '"><span class="cur" data-curlabel>' + cur + '</span></div></div>' +
      '<div class="field"><label for="f-prior">Déjà remboursé avant le suivi (facultatif)</label><div class="amount-wrap"><input class="input num" id="f-prior" inputmode="decimal" placeholder="0.00" value="' + (l ? amountToInput(l.priorRepaid) : '') + '"><span class="cur" data-curlabel>' + cur + '</span></div></div>' +
      '<div class="field"><label for="f-date">Date du prêt (facultative)</label><input class="input" type="date" id="f-date" value="' + esc(l && l.date ? l.date : '') + '" max="' + todayISO() + '"></div>' +
      '<div class="field"><label for="f-comment">Commentaire (facultatif)</label><textarea class="input" id="f-comment" maxlength="500" rows="2">' + esc(l ? l.comment || '' : '') + '</textarea></div>' +
      '<div class="error" id="f-error" hidden></div>' +
      '<div class="form-actions"><button type="button" class="btn" data-cancel>Annuler</button><button type="submit" class="btn btn-primary" id="f-submit">' + (l ? 'Enregistrer' : 'Créer le prêt') + '</button></div></form>';

    openSheet(html, function (root) {
      var form = $('#loan-form', root), busy = false, dupConfirmed = false;
      $('#f-cur', root).onclick = function (e) {
        var b = e.target.closest('[data-cur]'); if (!b || curLocked) return;
        cur = b.dataset.cur;
        root.querySelectorAll('[data-cur]').forEach(function (x) { x.setAttribute('aria-pressed', x === b); });
        root.querySelectorAll('[data-curlabel]').forEach(function (x) { x.textContent = cur; });
      };
      $('[data-cancel]', root).onclick = function () { closeSheet(); };
      if (!l) setTimeout(function () { var el = $('#f-name', root); if (el) el.focus(); }, 50);
      form.onsubmit = function (e) {
        e.preventDefault();
        if (busy) return;
        var err = $('#f-error', root);
        var name = $('#f-name', root).value.trim();
        var amount = parseAmount($('#f-amount', root).value);
        var priorRaw = $('#f-prior', root).value.trim();
        var prior = priorRaw === '' ? 0 : parseAmount(priorRaw);
        var date = $('#f-date', root).value;
        var msg = '';
        root.querySelectorAll('.invalid').forEach(function (x) { x.classList.remove('invalid'); });
        if (!name) { msg = 'Indiquez le nom de l’emprunteur.'; $('#f-name', root).classList.add('invalid'); }
        else if (!(amount > 0)) { msg = 'Montant prêté invalide (ex. : 10000 ou 10000.50).'; $('#f-amount', root).classList.add('invalid'); }
        else if (isNaN(prior)) { msg = 'Montant déjà remboursé invalide.'; $('#f-prior', root).classList.add('invalid'); }
        else if (prior + paidAfter > amount + advSum) { msg = l && paidAfter ? 'Le montant prêté ne peut pas être inférieur au total déjà remboursé (' + fmtAmount(prior + paidAfter, cur) + ').' : 'Le montant déjà remboursé dépasse le montant prêté.'; $('#f-prior', root).classList.add('invalid'); }
        else if (date && !isISODate(date)) { msg = 'Date invalide.'; $('#f-date', root).classList.add('invalid'); }
        else if (curLocked && cur !== l.currency) { msg = 'La devise ne peut pas être modifiée : ce prêt comporte déjà des opérations.'; }
        if (msg) { err.textContent = msg; err.hidden = false; return; }
        busy = true; $('#f-submit', root).disabled = true;
        // 4. Doublon d'emprunteur (même nom, même devise, y compris soldés/archivés)
        if (!l && !dupConfirmed) {
          var dup = data.loans.find(function (x) { return x.currency === cur && normName(x.borrower) === normName(name); });
          if (dup) {
            return confirmDialog({ title: 'Emprunteur déjà existant', text: '« ' + dup.borrower + ' » existe déjà en ' + cur + (dup.archived ? ' (archivé)' : stats(dup).settled ? ' (soldé)' : '') + '.\nPour lui prêter de nouveau, ouvrez sa fiche et utilisez « Prêter à nouveau ».\nS\u2019il s\u2019agit d\u2019une autre personne portant le même nom, confirmez la création.',
              ok: 'Ouvrir sa fiche', extra: { a: 'create', label: 'Créer un autre emprunteur' } }).then(function (r) {
              if (r === true) { closeSheet().then(function () { go('#/pret/' + encodeURIComponent(dup.id)); }); return; }
              busy = false; $('#f-submit', root).disabled = false;
              if (r === 'create') { dupConfirmed = true; form.requestSubmit ? form.requestSubmit() : form.onsubmit({ preventDefault: function () {} }); }
            });
          }
        }
        var now = new Date().toISOString();
        var target = l;
        if (l) {
          l.borrower = name; l.principal = amount; l.currency = cur; l.priorRepaid = prior; l.date = date || null; l.comment = $('#f-comment', root).value.trim(); l.updatedAt = now;
        } else {
          target = { id: uid(), borrower: name, principal: amount, currency: cur, date: date || null, priorRepaid: prior, comment: $('#f-comment', root).value.trim(), archived: false, createdAt: now, updatedAt: now };
          data.loans.push(target);
        }
        settings.lastCurrency = cur; saveSettings();
        var ok = save();
        closeSheet().then(function () {
          if (ok) toast(l ? 'Prêt modifié' : 'Prêt créé');
          if (!l) go('#/pret/' + encodeURIComponent(target.id)); else render();
        });
      };
    });
  }

  // ---------- Formulaire remboursement ----------
  function openPaymentForm(loanId, paymentId) {
    var p = paymentId ? data.payments.find(function (x) { return x.id === paymentId; }) : null;
    if (p) loanId = p.loanId;
    var candidates = data.loans.filter(function (l) { return !l.archived && (!stats(l).settled || l.id === loanId); });
    if (!p && !candidates.length) { toast('Créez d’abord un prêt (bouton « Prêt »).', true); return; }
    if (!loanId && candidates.length === 1) loanId = candidates[0].id;
    candidates.sort(function (a, b) { return a.borrower.localeCompare(b.borrower, 'fr'); });

    var html = '<h2>' + (p ? 'Modifier le remboursement' : 'Nouveau remboursement') + '</h2><form id="pay-form" novalidate autocomplete="off">';
    if (p) {
      var pl = loanById(p.loanId);
      html += '<div class="field"><span class="lbl">Prêt</span><div class="info" style="margin:0"><b>' + esc(pl.borrower) + '</b> · ' + pl.currency + '</div></div>';
    } else {
      html += '<div class="field"><label for="p-loan">Prêt</label><select class="input" id="p-loan">' +
        (loanId ? '' : '<option value="">— Choisir un prêt —</option>') +
        candidates.map(function (l) { return '<option value="' + esc(l.id) + '"' + (l.id === loanId ? ' selected' : '') + '>' + esc(l.borrower) + ' — reste ' + fmtAmount(stats(l).remaining, l.currency) + '</option>'; }).join('') +
        '</select></div>';
    }
    html += '<div class="field"><label for="p-amount">Montant reçu</label><div class="amount-wrap"><input class="input input-amount num" id="p-amount" inputmode="decimal" placeholder="0.00" value="' + (p ? amountToInput(p.amount) : '') + '"><span class="cur" id="p-cur"></span></div><div class="hint" id="p-hint"></div></div>' +
      '<div class="field"><label for="p-date">Date</label><input class="input" type="date" id="p-date" value="' + (p ? p.date : todayISO()) + '"></div>' +
      '<div class="field"><label for="p-comment">Commentaire (facultatif)</label><input class="input" id="p-comment" maxlength="200" value="' + esc(p ? p.comment || '' : '') + '" placeholder="Ex. : reçu par mon épouse"></div>' +
      '<div class="error" id="p-error" hidden></div>' +
      '<div class="form-actions"><button type="button" class="btn" data-cancel>Annuler</button><button type="submit" class="btn btn-primary" id="p-submit">' + (p ? 'Enregistrer' : 'Valider') + '</button></div>' +
      (p ? '<button type="button" class="btn btn-danger btn-block" id="p-delete" style="margin-top:10px">Supprimer ce remboursement</button>' : '') +
      '</form>';

    openSheet(html, function (root) {
      var busy = false;
      function currentLoan() { return p ? loanById(p.loanId) : loanById(($('#p-loan', root) || {}).value); }
      function maxAllowed(l) { return stats(l).remaining + (p ? p.amount : 0); }
      function refreshHint() {
        var l = currentLoan(), hint = $('#p-hint', root);
        $('#p-cur', root).textContent = l ? l.currency : '';
        if (!l) { hint.innerHTML = ''; return; }
        var max = maxAllowed(l), a = parseAmount($('#p-amount', root).value);
        if (a > 0 && a <= max) hint.innerHTML = 'Nouveau solde : <b class="num">' + fmtAmount(max - a, l.currency) + '</b> · ' + pct(stats(l).lent - (max - a), stats(l).lent) + ' %';
        else hint.innerHTML = 'Solde ' + (p ? 'disponible' : 'actuel') + ' : <b class="num">' + fmtAmount(max, l.currency) + '</b>';
      }
      refreshHint();
      $('#p-amount', root).addEventListener('input', refreshHint);
      if ($('#p-loan', root)) $('#p-loan', root).addEventListener('change', refreshHint);
      $('[data-cancel]', root).onclick = function () { closeSheet(); };
      if (!p) setTimeout(function () { var el = loanId ? $('#p-amount', root) : $('#p-loan', root); if (el) el.focus(); }, 50);

      $('#pay-form', root).onsubmit = function (e) {
        e.preventDefault();
        if (busy) return; // anti double-validation
        var l = currentLoan(), err = $('#p-error', root);
        var a = parseAmount($('#p-amount', root).value);
        var date = $('#p-date', root).value;
        var msg = '';
        root.querySelectorAll('.invalid').forEach(function (x) { x.classList.remove('invalid'); });
        if (!l) { msg = 'Choisissez le prêt concerné.'; }
        else if (!(a > 0)) { msg = 'Montant invalide (ex. : 500 ou 500.50).'; $('#p-amount', root).classList.add('invalid'); }
        else if (a > maxAllowed(l)) { msg = 'Le montant dépasse le solde restant (' + fmtAmount(maxAllowed(l), l.currency) + ').'; $('#p-amount', root).classList.add('invalid'); }
        else if (!isISODate(date)) { msg = 'Indiquez une date valide.'; $('#p-date', root).classList.add('invalid'); }
        if (msg) { err.textContent = msg; err.hidden = false; return; }
        busy = true; $('#p-submit', root).disabled = true;
        var now = new Date().toISOString(), comment = $('#p-comment', root).value.trim();
        if (p) { p.amount = a; p.date = date; p.comment = comment; p.updatedAt = now; }
        else data.payments.push({ id: uid(), loanId: l.id, amount: a, date: date, comment: comment, createdAt: now });
        var ok = save();
        var after = stats(l);
        closeSheet().then(function () {
          if (ok) toast(after.settled ? '🎉 Prêt entièrement remboursé !' : (p ? 'Remboursement modifié' : 'Remboursement enregistré'));
          render();
        });
      };
      var del = $('#p-delete', root);
      if (del) del.onclick = function () {
        var l = loanById(p.loanId);
        confirmDialog({ title: 'Supprimer ce remboursement ?', text: fmtAmount(p.amount, l.currency) + ' du ' + fmtDate(p.date) + ' sera supprimé et le solde recalculé.', ok: 'Supprimer', danger: true })
          .then(function (ok) {
            if (!ok) return;
            data.payments = data.payments.filter(function (x) { return x.id !== p.id; });
            var saved = save();
            closeSheet().then(function () { if (saved) toast('Remboursement supprimé'); render(); });
          });
      };
    });
  }

  // ---------- Formulaire « prêter à nouveau » (prêt complémentaire) ----------
  function openAdvanceForm(loanId, advId) {
    var l = loanById(loanId); if (!l) return;
    var a = advId ? data.advances.find(function (x) { return x.id === advId; }) : null;
    var st = stats(l);
    var html = '<h2>' + (a ? 'Modifier le prêt complémentaire' : 'Prêter à nouveau') + '</h2><form id="adv-form" novalidate autocomplete="off">' +
      '<div class="field"><span class="lbl">Emprunteur</span><div class="info" style="margin:0"><b>' + esc(l.borrower) + '</b> · reste actuellement ' + fmtAmount(st.remaining, l.currency) + '</div></div>' +
      '<div class="field"><label for="a-amount">Montant prêté en plus</label><div class="amount-wrap"><input class="input input-amount num" id="a-amount" inputmode="decimal" placeholder="0.00" value="' + (a ? amountToInput(a.amount) : '') + '"><span class="cur">' + l.currency + '</span></div><div class="hint" id="a-hint"></div></div>' +
      '<div class="field"><label for="a-date">Date</label><input class="input" type="date" id="a-date" value="' + (a ? a.date : todayISO()) + '"></div>' +
      '<div class="field"><label for="a-comment">Commentaire (facultatif)</label><input class="input" id="a-comment" maxlength="200" value="' + esc(a ? a.comment || '' : '') + '"></div>' +
      '<div class="error" id="a-error" hidden></div>' +
      '<div class="form-actions"><button type="button" class="btn" data-cancel>Annuler</button><button type="submit" class="btn btn-primary" id="a-submit">' + (a ? 'Enregistrer' : 'Ajouter') + '</button></div>' +
      (a ? '<button type="button" class="btn btn-danger btn-block" id="a-delete" style="margin-top:10px">Supprimer ce prêt complémentaire</button>' : '') +
      '</form>';
    openSheet(html, function (root) {
      var busy = false;
      var baseLent = st.lent - (a ? a.amount : 0); // total prêté sans cette opération
      function refresh() {
        var v = parseAmount($('#a-amount', root).value);
        $('#a-hint', root).innerHTML = v > 0 ? 'Nouveau reste à récupérer : <b class="num">' + fmtAmount(Math.max(0, baseLent + v - st.repaid), l.currency) + '</b>' : 'Ajouté au même prêt, dans la même devise (' + l.currency + ').';
      }
      refresh();
      $('#a-amount', root).addEventListener('input', refresh);
      $('[data-cancel]', root).onclick = function () { closeSheet(); };
      if (!a) setTimeout(function () { var el = $('#a-amount', root); if (el) el.focus(); }, 50);
      $('#adv-form', root).onsubmit = function (e) {
        e.preventDefault();
        if (busy) return;
        var v = parseAmount($('#a-amount', root).value), date = $('#a-date', root).value, err = $('#a-error', root), msg = '';
        root.querySelectorAll('.invalid').forEach(function (x) { x.classList.remove('invalid'); });
        if (!(v > 0)) { msg = 'Montant invalide (ex. : 1000 ou 1000.50).'; $('#a-amount', root).classList.add('invalid'); }
        else if (baseLent + v < st.repaid) { msg = 'Impossible : le total prêté deviendrait inférieur au total déjà remboursé (' + fmtAmount(st.repaid, l.currency) + ').'; $('#a-amount', root).classList.add('invalid'); }
        else if (!isISODate(date)) { msg = 'Indiquez une date valide.'; $('#a-date', root).classList.add('invalid'); }
        if (msg) { err.textContent = msg; err.hidden = false; return; }
        busy = true; $('#a-submit', root).disabled = true;
        var now = new Date().toISOString(), comment = $('#a-comment', root).value.trim();
        if (a) { a.amount = v; a.date = date; a.comment = comment; a.updatedAt = now; }
        else data.advances.push({ id: uid(), loanId: l.id, amount: v, date: date, comment: comment, createdAt: now });
        var wasArchived = l.archived;
        if (l.archived) { l.archived = false; l.updatedAt = now; }
        var ok = save();
        closeSheet().then(function () {
          if (ok) toast(a ? 'Prêt complémentaire modifié' : 'Nouveau prêt ajouté' + (wasArchived ? ' (prêt désarchivé)' : ''));
          render();
        });
      };
      var del = $('#a-delete', root);
      if (del) del.onclick = function () {
        if (baseLent < st.repaid) { var er = $('#a-error', root); er.textContent = 'Suppression impossible : les remboursements dépasseraient le total prêté. Corrigez d’abord les remboursements.'; er.hidden = false; return; }
        confirmDialog({ title: 'Supprimer ce prêt complémentaire ?', text: fmtAmount(a.amount, l.currency) + ' du ' + fmtDate(a.date) + ' sera supprimé et le solde recalculé.', ok: 'Supprimer', danger: true })
          .then(function (ok) {
            if (!ok) return;
            data.advances = data.advances.filter(function (x) { return x.id !== a.id; });
            var saved = save();
            closeSheet().then(function () { if (saved) toast('Prêt complémentaire supprimé'); render(); });
          });
      };
    });
  }

  // ---------- Réglages, sauvegarde, restauration ----------
  function applyTheme() {
    var t = settings.theme;
    if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
    else delete document.documentElement.dataset.theme;
    var dark = t === 'dark' || (t !== 'light' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
    document.querySelectorAll('meta[name="theme-color"]').forEach(function (m) { m.setAttribute('content', dark ? '#0d0f14' : '#f3f4f8'); m.removeAttribute('media'); });
  }

  function openSettings() {
    var hasPre = !!localStorage.getItem(KEY_PRERESTORE);
    var t = settings.theme || 'auto';
    var html = '<h2>Réglages</h2>' +
      '<div class="settings-group"><h3>Apparence</h3><div class="seg three" id="s-theme">' +
      [['auto', 'Auto'], ['light', 'Clair'], ['dark', 'Sombre']].map(function (x) { return '<button type="button" data-theme="' + x[0] + '" aria-pressed="' + (t === x[0]) + '">' + x[1] + '</button>'; }).join('') + '</div></div>' +
      '<div class="settings-group"><h3>Sauvegarde</h3>' +
      '<div class="info">Enregistrement automatique sur ce téléphone : <b>' + (storageOk ? 'actif ✓' : 'en échec ✗') + '</b><br>Dernière sauvegarde exportée : <b id="s-last">' + fmtDateTime(data.meta.lastExportAt) + '</b><br>' + data.loans.length + ' prêt(s), ' + data.payments.length + ' remboursement(s)</div>' +
      '<button class="btn btn-primary btn-block" id="s-export">Exporter une sauvegarde (.json)</button>' +
      '<button class="btn btn-block" id="s-import">Restaurer depuis un fichier…</button>' +
      (hasPre ? '<button class="btn btn-block" id="s-undo">Annuler la dernière restauration</button>' : '') +
      '<div class="info warn">⚠️ Les données sont stockées uniquement dans ce navigateur, sur ce téléphone. Effacer les données de Chrome, désinstaller l’application ou réinitialiser le téléphone les supprime définitivement. Exportez régulièrement une sauvegarde et conservez-la ailleurs (Google Drive, e-mail, ordinateur).</div></div>' +
      '<div class="settings-group"><h3>À propos</h3><div class="info">Mes Prêts v' + APP_VERSION + ' · format de données ' + SCHEMA_VERSION + '<br>Fonctionne hors connexion. Aucune donnée n’est envoyée sur Internet.<br><span id="s-persist"></span></div></div>' +
      '<button class="btn btn-block" data-cancel>Fermer</button>';
    openSheet(html, function (root) {
      $('#s-theme', root).onclick = function (e) {
        var b = e.target.closest('[data-theme]'); if (!b) return;
        settings.theme = b.dataset.theme === 'auto' ? undefined : b.dataset.theme; saveSettings(); applyTheme();
        root.querySelectorAll('[data-theme]').forEach(function (x) { x.setAttribute('aria-pressed', x === b); });
      };
      $('#s-export', root).onclick = function () { exportData(); $('#s-last', root).textContent = fmtDateTime(data.meta.lastExportAt); };
      $('#s-import', root).onclick = function () { $('#file-input').value = ''; $('#file-input').click(); };
      var u = $('#s-undo', root); if (u) u.onclick = undoRestore;
      $('[data-cancel]', root).onclick = function () { closeSheet(); };
      if (navigator.storage && navigator.storage.persisted) navigator.storage.persisted().then(function (p) {
        var el = $('#s-persist', root); if (el) el.textContent = 'Stockage protégé contre le nettoyage automatique : ' + (p ? 'oui ✓' : 'non (installez l’app sur l’écran d’accueil)');
      }).catch(function () {});
    });
  }

  function exportData() {
    var stamp = new Date();
    var exported = JSON.parse(JSON.stringify(data));
    exported.exportedAt = stamp.toISOString();
    exported.appVersion = APP_VERSION;
    var name = 'mes-prets-sauvegarde-' + stamp.getFullYear() + '-' + pad(stamp.getMonth() + 1) + '-' + pad(stamp.getDate()) + '-' + pad(stamp.getHours()) + pad(stamp.getMinutes()) + '.json';
    var blob = new Blob([JSON.stringify(exported, null, 2)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    data.meta.lastExportAt = stamp.toISOString();
    save();
    toast('Sauvegarde exportée : ' + name);
    if (route().name === 'home' && !sheetOpen) renderHome();
  }

  $('#file-input').addEventListener('change', function (e) {
    var f = e.target.files && e.target.files[0];
    if (!f) return;
    if (f.size > 5 * 1024 * 1024) return toast('Fichier trop volumineux pour être une sauvegarde.', true);
    var reader = new FileReader();
    reader.onload = function () { restoreFromText(String(reader.result), f.name); };
    reader.onerror = function () { toast('Lecture du fichier impossible.', true); };
    reader.readAsText(f);
  });

  function restoreFromText(text, fileName) {
    var d;
    try { d = JSON.parse(text); } catch (e) { return toast('Fichier invalide : ce n’est pas un JSON lisible.', true); }
    var errs = validateData(d);
    if (errs.length) {
      return confirmDialog({ title: 'Restauration impossible', text: 'Le fichier « ' + fileName + ' » a été refusé :\n• ' + errs.join('\n• ') + '\n\nVos données actuelles n\u2019ont pas été modifiées.', ok: 'Compris', info: true });
    }
    d = normalize(migrate(d));
    var curTxt = data.loans.length + ' prêt(s) et ' + data.payments.length + ' remboursement(s)';
    var newTxt = d.loans.length + ' prêt(s) et ' + d.payments.length + ' remboursement(s)';
    var text = 'Sauvegarde du ' + (d.exportedAt ? fmtDateTime(d.exportedAt) : 'date inconnue') + ' : ' + newTxt + '.\n\n' +
      (data.loans.length ? 'Vos données actuelles (' + curTxt + ') seront REMPLACÉES. Une copie est conservée et la restauration pourra être annulée depuis les réglages.' : 'Aucune donnée actuelle ne sera perdue.');
    confirmDialog({ title: 'Restaurer cette sauvegarde ?', text: text, ok: 'Restaurer', danger: data.loans.length > 0 }).then(function (ok) {
      if (!ok) return;
      if (!storageLocked) {
        try { localStorage.setItem(KEY_PRERESTORE, JSON.stringify(data)); } catch (e) { return toast('Impossible de conserver une copie de sécurité : restauration annulée.', true); }
      }
      delete d.exportedAt; delete d.appVersion;
      d.meta = d.meta || {};
      var before = data, wasLocked = storageLocked;
      data = d; storageLocked = false;
      if (save()) {
        closeSheet().then(function () { history.replaceState(null, '', '#/'); render(); toast('Sauvegarde restaurée ✓'); });
      } else {
        data = before; storageLocked = wasLocked; render();
        toast('Restauration échouée : vos données actuelles sont conservées.', true);
      }
    });
  }

  function undoRestore() {
    confirmDialog({ title: 'Annuler la restauration ?', text: 'Les données présentes avant la dernière restauration seront rétablies.', ok: 'Rétablir' }).then(function (ok) {
      if (!ok) return;
      try {
        var prev = migrate(JSON.parse(localStorage.getItem(KEY_PRERESTORE)));
        if (validateData(prev).length) throw new Error('invalid');
        var before = data; data = normalize(prev);
        if (!save()) { data = before; return; }
        localStorage.removeItem(KEY_PRERESTORE);
        closeSheet().then(function () { history.replaceState(null, '', '#/'); render(); toast('Données précédentes rétablies'); });
      } catch (e) { toast('Copie de sécurité illisible.', true); }
    });
  }

  // Synchronise si les données changent dans un autre onglet
  window.addEventListener('storage', function (e) {
    if (e.key === KEY_DATA) { data = load(); lastGood = JSON.stringify(data); if (!sheetOpen) render(); }
  });
  if (window.matchMedia) matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

  // ---------- Démarrage ----------
  settings = loadSettings();
  data = load(); lastGood = JSON.stringify(data);
  if (loadNotice === 'recovered') setTimeout(function () {
    confirmDialog({ title: 'Données récupérées', text: 'Les données principales étaient illisibles. La copie de secours (état précédant le dernier enregistrement) a été récupérée automatiquement.\nVérifiez votre dernière opération, puis exportez une sauvegarde.', ok: 'Compris', info: true });
  }, 0);
  if (history.state && history.state.sheet) history.replaceState(null, '', location.hash || '#/');
  render();

  // Service worker (hors connexion). Pas de mise à jour forcée pendant une saisie.
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function (e) { console.warn('SW', e); });
    });
    var hadController = !!navigator.serviceWorker.controller, reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (!hadController || reloaded) return;
      reloaded = true;
      if (!sheetOpen) location.reload(); else toast('Mise à jour installée — elle s’appliquera au prochain lancement.');
    });
  }

  // Expose pour les tests automatisés uniquement
  window.__mesPrets = { isISODate: isISODate, parseAmount: parseAmount, validateData: validateData, getData: function () { return data; }, restoreFromText: restoreFromText, version: APP_VERSION };
})();
