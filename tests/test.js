// Tests de bout en bout — Mes Prêts V1.0 (données fictives uniquement)
const { chromium } = require('playwright');
const fs = require('fs'); const path = require('path'); const os = require('os');
const URL = process.env.APP_URL || 'http://localhost:8765/';
const SHOTS = process.argv[2] || '/tmp/shots';
fs.mkdirSync(SHOTS, { recursive: true });
const results = [];
function check(name, cond, detail) { results.push({ name, ok: !!cond, detail: detail || '' }); console.log((cond ? 'OK   ' : 'FAIL ') + name + (detail ? ' — ' + detail : '')); }

(async () => {
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-'));
  const opts = { executablePath: '/usr/bin/google-chrome', viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, acceptDownloads: true, locale: 'fr-CH' };
  let ctx = await chromium.launchPersistentContext(userDir, opts);
  let page = ctx.pages()[0] || await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(URL);
  await page.waitForSelector('#btn-pay');
  check('Écran vide au premier lancement', await page.isVisible('text=Aucun prêt pour l’instant'));
  await page.screenshot({ path: SHOTS + '/01-vide.png' });

  const D = () => page.evaluate(() => window.__mesPrets.getData());
  const text = async sel => (await page.textContent(sel)).replace(/\s/g, ' ');

  async function createLoan(name, amount, cur, prior, date, comment) {
    await page.click('#btn-new-loan');
    await page.fill('#f-name', name);
    await page.click(`[data-cur="${cur}"]`);
    await page.fill('#f-amount', amount);
    if (prior) await page.fill('#f-prior', prior);
    if (date) await page.fill('#f-date', date);
    if (comment) await page.fill('#f-comment', comment);
    await page.click('#f-submit');
    await page.waitForSelector('#d-remaining');
  }
  async function goHome() { await page.click('#btn-back'); await page.waitForSelector('#btn-new-loan'); }

  // 1. Scénario de référence
  await createLoan('Alice (fictif)', '10000', 'EUR', '4000', '2025-03-01', 'Prêt voiture (test)');
  check('Création prêt : solde initial 6 000 EUR', (await text('#d-remaining')).includes('6’000.00'), await text('#d-remaining'));
  check('Création prêt : progression 40 %', (await text('#d-pct')).includes('40'), await text('#d-pct'));
  await page.click('#btn-pay');
  await page.waitForSelector('#p-amount');
  const preDate = await page.inputValue('#p-date');
  const today = await page.evaluate(() => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); });
  check('Date du jour présélectionnée', preDate === today, preDate);
  await page.fill('#p-amount', '500');
  check('Aperçu du nouveau solde', (await text('#p-hint')).includes('5’500.00'), await text('#p-hint'));
  await page.screenshot({ path: SHOTS + '/02-saisie-remboursement.png' });
  // Double appui très rapide sur Valider
  await page.evaluate(() => { const b = document.getElementById('p-submit'); b.click(); b.click(); b.click(); });
  await page.waitForSelector('#p-amount', { state: 'detached' });
  await page.waitForTimeout(300);
  let d = await D();
  check('Anti double-enregistrement (3 appuis = 1 remboursement)', d.payments.length === 1, d.payments.length + ' remboursement(s)');
  check('Scénario : total remboursé 4 500 EUR', (await text('#d-repaid')).includes('4’500.00'), await text('#d-repaid'));
  check('Scénario : solde restant 5 500 EUR', (await text('#d-remaining')).includes('5’500.00'), await text('#d-remaining'));
  check('Scénario : progression 45 %', (await text('#d-pct')).trim().startsWith('45'), await text('#d-pct'));
  check('Historique : 1 ligne', (await page.$$('#history [data-pay]')).length === 1);
  await page.screenshot({ path: SHOTS + '/03-detail-pret.png', fullPage: true });

  // 2. Montants invalides
  for (const [v, label] of [['abc', 'texte'], ['0', 'zéro'], ['-5', 'négatif'], ['12.345', '3 décimales'], ['5500.01', 'supérieur au solde']]) {
    await page.click('#btn-pay'); await page.waitForSelector('#p-amount');
    await page.fill('#p-amount', v); await page.click('#p-submit');
    const err = await page.isVisible('#p-error');
    check('Refus montant invalide (' + label + ' : ' + v + ')', err && (await D()).payments.length === 1, err ? await text('#p-error') : 'pas d’erreur');
    await page.click('[data-cancel]'); await page.waitForSelector('#p-amount', { state: 'detached' });
  }
  // Formats acceptés
  const parsed = await page.evaluate(() => ['500', '500,50', "1'000.50", '1 000,5', '1’000'].map(window.__mesPrets.parseAmount));
  check('Formats de saisie acceptés (500 / 500,50 / 1\'000.50 / 1 000,5 / 1’000)', JSON.stringify(parsed) === JSON.stringify([50000, 50050, 100050, 100050, 100000]), JSON.stringify(parsed));

  // 3. Modification d'un remboursement
  await page.click('#history [data-pay]'); await page.waitForSelector('#p-amount');
  await page.fill('#p-amount', '700'); await page.fill('#p-comment', 'Corrigé'); await page.click('#p-submit');
  await page.waitForSelector('#p-amount', { state: 'detached' });
  check('Modification remboursement 500→700 : reste 5 300 / 47 %', (await text('#d-remaining')).includes('5’300.00') && (await text('#d-pct')).startsWith('47'), (await text('#d-remaining')) + ' / ' + (await text('#d-pct')));
  // Modification : plafond = solde + ancien montant
  await page.click('#history [data-pay]'); await page.waitForSelector('#p-amount');
  await page.fill('#p-amount', '6000'); await page.click('#p-submit');
  check('Modification : 6 000 accepté au maximum (solde 5 300 + 700)', !(await page.isVisible('#p-error')) || false);
  await page.waitForSelector('#p-amount', { state: 'detached' });
  check('Prêt soldé automatiquement à 100 %', (await page.isVisible('#view .chip-ok')) && (await text('#d-remaining')).includes('0.00'), await text('#d-remaining'));
  check('Bouton + Remboursement masqué sur un prêt soldé', !(await page.isVisible('#btn-pay')));
  // Suppression d'un remboursement (annuler puis confirmer)
  await page.click('#history [data-pay]'); await page.waitForSelector('#p-delete');
  await page.click('#p-delete'); await page.click('#confirm [data-a="no"]');
  check('Suppression remboursement : annulation conserve la donnée', (await D()).payments.length === 1);
  await page.click('#p-delete'); await page.click('#confirm [data-a="yes"]');
  await page.waitForSelector('#p-amount', { state: 'detached' });
  check('Suppression remboursement : recalcul reste 6 000 / 40 %', (await text('#d-remaining')).includes('6’000.00') && (await text('#d-pct')).startsWith('40') && (await D()).payments.length === 0);
  // Ré-enregistrement du scénario
  await page.click('#btn-pay'); await page.fill('#p-amount', '500'); await page.click('#p-submit');
  await page.waitForSelector('#p-amount', { state: 'detached' });
  check('Ré-saisie 500 : 4 500 / 5 500 / 45 %', (await text('#d-repaid')).includes('4’500.00') && (await text('#d-remaining')).includes('5’500.00') && (await text('#d-pct')).startsWith('45'));

  // 4. Modification prêt : montant prêté inférieur au déjà remboursé refusé
  await page.click('#btn-edit'); await page.fill('#f-amount', '4000'); await page.click('#f-submit');
  check('Modif. prêt : montant < total remboursé refusé', await page.isVisible('#f-error'), await text('#f-error'));
  await page.click('[data-cancel]'); await page.waitForSelector('#f-amount', { state: 'detached' });

  // 5. Plusieurs prêts / devises
  await goHome();
  await createLoan('Bruno (fictif)', '2000', 'CHF', '', '', '');
  await goHome();
  await createLoan('Chloé (fictif)', "1'000", 'EUR', '', '', '');
  await goHome();
  // Remboursement depuis l'accueil avec sélection du prêt
  await page.click('#btn-pay'); await page.waitForSelector('#p-loan');
  const firstOpt = await page.inputValue('#p-loan');
  check('Accueil : sélection du prêt requise si plusieurs prêts', firstOpt === '');
  await page.fill('#p-amount', '100'); await page.click('#p-submit');
  check('Accueil : refus sans prêt sélectionné', await page.isVisible('#p-error'));
  const bruno = (await D()).loans.find(l => l.borrower.startsWith('Bruno')).id;
  await page.selectOption('#p-loan', bruno); await page.fill('#p-amount', '2000'); await page.fill('#p-comment', 'Reçu par mon épouse'); await page.click('#p-submit');
  await page.waitForSelector('#p-amount', { state: 'detached' });
  const heroes = await page.$$eval('.hero', els => els.map(e => e.innerText.replace(/\s+/g, ' ')));
  check('Synthèse séparée CHF / EUR (2 blocs)', heroes.length === 2, heroes.join(' | '));
  check('Synthèse CHF : prêté 2 000, récupéré 2 000, reste 0', heroes[0].includes('CHF') && heroes[0].includes('0.00 CHF') && heroes[0].includes('2’000.00'), heroes[0]);
  check('Synthèse EUR : prêté 11 000, récupéré 4 500, reste 6 500', heroes[1].includes('6’500.00') && heroes[1].includes('11’000.00') && heroes[1].includes('4’500.00'), heroes[1]);
  check('Prêt CHF soldé listé dans « Soldés »', (await page.isVisible('text=Soldés (1)')) && (await page.isVisible('.chip-ok')));
  await page.screenshot({ path: SHOTS + '/04-tableau-de-bord.png', fullPage: true });

  // 5b. Prêter à nouveau (V1.1)
  await page.click(`[data-open="${bruno}"]`); await page.waitForSelector('#d-remaining');
  check('Prêt soldé : bouton « + Prêter à nouveau » visible', (await text('#bottombar')).includes('Prêter à nouveau') && !(await page.isVisible('#btn-pay')));
  await page.click('#btn-lend'); await page.waitForSelector('#a-amount');
  check('Prêter à nouveau : date du jour présélectionnée', (await page.inputValue('#a-date')) === today);
  await page.fill('#a-amount', '0'); await page.click('#a-submit');
  check('Prêter à nouveau : montant invalide refusé', await page.isVisible('#a-error'));
  await page.fill('#a-amount', '500');
  await page.evaluate(() => { const b = document.getElementById('a-submit'); b.click(); b.click(); });
  await page.waitForSelector('#a-amount', { state: 'detached' });
  d = await D();
  check('Prêter à nouveau : anti double-enregistrement', d.advances.length === 1, d.advances.length + '');
  check('Prêt soldé relancé : prêté 2 500, reste 500 CHF, 80 %', (await text('#d-lent')).includes('2’500.00') && (await text('#d-remaining')).includes('500.00 CHF') && (await text('#d-pct')).startsWith('80'), (await text('#d-lent')) + ' / ' + (await text('#d-remaining')) + ' / ' + (await text('#d-pct')));
  check('Prêt relancé : plus marqué « Soldé », remboursement possible', !(await page.isVisible('#view .chip-ok')) && (await page.isVisible('#btn-pay')));
  check('Historique : ligne « Nouveau prêt » + prêt initial', (await page.$$('#history [data-adv]')).length === 1 && (await text('#history')).includes('Prêt initial'));
  await page.screenshot({ path: SHOTS + '/08-pret-relance.png', fullPage: true });
  await goHome();
  const alice = (await D()).loans.find(l => l.borrower.startsWith('Alice')).id;
  await page.click(`[data-open="${alice}"]`); await page.waitForSelector('#d-remaining');
  await page.click('#btn-lend'); await page.fill('#a-amount', '2000'); await page.fill('#a-comment', 'Complément test'); await page.click('#a-submit');
  await page.waitForSelector('#a-amount', { state: 'detached' });
  check('Prêt en cours + 2 000 : prêté 12 000, reste 7 500, 37 %', (await text('#d-lent')).includes('12’000.00') && (await text('#d-remaining')).includes('7’500.00') && (await text('#d-pct')).startsWith('37'), (await text('#d-remaining')) + ' / ' + (await text('#d-pct')));
  await page.click('#history [data-adv]'); await page.waitForSelector('#a-amount');
  await page.fill('#a-amount', '1500'); await page.click('#a-submit'); await page.waitForSelector('#a-amount', { state: 'detached' });
  check('Modification prêt complémentaire 2 000→1 500 : reste 7 000', (await text('#d-remaining')).includes('7’000.00'), await text('#d-remaining'));
  await page.click('#btn-lend'); await page.fill('#a-amount', '300'); await page.click('#a-submit'); await page.waitForSelector('#a-amount', { state: 'detached' });
  check('Ajout 300 : reste 7 300', (await text('#d-remaining')).includes('7’300.00'));
  const adv300 = (await D()).advances.find(a => a.amount === 30000).id;
  await page.click(`[data-adv="${adv300}"]`); await page.waitForSelector('#a-delete');
  await page.click('#a-delete'); await page.click('#confirm [data-a="yes"]'); await page.waitForSelector('#a-amount', { state: 'detached' });
  check('Suppression prêt complémentaire : reste 7 000 recalculé', (await text('#d-remaining')).includes('7’000.00') && (await D()).advances.length === 2);
  await goHome();
  const heroes2 = await page.$$eval('.hero', els => els.map(e => e.innerText.replace(/\s+/g, ' ')));
  check('Synthèse mise à jour : CHF reste 500 / EUR prêté 12 500, reste 8 000', heroes2[0].includes('500.00 CHF') && heroes2[1].includes('12’500.00') && heroes2[1].includes('8’000.00'), heroes2.join(' | '));

  // 6. Persistance : rechargement, puis fermeture complète du navigateur
  const before = JSON.stringify(await D());
  await page.reload(); await page.waitForSelector('#btn-pay');
  check('Persistance après rechargement', JSON.stringify(await D()) === before);
  await ctx.close();
  ctx = await chromium.launchPersistentContext(userDir, opts);
  page = ctx.pages()[0] || await ctx.newPage();
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(URL); await page.waitForSelector('#btn-pay');
  check('Persistance après fermeture/réouverture du navigateur', JSON.stringify(await D()) === before);

  // 7. Hors connexion
  await page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 10000 }).catch(() => {});
  const swOk = await page.evaluate(() => !!(navigator.serviceWorker && navigator.serviceWorker.controller));
  check('Service worker actif', swOk);
  await ctx.setOffline(true);
  await page.reload(); await page.waitForSelector('#btn-pay');
  check('Ouverture hors connexion', await page.isVisible('text=Alice (fictif)'));
  const chloe = (await D()).loans.find(l => l.borrower.startsWith('Chloé')).id;
  await page.click('#btn-pay'); await page.selectOption('#p-loan', chloe); await page.fill('#p-amount', '250,50'); await page.click('#p-submit');
  await page.waitForSelector('#p-amount', { state: 'detached' });
  check('Saisie hors connexion enregistrée', (await D()).payments.some(p => p.amount === 25050));
  await page.reload(); await page.waitForSelector('#btn-pay');
  check('Saisie hors connexion conservée après rechargement hors ligne', (await D()).payments.some(p => p.amount === 25050));
  await ctx.setOffline(false);

  // 8. Export
  await page.click('#btn-settings'); await page.waitForSelector('#s-export');
  check('Réglages : « jamais » avant premier export', (await text('#s-last')) === 'jamais');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#s-export')]);
  const exportPath = path.join(SHOTS, 'export-test.json');
  await dl.saveAs(exportPath);
  const exported = JSON.parse(fs.readFileSync(exportPath, 'utf8'));
  check('Export JSON téléchargé et valide', exported.app === 'mes-prets' && exported.schemaVersion === 2 && exported.loans.length === 3 && exported.payments.length === 3 && exported.advances.length === 2, dl.suggestedFilename());
  check('Date de dernière sauvegarde affichée', (await text('#s-last')) !== 'jamais', await text('#s-last'));
  await page.screenshot({ path: SHOTS + '/05-reglages.png', fullPage: true });
  await page.click('.sheet [data-cancel]');

  // 9. Restauration : fichiers invalides refusés
  const snapshot = JSON.stringify(await D());
  const bad = [
    ['pas du JSON', 'ceci n’est pas du json'],
    ['autre application', JSON.stringify({ app: 'autre', schemaVersion: 1, loans: [], payments: [] })],
    ['version future', JSON.stringify(Object.assign({}, exported, { schemaVersion: 99 }))],
    ['remboursements > prêt', JSON.stringify(Object.assign({}, exported, { payments: exported.payments.concat([{ id: 'x', loanId: exported.loans[0].id, amount: 99999999, date: '2025-01-01' }]) }))],
    ['prêt inexistant', JSON.stringify(Object.assign({}, exported, { payments: [{ id: 'y', loanId: 'nope', amount: 100, date: '2025-01-01' }] }))],
    ['prêt complémentaire invalide', JSON.stringify(Object.assign({}, exported, { advances: [{ id: 'z', loanId: exported.loans[0].id, amount: -5, date: '2025-01-01' }] }))]
  ];
  for (const [label, content] of bad) {
    await page.click('#btn-settings'); await page.waitForSelector('#s-import');
    await page.setInputFiles('#file-input', { name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from(content) });
    await page.waitForTimeout(250);
    const refused = await page.isVisible('#confirm-layer') ? await text('#confirm') : (await page.isVisible('#toast') ? await text('#toast') : '');
    if (await page.isVisible('#confirm-layer')) await page.click('#confirm [data-a="yes"]');
    check('Restauration refusée : ' + label, JSON.stringify(await D()) === snapshot && /refusé|invalide/i.test(refused), refused.replace(/\s+/g, ' ').slice(0, 110));
    await page.click('.sheet [data-cancel]'); await page.waitForSelector('#s-import', { state: 'detached' });
  }
  // Modification des données puis restauration intégrale
  await page.click('[data-open]'); await page.waitForSelector('#btn-delete');
  await page.click('#btn-delete'); await page.click('#confirm [data-a="no"]');
  check('Suppression prêt : annulation conserve le prêt', (await D()).loans.length === 3);
  await page.click('#btn-delete'); await page.click('#confirm [data-a="yes"]');
  await page.waitForSelector('#btn-new-loan');
  check('Suppression prêt confirmée (prêt + historique supprimés)', (await D()).loans.length === 2);
  await page.click('#btn-settings'); await page.setInputFiles('#file-input', exportPath);
  await page.waitForSelector('#confirm-layer:not([hidden])');
  const warn = await text('#confirm');
  check('Avertissement avant écrasement des données', /REMPLACÉES/.test(warn), warn.replace(/\s+/g, ' ').slice(0, 120));
  await page.click('#confirm [data-a="no"]');
  check('Restauration annulée : données inchangées', (await D()).loans.length === 2);
  await page.setInputFiles('#file-input', { name: 'x.json', mimeType: 'application/json', buffer: fs.readFileSync(exportPath) });
  await page.waitForSelector('#confirm-layer:not([hidden])');
  await page.click('#confirm [data-a="yes"]');
  await page.waitForSelector('#sheet-layer', { state: 'hidden' });
  const restored = await D();
  const strip = x => JSON.stringify({ l: x.loans, p: x.payments, a: x.advances });
  check('Restauration intégrale identique à l’export', strip(restored) === strip(exported));
  await page.click('#btn-settings');
  check('Option « Annuler la dernière restauration » disponible', await page.isVisible('#s-undo'));
  await page.click('#s-undo'); await page.click('#confirm [data-a="yes"]');
  await page.waitForSelector('#sheet-layer', { state: 'hidden' });
  check('Annulation de la restauration (retour à 2 prêts)', (await D()).loans.length === 2);
  // remettre l'état restauré pour la suite
  await page.click('#btn-settings'); await page.setInputFiles('#file-input', exportPath);
  await page.waitForSelector('#confirm-layer:not([hidden])'); await page.click('#confirm [data-a="yes"]');
  await page.waitForSelector('#sheet-layer', { state: 'hidden' });

  // 9b. Compatibilité : sauvegarde au format V1.0 (sans prêts complémentaires)
  const v1 = { app: 'mes-prets', schemaVersion: 1, loans: [{ id: 'old1', borrower: 'Ancien (fictif)', principal: 100000, currency: 'CHF', date: null, priorRepaid: 0, comment: '', archived: false, createdAt: '2026-01-01T00:00:00Z' }], payments: [{ id: 'op1', loanId: 'old1', amount: 25000, date: '2026-02-01', comment: '' }], meta: {}, exportedAt: '2026-03-01T10:00:00Z' };
  await page.click('#btn-settings'); await page.setInputFiles('#file-input', { name: 'v1.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(v1)) });
  await page.waitForSelector('#confirm-layer:not([hidden])'); await page.click('#confirm [data-a="yes"]');
  await page.waitForSelector('#sheet-layer', { state: 'hidden' });
  const mig = await D();
  check('Sauvegarde V1.0 restaurée et convertie au format 2', mig.schemaVersion === 2 && Array.isArray(mig.advances) && mig.loans.length === 1 && mig.payments.length === 1);
  check('Sauvegarde V1.0 : reste 750 CHF affiché', (await page.$$eval('.hero', e => e.map(x => x.innerText.replace(/\s/g, ' ')).join())).includes('750.00 CHF'));
  await page.click('#btn-settings'); await page.setInputFiles('#file-input', exportPath);
  await page.waitForSelector('#confirm-layer:not([hidden])'); await page.click('#confirm [data-a="yes"]');
  await page.waitForSelector('#sheet-layer', { state: 'hidden' });

  // 10. Archivage
  await page.click(`[data-open="${chloe}"]`); await page.waitForSelector('#btn-archive');
  await page.click('#btn-archive');
  check('V1.1.1 Archivage refusé tant qu’un solde reste dû', (await D()).loans.find(l => l.id === chloe).archived === false && /Archivage impossible/.test(await text('#toast')), await text('#toast'));
  await page.click('#btn-pay'); await page.fill('#p-amount', '749.50'); await page.click('#p-submit'); await page.waitForSelector('#p-amount', { state: 'detached' });
  await page.click('#btn-archive');
  check('Archivage d’un prêt soldé', (await D()).loans.find(l => l.id === chloe).archived === true);
  await page.click('#btn-back'); await page.waitForSelector('#btn-new-loan');
  check('Prêt archivé exclu de la synthèse et regroupé', (await page.isVisible('text=Archivés (1)')) && !(await page.$$eval('.hero', e => e.map(x => x.innerText).join())).includes('11’000'));

  await page.click('[data-toggle="archived"]');
  await page.click(`[data-open="${chloe}"]`); await page.waitForSelector('#btn-lend');
  await page.click('#btn-lend'); await page.fill('#a-amount', '100'); await page.click('#a-submit'); await page.waitForSelector('#a-amount', { state: 'detached' });
  check('Prêter à nouveau sur un prêt archivé le désarchive', (await D()).loans.find(l => l.id === chloe).archived === false);
  await page.click('#btn-archive'); await page.click('#btn-back'); await page.waitForSelector('#btn-new-loan');

  // 11. Bouton Retour Android ferme la feuille sans quitter l'écran
  await page.click('#btn-pay'); await page.waitForSelector('#p-amount');
  await page.goBack(); await page.waitForTimeout(200);
  check('Retour Android ferme la saisie et reste sur l’accueil', !(await page.isVisible('#sheet-layer')) && (await page.isVisible('#btn-new-loan')));

  // 12. Mode sombre / clair
  await page.click('#btn-settings'); await page.click('[data-theme="dark"]');
  check('Mode sombre appliqué', (await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark');
  await page.click('.sheet [data-cancel]'); await page.waitForTimeout(250);
  await page.screenshot({ path: SHOTS + '/06-tableau-de-bord-sombre.png', fullPage: true });
  await page.click(`[data-open="${exported.loans[0].id}"]`); await page.waitForSelector('#d-remaining');
  await page.screenshot({ path: SHOTS + '/07-detail-sombre.png', fullPage: true });
  await page.reload(); await page.waitForSelector('#d-remaining');
  check('Thème conservé après rechargement', (await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark');


  // ================= V1.1.1 : tests des 5 anomalies =================
  await page.goto(URL + '#/'); await page.waitForSelector('#btn-new-loan');
  const LS = (k) => page.evaluate(k => localStorage.getItem(k), k);
  // 5. Dates
  const dates = await page.evaluate(() => ['2025-02-31', '2025-02-29', '2024-02-29', '2025-04-31', '2025-13-01', '2025-00-10', '2025-12-31'].map(window.__mesPrets.isISODate));
  check('V1.1.1 Dates impossibles refusées (31.02, 29.02.2025, 31.04, mois 13/00), valides acceptées (29.02.2024, 31.12)', JSON.stringify(dates) === JSON.stringify([false, false, true, false, false, false, true]), JSON.stringify(dates));
  await page.click('#btn-pay'); await page.waitForSelector('#p-loan');
  await page.selectOption('#p-loan', alice); await page.fill('#p-amount', '10');
  await page.evaluate(() => { document.getElementById('p-date').value = '2025-02-31'; });
  const cntPay = (await D()).payments.length;
  await page.click('#p-submit');
  check('V1.1.1 Saisie manuelle : date impossible refusée', (await page.isVisible('#p-error')) && (await D()).payments.length === cntPay, await text('#p-error'));
  await page.click('[data-cancel]'); await page.waitForSelector('#p-amount', { state: 'detached' });
  const snapDates = JSON.stringify(await D());
  for (const [label, mut] of [['remboursement au 31 février', x => { x.payments[0].date = '2025-02-31'; }], ['prêt au 30 février', x => { x.loans[0].date = '2024-02-30'; }], ['prêt complémentaire au 31 avril', x => { x.advances[0].date = '2025-04-31'; }]]) {
    const bad = JSON.parse(JSON.stringify(exported)); mut(bad);
    await page.click('#btn-settings'); await page.setInputFiles('#file-input', { name: 'date.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(bad)) });
    await page.waitForSelector('#confirm-layer:not([hidden])');
    const msg = await text('#confirm'); await page.click('#confirm [data-a="yes"]');
    check('V1.1.1 Restauration refusée : ' + label, /date invalide/.test(msg) && JSON.stringify(await D()) === snapDates, msg.slice(0, 120));
    await page.click('.sheet [data-cancel]'); await page.waitForSelector('#s-import', { state: 'detached' });
  }

  // 2. Devise verrouillée
  await page.click(`[data-open="${alice}"]`); await page.waitForSelector('#btn-edit');
  await page.click('#btn-edit'); await page.waitForSelector('#f-cur');
  check('V1.1.1 Devise verrouillée si des opérations existent (bouton CHF désactivé)', await page.isDisabled('#f-cur [data-cur="CHF"]') && (await page.isVisible('text=Devise verrouillée')));
  await page.evaluate(() => document.querySelector('#f-cur [data-cur="CHF"]').click());
  await page.click('#f-submit'); await page.waitForSelector('#f-amount', { state: 'detached' });
  check('V1.1.1 Devise inchangée après tentative (EUR)', (await D()).loans.find(l => l.id === alice).currency === 'EUR');
  // 3. Archivage d'un prêt avec solde
  await page.click('#btn-archive');
  check('V1.1.1 Archivage refusé : prêt avec solde (Alice)', (await D()).loans.find(l => l.id === alice).archived === false);
  await page.click('#btn-back'); await page.waitForSelector('#btn-new-loan');
  // Prêt sans opération : devise modifiable
  await page.click('#btn-new-loan'); await page.fill('#f-name', 'Devise (fictif)'); await page.click('[data-cur="EUR"]'); await page.fill('#f-amount', '50'); await page.click('#f-submit');
  await page.waitForSelector('#btn-edit'); await page.click('#btn-edit'); await page.waitForSelector('#f-cur');
  const enabled = !(await page.isDisabled('#f-cur [data-cur="CHF"]'));
  await page.click('#f-cur [data-cur="CHF"]'); await page.click('#f-submit'); await page.waitForSelector('#f-amount', { state: 'detached' });
  check('V1.1.1 Prêt sans opération : devise modifiable EUR→CHF', enabled && (await D()).loans.find(l => l.borrower === 'Devise (fictif)').currency === 'CHF');
  await page.click('#btn-back'); await page.waitForSelector('#btn-new-loan');

  // 4. Doublons
  const nLoans = (await D()).loans.length;
  await page.click('#btn-new-loan'); await page.fill('#f-name', '  alice   (FICTIF) '); await page.click('[data-cur="EUR"]'); await page.fill('#f-amount', '100'); await page.click('#f-submit');
  await page.waitForSelector('#confirm-layer:not([hidden])');
  check('V1.1.1 Doublon détecté (majuscules/espaces ignorés)', /existe déjà en EUR/.test(await text('#confirm')), (await text('#confirm')).slice(0, 80));
  await page.screenshot({ path: SHOTS + '/09-doublon.png' });
  await page.click('#confirm [data-a="yes"]'); await page.waitForSelector('#d-remaining');
  check('V1.1.1 Doublon : « Ouvrir sa fiche » ouvre la fiche existante sans créer', (await page.textContent('#topbar h1')) === 'Alice (fictif)' && (await D()).loans.length === nLoans);
  await page.click('#btn-back'); await page.waitForSelector('#btn-new-loan');
  await page.click('#btn-new-loan'); await page.fill('#f-name', 'ALICE (fictif)'); await page.click('[data-cur="EUR"]'); await page.fill('#f-amount', '100'); await page.click('#f-submit');
  await page.waitForSelector('#confirm-layer:not([hidden])'); await page.click('#confirm [data-a="no"]');
  check('V1.1.1 Doublon : « Annuler » laisse le formulaire ouvert, rien créé', (await page.isVisible('#f-name')) && (await D()).loans.length === nLoans);
  await page.click('#f-submit'); await page.waitForSelector('#confirm-layer:not([hidden])'); await page.click('#confirm [data-a="create"]');
  await page.waitForSelector('#f-amount', { state: 'detached' }); await page.waitForSelector('#d-remaining');
  check('V1.1.1 Doublon : homonyme créé après confirmation explicite', (await D()).loans.length === nLoans + 1);
  await page.click('#btn-back'); await page.waitForSelector('#btn-new-loan');
  await page.click('#btn-new-loan'); await page.fill('#f-name', 'Alice (fictif)'); await page.click('[data-cur="CHF"]'); await page.fill('#f-amount', '100'); await page.click('#f-submit');
  await page.waitForSelector('#d-remaining');
  check('V1.1.1 Même nom dans une autre devise : pas d’alerte', (await D()).loans.length === nLoans + 2);
  // doublon avec un prêt archivé
  await page.click('#btn-pay'); await page.fill('#p-amount', '100'); await page.click('#p-submit'); await page.waitForSelector('#p-amount', { state: 'detached' });
  await page.click('#btn-archive'); await page.click('#btn-back'); await page.waitForSelector('#btn-new-loan');
  await page.click('#btn-new-loan'); await page.fill('#f-name', 'alice (fictif)'); await page.click('[data-cur="CHF"]'); await page.fill('#f-amount', '100'); await page.click('#f-submit');
  await page.waitForSelector('#confirm-layer:not([hidden])');
  check('V1.1.1 Doublon détecté parmi les prêts archivés', /\(archivé\)/.test(await text('#confirm')), (await text('#confirm')).slice(0, 80));
  await page.click('#confirm [data-a="no"]'); await page.click('.sheet [data-cancel]'); await page.waitForSelector('#f-name', { state: 'detached' });

  // 3b. Ancienne sauvegarde avec un prêt archivé non soldé : il revient dans la synthèse
  const legacy = JSON.parse(JSON.stringify(exported)); legacy.loans.find(l => l.id === alice).archived = true; legacy.schemaVersion = 2;
  await page.click('#btn-settings'); await page.setInputFiles('#file-input', { name: 'legacy.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(legacy)) });
  await page.waitForSelector('#confirm-layer:not([hidden])'); await page.click('#confirm [data-a="yes"]'); await page.waitForSelector('#sheet-layer', { state: 'hidden' });
  const hz = await page.$$eval('.hero', e => e.map(x => x.innerText.replace(/\s/g, ' ')).join(' | '));
  check('V1.1.1 Ancienne sauvegarde : prêt archivé avec solde réintégré dans la synthèse', (await D()).loans.find(l => l.id === alice).archived === false && hz.includes('EUR 2 PRÊTS 7’749.50'), (await D()).loans.find(l => l.id === alice).archived + ' ' + hz);

  // 1. Récupération : stockage principal corrompu
  await page.click(`[data-open="${alice}"]`); await page.click('#btn-pay'); await page.fill('#p-amount', '1'); await page.click('#p-submit'); await page.waitForSelector('#p-amount', { state: 'detached' });
  const prevState = JSON.parse(await LS('mesprets.data.prev'));
  await page.evaluate(() => { localStorage.setItem('mesprets.data', '{"app":"mes-prets", CORROMPU'); localStorage.removeItem('mesprets.corrupt'); });
  await page.reload(); await page.waitForSelector('#confirm-layer:not([hidden])');
  const recMsg = await text('#confirm');
  check('V1.1.1 Corruption principale : copie de secours récupérée automatiquement', (await D()).payments.length === prevState.payments.length && (await D()).loans.length === prevState.loans.length && (await D()).loans.length > 0);
  check('V1.1.1 Corruption principale : utilisateur informé', /Données récupérées/.test(recMsg), recMsg.slice(0, 90));
  check('V1.1.1 Corruption principale : données brutes conservées (non écrasées)', (await LS('mesprets.corrupt')) === '{"app":"mes-prets", CORROMPU');
  await page.click('#confirm [data-a="yes"]');
  await page.click('#btn-pay'); await page.fill('#p-amount', '2'); await page.click('#p-submit'); await page.waitForSelector('#p-amount', { state: 'detached' });
  check('V1.1.1 Après récupération : nouvel enregistrement valide, copie de secours saine', JSON.parse(await LS('mesprets.data')).payments.length === prevState.payments.length + 1 && JSON.parse(await LS('mesprets.data.prev')).app === 'mes-prets');
  // Les deux sources illisibles
  await page.evaluate(() => { localStorage.setItem('mesprets.data', 'XXX'); localStorage.setItem('mesprets.data.prev', 'YYY'); localStorage.removeItem('mesprets.corrupt'); });
  await page.reload(); await page.waitForSelector('#lk-restore');
  await page.screenshot({ path: SHOTS + '/10-donnees-illisibles.png' });
  await page.waitForTimeout(400);
  check('V1.1.1 Aucune copie exploitable : écran de récupération, rien n’est écrasé', (await LS('mesprets.data')) === 'XXX' && (await LS('mesprets.data.prev')) === 'YYY' && !(await page.isVisible('#btn-pay')));
  await page.setInputFiles('#file-input', exportPath);
  await page.waitForSelector('#confirm-layer:not([hidden])'); await page.click('#confirm [data-a="yes"]');
  await page.waitForSelector('#btn-new-loan');
  check('V1.1.1 Restauration depuis l’écran de récupération', strip(await D()) === strip(exported));
  // Échec d'enregistrement
  await page.evaluate(() => { window.__origSet = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k === 'mesprets.data') throw new DOMException('QuotaExceededError', 'QuotaExceededError'); return window.__origSet.call(this, k, v); }; });
  const beforeFail = await LS('mesprets.data'); const nPayFail = (await D()).payments.length;
  await page.click('#btn-pay'); await page.selectOption('#p-loan', alice); await page.fill('#p-amount', '5'); await page.click('#p-submit'); await page.waitForSelector('#p-amount', { state: 'detached' });
  check('V1.1.1 Échec d’enregistrement : utilisateur averti', /Échec de l’enregistrement/.test(await text('#toast')), await text('#toast'));
  check('V1.1.1 Échec d’enregistrement : données stockées intactes et écran cohérent', (await LS('mesprets.data')) === beforeFail && (await D()).payments.length === nPayFail);
  // Échec de restauration
  await page.click('#btn-settings'); await page.setInputFiles('#file-input', { name: 'v1.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(v1)) });
  await page.waitForSelector('#confirm-layer:not([hidden])'); await page.click('#confirm [data-a="yes"]'); await page.waitForTimeout(300);
  check('V1.1.1 Échec de restauration : données actuelles conservées', (await LS('mesprets.data')) === beforeFail && (await D()).loans.length === exported.loans.length && /Restauration échouée|Échec/.test(await text('#toast')), await text('#toast'));
  await page.evaluate(() => { Storage.prototype.setItem = window.__origSet; });
  await page.reload(); await page.waitForSelector('#btn-new-loan');
  check('V1.1.1 Après rechargement : données identiques à avant l’échec', (await LS('mesprets.data')) === beforeFail && (await D()).payments.length === nPayFail);
  // Service worker actualisé
  const cacheKeys = await page.evaluate(() => caches.keys());
  check('V1.1.1 Cache hors connexion en version 1.1.1', cacheKeys.includes('mes-prets-v1.1.1'), cacheKeys.join(','));

  check('Aucune erreur JavaScript', errors.length === 0, errors.join(' ; '));
  await ctx.close();
  const pass = results.filter(r => r.ok).length;
  console.log(`\n${pass}/${results.length} tests réussis`);
  fs.writeFileSync(path.join(SHOTS, 'results.json'), JSON.stringify(results, null, 2));
  process.exit(pass === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(2); });
