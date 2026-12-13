
(() => {
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const F = PAIE.fmt, n2 = PAIE.n2, hh = PAIE.hh;
const frDate = (d) => d ? d.split("-").reverse().join("/") : "";
const moisLib = (m) => { const [y, mm] = m.split("-"); return ["JANVIER","FÉVRIER","MARS","AVRIL","MAI","JUIN","JUILLET","AOÛT","SEPTEMBRE","OCTOBRE","NOVEMBRE","DÉCEMBRE"][Number(mm) - 1] + " " + y; };
function toast(msg) { const t = $("#toast"); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 3500); }
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} } };

const S = { db: null, user: null, admin: false, socs: [], soc: null, mois: null, tab: "saisie", salaries: [], saisie: null, ajust: {}, cloture: null, sel: null, unsub: [], parsed: null, confirm: null };

function defaultMois() { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return d.toISOString().slice(0, 7); }
S.mois = store.get("paie.mois") || defaultMois();
$("#selMois").value = S.mois;

const TABS_ADMIN = [["rentab", "Rentabilité"], ["caisse", "Caisse & factures"], ["dettes", "Dettes fournisseurs"], ["stock", "Stock"], ["bons", "Bons cadeaux"], ["archives", "Archives comptables"], ["comptable", "Espace comptable"], ["planning", "Planning"], ["saisie", "Saisie du mois"], ["bulletins", "Bulletins"], ["contrats", "Contrats"], ["cafat", "CAFAT"], ["salaries", "Salariés"], ["societe", "Société"], ["equipe", "Équipe"]];
const TABS_RESP = [["planning", "Planning"], ["saisie", "Saisie du mois"], ["caisse", "Caisse & factures"], ["bons", "Bons cadeaux"], ["dettes", "Dettes fournisseurs"], ["stock", "Stock"], ["archives", "Archives comptables"]];
function renderTabs() {
  let tabs = S.admin ? TABS_ADMIN : S.compta ? TABS_COMPTA : TABS_RESP;
  const sd = typeof socDoc === "function" ? socDoc() : null;
  if (sd && sd.horsPaie) { tabs = tabs.filter(([k]) => ["rentab", "caisse", "dettes", "stock", "bons", "archives", "comptable", "societe", "equipe", "cpt_ca", "cpt_recap", "cpt_dem"].includes(k)); if (!tabs.some(([k]) => k === S.tab)) S.tab = tabs[0][0]; }
  $("#tabs").innerHTML = tabs.map(([k, l]) => `<button role="tab" data-tab="${k}" aria-selected="${S.tab === k}">${l}</button>`).join("");
  $("#tabs").onclick = (e) => { const b = e.target.closest("[data-tab]"); if (!b) return; S.tab = b.dataset.tab; S.confirm = null; S.cfData = {}; S.precCache = {}; S.cloCache = {}; S.gest = { caisse: {}, charges: {}, charge: {} }; S.arch = null; S.stk = null; S.facEdit = null; if (S.dt) S.dt.data = null; if (S.cpt) S.cpt.cache = {}; render(); renderTabs(); };
}

const socDoc = () => S.socs.find((x) => x.id === S.soc);
const cle = () => `${S.soc}_${S.mois}`;

/* ---------- Données ---------- */
function resub() {
  S.unsub.forEach((u) => u()); S.unsub = [];
  if (!S.db || !S.soc) { render(); return; }
  S.saisie = null; S.ajust = {}; S.cloture = null; S.parsed = null; S.sel = null; S.saisieOk = false;
  if (S.compta) { render(); return; }
  S.unsub.push(S.db.doc("saisies/" + cle()).onSnapshot((d) => { const nv = d.exists ? d.data() : null; S.saisieOk = true;
    if (S.pl && S.pl.dirty && S.saisie) { if (nv) { nv.planning = S.saisie.planning; nv.shifts = S.saisie.shifts; nv.postes = S.saisie.postes; nv.planningAuto = S.saisie.planningAuto; } else { render(); return; } }
    S.saisie = nv; render(); }, err));
  if (S.admin) {
    S.unsub.push(S.db.collection("salaries").where("societe", "==", S.soc).onSnapshot((q) => { S.salaries = q.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (a.ordre ?? 99) - (b.ordre ?? 99) || a.nom.localeCompare(b.nom)); synchroEquipePlanning(); render(); }, err));
    S.unsub.push(S.db.doc("ajustements/" + cle()).onSnapshot((d) => { S.ajust = d.exists ? (d.data().par || {}) : {}; render(); }, err));
    S.vir = {}; S.unsub.push(S.db.doc("ajustements/" + cle() + "_vir").onSnapshot((d) => { S.vir = d.exists ? (d.data().par || {}) : {}; if (S.tab === "bulletins") render(); }, () => {}));
    S.unsub.push(S.db.collection("documents").where("societe", "==", S.soc).onSnapshot((q) => { S.docs = q.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.le || "").localeCompare(a.le || "")); if (S.tab === "contrats") render(); }, err));
    S.unsub.push(S.db.collection("salaries").onSnapshot((q) => { S.tous = q.docs.map((d) => ({ id: d.id, ...d.data() })); render(); }, err));
    S.unsub.push(S.db.doc("clotures/" + cle()).onSnapshot((d) => { S.cloture = d.exists ? d.data() : null; render(); }, err));
  }
}
function err(e) { console.warn(e); toast("Lecture impossible : " + (e && e.message || "erreur")); }

/* ---------- Calcul ---------- */
/* Type de contrat et date de fin, affichés dans la liste des bulletins */
function finContratHtml(s) {
  const fiche = (S.tous || []).find((x) => x.id === s.id) || s; /* fiche à jour, même si le mois est clôturé */
  const fin = fiche.sortie, type = fiche.contrat || "CDI";
  if (!fin) return `<span class="small">${esc(type)}</span>`;
  const deb = S.mois + "-01", finM = finMois();
  if (fin >= deb && fin <= finM) return `<span class="chip bad" title="Dernier bulletin : solde de tout compte à préparer">${esc(type)} · sortie le ${frDate(fin)}</span>`;
  const j = Math.round((new Date(fin + "T00:00:00Z") - new Date(finM + "T00:00:00Z")) / 86400000);
  return `<span class="${j <= 31 ? "chip warn" : "small"}">${esc(type)} · fin le ${frDate(fin)}</span>`;
}
function actifsDuMois() {
  const deb = S.mois + "-01";
  return S.salaries.filter((s) => s.statut !== "futur" && !(s.statut === "archive" && !s.sortie) && (!s.sortie || s.sortie >= deb) && (!s.entree || s.entree <= finMois()));
}
function finMois() { const [y, m] = S.mois.split("-").map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); }
function varsPour(s) {
  const sv = (S.saisie && S.saisie.variables) || {};
  const noms = (s.planningNoms && s.planningNoms.length ? s.planningNoms : [s.prenom]).map(PAIE.normNom);
  let repas = 0, acompte = 0;
  for (const k of noms) if (sv[k]) { repas += Number(sv[k].repas) || 0; acompte += Number(sv[k].acompte) || 0; }
  return { repas, acompte, ...(S.ajust[s.id] || {}) };
}
/* Brut des mois non clôturés entre l'entrée (ou la dernière clôture) et le mois de sortie : calculé d'après leurs plannings */
function moisEntre(a, b) { const out = []; let [y, m] = a.split("-").map(Number); for (;;) { const k = `${y}-${String(m).padStart(2, "0")}`; if (k >= b) break; out.push(k); m++; if (m > 12) { m = 1; y++; } } return out; }
const moisSuivant = (m) => { let [y, mm] = m.split("-").map(Number); mm++; if (mm > 12) { mm = 1; y++; } return `${y}-${String(mm).padStart(2, "0")}`; };
/* Données d'un mois quelconque (planning, ajustements, clôture), chargées à la demande puis mises en cache */
function donneesMois(soc, m, apres) {
  S.precCache = S.precCache || {};
  const k = `${soc}_${m}`;
  if (!(k in S.precCache)) {
    S.precCache[k] = undefined;
    Promise.all(["saisies", "ajustements", "clotures"].map((c) => S.db.doc(`${c}/${k}`).get())).then(([sa, aj, cl]) => { S.precCache[k] = { saisie: sa.exists ? sa.data() : null, ajust: aj.exists ? (aj.data().par || {}) : {}, clos: cl.exists ? (cl.data().bulletins || []) : null }; (apres || render)(); }).catch(() => { S.precCache[k] = null; (apres || render)(); });
  }
  return S.precCache[k];
}
/* Bulletin d'un salarié pour un mois non clôturé, calculé d'après le planning de ce mois */
function bulletinEstime(soc, s, m, d, sansSortie, base) {
  if (base) s = { ...s, sansPlanning: true };
  const noms = s.planningNoms && s.planningNoms.length ? s.planningNoms : [s.prenom];
  const plan = d.saisie && d.saisie.planning ? PAIE.planPour(d.saisie.planning, noms) : null;
  if (!plan && !sansSortie && m >= today().slice(0, 7)) s = { ...s, sansPlanning: true, _base: true }; /* mois en cours ou à venir, pas encore au planning : salaire de base */
  if (!plan && !s.sansPlanning && !(d.ajust[s.id] || {}).force) return null;
  const sv = (d.saisie && d.saisie.variables) || {}; let repas = 0, acompte = 0;
  for (const n of noms.map(PAIE.normNom)) if (sv[n]) { repas += Number(sv[n].repas) || 0; acompte += Number(sv[n].acompte) || 0; }
  const { brutPrecedent, ...aj } = d.ajust[s.id] || {};
  return PAIE.calcul(socDoc(), sansSortie ? { ...s, sortie: null } : s, plan, { repas, acompte, ...aj, ...(sansSortie ? {} : { brutPrecedent }) }, m);
}
/* Bulletins de tous les salariés d'un mois : clôturés si le mois l'est, sinon estimés */
function bulletinsDuMois(m, apres) {
  const d = donneesMois(S.soc, m, apres);
  if (d === undefined) return { pret: false, liste: [] };
  if (!d) return { pret: true, liste: [], erreur: true };
  if (d.clos) return { pret: true, liste: d.clos, clos: true };
  const deb = m + "-01", fin = finMoisDe(m);
  const liste = S.salaries.filter((s) => s.statut !== "futur" && !(s.statut === "archive" && !s.sortie) && (!s.sortie || s.sortie >= deb) && (!s.entree || s.entree <= fin))
    .map((s) => { const sansPl = !(d.saisie && d.saisie.planning), pl = !sansPl && PAIE.planPour(d.saisie.planning, s.planningNoms && s.planningNoms.length ? s.planningNoms : [s.prenom]);
      return { s, b: bulletinEstime(S.soc, s, m, d, false, sansPl), base: sansPl || (!pl && !s.sansPlanning) }; }).filter((x) => x.b);
  return { pret: true, liste: liste.map(({ s, b }) => ({ s, b })), clos: false, planning: !!(d.saisie && d.saisie.planning), nbBase: liste.filter((x) => x.base).length };
}
function brutMoisPrecedents(s) {
  const debut = s.dernierMois && s.dernierMois >= (s.entree || "").slice(0, 7) ? moisSuivant(s.dernierMois) : (s.entree || "").slice(0, 7);
  if (!debut || debut >= S.mois) return { pret: true, brut: 0, mois: [] };
  let brut = 0, pret = true; const mois = [];
  for (const m of moisEntre(debut, S.mois)) {
    const d = donneesMois(S.soc, m);
    if (d === undefined) { pret = false; continue; }
    if (!d || d.clos) continue; /* mois clôturé : déjà compté dans le brut antérieur de la fiche */
    const b = bulletinEstime(S.soc, s, m, d, true); if (!b) continue;
    brut += b.brut; mois.push(m);
  }
  return { pret, brut: Math.round(brut), mois };
}
function calculer(s) {
  const soc = socDoc();
  const plan = S.saisie && S.saisie.planning ? PAIE.planPour(S.saisie.planning, s.planningNoms && s.planningNoms.length ? s.planningNoms : [s.prenom]) : null;
  const v = varsPour(s); let auto = null;
  if (!S.cloture && s.sortie && s.sortie.slice(0, 7) === S.mois && (v.brutPrecedent === undefined || v.brutPrecedent === null || v.brutPrecedent === "")) {
    auto = brutMoisPrecedents(s);
    if (auto.brut) v.brutPrecedent = auto.brut;
  }
  const b = PAIE.calcul(soc, s, plan, v, S.mois);
  if (!b.infos) b.infos = [];
  if (auto && !auto.pret) b.infos.unshift("Chargement des mois précédents…");
  else if (auto && auto.brut) b.infos.unshift(`Brut ${auto.mois.length > 1 ? "des mois" : "du mois"} de ${auto.mois.map((m) => moisLib(m).toLowerCase()).join(", ")} (non clôturé${auto.mois.length > 1 ? "s" : ""}) repris automatiquement d'après le planning : ${F(auto.brut)} F.`);
  if (!plan && !s.sansPlanning && !(S.ajust[s.id] || {}).force) b.notes.unshift("Absent du planning : salaire de base versé sans variable.");
  return b;
}
function resultats() {
  if (S.cloture && S.cloture.bulletins) return S.cloture.bulletins;
  return actifsDuMois().map((s) => ({ s, b: calculer(s) }));
}

/* ---------- Vues ---------- */
/* ---- Charte graphique du restaurant sélectionné ---- */
const MARQUES = { chamas: { logo: "logos/chamas.png" }, columbus: { logo: "logos/columbus.jpg" }, pizza: { logo: "logos/pizza.png" }, buffalo: { logo: "logos/buffalo-240.png" } };
function marqueDe(soc) {
  if (!soc) return null;
  if (soc.marque && MARQUES[soc.marque]) return soc.marque;
  const t = `${soc.id} ${soc.nom || ""} ${soc.enseigne || ""}`.toLowerCase();
  if (/sndrr|pallas|chamas/.test(t)) return "chamas";
  if (/tabby|columbus/.test(t)) return "columbus";
  if (/pizza|planche/.test(t)) return "pizza";
  if (/buffalo/.test(t)) return "buffalo";
  return null;
}
const ENSEIGNES = { SNDRR: "Chamas Tacos Nouméa", PALLAS: "Chamas Tacos Dumbéa", TABBY: "Columbus Café", PIZZA: "La Planche à Pizza", BUFFALO: "Buffalo Sports Bar" };
function appliquerMarque() {
  const soc = S.profil ? socDoc() : null, m = marqueDe(soc), html = document.documentElement;
  if (m) html.dataset.marque = m; else delete html.dataset.marque;
  const titre = soc ? (soc.enseigne || ENSEIGNES[soc.id] || soc.nom) : "Paie Restaurants";
  if ($("#titre").textContent !== titre) $("#titre").textContent = titre;
  const logo = $("#logo"), src = m ? MARQUES[m].logo : "";
  if (src && logo.getAttribute("src") !== src) logo.setAttribute("src", src);
  logo.alt = m ? `Logo ${titre}` : "";
  document.title = soc ? `${titre} · Gestion` : "Paie Restaurants";
}
function render() {
  appliquerMarque();
  renderVue();
  if (S.admin && S.profil && ["cafat", "bulletins", "contrats"].includes(S.tab)) insererAlertes($("#view"));
}
/* ---- Alertes : fins de CDD et de périodes d'essai, pour la société sélectionnée ---- */
function alertesContrats() {
  const auj = today(), jours = (d) => Math.round((new Date(d + "T00:00:00Z") - new Date(auj + "T00:00:00Z")) / 86400000);
  const nomSoc = (id) => (S.socs.find((x) => x.id === id) || {}).nom || id;
  const out = [];
  for (const s of S.tous || []) {
    if (s.societe !== S.soc) continue;
    if (s.statut === "futur") continue;
    const qui = `${s.prenom || ""} ${s.nom || ""}`.trim(), soc = nomSoc(s.societe);
    if (s.sortie && s.sortie <= auj && s.sortie >= "2026-09-01" && !s.sortieCafat) {
      const soc2 = S.socs.find((x) => x.id === s.societe) || {};
      out.push({ niv: "bad", s, j: jours(s.sortie) - 100, cafat: true, txt: `${qui} (${soc}) : sortie du ${frDate(s.sortie)} à déclarer à la CAFAT (délai de 48 h). ${soc2.cafat ? "Déclaration en ligne sur l'espace Pro CAFAT" : "Formulaire papier (onglet Contrats → Fin de contrat → Déclaration de rupture)"}, puis cliquez « Déclarée ».` });
    }
    if (s.statut === "archive") continue;
    if (s.contrat === "CDD") {
      if (!s.sortie) out.push({ niv: "bad", s, txt: `${qui} (${soc}) : CDD sans date de fin dans la fiche. Vérifiez le contrat signé.` });
      else {
        const j = jours(s.sortie);
        if (j >= 0 && j <= 15) out.push({ niv: j <= 5 ? "bad" : "", s, j, txt: `${qui} (${soc}) : le CDD se termine le ${frDate(s.sortie)} (${j === 0 ? "aujourd'hui" : j === 1 ? "demain" : "dans " + j + " jours"}). Pour le garder, faites signer un avenant de renouvellement avant cette date ; sinon préparez la fin de contrat.` });
        else if (j < 0 && j >= -10 && !s.motifSortie) out.push({ niv: "bad", s, j, txt: `${qui} (${soc}) : CDD terminé le ${frDate(s.sortie)}. S'il ou elle travaille encore, le contrat est devenu un CDI ; sinon éditez la fin de contrat (onglet Contrats).` });
      }
    }
    if (s.finEssai) {
      const j = jours(s.finEssai);
      if (j >= 0 && j <= 15) out.push({ niv: "", s, j, txt: `${qui} (${soc}) : la période d'essai se termine le ${frDate(s.finEssai)} (${j === 0 ? "aujourd'hui" : "dans " + j + " jours"}).` });
    }
  }
  return out.sort((a, b) => (a.j ?? -99) - (b.j ?? -99));
}
function insererAlertes(v) {
  const al = alertesContrats(); if (!al.length || !v) return;
  const box = document.createElement("div"); box.className = "panel alertes-contrats"; box.style.marginBottom = "12px";
  const urgent = al.some((a) => a.niv === "bad");
  box.innerHTML = `<details ${urgent || S.alertesOuvertes ? "open" : ""}><summary><b>Contrats à surveiller (${al.length})</b>${urgent ? ' <span class="chip bad">urgent</span>' : ""}</summary>
    <ul class="alerts" style="margin-top:8px">${al.map((a, i) => `<li class="${a.niv}"><span>${esc(a.txt)}</span> <button class="link" data-al="${i}">Ouvrir la fiche</button>${a.cafat ? ` <button class="link" data-decl="${i}">Déclarée</button>` : ""}</li>`).join("")}</ul></details>`;
  v.prepend(box);
  box.querySelector("details").ontoggle = (e) => (S.alertesOuvertes = e.target.open);
  box.querySelectorAll("[data-decl]").forEach((b) => (b.onclick = async () => {
    const s = al[b.dataset.decl].s;
    try { await S.db.doc("salaries/" + s.id).update({ sortieCafat: today() }); toast(`Sortie de ${s.prenom} ${s.nom} notée comme déclarée à la CAFAT.`); }
    catch (e) { toast("Modification refusée : " + (e.message || e.code)); }
  }));
  box.querySelectorAll("[data-al]").forEach((b) => (b.onclick = () => {
    const s = al[b.dataset.al].s;
    S.tab = "salaries"; renderTabs();
    if (S.soc !== s.societe) { S.soc = s.societe; store.set("paie.soc", S.soc); $("#selSoc").value = S.soc; resub(); }
    S.sel = s.id; S.editNew = false; render();
  }));
}
function renderVue() {
  const v = $("#view");
  if (!S.profil) return;
  if (S.admin) store.set("paie.tab", S.tab);
  if (S.admin && S.tab === "equipe") return renderEquipe(v);
  if (!S.socs.length) { if (S.admin) return renderDemarrage(v); v.innerHTML = `<div class="empty">Aucune société ne vous est attribuée pour l'instant. Demandez au gérant de vous donner accès.</div>`; return; }
  if (S.compta) return renderCompta(v);
  if (S.admin && S.tab === "comptable") return renderEspaceComptable(v);
  if (S.tab === "saisie") return renderSaisie(v);
  if (S.tab === "planning") return renderPlanning(v);
  if (S.tab === "dettes") return renderDettes(v);
  if (S.tab === "caisse") return renderCaisse(v);
  if (S.tab === "stock") return renderStock(v);
  if (S.tab === "bons") return renderBons(v);
  if (S.tab === "archives") return renderArchivesCompta(v);
  if (!S.admin) return renderSaisie(v);
  if (S.tab === "bulletins") return renderBulletins(v);
  if (S.tab === "salaries") return renderSalaries(v);
  if (S.tab === "contrats") return renderContrats(v);
  if (S.tab === "cafat") return renderCafat(v);
  if (S.tab === "caisse") return renderCaisse(v);
  if (S.tab === "rentab") return renderRentab(v);
  if (S.tab === "archives") return renderArchivesCompta(v);
  if (S.tab === "equipe") return renderEquipe(v);
  if (S.tab === "societe") { renderSociete(v); ajouterOutilsSociete(v); return renderArchives(v); }
}

/* ---- Saisie du mois (gérant + responsables) ---- */
function renderSaisie(v) {
  const s0 = (k) => { const x = S.salaries.find((y) => (y.planningNoms && y.planningNoms.length ? y.planningNoms : [y.prenom]).map(PAIE.normNom)[0] === k); return x && x.sansPlanning ? "hors planning" : "absent du planning"; };
  const sa = S.parsed || S.saisie;
  const plan = sa && sa.planning ? sa.planning : null;
  const vars = (S.parsed ? S.parsed.variables : sa && sa.variables) || {};
  const noms = (plan ? Object.keys(plan) : Object.keys(vars)).filter((k) => !/^TOTAL/i.test(k));
  // Salariés du mois absents du planning (ex. manager hors planning) : lignes pour saisir repas et acomptes
  const hors = {};
  if (S.admin) {
    const presents = new Set(noms.map(PAIE.normNom));
    for (const s of actifsDuMois()) {
      const ns = (s.planningNoms && s.planningNoms.length ? s.planningNoms : [s.prenom]).map(PAIE.normNom);
      if (!ns.some((n) => presents.has(n))) { hors[ns[0]] = `${s.prenom} ${s.nom}`; noms.push(ns[0]); presents.add(ns[0]); }
    }
  }
  const clos = S.cloture || (S.saisie && S.saisie.cloture);
  v.innerHTML = `
  <div class="panel">
    <div class="row"><h2 class="grow">Planning de ${esc(moisLib(S.mois).toLowerCase())} — ${esc(socDoc()?.nom || "")}</h2>
      ${S.saisie ? `<span class="chip ok">Enregistré${S.saisie.majParNom ? " par " + esc(S.saisie.majParNom) : ""}${S.saisie.majLe ? " le " + esc(frDate(S.saisie.majLe.slice(0, 10))) : ""}</span>` : `<span class="chip warn">Pas encore de planning</span>`}
      ${clos ? `<span class="chip info">Mois clôturé</span>` : ""}</div>
    <div class="drop" id="drop">
      <div><b>Déposer le planning Excel</b><div class="small muted">Le fichier habituel : orange = congés, mauve = maladie, rouge = heures non effectuées.</div></div>
      <div class="row"><input type="file" id="fic" accept=".xlsx,.xls" ${clos ? "disabled" : ""}><label for="fic" class="small muted" hidden>Fichier</label></div>
    </div>
    ${(sa && sa.alertes && sa.alertes.length) ? `<ul class="alerts">${sa.alertes.map((a) => `<li>${esc(a)}</li>`).join("")}</ul>` : ""}
    ${noms.length ? `
    <div class="tbl-wrap"><table>
      <thead><tr><th>Nom au planning</th><th class="num">Heures</th><th class="num">Non effect.</th><th class="num">Maladie</th><th class="num">Jours CP</th><th class="num">Repas (total F)</th><th class="num">Acompte (F)</th></tr></thead>
      <tbody>${noms.map((k) => {
        const p = plan && plan[k]; const j = p ? p.jours : [];
        const t = (f) => j.reduce((a, x) => a + (x[f] || 0), 0);
        const cp = j.filter((x) => x.cp && new Date(x.d + "T00:00:00Z").getUTCDay() !== 0).length;
        const vv = vars[k] || {};
        return `<tr><td>${esc(p ? p.libelle : hors[k] || k)}${hors[k] ? ` <span class="chip">${s0(k)}</span>` : ""}</td><td class="num">${p ? hh(t("h")) : "—"}</td><td class="num">${t("ne") ? hh(t("ne")) : ""}</td><td class="num">${t("mal") ? hh(t("mal")) : ""}</td><td class="num" style="white-space:nowrap">${cp ? `<b>${cp}</b> <span class="small muted">${esc(plagesCP(j.filter((x) => x.cp).map((x) => x.d)).map(([a, b]) => a === b ? frDate(a).slice(0, 5) : `${frDate(a).slice(0, 5)}–${frDate(b).slice(0, 5)}`).join(", "))}</span>` : ""}${clos ? "" : ` <button class="link" data-cpk="${esc(k)}" data-cpl="${esc(p ? p.libelle : hors[k] || k)}">${cp ? "modifier" : "+ CP"}</button>`}</td>
        <td><input type="number" min="0" step="1" id="rep_${k}" data-k="${k}" data-f="repas" value="${vv.repas ?? ""}" ${clos ? "disabled" : ""} aria-label="Repas ${esc(k)}"></td>
        <td><input type="number" min="0" step="1000" id="acp_${k}" data-k="${k}" data-f="acompte" value="${vv.acompte ?? ""}" ${clos ? "disabled" : ""} aria-label="Acompte ${esc(k)}"></td></tr>`;
      }).join("")}</tbody></table></div>
    <div class="row"><span class="small muted grow">Saisir le total des repas du mois : la part salarié est calculée automatiquement.</span>
      <button class="primary" id="saveSaisie" ${clos ? "disabled" : ""}>${S.parsed ? "Enregistrer le planning et les variables" : "Enregistrer les variables"}</button></div>` : `<div class="empty">Déposez le planning du mois pour voir les heures de chaque salarié et saisir repas et acomptes.</div>`}
  </div>`;
  const fic = $("#fic"); if (fic) fic.onchange = (e) => e.target.files[0] && lirePlanning(e.target.files[0]);
  const drop = $("#drop");
  drop.ondragover = (e) => { e.preventDefault(); drop.classList.add("over"); };
  drop.ondragleave = () => drop.classList.remove("over");
  drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove("over"); if (!clos && e.dataTransfer.files[0]) lirePlanning(e.dataTransfer.files[0]); };
  const sv = $("#saveSaisie"); if (sv) sv.onclick = enregistrerSaisie;
  v.querySelectorAll("[data-cpk]").forEach((b) => (b.onclick = () => ouvrirCP(b.dataset.cpk, b.dataset.cpl)));
}
/* Regroupe des dates en périodes continues (le dimanche ne coupe pas une période) */
function plagesCP(dates) {
  const d = [...new Set(dates)].sort(), out = [];
  d.forEach((x) => { const l = out[out.length - 1]; if (l && (plAdd(l[1], 1) === x || (plAdd(l[1], 2) === x && new Date(plAdd(l[1], 1) + "T00:00:00Z").getUTCDay() === 0))) l[1] = x; else out.push([x, x]); });
  return out;
}
/* Congés payés saisis depuis le tableau de saisie : les jours sont inscrits « CP » dans le planning, qui alimente la paie */
function ouvrirCP(k, libelle) {
  if (S.parsed) { toast("Enregistrez d'abord le planning Excel déposé, puis indiquez les congés."); return; }
  const sems = semainesPaie(S.mois), deb = sems[0], fin = plAdd(sems[sems.length - 1], 6), feries = new Set((socDoc() || {}).feries || []);
  const joursCP = () => { const p = S.saisie && S.saisie.planning && S.saisie.planning[k]; return p ? p.jours.filter((x) => x.cp).map((x) => x.d) : []; };
  const dlg = document.createElement("div"); dlg.className = "modal-fond";
  const dessiner = () => {
    const pl = plagesCP(joursCP()), n = joursCP().filter((d) => new Date(d + "T00:00:00Z").getUTCDay() !== 0).length;
    dlg.innerHTML = `<div class="panel modal" role="dialog" aria-label="Congés payés"><h2>Congés payés · ${esc(libelle)}</h2>
      ${(() => { if (!S.admin) return ""; const sal = (S.salaries || []).find((x) => (x.planningNoms && x.planningNoms.length ? x.planningNoms : [x.prenom]).map(PAIE.normNom).includes(PAIE.normNom(k))); if (!sal) return "";
        const so = num(sal.cpSolde); return `<p class="small" style="margin:0">Solde de congés de ${esc(sal.prenom)} avant ce mois : <b>${String(Math.round(so * 100) / 100).replace(".", ",")} j</b>${n > so ? ` <span style="color:var(--bad)">— les jours pris dépassent le solde (${n} j)</span>` : ""}</p>`; })()}
      <p class="small muted" style="margin:0">Paie de ${esc(moisLib(S.mois).toLowerCase())} : du ${frDate(deb)} au ${frDate(fin)}. Les congés se comptent en jours ouvrables (du lundi au samedi) ; les dimanches et jours fériés ne sont pas décomptés.</p>
      ${pl.length ? `<div><b>${n} jour(s) de CP ce mois-ci</b>${pl.map(([a, b], i) => `<div class="row" style="gap:8px;align-items:center">du ${frDate(a)} au ${frDate(b)} <button class="link" data-cpx="${i}">Retirer</button></div>`).join("")}</div>` : '<p class="muted" style="margin:0">Aucun congé saisi ce mois-ci.</p>'}
      <div class="form"><label>Premier jour de congé<input type="date" id="cp_du" min="${deb}" max="${fin}"></label><label>Dernier jour de congé<input type="date" id="cp_au" min="${deb}" max="${fin}"></label></div>
      <p class="small muted" style="margin:0" id="cp_info">&nbsp;</p>
      <div class="row"><button class="primary" id="cp_ok">Ajouter ces congés</button><button id="cp_ko">Fermer</button></div></div>`;
    const du = dlg.querySelector("#cp_du"), au = dlg.querySelector("#cp_au"), info = dlg.querySelector("#cp_info");
    const calc = () => { if (!du.value) { info.innerHTML = "&nbsp;"; return; } if (!au.value || au.value < du.value) au.value = du.value;
      let nb = 0; for (let d = du.value; d <= au.value; d = plAdd(d, 1)) if (new Date(d + "T00:00:00Z").getUTCDay() !== 0 && !feries.has(d)) nb++;
      info.textContent = `${nb} jour(s) ouvrable(s) décompté(s).`; };
    du.onchange = calc; au.onchange = calc;
    dlg.querySelector("#cp_ko").onclick = () => dlg.remove();
    dlg.querySelectorAll("[data-cpx]").forEach((b) => (b.onclick = () => { const [a, z] = pl[Number(b.dataset.cpx)];
      for (let d = a; d <= z; d = plAdd(d, 1)) if (/^CP$/i.test(plCase(k, d))) majCase(k, d, "", true);
      planifierSauvegarde(); dessiner(); render(); toast("Congés retirés : pensez à remettre les horaires de ces jours dans le planning si besoin."); }));
    dlg.querySelector("#cp_ok").onclick = () => {
      if (!du.value) { toast("Indiquez le premier jour de congé."); return; }
      const a = du.value, z = au.value || du.value; if (z < a) { toast("Le dernier jour est avant le premier."); return; }
      if (a < deb || z > fin) { toast(`Ce mois de paie va du ${frDate(deb)} au ${frDate(fin)}. Les jours en dehors sont à saisir sur l'autre mois.`); return; }
      const ecrases = []; for (let d = a; d <= z; d = plAdd(d, 1)) { const t = plCase(k, d); if (t && !/^CP$/i.test(t) && !feries.has(d)) ecrases.push(`${frDate(d).slice(0, 5)} (${t})`); }
      if (ecrases.length && !confirm(`Des horaires sont prévus ces jours-là et seront remplacés par CP :\n${ecrases.join(", ")}\n\nContinuer ?`)) return;
      for (let d = a; d <= z; d = plAdd(d, 1)) { const dim = new Date(d + "T00:00:00Z").getUTCDay() === 0; if (feries.has(d)) continue; majCase(k, d, dim ? "" : "CP", true); }
      planifierSauvegarde(); dessiner(); render(); toast("Congés enregistrés : ils apparaissent dans le planning et seront payés sur le bulletin.");
    };
  };
  document.body.appendChild(dlg); dessiner();
}
function lirePlanning(file) {
  const fr = new FileReader();
  fr.onload = () => {
    try {
      const wb = XLSX.read(fr.result, { type: "array", cellStyles: true, cellFormula: true });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const res = PAIE.parsePlanning(ws, XLSX);
      if (!Object.keys(res.salaries).length) { toast("Aucun salarié trouvé dans ce fichier : vérifiez qu'il s'agit du planning."); return; }
      // Mois couvert par le planning (mois majoritaire des jours datés)
      const cpt = {};
      for (const p of Object.values(res.salaries)) for (const j of p.jours || []) if (j.d) cpt[j.d.slice(0, 7)] = (cpt[j.d.slice(0, 7)] || 0) + 1;
      const dom = Object.keys(cpt).sort((x, y) => cpt[y] - cpt[x])[0];
      let bascule = "";
      if (dom && dom !== S.mois) {
        bascule = `Le planning couvre ${moisLib(dom).toLowerCase()} : le mois sélectionné (${moisLib(S.mois).toLowerCase()}) a été changé automatiquement.`;
        S.mois = dom; $("#selMois").value = dom; store.set("paie.mois", dom); resub();
      }
      const alertes = [...res.alertes];
      if (bascule) alertes.unshift(bascule);
      // Noms du planning absents des fiches de la société (gérant)
      if (S.admin && S.salaries.length) {
        const connus = new Set(S.salaries.flatMap((x) => (x.planningNoms && x.planningNoms.length ? x.planningNoms : [x.prenom]).map(PAIE.normNom)));
        const inconnus = Object.keys(res.salaries).filter((k) => !connus.has(PAIE.normNom(k)) && !/^TOTAL/i.test(k));
        if (inconnus.length) {
          const autre = (S.tous || []).filter((x) => x.societe !== S.soc && inconnus.some((k) => (x.planningNoms || [x.prenom]).map(PAIE.normNom).includes(PAIE.normNom(k))));
          const socAutre = autre.length ? (S.socs.find((x) => x.id === autre[0].societe) || {}).nom : "";
          alertes.unshift(`Noms inconnus pour ${socDoc().nom} : ${inconnus.join(", ")}.${inconnus.length > Object.keys(res.salaries).length / 2 && socAutre ? ` Ce planning semble être celui de ${socAutre} : vérifiez la société sélectionnée en haut de page avant d'enregistrer.` : " Ajoutez ces noms dans la fiche du salarié (champ « Noms au planning »), sinon leurs heures ne seront pas payées."}`);
        }
      }
      const old = (S.saisie && S.saisie.variables) || {};
      S.parsed = { planning: res.salaries, alertes, semaines: res.semaines, variables: { ...old }, fichier: file.name };
      render(); toast(bascule || `${Object.keys(res.salaries).length} salariés lus dans le planning. Vérifiez puis enregistrez.`);
    } catch (e) { console.error(e); toast("Lecture du fichier impossible : " + e.message); }
  };
  fr.readAsArrayBuffer(file);
}
async function enregistrerSaisie() {
  const vars = {};
  document.querySelectorAll("input[data-k]").forEach((i) => { const k = i.dataset.k; vars[k] = vars[k] || {}; if (i.value !== "") vars[k][i.dataset.f] = Number(i.value); });
  const base = S.parsed || S.saisie || {};
  const me = S.profil.uid;
  const doc = { societe: S.soc, mois: S.mois, planning: base.planning || {}, alertes: base.alertes || [], semaines: base.semaines || [], fichier: base.fichier || "", variables: vars, ...(S.parsed ? { source: "excel" } : { shifts: base.shifts || null, planningMaj: base.planningMaj || null, planningPar: base.planningPar || null, source: base.source || null }), majPar: me, majParNom: S.profil.nom || "", majLe: new Date().toISOString(), cloture: !!(S.saisie && S.saisie.cloture) };
  try { await S.db.doc("saisies/" + cle()).set(doc); S.parsed = null; toast("Planning et variables enregistrés."); }
  catch (e) { toast("Enregistrement refusé : " + (e.message || e.code)); }
}

/* ---- Bulletins (gérant) ---- */
function renderBulletins(v) {
  const res = resultats(); const clos = S.cloture;
  if (!S.salaries.length) { v.innerHTML = `<div class="empty">Aucun salarié pour ${esc(socDoc().nom)}. Ajoutez-les dans l'onglet Salariés.</div>`; return; }
  const plan = S.saisie && S.saisie.planning ? S.saisie.planning : {};
  const reconnus = new Set(); S.salaries.forEach((s) => (s.planningNoms || []).forEach((n) => reconnus.add(PAIE.normNom(n))));
  const orphelins = Object.keys(plan).filter((k) => !reconnus.has(k));
  const tot = res.reduce((a, { b }) => ({ brut: a.brut + b.brut, net: a.net + b.net, nap: a.nap + b.nap, cout: a.cout + b.cout }), { brut: 0, net: 0, nap: 0, cout: 0 });
  if (!S.sel || !res.find((x) => x.s.id === S.sel)) S.sel = res[0] && res[0].s.id;
  const cur = res.find((x) => x.s.id === S.sel);
  const vir = S.vir || {}, nbVir = res.filter(({ s }) => vir[s.id]).length, resteVir = res.filter(({ s }) => !vir[s.id]).reduce((a, { b }) => a + b.nap, 0);
  v.innerHTML = `
  <div class="panel">
    <div class="row"><h2 class="grow">Bulletins de ${esc(moisLib(S.mois).toLowerCase())}</h2>
      ${clos ? `<span class="chip info">Clôturé le ${esc(frDate(clos.le.slice(0, 10)))}</span>` : (S.saisie ? `<span class="chip ok">Planning importé</span>` : `<span class="chip warn">Planning manquant</span>`)}</div>
    <div class="kpis">
      <div class="kpi"><b>${F(tot.brut)}</b><span>Brut total (F)</span></div>
      <div class="kpi"><b>${F(tot.nap)}</b><span>Net à payer total (F)</span></div>
      <div class="kpi"><b>${F(tot.cout)}</b><span>Coût employeur (F)</span></div>
      <div class="kpi"><b>${nbVir} / ${res.length}</b><span>Virements partis${nbVir < res.length ? ` · reste ${F(resteVir)} F` : " · tout est réglé"}</span></div>
    </div>
    ${orphelins.length && !clos ? `<ul class="alerts">${orphelins.map((k) => `<li class="bad">« ${esc(plan[k].libelle)} » figure au planning mais n'est rattaché à aucun salarié. Ajoutez ce nom dans sa fiche (onglet Salariés, champ « Noms au planning »).</li>`).join("")}</ul>` : ""}
    <div class="row">
      <button class="primary" id="pdfAll">Télécharger les bulletins (PDF)</button>
      <button id="csv">Télécharger le récapitulatif (Excel)</button>
      <span class="grow"></span>
      ${clos ? `<button class="danger" id="rouvrir">Rouvrir le mois</button>` : `<button id="clore" ${S.saisie ? "" : "disabled"}>Clôturer le mois</button>`}
    </div>
    ${S.confirm ? `<div class="confirm"><span class="grow">${esc(S.confirm.msg)}</span><button id="cfNo">Annuler</button><button class="primary" id="cfYes">${esc(S.confirm.ok)}</button></div>` : ""}
    <div class="tbl-wrap"><table>
      <thead><tr><th>Salarié</th><th>Contrat</th><th class="num">Brut</th><th class="num">Net imposable</th><th class="num">Net à payer</th><th>Virement</th><th>À vérifier</th></tr></thead>
      <tbody>${res.map(({ s, b }) => `<tr class="click ${s.id === S.sel ? "sel" : ""}" data-id="${esc(s.id)}"><td>${esc(s.civ || "")} ${esc(s.prenom)} ${esc(s.nom)}</td><td>${finContratHtml(s)}</td><td class="num">${F(b.brut)}</td><td class="num">${F(b.net)}</td><td class="num"><b>${F(b.nap)}</b></td>
        <td class="vir-cell"><label class="check" style="margin:0;white-space:nowrap" title="${vir[s.id] ? esc(`Coché le ${frDate(vir[s.id].le.slice(0, 10))}${vir[s.id].par ? " par " + vir[s.id].par : ""} · ${F(vir[s.id].montant)} F`) : "Cocher quand le virement est parti"}"><input type="checkbox" data-vir="${esc(s.id)}" data-nap="${b.nap}" ${vir[s.id] ? "checked" : ""}> ${vir[s.id] ? `<span class="small" style="color:var(--ok)">parti le ${frDate(vir[s.id].le.slice(0, 10))}</span>${Math.round(vir[s.id].montant) !== Math.round(b.nap) ? ` <span class="chip warn" title="Montant viré : ${F(vir[s.id].montant)} F">écart ${F(b.nap - vir[s.id].montant)} F</span>` : ""}` : '<span class="small muted">à régler</span>'}</label></td>
        <td>${b.notes.length ? `<span class="chip warn">${b.notes.length} point${b.notes.length > 1 ? "s" : ""}</span>` : `<span class="chip ok">OK</span>`}</td></tr>`).join("")}
      <tr class="total"><td>Total</td><td></td><td class="num">${F(tot.brut)}</td><td class="num">${F(tot.net)}</td><td class="num">${F(tot.nap)}</td><td class="small">${nbVir}/${res.length}</td><td></td></tr></tbody></table></div>
  </div>
  ${cur ? `<div class="split">${ajustPanel(cur)}${slipHtml(cur)}</div>` : ""}`;
  document.querySelectorAll("tr[data-id]").forEach((tr) => (tr.onclick = (e) => { if (e.target.closest(".vir-cell")) return; S.sel = tr.dataset.id; render(); }));
  document.querySelectorAll("[data-vir]").forEach((cb) => (cb.onchange = async () => {
    const id = cb.dataset.vir, par = { ...(S.vir || {}) };
    if (cb.checked) par[id] = { le: new Date().toISOString(), par: S.profil.nom || "", montant: Number(cb.dataset.nap) || 0 }; else delete par[id];
    try { await S.db.doc("ajustements/" + cle() + "_vir").set({ par, societe: S.soc, mois: S.mois }); S.vir = par; render(); }
    catch (e) { cb.checked = !cb.checked; toast("Enregistrement impossible : " + (e.message || e)); }
  }));
  $("#pdfAll").onclick = () => exporterPdf(res);
  $("#csv").onclick = () => exporterRecap(res);
  if ($("#clore")) $("#clore").onclick = () => { S.confirm = { msg: `Clôturer ${moisLib(S.mois).toLowerCase()} : les bulletins sont figés et les compteurs de congés et cumuls des salariés sont mis à jour.`, ok: "Clôturer", go: cloturer }; render(); };
  if ($("#rouvrir")) $("#rouvrir").onclick = () => { S.confirm = { msg: "Rouvrir le mois : les compteurs des salariés reviennent à leur état d'avant la clôture.", ok: "Rouvrir", go: rouvrir }; render(); };
  if ($("#cfNo")) $("#cfNo").onclick = () => { S.confirm = null; render(); };
  if ($("#cfYes")) $("#cfYes").onclick = () => { const g = S.confirm.go; S.confirm = null; g(); };
  const fa = $("#ajForm");
  if (fa) fa.onsubmit = async (e) => {
    e.preventDefault(); const fd = new FormData(fa); const id = fa.dataset.id;
    const num = (k) => (fd.get(k) === "" ? undefined : Number(fd.get(k)));
    const a = { hsPayees: fd.get("hsPayees") === "on" || undefined, maintienMal: fd.get("maintienMal") === "on" || undefined, primeExc: num("primeExc"), valeurJourCP: num("valeurJourCP"), brutPrecedent: fd.get("brutPrecedent") != null ? num("brutPrecedent") : undefined, assiduite: fd.get("assid") === "auto" ? null : fd.get("assid") === "oui",
      oa: num("oaMt") ? { lib: fd.get("oaLib") || "Opposition administrative", montant: num("oaMt") } : null,
      autres: num("autMt") ? [{ lib: fd.get("autLib") || "Retenue", montant: num("autMt") }] : [] };
    const force = {}; ["hc", "hs25", "hs50", "ne", "mal", "ss", "cpJ", "recPris"].forEach((k) => { const x = num("f_" + k); if (x !== undefined) force[k] = x; });
    if (Object.keys(force).length) a.force = force;
    if ((S.ajust[id] || {}).forceNote) a.forceNote = S.ajust[id].forceNote;
    Object.keys(a).forEach((k) => a[k] === undefined && delete a[k]);
    try { await S.db.doc("ajustements/" + cle()).set({ par: { ...S.ajust, [id]: a } }); toast("Ajustements enregistrés."); }
    catch (e2) { toast("Enregistrement refusé : " + (e2.message || e2.code)); }
  };
}
function ajustPanel({ s, b }) {
  const a = S.ajust[s.id] || {}; const clos = !!S.cloture;
  return `<div class="panel">
    <h2>${esc(s.prenom)} ${esc(s.nom)}</h2>
    ${b.notes.length ? `<ul class="alerts">${b.notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : `<p class="small muted" style="margin:0">Rien à vérifier sur ce bulletin.</p>`}
    ${(b.infos || []).length ? `<ul class="small muted" style="margin:4px 0 0;padding-left:18px">${b.infos.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : ""}
    <h3>Éléments du mois</h3>
    <form class="form" id="ajForm" data-id="${esc(s.id)}">
      <label>Prime exceptionnelle (F)<input name="primeExc" id="aj_pex" type="number" step="1" value="${a.primeExc ?? ""}" ${clos ? "disabled" : ""}></label>
      <label>Prime d'assiduité<select name="assid" id="aj_assid" ${clos ? "disabled" : ""}><option value="auto" ${a.assiduite == null ? "selected" : ""}>Automatique (${b.assidAuto ? "oui" : "non"})</option><option value="oui" ${a.assiduite === true ? "selected" : ""}>Oui</option><option value="non" ${a.assiduite === false ? "selected" : ""}>Non</option></select></label>
      <label class="check" style="grid-column:1/-1"><input type="checkbox" name="hsPayees" ${a.hsPayees ? "checked" : ""} ${clos ? "disabled" : ""}> Exception : <b>payer</b> les heures supplémentaires de ce mois au lieu de les mettre en récupération</label>
      <label class="check" style="grid-column:1/-1"><input type="checkbox" name="maintienMal" ${a.maintienMal ? "checked" : ""} ${clos ? "disabled" : ""}> Arrêt pour <b>accident du travail</b> : maintenir le salaire pendant l'arrêt (les heures de maladie ne sont pas retirées ; la CAFAT rembourse l'entreprise par subrogation)</label>
      ${s.sortie && s.sortie.slice(0, 7) === S.mois ? `<label>Brut des mois précédents non clôturés (F)<input name="brutPrecedent" type="number" step="1" value="${a.brutPrecedent ?? ""}" ${clos ? "disabled" : ""} placeholder="automatique" title="Vide : calculé automatiquement d'après les plannings des mois non clôturés. À remplir seulement pour corriger ce montant."></label>` : ""}
      <label>Valeur jour CP au dixième (F)<input name="valeurJourCP" id="aj_vj" type="number" step="0.01" value="${a.valeurJourCP ?? ""}" ${clos ? "disabled" : ""}></label>
      <label>Saisie / opposition : libellé<input name="oaLib" id="aj_oal" value="${esc(a.oa?.lib ?? "")}" ${clos ? "disabled" : ""}></label>
      <label>Saisie / opposition : montant (F)<input name="oaMt" id="aj_oam" type="number" step="1" value="${a.oa?.montant ?? ""}" ${clos ? "disabled" : ""}></label>
      <label>Autre retenue : libellé<input name="autLib" id="aj_aul" value="${esc(a.autres?.[0]?.lib ?? "")}" ${clos ? "disabled" : ""}></label>
      <label>Autre retenue : montant (F)<input name="autMt" id="aj_aum" type="number" step="1" value="${a.autres?.[0]?.montant ?? ""}" ${clos ? "disabled" : ""}></label>
      <div style="grid-column:1/-1"><b class="small">Heures du mois à forcer</b> <span class="small muted">— à remplir seulement si le planning n'est pas déposé ou si le gérant transmet d'autres totaux ; vide = calcul d'après le planning.</span>${a.forceNote ? `<div class="small muted">${esc(a.forceNote)}</div>` : ""}</div>
      ${[["hc", "Heures complémentaires"], ["hs25", "Heures sup. à 25 %"], ["hs50", "Heures sup. à 50 %"], ["ne", "Heures non effectuées"], ["mal", "Heures d'absence maladie"], ["ss", "Heures de congés sans solde"], ["cpJ", "Jours de congés payés (ouvrables)"], ["recPris", "Heures de récupération prises"]].map(([k, l]) => `<label>${l}<input name="f_${k}" id="aj_f_${k}" type="number" step="0.01" min="0" value="${a.force?.[k] ?? ""}" ${clos ? "disabled" : ""}></label>`).join("")}
      <div class="row" style="align-self:end"><button class="primary" type="submit" ${clos ? "disabled" : ""}>Enregistrer</button></div>
    </form>
    ${b.recup && (b.recup.avant || b.recup.acquis || b.recup.pris || b.recup.paye) ? `<h3>Récupération (heures sup.)</h3><p class="small" style="margin:0">Solde avant ${hh(b.recup.avant)} · Acquis ${hh(b.recup.acquis)}${b.recup.acquis ? ` (${hh(b.recup.hs25 + b.recup.hs50)} sup.)` : ""} · Pris ${hh(b.recup.pris)}${b.recup.paye ? ` · Payé à la sortie ${hh(b.recup.paye)}` : ""} · Solde après ce mois <b>${hh(b.recup.solde)}</b></p>` : ""}
    <h3>Congés payés</h3>
    <p class="small" style="margin:0">Acquis ${n2(b.cp.acquis)} · Pris ${n2(b.cp.pris)} · Solde après ce mois <b>${String(b.cp.solde).replace(".", ",")} j</b>${b.cp.n1 ? ` dont ${String(b.cp.n1).replace(".", ",")} j de l'année précédente` : ""}</p>
  </div>`;
}
function slipRows(b) {
  const L = b.lignes.map((l) => `<tr><td>${esc(l.lib)}</td><td class="num">${l.base != null ? n2(l.base) : ""}</td><td class="num">${l.nb != null ? n2(l.nb) : ""}</td><td class="num">${l.taux || ""}</td><td class="num">${F(l.mt)}</td><td></td><td></td></tr>`).join("");
  const C = b.cot.map((c) => `<tr><td>${esc(c.lib)}</td><td class="num">${n2(c.base)}</td><td class="num">${c.forfait ? "1,00" : ""}</td><td class="num">${c.ts ? n2(c.ts) : ""}</td><td class="num">${c.ms ? F(-c.ms) : ""}</td><td class="num">${c.tp ? n2(c.tp) : ""}</td><td class="num">${c.mp ? F(-c.mp) : ""}</td></tr>`).join("");
  const A = b.apres.map((x) => `<tr><td>${esc(x.lib)}</td><td></td><td></td><td></td><td class="num">${F(x.mt)}</td><td></td><td></td></tr>`).join("");
  return `${L}<tr class="strong"><td>SALAIRE BRUT</td><td></td><td></td><td></td><td class="num">${F(b.brut)}</td><td></td><td></td></tr>${C}
  <tr class="strong"><td>TOTAL DES RETENUES SUR LE BRUT</td><td></td><td></td><td></td><td class="num">${F(-b.ts)}</td><td></td><td class="num">${F(-b.tp)}</td></tr>
  <tr class="strong"><td>NET IMPOSABLE</td><td></td><td></td><td></td><td class="num">${F(b.net)}</td><td></td><td></td></tr>${A}
  <tr class="nap"><td>NET A PAYER</td><td></td><td></td><td></td><td class="num">${F(b.nap)} FCFP</td><td></td><td></td></tr>`;
}
function slipHtml({ s, b }) {
  const soc = socDoc();
  return `<div class="panel slip">
    <div class="row"><h2 class="grow">Bulletin de paye - ${esc(moisLib(S.mois))}</h2></div>
    <div class="slip-head">
      <div class="small"><b>${esc(soc.nom)}</b><br>${esc(soc.adresse || "").replace(/\n/g, "<br>")}<br>RIDET ${esc(soc.ridet || "")} · APE ${esc(soc.ape || "")} · CAFAT ${esc(soc.cafat || "")}</div>
      <div class="who small"><b>${esc(s.civ || "")} ${esc(s.prenom)} ${esc(s.nom)}</b><br>Matricule ${esc(s.matricule || "—")} · Entrée ${esc(frDate(s.entree))}${s.sortie ? " · Sortie " + esc(frDate(s.sortie)) : ""}<br>CAFAT ${esc(s.cafat || "à compléter")} · ${esc(s.qualif || "")}<br>${esc(s.emploi || "")} · ${b.reel ? "payé(e) au réel" : `${F(b.baseM)} XPF pour ${n2(Number(s.heuresMois) || 169)} h`}</div>
    </div>
    <div class="tbl-wrap"><table><thead><tr><th>Rubrique</th><th class="num">Base</th><th class="num">Nombre</th><th class="num">Taux</th><th class="num">Montant</th><th class="num">Taux pat.</th><th class="num">Montant pat.</th></tr></thead><tbody>${slipRows(b)}</tbody></table></div>
    <p class="small muted" style="margin:0">Coût employeur ${F(b.cout)} F · Congés : solde ${String(b.cp.solde).replace(".", ",")} jours${b.recup && (b.recup.solde || b.recup.acquis || b.recup.pris) ? ` · Récupération : acquis ${hh(b.recup.acquis)}, pris ${hh(b.recup.pris)}, solde ${hh(b.recup.solde)}` : ""}</p>
  </div>`;
}

/* ---- Clôture ---- */
async function cloturer() {
  const res = actifsDuMois().map((s) => ({ s, b: calculer(s) }));
  const avant = {}; const an = S.mois.slice(0, 4);
  try {
    for (const { s, b } of res) {
      avant[s.id] = { recupSolde: s.recupSolde ?? 0, cpSolde: s.cpSolde ?? 0, cpN1: s.cpN1 ?? 0, cumAnnee: s.cumAnnee ?? an, cumBrut: s.cumBrut ?? 0, cumNet: s.cumNet ?? 0, brutAnterieur: s.brutAnterieur ?? 0 };
      const same = (s.cumAnnee || an) === an;
      await S.db.doc("salaries/" + s.id).update({ ...(b.recup ? { recupSolde: b.recup.solde } : {}), cpSolde: b.cp.solde, cpN1: b.cp.n1, cumAnnee: an, cumBrut: (same ? Number(s.cumBrut) || 0 : 0) + b.brut, cumNet: (same ? Number(s.cumNet) || 0 : 0) + b.net, brutAnterieur: (Number(s.brutAnterieur) || 0) + b.brut, dernierMois: S.mois });
    }
    await S.db.doc("clotures/" + cle()).set({ le: new Date().toISOString(), avant, bulletins: res.map(({ s, b }) => ({ s, b })) });
    if (S.saisie) await S.db.doc("saisies/" + cle()).update({ cloture: true });
    toast("Mois clôturé : bulletins figés et compteurs mis à jour.");
  } catch (e) { toast("Clôture interrompue : " + (e.message || e.code)); }
}
async function rouvrir() {
  const c = S.cloture; if (!c) return;
  try {
    for (const id in c.avant) await S.db.doc("salaries/" + id).update(c.avant[id]);
    await S.db.doc("clotures/" + cle()).delete();
    if (S.saisie) await S.db.doc("saisies/" + cle()).update({ cloture: false });
    toast("Mois rouvert : compteurs restaurés.");
  } catch (e) { toast("Réouverture interrompue : " + (e.message || e.code)); }
}

/* ---- Exports ---- */
async function enregistrerFichier(filename, data) {
  try {
    const blob = data instanceof Blob ? data : new Blob([data]);
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = filename;
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  } catch (e) { toast("Téléchargement impossible : " + e.message); }
}
function exporterPdf(res) {
  const { jsPDF } = window.jspdf; const doc = new jsPDF({ unit: "mm", format: "a4" }); const soc = socDoc();
  const fm = (x) => F(x); const t = (x) => (x == null ? "" : String(x));
  res.forEach(({ s, b }, i) => {
    if (i) doc.addPage();
    doc.setFont("helvetica", "bold"); doc.setFontSize(13); doc.text(`BULLETIN DE PAYE - ${moisLib(S.mois)}`, 196, 16, { align: "right" });
    doc.setFontSize(10); doc.text(soc.nom, 14, 16);
    doc.setFont("helvetica", "normal"); doc.setFontSize(8.5);
    doc.text((soc.adresse || "").split("\n"), 14, 21);
    doc.text([`Période du ${frDate(S.mois + "-01")} au ${frDate(finMois())}`, `RIDET ${soc.ridet || ""}`, `APE ${soc.ape || ""}`, `CAFAT ${soc.cafat || ""}`], 120, 22);
    doc.text([`Matricule  ${s.matricule || ""}`, `Entrée  ${frDate(s.entree)}${s.sortie ? "   Sortie  " + frDate(s.sortie) : ""}`, `CAFAT  ${s.cafat || ""}`, `Convention  ${soc.convention || "Hôtels, Bars, Cafés, Restaurants"}`, `Qualificat.  ${s.qualif || ""}`, `Emploi  ${s.emploi || ""}`, `Salaire base  ${b.reel ? "payé au réel" : fm(b.baseM) + " XPF pour " + n2(Number(s.heuresMois) || 169) + " heures"}`], 14, 44);
    doc.setDrawColor(150); doc.rect(118, 40, 78, 22);
    doc.setFont("helvetica", "bold"); doc.setFontSize(10); doc.text(`${s.civ || ""} ${s.prenom} ${s.nom}`.trim(), 122, 47);
    doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.text((s.adresse || "").split("\n"), 122, 52);
    const body = [];
    b.lignes.forEach((l) => body.push([l.lib, l.base != null ? n2(l.base) : "", l.nb != null ? n2(l.nb) : "", t(l.taux), fm(l.mt), "", ""]));
    body.push([{ content: "SALAIRE BRUT", styles: { fontStyle: "bold" } }, "", "", "", { content: fm(b.brut), styles: { fontStyle: "bold" } }, "", ""]);
    b.cot.forEach((c) => body.push([c.lib, n2(c.base), c.forfait ? "1,00" : "", c.ts ? n2(c.ts) : "", c.ms ? fm(-c.ms) : "", c.tp ? n2(c.tp) : "", c.mp ? fm(-c.mp) : ""]));
    body.push([{ content: "TOTAL DES RETENUES SUR LE BRUT", styles: { fontStyle: "bold" } }, "", "", "", { content: fm(-b.ts), styles: { fontStyle: "bold" } }, "", { content: fm(-b.tp), styles: { fontStyle: "bold" } }]);
    body.push([{ content: "NET IMPOSABLE", styles: { fontStyle: "bold" } }, "", "", "", { content: fm(b.net), styles: { fontStyle: "bold" } }, "", ""]);
    b.apres.forEach((x) => body.push([x.lib, "", "", "", fm(x.mt), "", ""]));
    doc.autoTable({ startY: 76, head: [["Rubrique", "Base", "Nombre", "Taux", "Montant", "Taux pat.", "Montant pat."]], body, theme: "plain",
      styles: { fontSize: 7.5, cellPadding: 1.2 }, headStyles: { fillColor: [21, 35, 43], textColor: 255, fontStyle: "bold" },
      columnStyles: { 0: { cellWidth: 70 }, 1: { halign: "right" }, 2: { halign: "right" }, 3: { halign: "right" }, 4: { halign: "right" }, 5: { halign: "right" }, 6: { halign: "right" } },
      didDrawCell: (d) => { if (d.section === "body") { doc.setDrawColor(225); doc.line(d.cell.x, d.cell.y + d.cell.height, d.cell.x + d.cell.width, d.cell.y + d.cell.height); } } });
    let y = doc.lastAutoTable.finalY + 6;
    doc.setFillColor(232, 238, 241); doc.rect(118, y - 5, 78, 9, "F");
    doc.setFont("helvetica", "bold"); doc.setFontSize(11); doc.text("NET A PAYER", 121, y + 1); doc.text(`${fm(b.nap)} FCFP`, 194, y + 1, { align: "right" });
    doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.text("Payé par virement", 14, y + 1);
    y += 10;
    const cb = s.cumAnnee === S.mois.slice(0, 4) && !S.cloture ? (Number(s.cumBrut) || 0) + b.brut : null;
    doc.text(`Congés payés   Acquis ${n2(b.cp.acquis)}   Pris ${n2(b.cp.pris)}   Solde ${String(b.cp.solde).replace(".", ",")} jours${b.cp.n1 ? "   dont année précédente " + String(b.cp.n1).replace(".", ",") + " jours" : ""}`, 14, y);
    if (b.recup && (b.recup.solde || b.recup.acquis || b.recup.pris)) { doc.text(`Repos compensateur des heures supplémentaires   Acquis ${hh(b.recup.acquis)}   Pris ${hh(b.recup.pris)}   Solde ${hh(b.recup.solde)}`, 14, y + 13.5); }
    if (cb != null) doc.text(`Cumuls ${S.mois.slice(0, 4)}   Salaire brut ${fm(cb)} F   Net imposable ${fm((Number(s.cumNet) || 0) + b.net)} F`, 14, y + 4.5);
    doc.text(`Coût employeur : ${fm(b.cout)} F`, 14, y + 9);
    doc.setFontSize(6.5); doc.setTextColor(120); doc.text("Dans votre intérêt et pour faire valoir vos droits, conservez ce bulletin sans limitation de durée.", 105, 290, { align: "center" }); doc.setTextColor(0);
  });
  const out = doc.output("arraybuffer");
  enregistrerFichier(`Bulletins_${S.soc}_${S.mois}.pdf`, out);
}
function exporterRecap(res) {
  const rows = res.map(({ s, b }) => ({ Salarié: `${s.prenom} ${s.nom}`, Matricule: s.matricule || "", Brut: b.brut, "Retenues salariales": b.ts, "Net imposable": b.net, "Avantage repas": b.repas, "Part repas": b.part, "Net à payer": b.nap, "Charges patronales": b.tp, "Coût employeur": b.cout, "CP pris": b.cp.pris, "Solde CP": b.cp.solde }));
  const ws = XLSX.utils.json_to_sheet(rows); const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Récap " + S.mois);
  const out = XLSX.write(wb, { type: "array", bookType: "xlsx" });
  enregistrerFichier(`Recap_paie_${S.soc}_${S.mois}.xlsx`, out);
}


/* ---- Contrats et avenants (gérant) ---- */
const ROM = ["", "I", "II", "III", "IV", "V", "VI", "VII"];
const hMois = (h) => Math.round(Number(h) * 52 / 12 * 100) / 100;
const today = () => new Date().toISOString().slice(0, 10);
function initCt(s) {
  const soc = socDoc(); const smg = soc.smg || 1000.08;
  const cat = Number(String(s.qualif || "").match(/(VII|VI|V|IV|III|II|I)\b/)?.[1] ? ROM.indexOf(String(s.qualif).match(/(VII|VI|V|IV|III|II|I)\b/)[1]) : 1) || 1;
  return { sal: s.id, type: s.contrat === "CDD" ? "CDD" : "CDI", sous: "renouvellement", numero: 1, emploi: s.emploi || "Employé(e) polyvalent(e)", categorie: cat,
    hebdo: s.hebdo || 39, heuresMois: s.heuresMois || hMois(s.hebdo || 39), salaire: Math.max(Number(s.base) || 0, Math.round((s.heuresMois || 169) * smg)),
    debut: s.entree || today(), fin: s.sortie || "", motif: "surcroit", motifDetail: "", essaiJours: 0, finEssai: "", ancienneteDepuis: s.ancienneteDepuis || s.entree || "",
    cddDebut: "", cddFin: "", lieu: "", miseADisposition: "", netConvenu: "", signature: today(), effet: today(), dateContrat: s.entree || "", ancienTerme: s.sortie || "", nouveauTerme: "",
    motifTxt: "", probatoireMois: 0, finProbatoire: "", texteLibre: "", majFiche: true };
}
function paramsCt(c) {
  const p = { ...c, hebdo: Number(c.hebdo), heuresMois: Number(c.heuresMois), salaire: Number(c.salaire), categorie: Number(c.categorie), essaiJours: Number(c.essaiJours) || 0, probatoireMois: Number(c.probatoireMois) || 0, netConvenu: Number(c.netConvenu) || 0 };
  if (c.cddDebut) p.cddPrecedent = { debut: c.cddDebut, fin: c.cddFin };
  if (p.essaiJours && !c.finEssai && c.debut) { const d = new Date(c.debut + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + p.essaiJours - 1); p.finEssai = d.toISOString().slice(0, 10); }
  if (p.probatoireMois && !c.finProbatoire && c.effet) { const d = new Date(c.effet + "T00:00:00Z"); d.setUTCMonth(d.getUTCMonth() + p.probatoireMois); d.setUTCDate(d.getUTCDate() - 1); p.finProbatoire = d.toISOString().slice(0, 10); }
  return p;
}
function blocsCt() {
  const s = S.salaries.find((x) => x.id === S.ct.sal); if (!s) return { blocs: [], warn: [] };
  const soc = socDoc(); const p = paramsCt(S.ct);
  if (S.ct.type === "FIN") return blocsFin(soc, s, p);
  const blocs = S.ct.type === "AVENANT" ? CONTRATS.avenant(soc, s, p) : CONTRATS.contrat(soc, s, p);
  return { blocs, warn: CONTRATS.controles(soc, s, { ...p, type: S.ct.type === "AVENANT" ? "" : S.ct.type, sous: S.ct.type === "AVENANT" ? S.ct.sous : "" }), s, p };
}
function renderContrats(v) {
  if (!S.salaries.length) { v.innerHTML = `<div class="empty">Ajoutez d'abord les salariés dans l'onglet Salariés : les contrats sont rédigés à partir de leur fiche.</div>`; return; }
  if (!S.ct || !S.salaries.find((x) => x.id === S.ct.sal)) S.ct = initCt(S.salaries.find((x) => x.statut !== "archive") || S.salaries[0]);
  const c = S.ct; const fld = (k, l, type = "text", attrs = "") => `<label>${esc(l)}<input id="ct_${k}" data-ct="${k}" type="${type}" ${attrs} value="${esc(c[k] ?? "")}"></label>`;
  const sel = (k, l, opts) => `<label>${esc(l)}<select id="ct_${k}" data-ct="${k}">${opts.map(([val, lab]) => `<option value="${esc(val)}" ${String(c[k]) === String(val) ? "selected" : ""}>${esc(lab)}</option>`).join("")}</select></label>`;
  const cats = [1, 2, 3, 4, 5, 6, 7].map((n) => [n, "Catégorie " + ROM[n]]);
  let champs = "";
  const sCt = S.salaries.find((x) => x.id === c.sal);
  if (c.type === "FIN") champs = champsFin(c, sCt, fld, sel);
  else if (c.type !== "AVENANT") {
    champs = fld("emploi", "Emploi") + sel("categorie", "Catégorie", cats) + fld("hebdo", "Durée hebdomadaire (h)", "number", 'step="0.01"') + fld("heuresMois", "Heures par mois", "number", 'step="0.01"') + fld("salaire", "Salaire mensuel brut (F)", "number") + fld("netConvenu", "Net convenu (facultatif)", "number") + fld("debut", "Date de début", "date");
    if (c.type === "CDD") champs += fld("fin", "Date de fin", "date") + sel("motif", "Motif", [["surcroit", "Surcroît temporaire d'activité"], ["remplacement", "Remplacement d'un salarié absent"], ["saisonnier", "Emploi saisonnier"]]) + fld("motifDetail", c.motif === "remplacement" ? "Nom de la personne remplacée" : "Précision du motif (facultatif)");
    else champs += fld("cddDebut", "CDD précédent : début", "date") + fld("cddFin", "CDD précédent : fin", "date") + fld("ancienneteDepuis", "Ancienneté depuis", "date");
    champs += fld("essaiJours", "Période d'essai (jours, 0 = aucune)", "number") + fld("lieu", "Lieu de travail (facultatif)") + fld("miseADisposition", "Renfort possible chez (facultatif)") + fld("signature", "Date de signature", "date");
  } else {
    champs = sel("sous", "Objet de l'avenant", [["renouvellement", "Renouvellement de CDD"], ["duree", "Durée du travail et salaire"], ["promotion", "Promotion / changement de poste"], ["remuneration", "Rémunération"], ["libre", "Autre modification (texte libre)"]]) + fld("numero", "N° d'avenant", "number");
    if (c.sous === "renouvellement") champs += fld("dateContrat", "Date du contrat initial", "date") + fld("ancienTerme", "Terme actuel du CDD", "date") + fld("nouveauTerme", "Nouveau terme", "date") + fld("motifTxt", "Motif du CDD (facultatif)");
    else champs += fld("effet", "Date d'effet", "date");
    if (c.sous === "duree") champs += fld("hebdo", "Nouvelle durée hebdomadaire (h)", "number", 'step="0.01"') + fld("heuresMois", "Heures par mois", "number", 'step="0.01"') + fld("salaire", "Nouveau salaire brut (F)", "number");
    if (c.sous === "promotion") champs += fld("emploi", "Nouvel emploi") + sel("categorie", "Nouvelle catégorie", cats) + fld("heuresMois", "Heures par mois", "number", 'step="0.01"') + fld("salaire", "Nouveau salaire brut (F)", "number") + fld("probatoireMois", "Période probatoire (mois, 0 = aucune)", "number");
    if (c.sous === "remuneration") champs += fld("heuresMois", "Heures par mois", "number", 'step="0.01"') + fld("salaire", "Nouveau salaire brut (F)", "number") + fld("netConvenu", "Net convenu (facultatif)", "number");
    if (c.sous === "remuneration" || c.sous === "libre") champs += `<label style="grid-column:1/-1">Texte ${c.sous === "libre" ? "de la modification" : "complémentaire (facultatif)"}<textarea id="ct_texteLibre" data-ct="texteLibre" rows="4">${esc(c.texteLibre)}</textarea></label>`;
    champs += fld("signature", "Date de signature", "date");
  }
  const hist = (S.docs || []).filter((d) => d.salarie === c.sal);
  v.innerHTML = `<div class="split">
    <div class="panel"><h2>Contrats, avenants et fins de contrat</h2>
      <div class="form">
        <label>Salarié<select id="ct_sal">${(() => { const o = (s) => `<option value="${esc(s.id)}" ${s.id === c.sal ? "selected" : ""}>${esc(s.prenom)} ${esc(s.nom)}</option>`; const a = S.salaries.filter((s) => s.statut === "archive"); return S.salaries.filter((s) => s.statut !== "archive").map(o).join("") + (a.length ? `<optgroup label="Anciens salariés (archivés)">${a.map(o).join("")}</optgroup>` : ""); })()}</select></label>
        <label>Document<select id="ct_type">${[["CDI", "Contrat CDI"], ["CDD", "Contrat CDD"], ["AVENANT", "Avenant"], ["FIN", "Fin de contrat"]].map(([val, l]) => `<option value="${val}" ${c.type === val ? "selected" : ""}>${l}</option>`).join("")}</select></label>
      </div>
      <p class="small muted" style="margin:0">Pour une embauche, créez d'abord la fiche dans l'onglet Salariés (état civil, adresse, n° CAFAT), puis revenez ici.</p>
      <h3>Clauses</h3>
      <div class="form" id="ctForm">${champs}</div>
      <ul class="alerts" id="ctWarn"></ul>
      <label class="check small"><input type="checkbox" id="ct_maj" ${c.majFiche ? "checked" : ""}> ${c.type === "FIN" ? "Inscrire la date et le motif de sortie dans la fiche salarié" : "Mettre à jour la fiche salarié (contrat, horaires, salaire) après l'édition"}</label>
      ${c.type === "FIN" ? `<label class="check small"><input type="checkbox" id="ct_archiver" data-ct="archiver" ${c.archiver !== false ? "checked" : ""}> Archiver le salarié après l'édition (retiré de la liste des salariés ; son dernier bulletin reste calculé jusqu'à la date de sortie)</label>` : ""}
      ${caseSigner()}
      <div class="row"><button class="primary" id="ctWord">${c.type === "FIN" && c.finDoc === "rupture" ? "Télécharger le formulaire CAFAT (PDF)" : "Télécharger en Word"}</button></div>
      <h3>Documents édités pour ce salarié</h3>
      ${hist.length ? `<div class="tbl-wrap"><table><thead><tr><th>Date</th><th>Document</th><th></th></tr></thead><tbody>${hist.map((d) => `<tr><td>${esc(frDate(d.le.slice(0, 10)))}</td><td>${esc(d.libelle)}</td><td><button class="link" data-redo="${esc(d.id)}">Rééditer</button></td></tr>`).join("")}</tbody></table></div>` : `<p class="small muted" style="margin:0">Aucun document édité depuis l'application.</p>`}
    </div>
    <div class="panel"><div class="row"><h2 class="grow">Aperçu</h2><span class="small muted">${c.type === "FIN" && c.finDoc === "rupture" ? "Données reportées sur le formulaire officiel." : "Le fichier Word reprend ce texte, modifiable avant signature."}</span></div><div class="docprev" id="ctPrev"></div></div>
  </div>`;
  $("#ct_sal").onchange = (e) => { const t = S.ct.type, ns = S.salaries.find((x) => x.id === e.target.value); S.ct = initCt(ns); if (t === "FIN") Object.assign(S.ct, initFin(ns), { type: "FIN" }); render(); };
  $("#ct_type").onchange = (e) => { S.ct.type = e.target.value; if (S.ct.type === "FIN") Object.assign(S.ct, initFin(sCt), { type: "FIN" }); if (S.ct.type === "CDD" && !S.ct.essaiJours) S.ct.essaiJours = 0; render(); };
  document.querySelectorAll("[data-ct]").forEach((el) => {
    el.addEventListener(el.tagName === "SELECT" || el.type === "checkbox" ? "change" : "input", () => {
      const k = el.dataset.ct; S.ct[k] = el.type === "checkbox" ? el.checked : el.value;
      if (k === "hebdo") { S.ct.heuresMois = hMois(el.value); const smg = socDoc().smg || 1000.08; S.ct.salaire = Math.round(S.ct.heuresMois * smg); const a = $("#ct_heuresMois"), b = $("#ct_salaire"); if (a) a.value = S.ct.heuresMois; if (b) b.value = S.ct.salaire; }
      if (k === "debut" || k === "fin") { if (S.ct.type === "CDD" && S.ct.debut && S.ct.fin) { const sem = Math.ceil(((new Date(S.ct.fin) - new Date(S.ct.debut)) / 86400000 + 1) / 7); S.ct.essaiJours = Math.min(sem, 14); const e2 = $("#ct_essaiJours"); if (e2) e2.value = S.ct.essaiJours; } }
      if (k === "sous" || k === "motif" || k === "finDoc" || (S.ct.type === "FIN" && k === "sortie")) return render();
      apercuCt();
    });
  });
  $("#ct_maj").onchange = (e) => (S.ct.majFiche = e.target.checked);
  lierCaseSigner(apercuCt);
  $("#ctWord").onclick = editerCt;
  document.querySelectorAll("[data-redo]").forEach((b) => (b.onclick = () => { const d = (S.docs || []).find((x) => x.id === b.dataset.redo); if (d) { S.ct = { ...d.params }; render(); toast("Paramètres du document rechargés."); } }));
  apercuCt();
}
function apercuCt() {
  const { blocs, warn, html } = blocsCt();
  $("#ctPrev").innerHTML = html || DOCX.html(blocs, esc, S.sig && S.signer ? S.sig : null);
  $("#ctWarn").innerHTML = warn.map((w) => `<li>${esc(w)}</li>`).join("");
}
function libelleCt(c, s) {
  const L = { renouvellement: "Avenant de renouvellement de CDD", duree: "Avenant durée du travail et salaire", promotion: "Avenant de promotion", remuneration: "Avenant de rémunération", libre: "Avenant" };
  if (c.type === "FIN") return { certificat: "Certificat de travail", solde: "Reçu pour solde de tout compte", rupture: "Déclaration de rupture CAFAT" }[c.finDoc] + ` (sortie du ${frDate(c.sortie)})`;
  return c.type === "AVENANT" ? `${L[c.sous]} n°${c.numero}` : `${c.type} ${Number(c.hebdo) < 39 ? "temps partiel" : "temps complet"} du ${frDate(c.debut)}`;
}
async function editerCt() {
  const { blocs, s, p } = blocsCt(); if (!s) return;
  const c = S.ct; const lib = libelleCt(c, s);
  if (c.type === "FIN") return editerFin(c, s, lib);
  try {
    const buf = await DOCX.build(blocs, true, sigDocx());
    const nomF = `${lib.replace(/[^\w\- ]+/g, "").replace(/\s+/g, "_")}_${s.nom}_${s.prenom}.docx`.normalize("NFD").replace(/[̀-ͯ]/g, "");
    await enregistrerFichier(nomF, buf);
    await S.db.collection("documents").add({ societe: S.soc, salarie: s.id, libelle: lib, le: new Date().toISOString(), params: { ...c } });
    if (c.majFiche) {
      const m = {};
      if (c.type !== "AVENANT") Object.assign(m, { finEssai: p.essaiJours ? p.finEssai : null, statut: "actif", contrat: c.type, entree: c.cddDebut || c.debut, sortie: c.type === "CDD" ? c.fin || null : null, hebdo: p.hebdo, heuresMois: p.heuresMois, base: p.salaire, emploi: c.emploi, qualif: "Catégorie " + ROM[p.categorie], ancienneteDepuis: c.type === "CDI" ? (c.ancienneteDepuis || null) : (s.ancienneteDepuis || null) });
      else if (c.sous === "renouvellement") m.sortie = c.nouveauTerme || s.sortie;
      else if (c.sous === "duree") Object.assign(m, { hebdo: p.hebdo, heuresMois: p.heuresMois, base: p.salaire });
      else if (c.sous === "promotion") Object.assign(m, { emploi: c.emploi, qualif: "Catégorie " + ROM[p.categorie], heuresMois: p.heuresMois, base: p.salaire });
      else if (c.sous === "remuneration") Object.assign(m, { heuresMois: p.heuresMois, base: p.salaire });
      if (Object.keys(m).length) { await S.db.doc("salaries/" + s.id).update(m); toast("Document enregistré et fiche salarié mise à jour."); }
    } else toast("Document enregistré dans l'historique.");
  } catch (e) { toast("Édition impossible : " + (e.message || e.code)); }
}

/* ---- Fin de contrat : certificat de travail, solde de tout compte, déclaration de rupture CAFAT ---- */
const MOTIFS_FIN = [["fin_cdd", "Fin de CDD"], ["demission", "Démission"], ["essai", "Rupture de la période d'essai"], ["licenciement", "Licenciement"], ["rc_employeur", "Rupture conventionnelle (initiative employeur)"], ["rc_salarie", "Rupture conventionnelle (initiative salarié)"], ["autre", "Autre motif"]];
const DIPLOMES = [["1", "1 - Aucun diplôme"], ["2", "2 - BEPC"], ["3", "3 - CAP ou BEP"], ["4", "4 - Bac"], ["5", "5 - Bac +2"], ["6", "6 - Bac +3 / +4"], ["7", "7 - Bac +5 et plus"]];
function initFin(s) {
  if (!s) return {};
  const emp = `${s.emploi || "Employé(e) polyvalent(e)"}${s.qualif ? " - " + s.qualif : ""}`;
  return { finDoc: "certificat", sortie: s.sortie || today(), dateDoc: today(), emplois: emp, motifFin: s.motifSortie || (s.contrat === "CDD" ? "fin_cdd" : "demission"),
    diplome: s.diplome || "1", natureEmploi: Number(s.hebdo || 39) < 39 ? "2" : "1", classification: String(CAFAT.codeClassification(s)), metier: s.emploi || "", nomMarital: s.nomMarital || "",
    etranger: !!(s.nationalite && !/fran/i.test(s.nationalite)), cessation: false, signataire: "", majFiche: true };
}
function champsFin(c, s, fld, sel) {
  if (c.finDoc == null) Object.assign(c, initFin(s));
  let h = sel("finDoc", "Document", [["certificat", "Certificat de travail (Word)"], ["solde", "Reçu pour solde de tout compte (Word)"], ["rupture", "Déclaration de rupture à la CAFAT (PDF)"]])
    + fld("sortie", "Dernier jour du contrat", "date") + fld("dateDoc", "Date du document", "date");
  if (c.finDoc === "certificat") h += `<label style="grid-column:1/-1">Emplois occupés (un par ligne, avec les périodes si plusieurs)<textarea id="ct_emplois" data-ct="emplois" rows="3">${esc(c.emplois)}</textarea></label>`;
  if (c.finDoc === "rupture") {
    h += sel("motifFin", "Motif de la rupture", MOTIFS_FIN) + fld("metier", "Métier exercé") + sel("diplome", "Plus haut diplôme", DIPLOMES)
      + sel("natureEmploi", "Nature de l'emploi", [["1", "1 - Temps complet"], ["2", "2 - Temps partiel"], ["3", "3 - Intermittent (saisonnier)"]])
      + sel("classification", "Classification", [["1", "1 - Non précisé"], ["2", "2 - Manœuvre"], ["3", "3 - Ouvrier qualifié"], ["4", "4 - Employé"], ["5", "5 - Technicien"], ["6", "6 - Agent de maîtrise"], ["7", "7 - Ingénieur / Cadre"]])
      + fld("nomMarital", "Nom marital (facultatif)") + fld("signataire", "Nom et qualité du signataire")
      + `<label class="check"><input type="checkbox" id="ct_etranger" data-ct="etranger" ${c.etranger ? "checked" : ""}> Nationalité étrangère</label>`
      + `<label class="check"><input type="checkbox" id="ct_cessation" data-ct="cessation" ${c.cessation ? "checked" : ""}> Cessation d'activité de l'entreprise</label>`;
  }
  if (c.finDoc === "solde") h += `<p class="small muted" style="grid-column:1/-1;margin:0">Le détail des sommes est repris du bulletin du mois de sortie (clôturé, sinon calculé). Vérifiez ce bulletin avant de faire signer.</p>`;
  return h;
}
S.cloCache = {};
function bulletinSortie(s, sortie) {
  const mois = (sortie || "").slice(0, 7); if (!mois) return { b: null, source: "Indiquez la date de sortie." };
  if (mois === S.mois) {
    if (S.cloture && S.cloture.bulletins) { const x = S.cloture.bulletins.find((r) => r.s.id === s.id); return x ? { b: x.b, source: `bulletin clôturé de ${moisLib(mois).toLowerCase()}` } : { b: null, source: `Le salarié n'est pas dans la clôture de ${moisLib(mois).toLowerCase()}.` }; }
    return { b: calculer({ ...s, sortie }), source: `bulletin de ${moisLib(mois).toLowerCase()} calculé (mois non clôturé)` };
  }
  const key = `${S.soc}_${mois}`;
  if (!(key in S.cloCache)) { S.cloCache[key] = undefined; S.db.doc("clotures/" + key).get().then((d) => { S.cloCache[key] = d.exists ? d.data() : null; if (S.tab === "contrats") render(); }).catch(() => { S.cloCache[key] = null; }); return { b: null, source: "Chargement du bulletin…" }; }
  const clo = S.cloCache[key];
  if (clo === undefined) return { b: null, source: "Chargement du bulletin…" };
  const x = clo && (clo.bulletins || []).find((r) => r.s.id === s.id);
  return x ? { b: x.b, source: `bulletin clôturé de ${moisLib(mois).toLowerCase()}` } : { b: null, source: `Aucun bulletin pour ${moisLib(mois).toLowerCase()} : sélectionnez ce mois en haut de page pour le calculer, ou clôturez-le.` };
}
function donneesRupture(soc, s, c) {
  return { ridet: soc.ridet, ape: soc.ape, denomination: soc.nom, activite: soc.activite || "Restauration de type rapide", cessation: !!c.cessation,
    assure: s.cafat, nom: s.nom, nomMarital: c.nomMarital, prenoms: s.prenom, naissance: s.naissance, lieuNaissance: s.lieuNaissance, etranger: !!c.etranger,
    dateRupture: c.sortie, metier: c.metier || s.emploi, diplome: c.diplome, natureEmploi: c.natureEmploi, classification: c.classification,
    contrat: s.contrat === "CDD" ? "CDD" : "CDI", motif: c.motifFin, dateDoc: c.dateDoc, signataire: c.signataire || `${(soc.representant || "").replace(/^(Monsieur|Madame)\s+/, "")}, ${soc.qualiteRep || "gérant"}` };
}
function blocsFin(soc, s, p) {
  const c = S.ct; const warn = [];
  if (!c.sortie) warn.push("Indiquez le dernier jour du contrat.");
  if (s.entree && c.sortie && c.sortie < s.entree) warn.push("La date de sortie est antérieure à la date d'entrée.");
  if (c.finDoc === "certificat") return { blocs: CONTRATS.certificat(soc, s, { sortie: c.sortie, emplois: c.emplois, dateDoc: c.dateDoc }), warn, s, p };
  if (c.finDoc === "solde") {
    const { b, source } = bulletinSortie(s, c.sortie);
    if (!b) warn.push(source); else warn.push("Montants repris du " + source + ".");
    if (b && s.contrat !== "CDD") warn.push("CDI : ajoutez au bulletin de sortie (ajustements du mois) l'indemnité compensatrice de congés payés, et le cas échéant le préavis et l'indemnité de licenciement, avant d'éditer le reçu.");
    return { blocs: CONTRATS.solde(soc, s, { sortie: c.sortie, dateDoc: c.dateDoc, bulletin: b }), warn, s, p };
  }
  const d = donneesRupture(soc, s, c);
  if (!s.cafat || /cours/i.test(s.cafat)) warn.push("Numéro d'assuré CAFAT manquant dans la fiche salarié.");
  if (!s.naissance || !s.lieuNaissance) warn.push("Date ou lieu de naissance manquant dans la fiche salarié.");
  if (!soc.ridet) warn.push("RIDET de la société manquant (onglet Société).");
  warn.push("À transmettre à la CAFAT dans les 48 heures suivant la rupture (art. R.421-6), en ligne sur l'espace Pro ou avec ce formulaire.");
  const L = [["RIDET / APE", `${d.ridet || "—"} / ${d.ape || "—"}`], ["Employeur", d.denomination], ["Activité", d.activite], ["N° assuré", d.assure || "—"], ["Salarié", `${d.nom} ${d.prenoms}${d.nomMarital ? " (ép. " + d.nomMarital + ")" : ""}`],
    ["Né(e) le", `${frDate(d.naissance)} à ${d.lieuNaissance || "—"}`], ["Nationalité", d.etranger ? "Étrangère" : "Française"], ["Date de rupture", frDate(d.dateRupture)], ["Métier", d.metier],
    ["Diplôme / nature / classification", `${d.diplome} / ${d.natureEmploi} / ${d.classification}`], ["Contrat", d.contrat], ["Motif", (MOTIFS_FIN.find((m) => m[0] === d.motif) || [, ""])[1]], ["Fait le", frDate(d.dateDoc) + " — " + d.signataire]];
  const html = `<div class="doc-title">DÉCLARATION DE RUPTURE DU CONTRAT DE TRAVAIL</div><table class="doc-tbl">${L.map(([k, v2]) => `<tr><td>${esc(k)}</td><td>${esc(v2)}</td></tr>`).join("")}</table><p class="small muted">Le PDF est le formulaire officiel CAFAT, rempli case par case. Relisez-le, signez-le et apposez le cachet.</p>`;
  return { blocs: [], html, warn, s, p, d };
}
async function chargerModele(nom) {
  const r = await fetch("formulaires/" + nom); if (!r.ok) throw new Error("formulaire " + nom + " introuvable");
  return r.arrayBuffer();
}
const nomFichier = (x) => x.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w\- .]+/g, "").replace(/\s+/g, "_");
async function editerFin(c, s, lib) {
  const soc = socDoc();
  try {
    if (c.finDoc === "rupture") {
      const out = await CAFAT.remplirRupture(await chargerModele("cafat-rupture.pdf"), { ...donneesRupture(soc, s, c), signature: sigOctets() });
      await enregistrerFichier(nomFichier(`Declaration_rupture_CAFAT_${s.nom}_${s.prenom}.pdf`), new Blob([out], { type: "application/pdf" }));
    } else {
      const { blocs, warn } = blocsFin(soc, s, {});
      if (c.finDoc === "solde" && !blocs.find((b) => b.t === "tbl" && b.rows.length > 1)) { toast(warn[0] || "Bulletin de sortie introuvable."); return; }
      const buf = await DOCX.build(blocs, false, sigDocx());
      await enregistrerFichier(nomFichier(`${c.finDoc === "solde" ? "Solde_de_tout_compte" : "Certificat_de_travail"}_${s.nom}_${s.prenom}.docx`), buf);
    }
    await S.db.collection("documents").add({ societe: S.soc, salarie: s.id, libelle: lib, le: new Date().toISOString(), params: { ...c } });
    const archiver = c.archiver !== false && c.sortie && s.statut !== "archive";
    if ((c.majFiche && c.sortie && (s.sortie !== c.sortie || (c.finDoc === "rupture" && s.motifSortie !== c.motifFin))) || archiver) {
      const m = { sortie: c.sortie }; if (c.finDoc === "rupture") m.motifSortie = c.motifFin;
      if (archiver) Object.assign(m, { statut: "archive", archiveLe: new Date().toISOString() });
      await S.db.doc("salaries/" + s.id).update(m); toast(archiver ? "Document enregistré ; salarié archivé (retiré de la liste des salariés)." : "Document enregistré, date de sortie inscrite dans la fiche.");
    } else toast("Document enregistré dans l'historique.");
  } catch (e) { toast("Édition impossible : " + (e.message || e.code)); }
}

/* ---- Déclarations CAFAT (gérant) ---- */
S.cf = null; S.cfData = {};
function renderCafat(v) {
  const soc = socDoc();
  if (!S.cf) { const { annee, t } = CAFAT.trimestreDe(S.mois); S.cf = { annee, t, complementaire: false, proratisation: false }; }
  const { annee, t } = S.cf; const key = `${S.soc}_${annee}-T${t}`;
  const mois = CAFAT.moisDuTrimestre(annee, t);
  let dat = S.cfData[key];
  if (!dat) {
    S.cfData[key] = { charge: true };
    Promise.all([...mois.map((m) => S.db.doc(`clotures/${S.soc}_${m}`).get()), S.db.doc(`documents/dnt_${key}`).get()]).then((rs) => {
      const clotures = {}; rs.slice(0, 3).forEach((d, i) => { if (d.exists) clotures[mois[i]] = d.data().bulletins || []; });
      const dd = rs[3].exists ? rs[3].data() : {};
      S.cfData[key] = { clotures, reprises: dd.reprises || {}, enregistre: dd.le || null, paiement: dd.paiement || null };
      if (S.tab === "cafat") render();
    }).catch((e) => { S.cfData[key] = { erreur: e.message || String(e) }; if (S.tab === "cafat") render(); });
    dat = S.cfData[key];
  }
  const trims = []; for (let y = annee + 1; y >= annee - 2; y--) for (let q = 4; q >= 1; q--) trims.push([y, q]);
  const tete = `<div class="row"><h2 class="grow">Déclaration nominative trimestrielle (DNT)</h2>
    <label class="row small">Trimestre <select id="cf_trim">${trims.map(([y, q]) => `<option value="${y}-${q}" ${y === annee && q === t ? "selected" : ""}>${q}${q === 1 ? "er" : "e"} trimestre ${y}</option>`).join("")}</select></label></div>`;
  const immat = `<div class="panel"><h2>Fiche d'immatriculation employeur</h2>
    <p class="small" style="margin:0">Pour une société qui embauche son premier salarié et n'a pas encore de numéro employeur CAFAT (par exemple PALLAS). Le formulaire officiel est pré-rempli avec les paramètres de l'onglet Société ; joignez l'extrait Kbis, les statuts et l'avis RIDET.</p>
    <ul class="alerts">${[!soc.ridet && "RIDET manquant", !soc.activite && "activité principale non renseignée", !soc.commune && "commune du siège non renseignée"].filter(Boolean).map((x) => `<li>${esc(x)} (onglet Société)</li>`).join("")}</ul>
    <div class="row"><button id="cf_immat">Télécharger la fiche d'immatriculation (PDF)</button>${soc.cafat ? `<span class="small muted">Cette société a déjà le n° employeur ${esc(soc.cafat)}.</span>` : ""}</div></div>`;
  if (dat.charge || dat.erreur) { v.innerHTML = `<div class="panel">${tete}<p class="muted">${dat.erreur ? "Lecture impossible : " + esc(dat.erreur) : "Chargement des clôtures du trimestre…"}</p></div>${immat}`; lierCafat(v, key); return; }
  const fiches = S.salaries;
  const { debut, fin } = CAFAT.bornes(annee, t);
  const reprises = dat.reprises;
  const dnt = CAFAT.calculDNT(soc, annee, t, dat.clotures, fiches, reprises);
  const actifs = fiches.filter((s) => s.statut !== "futur" && (!s.entree || s.entree <= fin) && (!s.sortie || s.sortie >= debut));
  const ids = [...new Set([...actifs.map((s) => s.id), ...dnt.lignes.map((l) => l.id)])];
  const clo = {}; for (const m of mois) for (const { s, b } of dat.clotures[m] || []) { const e = clo[s.id] || (clo[s.id] = { brut: 0, heures: 0, n: 0 }); e.brut += b.brut; e.heures += CAFAT.heuresBulletin(b); e.n++; }
  const nomDe = (id) => { const s = fiches.find((x) => x.id === id); return s ? `${s.prenom} ${s.nom}` : id; };
  const lig = (id) => dnt.lignes.find((l) => l.id === id);
  const fmH = (x) => (Math.round((x || 0) * 100) / 100).toLocaleString("fr-FR");
  const enCours = new Date().toISOString().slice(0, 10) <= dnt.limite;
  /* Montant à payer : définitif si les 3 mois sont clôturés, sinon estimé d'après les plannings des mois non clôturés */
  const avecRp = Object.values(reprises).some((x) => Number(x.brut));
  const est = { ...dat.clotures }, detailM = []; let estPret = true;
  for (const m of mois) {
    if (dat.clotures[m]) { detailM.push({ m, txt: "clôturé", brut: dat.clotures[m].reduce((a, x) => a + x.b.brut, 0) }); continue; }
    if (avecRp) { detailM.push({ m, txt: "reprise saisie", brut: null }); continue; }
    const r = bulletinsDuMois(m, () => { if (S.tab === "cafat") render(); });
    if (!r.pret) { estPret = false; continue; }
    est[m] = r.liste;
    if (!detailM.find((x) => x.m === m)) detailM.push({ m, txt: !r.planning ? "estimé sur les salaires de base (pas de planning)" : r.nbBase ? `estimé d'après le planning (${r.nbBase} salarié${r.nbBase > 1 ? "s" : ""} pas encore au planning : salaire de base)` : "estimé d'après le planning", brut: r.liste.reduce((a, x) => a + x.b.brut, 0), estime: true });
    else Object.assign(detailM.find((x) => x.m === m), { brut: r.liste.reduce((a, x) => a + x.b.brut, 0), estime: true });
  }
  const dntE = CAFAT.calculDNT(soc, annee, t, est, fiches, reprises);
  const definitif = !dnt.moisManquants.length || avecRp;
  const pay = dat.paiement, jRest = Math.round((new Date(dnt.limite) - new Date(today())) / 86400000);
  const blocPay = `<div class="panel" style="border-left:4px solid ${pay ? "var(--ok)" : jRest < 0 ? "var(--bad)" : jRest <= 15 ? "var(--warn)" : "var(--line)"}">
    <div class="row"><h2 class="grow">CAFAT à régler · ${t}${t === 1 ? "er" : "e"} trimestre ${annee}</h2>${pay ? `<span class="chip ok">Payée le ${frDate(pay.le)}</span>` : jRest < 0 ? `<span class="chip bad">En retard de ${-jRest} j</span>` : `<span class="chip ${jRest <= 15 ? "warn" : "info"}">À payer avant le ${frDate(dnt.limite)} · J-${jRest}</span>`}</div>
    <div class="kpis">
      <div class="kpi"><b>${estPret ? F(definitif ? dnt.total : dntE.total) : "…"} F</b><span>${definitif ? "Montant définitif (mois clôturés)" : "Montant estimé à ce jour"}</span></div>
      <div class="kpi"><b>${estPret ? F(definitif ? dnt.totalBrut : dntE.totalBrut) : "…"} F</b><span>Masse salariale brute du trimestre</span></div>
      <div class="kpi"><b>${frDate(dnt.limite)}</b><span>Date limite de déclaration et de paiement</span></div>
    </div>
    <p class="small" style="margin:0">${detailM.map((x) => `${moisLib(x.m).toLowerCase()} : ${x.txt}${x.brut ? ` (brut ${F(x.brut)} F)` : ""}`).join(" · ")}</p>
    ${!definitif ? `<p class="small muted" style="margin:0">L'estimation se met à jour à chaque modification des plannings. Elle devient définitive quand les trois mois sont clôturés.</p>` : ""}
    <div class="row" style="align-items:end;gap:10px;flex-wrap:wrap">
      <label class="check" style="margin:0"><input type="checkbox" id="cf_paye" ${pay ? "checked" : ""}> <b>Payée</b></label>
      <label class="small">Le<input type="date" id="cf_pay_le" value="${esc(pay ? pay.le : today())}" ${pay ? "disabled" : ""}></label>
      <label class="small">Montant (F)<input id="cf_pay_mt" class="mt" inputmode="numeric" value="${fmtMt(pay ? pay.montant : (definitif ? dnt.total : dntE.total))}" ${pay ? "disabled" : ""} style="width:9em"></label>
      <label class="small">Mode<select id="cf_pay_mode" ${pay ? "disabled" : ""}>${["Prélèvement", "Virement", "Carte", "Chèque"].map((m) => `<option ${pay && pay.mode === m ? "selected" : ""}>${m}</option>`).join("")}</select></label>
      ${pay && pay.par ? `<span class="small muted">noté par ${esc(pay.par)}</span>` : ""}
      ${pay && Math.abs(num(pay.montant) - dnt.total) > 1 && definitif ? `<span class="chip warn">écart de ${F(dnt.total - num(pay.montant))} F avec le montant définitif</span>` : ""}
    </div>
  </div>`;
  v.innerHTML = `${blocPay}<div class="panel">${tete}
    <p class="small" style="margin:0">Période du ${frDate(debut)} au ${frDate(fin)} · à déclarer et payer au plus tard le <b>${frDate(dnt.limite)}</b>${enCours ? "" : ' <span class="chip">échéance passée</span>'} · mois clôturés : ${dnt.moisPresents.map((m) => moisLib(m).toLowerCase()).join(", ") || "aucun"}.</p>
    <p class="small muted" style="margin:0">${soc.cafat ? "Employeur immatriculé : la DNT se déclare et se paie en ligne sur l'espace Pro de la CAFAT. Reportez-y les montants ci-dessous ; le formulaire papier pré-rempli sert de brouillon ou de secours." : "Pas encore de numéro employeur : faites d'abord l'immatriculation (plus bas), puis utilisez le formulaire papier pré-rempli."}</p>
    <h3>Salariés</h3>
    <div class="tbl-wrap"><table><thead><tr><th>Salarié</th><th>N° assuré</th><th class="num">Brut clôturé</th><th class="num">Heures clôturées</th><th class="num">Reprise brut</th><th class="num">Reprise heures</th><th class="num">Brut déclaré</th><th class="num">Heures</th><th>Embauche</th><th>Rupture</th></tr></thead><tbody>
    ${ids.map((id) => { const l = lig(id); const c = clo[id] || { brut: 0, heures: 0 }; const rp = reprises[id] || {};
      return `<tr><td>${esc(nomDe(id))}</td><td>${l && l.assure ? esc(l.assure) : '<span class="chip">manquant</span>'}</td><td class="num">${F(c.brut)}</td><td class="num">${fmH(c.heures)}</td>
      <td class="num"><input class="cf-rp" id="rpb_${esc(id)}" data-id="${esc(id)}" data-f="brut" type="number" value="${esc(rp.brut ?? "")}" aria-label="Reprise brut" style="width:8em"></td>
      <td class="num"><input class="cf-rp" id="rph_${esc(id)}" data-id="${esc(id)}" data-f="heures" type="number" step="0.01" value="${esc(rp.heures ?? "")}" aria-label="Reprise heures" style="width:6em"></td>
      <td class="num"><b>${F(l ? l.brut : 0)}</b></td><td class="num">${fmH(l ? l.heures : 0)}</td><td>${esc(frDate(l && l.embauche))}</td><td>${esc(frDate(l && l.rupture))}</td></tr>`; }).join("") || `<tr><td colspan="10" class="muted">Aucun salarié sur ce trimestre.</td></tr>`}
    <tr><td><b>Total</b></td><td></td><td></td><td></td><td></td><td></td><td class="num"><b>${F(dnt.totalBrut)}</b></td><td></td><td></td><td></td></tr>
    </tbody></table></div>
    <div class="row"><span class="small muted grow">« Reprise » : brut et heures des mois du trimestre payés hors de l'application (ancien logiciel), à ajouter aux mois clôturés.${dat.enregistre ? " Dernier enregistrement : " + esc(frDate(dat.enregistre.slice(0, 10))) + "." : ""}</span><button id="cf_saveRp">Enregistrer les reprises</button></div>
    <h3>Décompte des cotisations</h3>
    <div class="tbl-wrap"><table><thead><tr><th>Poste</th><th class="num">Assiette</th><th class="num">Taux %</th><th class="num">Montant (F)</th></tr></thead><tbody>
    ${dnt.postes.filter((x) => x.k !== "ruamm2" || x.assiette).map((x) => `<tr><td>${esc(x.lib)}</td><td class="num">${F(x.assiette)}</td><td class="num">${x.taux == null ? "?" : esc(String(x.taux).replace(".", ","))}</td><td class="num">${x.montant == null ? "—" : F(x.montant)}</td></tr>`).join("")}
    <tr><td><b>Total à payer</b></td><td></td><td></td><td class="num"><b>${F(dnt.total)}</b></td></tr></tbody></table></div>
    <ul class="alerts">${dnt.alertes.map((a) => `<li>${esc(a)}</li>`).join("")}</ul>
    <div class="row">
      <label class="check small"><input type="checkbox" id="cf_compl" ${S.cf.complementaire ? "checked" : ""}> Déclaration complémentaire</label>
      <label class="check small"><input type="checkbox" id="cf_prorat" ${S.cf.proratisation ? "checked" : ""}> Reporter les assiettes plafonnées par salarié (proratisation)</label>
      ${caseSigner()}<span class="grow"></span><button id="cf_xlsx">Récapitulatif Excel</button><button class="primary" id="cf_pdf">Formulaire DNT pré-rempli (PDF)</button></div>
    <p class="small muted" style="margin:0">Taux appliqués : ceux de l'onglet Société (taux DNT et accident du travail). Les assiettes sont plafonnées au trimestre (3 × plafond mensuel).</p>
  </div>${immat}`;
  lierCafat(v, key, dnt);
}
function lierCafat(v, key, dnt) {
  const soc = socDoc();
  $("#cf_trim").onchange = (e) => { const [y, q] = e.target.value.split("-").map(Number); S.cf.annee = y; S.cf.t = q; render(); };
  $("#cf_immat").onclick = async () => {
    try {
      const adr = (soc.adresse || "").split("\n").map((x) => x.trim()).filter(Boolean);
      const out = await CAFAT.remplirImmat(await chargerModele("cafat-immatriculation.pdf"), { forme: soc.forme, denomination: soc.nom, sigle: soc.sigle, activite: soc.activite, siege: soc.siege || adr[0] || "", correspondance: soc.correspondance || "", bp: soc.bp, cp: soc.cp, commune: soc.commune, tel: soc.tel, mobile: soc.mobile, email: soc.email, ridet: soc.ridet, rc: soc.rc, ape: soc.ape, localisation: soc.localisation || "", dateDoc: today(), signataire: `${(soc.representant || "").replace(/^(Monsieur|Madame)\s+/, "")}, ${soc.qualiteRep || "gérant"}`, signature: sigOctets() });
      await enregistrerFichier(nomFichier(`Immatriculation_CAFAT_${soc.nom}.pdf`), new Blob([out], { type: "application/pdf" }));
    } catch (e) { toast("Édition impossible : " + e.message); }
  };
  if (!dnt) return;
  const dat = S.cfData[key];
  v.querySelectorAll(".cf-rp").forEach((i) => (i.onchange = () => { const r = dat.reprises[i.dataset.id] || (dat.reprises[i.dataset.id] = {}); r[i.dataset.f] = i.value === "" ? null : Number(i.value); render(); }));
  $("#cf_saveRp").onclick = async () => {
    const rp = {}; for (const [id, r] of Object.entries(dat.reprises)) if (Number(r.brut) || Number(r.heures)) rp[id] = { brut: Number(r.brut) || 0, heures: Number(r.heures) || 0 };
    try { const le = new Date().toISOString(); await S.db.doc(`documents/dnt_${key}`).set({ societe: S.soc, type: "dnt", trimestre: key.split("_").pop(), reprises: rp, le, paiement: dat.paiement || null }); dat.enregistre = le; toast("Reprises enregistrées."); render(); }
    catch (e) { toast("Enregistrement refusé : " + (e.message || e.code)); }
  };
  const cp = $("#cf_paye");
  if (cp) cp.onchange = async () => {
    const paiement = cp.checked ? { le: $("#cf_pay_le").value || today(), montant: num($("#cf_pay_mt").value), mode: $("#cf_pay_mode").value, par: S.profil.nom || "", saisiLe: new Date().toISOString() } : null;
    if (cp.checked && !paiement.montant) { cp.checked = false; toast("Indiquez le montant payé."); return; }
    const rp = {}; for (const [id, r] of Object.entries(dat.reprises || {})) if (Number(r.brut) || Number(r.heures)) rp[id] = { brut: Number(r.brut) || 0, heures: Number(r.heures) || 0 };
    try { await S.db.doc(`documents/dnt_${key}`).set({ societe: S.soc, type: "dnt", trimestre: key.split("_").pop(), reprises: rp, le: dat.enregistre || new Date().toISOString(), paiement }); dat.paiement = paiement; toast(paiement ? "Paiement CAFAT noté." : "Paiement CAFAT retiré."); render(); }
    catch (e) { cp.checked = !cp.checked; toast("Enregistrement impossible : " + (e.message || e.code)); }
  };
  $("#cf_compl").onchange = (e) => (S.cf.complementaire = e.target.checked);
  lierCaseSigner();
  $("#cf_prorat").onchange = (e) => (S.cf.proratisation = e.target.checked);
  $("#cf_pdf").onclick = async () => {
    try {
      const out = await CAFAT.remplirDNT(await chargerModele("cafat-dnt.pdf"), { ...dnt, compte: soc.cafat, ridet: soc.ridet, denomination: soc.nom, communeCode: soc.communeCode || "", et: soc.etablissement || String(soc.ridet || "").replace(/\D/g, "").slice(7, 10), codeCotisation: soc.codeCotisation || "", secteur: soc.secteur || "", dateDoc: today(), complementaire: S.cf.complementaire, proratisation: S.cf.proratisation, signature: sigOctets() });
      await enregistrerFichier(nomFichier(`DNT_${soc.nom}_${dnt.annee}-T${dnt.t}.pdf`), new Blob([out], { type: "application/pdf" }));
    } catch (e) { toast("Édition impossible : " + e.message); }
  };
  $("#cf_xlsx").onclick = () => {
    const rows = dnt.lignes.map((l) => ({ "N° assuré": l.assure, Nom: l.nom, Prénoms: l.prenoms, Heures: l.heures, "Rémunération brute": l.brut, "Assiette RUAMM T1": l.ruamm1, "Assiette RUAMM T2": l.ruamm2, "Assiette retraite": l.retraite, "Assiette autres régimes": l.autres, "Assiette FSH": l.fsh, Embauche: frDate(l.embauche), Rupture: frDate(l.rupture) }));
    const dec = dnt.postes.map((x) => ({ Poste: x.lib, Assiette: x.assiette, "Taux %": x.taux, Montant: x.montant }));
    dec.push({ Poste: "TOTAL", Montant: dnt.total }, {}, { Poste: "Date limite", Assiette: frDate(dnt.limite) });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), "Salariés");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(dec), "Décompte");
    enregistrerFichier(nomFichier(`DNT_${soc.nom}_${dnt.annee}-T${dnt.t}.xlsx`), XLSX.write(wb, { type: "array", bookType: "xlsx" }));
  };
}

/* ---- Pièces d'identité et justificatifs (stockage privé Supabase, gérant uniquement) ---- */
const TYPES_PIECES = ["Contrat signé", "Avenant signé", "Carte d'identité", "Passeport", "Titre de séjour", "Permis de conduire", "Carte CAFAT", "RIB", "Diplôme", "Autre"];
const BUCKET = "pieces";
function blocPieces(s) {
  const pcs = (s.pieces || []).slice().sort((a, b) => (b.ajoute || "").localeCompare(a.ajoute || ""));
  const auj = today();
  return `<h3>Pièces d'identité et justificatifs</h3>
  <div class="tbl-wrap"><table><thead><tr><th>Type</th><th>Fichier</th><th>Expire le</th><th>Ajouté le</th><th></th></tr></thead><tbody>
  ${pcs.map((p) => `<tr><td>${esc(p.type)}</td><td class="small">${esc(p.nom)}</td><td>${p.expire ? esc(frDate(p.expire)) + (p.expire < auj ? ' <span class="chip">expirée</span>' : "") : ""}</td><td>${esc(frDate((p.ajoute || "").slice(0, 10)))}</td>
    <td class="row" style="gap:6px;flex-wrap:nowrap"><button class="link" data-voir="${esc(p.chemin)}">Ouvrir</button><button class="link" data-suppr="${esc(p.chemin)}">Supprimer</button></td></tr>`).join("") || `<tr><td colspan="5" class="muted">Aucune pièce jointe.</td></tr>`}
  </tbody></table></div>
  <div class="form" id="pcForm">
    <label>Type de pièce<select id="pc_type">${TYPES_PIECES.map((t) => `<option>${esc(t)}</option>`).join("")}</select></label>
    <label>Date d'expiration (facultatif)<input id="pc_exp" type="date"></label>
    <label style="grid-column:1/-1">Fichier (photo ou PDF, 10 Mo maximum ; recto et verso possibles)<input id="pc_fic" type="file" accept="image/*,application/pdf" multiple></label>
  </div>
  <div class="row"><button id="pc_add">Joindre</button><span class="small muted grow">Fichiers stockés dans un espace privé, visibles par le gérant seulement (pas par les responsables).</span></div>`;
}
const MIME_OK = /^(image\/(jpeg|png|heic|heif|webp)|application\/pdf)$/;
function lierPieces(s) {
  const add = $("#pc_add"); if (!add) return;
  add.onclick = async () => {
    const files = [...$("#pc_fic").files]; if (!files.length) { toast("Choisissez un fichier."); return; }
    const type = $("#pc_type").value, expire = $("#pc_exp").value || null;
    const ajouts = [];
    add.disabled = true; add.textContent = "Envoi…";
    try {
      for (const f of files) {
        const mime = f.type || (/\.pdf$/i.test(f.name) ? "application/pdf" : /\.hei[cf]$/i.test(f.name) ? "image/heic" : "");
        if (!MIME_OK.test(mime)) throw new Error(`${f.name} : format non accepté (photo JPEG/PNG/HEIC ou PDF)`);
        if (f.size > 10 * 1024 * 1024) throw new Error(`${f.name} : fichier trop lourd (10 Mo maximum)`);
        const propre = f.name.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w.\-]+/g, "_").slice(-80);
        const chemin = `${S.soc}/${s.id}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${propre}`;
        const { error } = await S.sb.storage.from(BUCKET).upload(chemin, f, { contentType: mime, upsert: false });
        if (error) throw error;
        ajouts.push({ chemin, nom: f.name, type, expire, taille: f.size, mime, ajoute: new Date().toISOString() });
      }
    } catch (e) { toast("Envoi impossible : " + (e.message || e.error || e)); }
    if (ajouts.length) {
      try { await S.db.doc("salaries/" + s.id).update({ pieces: [...(s.pieces || []), ...ajouts] }); toast(ajouts.length > 1 ? `${ajouts.length} pièces jointes.` : "Pièce jointe."); }
      catch (e) { toast("Fiche non mise à jour : " + (e.message || e.code)); }
    }
    add.disabled = false; add.textContent = "Joindre";
  };
  document.querySelectorAll("[data-voir]").forEach((b) => (b.onclick = async () => {
    const w = window.open("", "_blank");
    try {
      const { data, error } = await S.sb.storage.from(BUCKET).createSignedUrl(b.dataset.voir, 120);
      if (error) throw error;
      if (w) w.location = data.signedUrl; else location.assign(data.signedUrl);
    } catch (e) { if (w) w.close(); toast("Ouverture impossible : " + (e.message || e)); }
  }));
  document.querySelectorAll("[data-suppr]").forEach((b) => (b.onclick = async () => {
    const p = (s.pieces || []).find((x) => x.chemin === b.dataset.suppr); if (!p) return;
    if (b.dataset.ok !== "1") { b.dataset.ok = "1"; b.textContent = "Confirmer ?"; setTimeout(() => { b.dataset.ok = ""; b.textContent = "Supprimer"; }, 4000); return; }
    try {
      const { error } = await S.sb.storage.from(BUCKET).remove([p.chemin]); if (error) throw error;
      await S.db.doc("salaries/" + s.id).update({ pieces: (s.pieces || []).filter((x) => x.chemin !== p.chemin) });
      toast("Pièce supprimée.");
    } catch (e) { toast("Suppression impossible : " + (e.message || e)); }
  }));
}

/* ---- Archives de la société (stockage privé, gérants uniquement) ---- */
async function renderArchives(v) {
  const box = document.createElement("div"); box.className = "panel"; box.style.marginTop = "12px";
  box.innerHTML = `<h2>Archives de ${esc(socDoc().nom)}</h2><p class="small muted" style="margin:0">Bulletins, livres de paie, registres, déclarations, sauvegardes de l'ancien prestataire… Fichiers stockés dans l'espace privé, visibles par les gérants uniquement (50 Mo maximum par fichier).</p>
    <div class="row"><input type="file" id="arcFic" multiple><span class="small muted grow" id="arcEtat"></span></div><div id="arcListe" class="small muted">Chargement…</div>`;
  v.appendChild(box);
  const dossier = `${S.soc}/archives`;
  const lister = async () => {
    const { data, error } = await S.sb.storage.from(BUCKET).list(dossier, { limit: 500, sortBy: { column: "name", order: "asc" } });
    const el = $("#arcListe"); if (!el) return;
    if (error) { el.textContent = "Lecture impossible : " + error.message; return; }
    const fichiers = (data || []).filter((f) => f.id);
    el.innerHTML = fichiers.length ? `<div class="tbl-wrap"><table><thead><tr><th>Fichier</th><th class="num">Taille</th><th>Déposé le</th><th></th></tr></thead><tbody>${fichiers.map((f) => `<tr><td>${esc(f.name.replace(/^\d+-/, ""))}</td><td class="num">${Math.max(1, Math.round((f.metadata?.size || 0) / 1024))} Ko</td><td>${esc(frDate((f.created_at || "").slice(0, 10)))}</td><td><button class="link" data-arc="${esc(f.name)}">Télécharger</button></td></tr>`).join("")}</tbody></table></div>` : "Aucun fichier archivé.";
    el.querySelectorAll("[data-arc]").forEach((b) => (b.onclick = async () => {
      const { data: d, error: e } = await S.sb.storage.from(BUCKET).createSignedUrl(`${dossier}/${b.dataset.arc}`, 120, { download: b.dataset.arc.replace(/^\d+-/, "") });
      if (e) { toast("Téléchargement impossible : " + e.message); return; } location.assign(d.signedUrl);
    }));
  };
  $("#arcFic").onchange = async (e) => {
    const files = [...e.target.files]; let ok = 0;
    for (const f of files) {
      $("#arcEtat").textContent = `Envoi de ${f.name}…`;
      const nom = `${Date.now()}-${f.name.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w.\-]+/g, "_")}`;
      const { error } = await S.sb.storage.from(BUCKET).upload(`${dossier}/${nom}`, f, { contentType: f.type || "application/octet-stream" });
      if (error) toast(`${f.name} : ${error.message}`); else ok++;
    }
    $("#arcEtat").textContent = ""; if (ok) toast(`${ok} fichier(s) archivé(s).`); e.target.value = ""; lister();
  };
  lister();
}

/* ---- Salariés (gérant) ---- */
const CHAMPS = [
  ["statut", "Statut", "sel:actif=Salarié,futur=Futur salarié (pas encore embauché),archive=Ancien salarié (archivé)"], ["civ", "Civilité", "text"], ["prenom", "Prénom", "text"], ["nom", "Nom", "text"], ["planningNoms", "Noms au planning (séparés par des virgules)", "list"],
  ["matricule", "Matricule", "text"], ["cafat", "N° CAFAT", "text"], ["contrat", "Contrat", "sel:CDI,CDD"], ["entree", "Date d'entrée", "date"], ["ancienneteDepuis", "Ancienneté depuis", "date"], ["sortie", "Date de sortie", "date"], ["finEssai", "Fin de la période d'essai", "date"], ["motifSortie", "Motif de sortie", "sel:=—,fin_cdd=Fin de CDD,demission=Démission,essai=Rupture de la période d'essai,licenciement=Licenciement,rc_employeur=Rupture conventionnelle (employeur),rc_salarie=Rupture conventionnelle (salarié),autre=Autre"], ["sortieCafat", "Sortie déclarée à la CAFAT le", "date"],
  ["qualif", "Qualification", "text"], ["emploi", "Emploi", "text"], ["base", "Salaire de base brut (F)", "num"], ["heuresMois", "Heures par mois", "num"], ["hebdo", "Durée hebdo du contrat (h)", "num"],
  ["anc", "Prime d'ancienneté (%)", "num"], ["mutuelle", "Mutuelle", "sel:0=Aucune,1=Salarié,2=Salarié + ayants droit"], ["repasOfferts", "Repas offerts (pas de part salarié)", "bool"], ["sansAssiduite", "Pas de prime d'assiduité", "bool"],
  ["cpSolde", "Solde de congés (jours)", "num"], ["cpN1", "dont année précédente (jours)", "num"], ["cumBrut", "Cumul brut de l'année (F)", "num"], ["cumNet", "Cumul net imposable (F)", "num"], ["brutAnterieur", "Brut déjà versé sur le contrat (CDD)", "num"],
  ["nomMarital", "Nom marital", "text"], ["diplome", "Plus haut diplôme (CAFAT)", "sel:=—,1=Aucun diplôme,2=BEPC,3=CAP ou BEP,4=Bac,5=Bac +2,6=Bac +3 / +4,7=Bac +5 et plus"], ["adresse", "Adresse", "text"], ["naissance", "Date de naissance", "date"], ["lieuNaissance", "Lieu de naissance", "text"], ["nationalite", "Nationalité", "text"], ["notes", "Notes internes", "text"],
];
function renderSalaries(v) {
  const sel = S.salaries.find((s) => s.id === S.sel) || null;
  const nbArch = S.salaries.filter((x) => x.statut === "archive").length;
  const liste = S.salaries.filter((x) => (x.statut === "archive") === !!S.voirArchives);
  const editing = S.editNew ? { societe: S.soc, statut: "futur", contrat: "CDI", heuresMois: 169, hebdo: 39, mutuelle: 0, anc: 0, cpSolde: 0, cpN1: 0 } : sel;
  v.innerHTML = `<div class="split">
    <div class="panel"><div class="row"><h2 class="grow">${S.voirArchives ? "Anciens salariés" : "Salariés"} de ${esc(socDoc().nom)}</h2>${S.voirArchives ? "" : `<button id="addSal">Ajouter un salarié</button>`}</div>
      <div class="row small"><button class="link" id="togArch">${S.voirArchives ? "← Revenir aux salariés en poste" : `Voir les anciens salariés archivés (${nbArch})`}</button></div>
      <div class="tbl-wrap"><table><thead><tr><th>Salarié</th><th>Contrat</th><th class="num">Base</th><th class="num">CP</th></tr></thead><tbody>
      ${liste.map((s) => `<tr class="click ${s.id === S.sel && !S.editNew ? "sel" : ""}" data-id="${esc(s.id)}"><td>${esc(s.prenom)} ${esc(s.nom)} ${s.statut === "futur" ? `<span class="chip">À embaucher</span>` : s.statut === "archive" ? `<span class="chip">Archivé · sorti le ${esc(frDate(s.sortie))}</span>` : s.sortie && s.sortie < S.mois + "-01" ? `<span class="chip">Sorti</span>` : ""}${(s.pieces || []).length ? ` <span class="small muted" title="Pièces jointes">📎${s.pieces.length}</span>` : ""}</td><td>${esc(s.contrat || "")} ${s.hebdo ? esc(String(s.hebdo).replace(".", ",")) + " h" : ""}</td><td class="num">${F(Number(s.base) || 0)}</td><td class="num">${String(s.cpSolde ?? 0).replace(".", ",")}</td></tr>`).join("") || `<tr><td colspan="4" class="muted">${S.voirArchives ? "Aucun salarié archivé." : "Aucun salarié."}</td></tr>`}
      </tbody></table></div></div>
    <div class="panel">${editing ? `<h2>${S.editNew ? "Nouveau salarié" : esc(editing.prenom + " " + editing.nom)}</h2>
      <form class="form" id="salForm">${CHAMPS.map(([k, l, t]) => champ(k, l, t, editing[k])).join("")}
      <div class="row" style="grid-column:1/-1"><button class="primary" type="submit">Enregistrer la fiche</button>${S.editNew ? `<button type="button" id="cancelNew">Annuler</button>` : editing.statut === "archive" ? `<button type="button" id="archBtn" data-a="0">Réintégrer dans les salariés</button>` : `<button type="button" id="archBtn" data-a="1">Archiver (fin de contrat)</button>`}</div></form>
      ${S.editNew ? `<p class="small muted" style="margin:0">Enregistrez la fiche pour pouvoir y joindre les pièces d'identité.</p>` : blocPieces(editing)}` : `<div class="empty">Sélectionnez un salarié pour voir ou modifier sa fiche.</div>`}</div></div>`;
  document.querySelectorAll("tr[data-id]").forEach((tr) => (tr.onclick = () => { S.sel = tr.dataset.id; S.editNew = false; render(); }));
  if ($("#addSal")) $("#addSal").onclick = () => { S.editNew = true; S.voirArchives = false; render(); };
  $("#togArch").onclick = () => { S.voirArchives = !S.voirArchives; S.sel = null; S.editNew = false; render(); };
  if ($("#archBtn")) $("#archBtn").onclick = async (e) => {
    const b = e.target, arch = b.dataset.a === "1";
    if (arch && !sel.sortie) { toast("Indiquez d'abord la date de sortie dans la fiche (ou éditez la fin de contrat dans l'onglet Contrats)."); return; }
    if (arch && b.dataset.ok !== "1") { b.dataset.ok = "1"; b.textContent = "Confirmer l'archivage ?"; setTimeout(() => { b.dataset.ok = ""; b.textContent = "Archiver (fin de contrat)"; }, 4000); return; }
    try { await S.db.doc("salaries/" + sel.id).update({ statut: arch ? "archive" : "actif", archiveLe: arch ? new Date().toISOString() : null }); S.sel = null; toast(arch ? `${sel.prenom} ${sel.nom} archivé(e) : retiré(e) de la liste. Son dernier bulletin reste calculé jusqu'à sa date de sortie.` : "Salarié réintégré."); }
    catch (e2) { toast("Modification refusée : " + (e2.message || e2.code)); }
  };
  if ($("#cancelNew")) $("#cancelNew").onclick = () => { S.editNew = false; render(); };
  if (sel && !S.editNew) lierPieces(sel);
  const f = $("#salForm");
  if (f) f.onsubmit = async (e) => {
    e.preventDefault(); const d = { societe: S.soc };
    for (const [k, , t] of CHAMPS) { const el = f.elements[k]; if (!el) continue;
      if (t === "bool") d[k] = el.checked; else if (t === "num") d[k] = el.value === "" ? null : Number(el.value);
      else if (t === "list") d[k] = el.value.split(",").map((x) => x.trim()).filter(Boolean);
      else if (t.startsWith("sel:") && k === "mutuelle") d[k] = Number(el.value); else d[k] = el.value || null; }
    if (!d.prenom || !d.nom) { toast("Indiquez au moins le prénom et le nom."); return; }
    if (!d.planningNoms.length) d.planningNoms = [d.prenom];
    try {
      if (S.editNew) { const ref = await S.db.collection("salaries").add(d); S.sel = ref.id; S.editNew = false; }
      else { const { id: _i, ...rest } = sel; await S.db.doc("salaries/" + S.sel).set({ ...rest, ...d }); }
      toast("Fiche enregistrée.");
    } catch (e2) { toast("Enregistrement refusé : " + (e2.message || e2.code)); }
  };
}
function champ(k, l, t, val) {
  const id = "f_" + k;
  if (t === "bool") return `<label class="check"><input type="checkbox" name="${k}" id="${id}" ${val ? "checked" : ""}>${esc(l)}</label>`;
  if (t.startsWith("sel:")) { const opts = t.slice(4).split(",").map((o) => o.split("=")); return `<label>${esc(l)}<select name="${k}" id="${id}">${opts.map(([v, lab]) => `<option value="${esc(v)}" ${String(val ?? "") === v ? "selected" : ""}>${esc(lab || v)}</option>`).join("")}</select></label>`; }
  const type = t === "num" ? "number" : t === "date" ? "date" : "text";
  const value = t === "list" ? (val || []).join(", ") : (val ?? "");
  return `<label>${esc(l)}<input name="${k}" id="${id}" type="${type}" ${t === "num" ? 'step="any"' : ""} value="${esc(value)}"></label>`;
}

/* ---- Société (gérant) ---- */
function renderSociete(v) {
  const soc = socDoc() || { id: "", nom: "", cotisations: [] };
  const dntP = { ...CAFAT.DEFAUT, ...(soc.dnt || {}) };
  v.innerHTML = `<div class="panel"><h2>Paramètres de ${esc(soc.nom || "la société")}</h2>
  <form id="socForm" class="form">
    <label>Raison sociale<input name="nom" id="s_nom" value="${esc(soc.nom)}"></label>
    <label>Adresse (une ligne par retour)<textarea name="adresse" id="s_adr" rows="3">${esc(soc.adresse || "")}</textarea></label>
    <label>Forme juridique<input name="forme" id="s_forme" value="${esc(soc.forme || "S.A.R.L.")}"></label>
    <label>Capital (F.CFP)<input name="capital" id="s_cap" value="${esc(soc.capital || "")}"></label>
    <label>Représentant (contrats)<input name="representant" id="s_rep2" value="${esc(soc.representant || "Monsieur RODRIGUEZ Alexandre")}"></label>
    <label>Qualité du représentant<input name="qualiteRep" id="s_qual" value="${esc(soc.qualiteRep || "gérant")}"></label>
    <label>N° Humanis/CRE<input name="humanis" id="s_hum" value="${esc(soc.humanis || "")}"></label>
    <label>Zones filmées (une par ligne)<textarea name="cameras" id="s_cam" rows="3">${esc(soc.cameras || "Restaurant / Salle\nCaisses")}</textarea></label>
    <label>RIDET<input name="ridet" id="s_ridet" value="${esc(soc.ridet || "")}"></label>
    <label>Code APE<input name="ape" id="s_ape" value="${esc(soc.ape || "")}"></label>
    <label>N° employeur CAFAT<input name="cafat" id="s_cafat" value="${esc(soc.cafat || "")}"></label>
    <label>Convention<input name="convention" id="s_conv" value="${esc(soc.convention || "Hôtels, Bars, Cafés, Restaurants")}"></label>
    <label>SMG horaire (F)<input name="smg" id="s_smg" type="number" step="0.01" value="${soc.smg ?? 1000.08}"></label>
    <label>Prime d'assiduité (F)<input name="assiduite" id="s_ass" type="number" value="${soc.assiduite ?? 4000}"></label>
    <label>Part salarié des repas (%)<input name="repasPct" id="s_rep" type="number" value="${soc.repasPct ?? 30}"></label>
    <label>CCS (%)<input name="ccs" id="s_ccs" type="number" step="0.01" value="${soc.ccs ?? 3}"></label>
    <label>Mutuelle : part salarié (F)<input name="mutSal" id="s_ms" type="number" value="${soc.mutSal ?? 1425}"></label>
    <label>Mutuelle : part patronale (F)<input name="mutPat" id="s_mp" type="number" value="${soc.mutPat ?? 1425}"></label>
    <label>Mutuelle : ayants droit (F)<input name="mutAyd" id="s_ma" type="number" value="${soc.mutAyd ?? 2850}"></label>
    <h3 style="grid-column:1/-1;margin-bottom:0">Déclarations CAFAT</h3>
    <label>Sigle / enseigne<input name="sigle" id="s_sigle" value="${esc(soc.sigle || "")}"></label>
    <label>Activité principale<input name="activite" id="s_act" value="${esc(soc.activite || "Restauration de type rapide")}"></label>
    <label>Code postal<input name="cp" id="s_cp" value="${esc(soc.cp || "")}"></label>
    <label>Commune du siège<input name="commune" id="s_com" value="${esc(soc.commune || "")}"></label>
    <label>Boîte postale<input name="bp" id="s_bp" value="${esc(soc.bp || "")}"></label>
    <label>Téléphone fixe<input name="tel" id="s_tel" value="${esc(soc.tel || "")}"></label>
    <label>Mobile<input name="mobile" id="s_mob" value="${esc(soc.mobile || "")}"></label>
    <label>E-mail<input name="email" id="s_mail" value="${esc(soc.email || "")}"></label>
    <label>N° RCS<input name="rc" id="s_rc" value="${esc(soc.rc || "")}"></label>
    <label>Code commune de travail (DNT)<input name="communeCode" id="s_cc" value="${esc(soc.communeCode || "")}" placeholder="ex. 18 = Nouméa"></label>
    <label>N° d'établissement (DNT)<input name="etablissement" id="s_et" value="${esc(soc.etablissement || "")}" placeholder="3 derniers chiffres du RIDET"></label>
    <label>Code cotisation (DNT)<input name="codeCotisation" id="s_ccot" value="${esc(soc.codeCotisation || "")}"></label>
    <label>Secteur (DNT)<input name="secteur" id="s_sect" value="${esc(soc.secteur || "")}"></label>
    <label>Taux RUAMM T1 + FIAF (%)<input name="tauxRuamm1" id="s_tr1" type="number" step="0.001" value="${dntP.tauxRuamm1 ?? ""}"></label>
    <label>Taux retraite (%)<input name="tauxRetraite" id="s_tret" type="number" step="0.001" value="${dntP.tauxRetraite ?? ""}"></label>
    <label>Taux autres régimes (%)<input name="tauxAutres" id="s_taut" type="number" step="0.001" value="${dntP.tauxAutres ?? ""}"></label>
    <label>Taux RUAMM T2 (%)<input name="tauxRuamm2" id="s_tr2" type="number" step="0.001" value="${dntP.tauxRuamm2 ?? ""}" placeholder="si un salarié dépasse le plafond"></label>
    <label style="grid-column:1/-1">Jours fériés (AAAA-MM-JJ, séparés par des virgules)<input name="feries" id="s_fer" value="${esc((soc.feries || []).join(", "))}"></label>
  </form>
  <h3>Cotisations</h3>
  <div class="tbl-wrap"><table><thead><tr><th>Libellé</th><th class="num">Taux salarié %</th><th class="num">Taux patronal %</th><th class="num">Plafond (F)</th></tr></thead><tbody id="cotBody">
  ${(soc.cotisations || []).map((c, i) => `<tr><td><input id="c_l${i}" data-i="${i}" data-f="lib" value="${esc(c.lib)}" aria-label="Libellé"></td><td><input id="c_s${i}" data-i="${i}" data-f="sal" type="number" step="0.001" value="${c.sal}" aria-label="Taux salarié"></td><td><input id="c_p${i}" data-i="${i}" data-f="pat" type="number" step="0.001" value="${c.pat}" aria-label="Taux patronal"></td><td><input id="c_m${i}" data-i="${i}" data-f="plafond" type="number" value="${c.plafond ?? ""}" aria-label="Plafond"></td></tr>`).join("")}
  </tbody></table></div>
  <div class="row"><button id="addCot">Ajouter une cotisation</button><span class="grow"></span><button class="primary" id="saveSoc">Enregistrer les paramètres</button></div>
  <p class="small muted" style="margin:0">Mettez à jour le SMG, les taux CAFAT et les jours fériés quand ils changent : tous les bulletins non clôturés sont recalculés.</p></div>`;
  $("#addCot").onclick = () => { soc.cotisations = [...(soc.cotisations || []), { lib: "Nouvelle cotisation", sal: 0, pat: 0, plafond: null }]; renderSociete(v); };
  $("#saveSoc").onclick = async () => {
    const f = $("#socForm"); const d = {};
    ["nom", "adresse", "ridet", "ape", "cafat", "convention", "forme", "capital", "representant", "qualiteRep", "humanis", "cameras", "sigle", "activite", "cp", "commune", "bp", "tel", "mobile", "email", "rc", "communeCode", "etablissement", "codeCotisation", "secteur"].forEach((k) => (d[k] = f.elements[k].value));
    d.dnt = { ...(soc.dnt || {}) }; ["tauxRuamm1", "tauxRetraite", "tauxAutres", "tauxRuamm2"].forEach((k) => (d.dnt[k] = f.elements[k].value === "" ? null : Number(f.elements[k].value)));
    ["smg", "assiduite", "repasPct", "ccs", "mutSal", "mutPat", "mutAyd"].forEach((k) => (d[k] = Number(f.elements[k].value)));
    d.feries = f.elements.feries.value.split(",").map((x) => x.trim()).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x));
    const cots = (soc.cotisations || []).map((c) => ({ ...c }));
    document.querySelectorAll("#cotBody input").forEach((i) => { const c = cots[i.dataset.i]; const fld = i.dataset.f; c[fld] = fld === "lib" ? i.value : (i.value === "" ? null : Number(i.value)); });
    d.cotisations = cots.filter((c) => c.lib);
    try { const { id: _i, ...rest } = soc; await S.db.doc("societes/" + soc.id).set({ ...rest, ...d }); toast("Paramètres enregistrés."); }
    catch (e) { toast("Enregistrement refusé : " + (e.message || e.code)); }
  };
}

/* ---------- Société par défaut (nouvelle société) ---------- */
const SOC_DEFAUT = {
  smg: 1000.08, assiduite: 4000, repasPct: 30, ccs: 3, mutSal: 1425, mutPat: 1425, mutAyd: 2850, ape: "5610C",
  convention: "Hôtels, Bars, Cafés, Restaurants", forme: "S.A.R.L.", representant: "Monsieur RODRIGUEZ Alexandre", qualiteRep: "gérant",
  cameras: "Restaurant / Salle\nCaisses", feries: [],
  cotisations: [
    { lib: "Retraite Agirc-Arrco T1", sal: 3.15, pat: 4.72, plafond: 477923 },
    { lib: "Retraite CEG T1", sal: 0.86, pat: 1.29, plafond: 477923 },
    { lib: "Cotisations CAFAT", sal: 0.34, pat: 7.675, plafond: 390900 },
    { lib: "Cotisations CAFAT RETRAITE + RUAMM T1", sal: 7.05, pat: 21.67, plafond: 548600 },
    { lib: "Accident du Travail (taux à compléter)", sal: 0, pat: 0, plafond: 390900 },
    { lib: "Fond Social de l'Habitat", sal: 0, pat: 2, plafond: 329700 },
  ],
};
const COLLECTIONS = ["societes", "salaries", "saisies", "ajustements", "clotures", "documents"];

/* ---------- Base vide (premier démarrage du gérant) ---------- */
function renderDemarrage(v) {
  v.innerHTML = `<div class="panel"><h2>Bienvenue</h2>
    <p style="margin:0">La base est vide. Importez le fichier <b>donnees-initiales.json</b> fourni avec le site : il contient SNDRR, TABBY, PALLAS, les salariés et la paie de septembre 2026.</p>
    <div class="row"><input type="file" id="impFic" accept=".json,application/json"><label for="impFic" class="small muted" hidden>Fichier</label></div>
    <div id="impZone"></div>
    <h3>Ou partir de zéro</h3>
    ${formNouvelleSociete()}
  </div>`;
  lierImport(); lierNouvelleSociete();
}
function formNouvelleSociete() {
  return `<form class="row" id="newSoc"><label class="small muted" for="ns_nom">Raison sociale</label><input id="ns_nom" placeholder="SARL …" required><button type="submit">Créer la société</button></form>`;
}
function lierNouvelleSociete() {
  const f = $("#newSoc"); if (!f) return;
  f.onsubmit = async (e) => {
    e.preventDefault(); const nom = $("#ns_nom").value.trim(); if (!nom) return;
    const id = nom.replace(/^(SARL|SAS|SA|EURL)\s+/i, "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-|-$/g, "");
    if (S.socs.find((x) => x.id === id)) { toast("Une société porte déjà cet identifiant."); return; }
    try { await S.db.doc("societes/" + id).set({ ...SOC_DEFAUT, nom, ordre: S.socs.length + 1 }); S.soc = id; store.set("paie.soc", id); S.tab = "societe"; renderTabs(); toast(`${nom} créée : complétez ses paramètres.`); }
    catch (e2) { toast("Création refusée : " + (e2.message || e2.code)); }
  };
}

/* ---------- Sauvegarde et import (gérant) ---------- */
function ajouterOutilsSociete(v) {
  const p = document.createElement("div"); p.className = "panel";
  p.innerHTML = `<h2>Autres sociétés</h2>${formNouvelleSociete()}
    <h2>Sauvegarde</h2>
    <p class="small muted" style="margin:0">Téléchargez une sauvegarde complète chaque mois après la clôture, et conservez-la hors du site.</p>
    <div class="row"><button id="expAll">Télécharger une sauvegarde complète</button></div>
    <h3>Importer un fichier de données</h3>
    <p class="small muted" style="margin:0">Les documents du fichier remplacent ceux qui portent le même identifiant. Les comptes utilisateurs ne sont jamais importés.</p>
    <div class="row"><input type="file" id="impFic" accept=".json,application/json"><label for="impFic" class="small muted" hidden>Fichier</label></div>
    <div id="impZone"></div>`;
  v.appendChild(p); v.style.display = "flex"; v.style.flexDirection = "column"; v.style.gap = "14px";
  lierNouvelleSociete(); lierImport();
  $("#expAll").onclick = async () => {
    try {
      const out = { format: "paie-restaurants", version: 1, exporteLe: new Date().toISOString(), collections: {} };
      for (const c of [...COLLECTIONS, "users"]) { const q = await S.db.collection(c).get(); out.collections[c] = {}; q.docs.forEach((d) => (out.collections[c][d.id] = d.data())); }
      enregistrerFichier(`sauvegarde-paie-${new Date().toISOString().slice(0, 10)}.json`, new Blob([JSON.stringify(out, null, 1)], { type: "application/json" }));
    } catch (e) { toast("Sauvegarde impossible : " + (e.message || e.code)); }
  };
}
function lierImport() {
  const inp = $("#impFic"); if (!inp) return;
  inp.onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    let data; try { data = JSON.parse(await f.text()); } catch { toast("Ce fichier n'est pas un fichier de données valide."); return; }
    if (!data || data.format !== "paie-restaurants" || !data.collections) { toast("Ce fichier ne vient pas de Paie Restaurants."); return; }
    const resume = COLLECTIONS.map((c) => [c, Object.keys(data.collections[c] || {}).length]).filter(([, n]) => n);
    $("#impZone").innerHTML = `<div class="confirm"><span class="grow">Importer ${resume.map(([c, n]) => `${n} ${c}`).join(", ")} ?</span><button id="impNo" type="button">Annuler</button><button class="primary" id="impYes" type="button">Importer</button></div>`;
    $("#impNo").onclick = () => { $("#impZone").innerHTML = ""; inp.value = ""; };
    $("#impYes").onclick = async () => {
      $("#impZone").innerHTML = `<p class="small muted">Import en cours…</p>`;
      try {
        const ops = [];
        for (const c of COLLECTIONS) for (const [id, d] of Object.entries(data.collections[c] || {})) ops.push([c + "/" + id, d]);
        for (let i = 0; i < ops.length; i += 400) {
          const b = S.db.batch(); ops.slice(i, i + 400).forEach(([p, d]) => b.set(S.db.doc(p), d)); await b.commit();
        }
        $("#impZone").innerHTML = ""; inp.value = ""; toast(`${ops.length} documents importés.`);
      } catch (e2) { $("#impZone").innerHTML = ""; toast("Import interrompu : " + (e2.message || e2.code)); }
    };
  };
}

/* ---------- Équipe (gérant) ---------- */
function genMdp() {
  const a = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789"; const r = new Uint32Array(12); crypto.getRandomValues(r);
  return Array.from(r, (x) => a[x % a.length]).join("");
}
const ROLES = { admin: "Gérant", responsable: "Responsable", comptable: "Comptable (cabinet)", inactif: "Désactivé" };
/* ---- Signature personnelle (table « signatures », lisible uniquement par son titulaire) ---- */
S.sig = null; S.signer = true;
async function chargerSignature() {
  S.sig = null;
  try { const { data } = await S.sb.from("signatures").select("png").eq("user_id", S.profil.uid).maybeSingle(); S.sig = data ? data.png : null; } catch {}
  if (S.tab === "contrats" || S.tab === "cafat" || S.tab === "equipe") render();
}
function sigOctets() {
  if (!S.sig || !S.signer) return null;
  const b = atob(S.sig.split(",")[1]); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u;
}
function sigDocx() {
  const png = sigOctets(); if (!png) return null;
  const dv = new DataView(png.buffer); return { png, w: dv.getUint32(16), h: dv.getUint32(20) };
}
const caseSigner = () => S.sig ? `<label class="check small"><input type="checkbox" id="signer" ${S.signer ? "checked" : ""}> Apposer ma signature (employeur)</label>` : "";
function lierCaseSigner(apres) { const c = $("#signer"); if (c) c.onchange = (e) => { S.signer = e.target.checked; if (apres) apres(); }; }
// Détourage d'une photo de signature : fond clair rendu transparent, encre bleu foncé
function detourerSignature(file) {
  return new Promise((ok, ko) => {
    const img = new Image(); img.onerror = () => ko(new Error("image illisible"));
    img.onload = () => {
      const k = Math.min(1, 900 / Math.max(img.width, img.height));
      const c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      const g = c.getContext("2d"); g.drawImage(img, 0, 0, c.width, c.height);
      const d = g.getImageData(0, 0, c.width, c.height), px = d.data;
      let somme = 0; for (let i = 0; i < px.length; i += 4) somme += px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11;
      const fond = somme / (px.length / 4);
      let x0 = c.width, y0 = c.height, x1 = 0, y1 = 0;
      for (let i = 0; i < px.length; i += 4) {
        const l = px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11, a = Math.max(0, Math.min(255, (fond - l - 30) * 4));
        px[i] = 15; px[i + 1] = 20; px[i + 2] = 60; px[i + 3] = a;
        if (a > 120) { const p = i / 4, x = p % c.width, y = (p / c.width) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      }
      if (x1 <= x0) { ko(new Error("aucune signature détectée")); return; }
      g.putImageData(d, 0, 0);
      const m = 8, w = Math.min(c.width, x1 + m) - Math.max(0, x0 - m), h = Math.min(c.height, y1 + m) - Math.max(0, y0 - m);
      const o = document.createElement("canvas"); const r = Math.min(1, 420 / w); o.width = Math.round(w * r); o.height = Math.round(h * r);
      o.getContext("2d").drawImage(c, Math.max(0, x0 - m), Math.max(0, y0 - m), w, h, 0, 0, o.width, o.height);
      ok(o.toDataURL("image/png"));
    };
    img.src = URL.createObjectURL(file);
  });
}
function blocSignature() {
  return `<div class="panel" style="margin-top:12px"><h2>Ma signature</h2>
    <p class="small muted" style="margin:0">Elle est apposée, si vous cochez « Apposer ma signature », dans le cadre employeur des contrats, avenants, certificats, soldes de tout compte et formulaires CAFAT que vous éditez. Elle n'est visible et utilisable que depuis votre propre compte : les autres gérants et les responsables n'y ont pas accès.</p>
    ${S.sig ? `<div style="background:#fff;border:1px solid var(--line);border-radius:6px;padding:10px;width:max-content"><img src="${S.sig}" alt="Ma signature" style="height:70px;display:block"></div>` : `<p class="small" style="margin:0">Aucune signature enregistrée.</p>`}
    <div class="row"><label class="small">${S.sig ? "Remplacer" : "Ajouter"} : photo de la signature sur papier blanc <input type="file" id="sigFic" accept="image/*"></label>${S.sig ? `<button id="sigSuppr">Supprimer ma signature</button>` : ""}</div></div>`;
}
function lierSignature() {
  const f = $("#sigFic"); if (f) f.onchange = async (e) => {
    const file = e.target.files[0]; if (!file) return;
    try {
      const png = await detourerSignature(file);
      const { error } = await S.sb.from("signatures").upsert({ user_id: S.profil.uid, png, maj_le: new Date().toISOString() });
      if (error) throw error; S.sig = png; toast("Signature enregistrée."); render();
    } catch (e2) { toast("Signature non enregistrée : " + (e2.message || e2)); }
  };
  const d = $("#sigSuppr"); if (d) d.onclick = async () => {
    if (d.dataset.ok !== "1") { d.dataset.ok = "1"; d.textContent = "Confirmer la suppression ?"; return; }
    const { error } = await S.sb.from("signatures").delete().eq("user_id", S.profil.uid);
    if (error) { toast("Suppression impossible : " + error.message); return; } S.sig = null; toast("Signature supprimée."); render();
  };
}
function renderEquipe(v) {
  const users = (S.users || []).slice().sort((a, b) => (a.nom || "").localeCompare(b.nom || ""));
  const sel = users.find((u) => u.uid === S.selUser);
  const socBoxes = (pref, cur) => S.socs.map((s) => `<label class="check"><input type="checkbox" name="soc" value="${esc(s.id)}" id="${pref}_${esc(s.id)}" ${(cur || []).includes(s.id) ? "checked" : ""}>${esc(s.nom)}</label>`).join("") || `<span class="small muted">Aucune société créée.</span>`;
  v.innerHTML = `<div class="split">
    <div class="panel"><div class="row"><h2 class="grow">Comptes d'accès</h2><button id="addUser">Créer un compte</button></div>
      <div class="tbl-wrap"><table><thead><tr><th>Nom</th><th>Rôle</th><th>Sociétés</th></tr></thead><tbody>
      ${users.map((u) => `<tr class="click ${u.uid === S.selUser ? "sel" : ""}" data-uid="${esc(u.uid)}"><td>${esc(u.nom || "")}<div class="small muted">${esc(u.email || "")}</div></td>
        <td><span class="chip ${u.role === "admin" ? "info" : u.role === "inactif" ? "bad" : u.role === "comptable" ? "warn" : "ok"}">${ROLES[u.role] || esc(u.role)}</span></td>
        <td class="small">${u.role === "admin" ? "Toutes" : esc((u.societes || []).map((id) => (S.socs.find((s) => s.id === id) || {}).nom || id).join(", "))}</td></tr>`).join("")}
      </tbody></table></div>
      <p class="small muted" style="margin:0">Le comptable (cabinet) consulte en lecture seule les factures, le chiffre d'affaires, la paie clôturée et le récapitulatif mensuel de ses sociétés, et peut vous poser des questions. Le responsable d'un restaurant dépose le planning et saisit les repas et acomptes de sa ou ses sociétés. Il ne voit ni les salaires, ni les bulletins, ni les contrats.</p>
    </div>
    <div class="panel">
    ${S.nouveauCompte ? `<h2>Compte créé</h2>
      <p style="margin:0">Transmettez à <b>${esc(S.nouveauCompte.email)}</b> l'adresse du site et ce mot de passe provisoire. Il pourra le changer après sa première connexion (« Mon mot de passe », en haut à droite).</p>
      ${S.nouveauCompte.confirmation ? `<p class="small" style="margin:0;color:var(--warn)">Supabase demande encore la confirmation de l'adresse e-mail : la personne devra cliquer sur le lien reçu avant de se connecter. Pour l'éviter, désactivez « Confirm email » (guide, étape 2).</p>` : ""}
      <div class="row"><code class="num" id="mdp" style="font-size:16px;user-select:all">${esc(S.nouveauCompte.pwd)}</code><button id="cpMdp">Copier</button></div>
      <p class="small muted" style="margin:0">Ce mot de passe ne sera plus affiché.</p>
      <div class="row"><button id="okMdp" class="primary">Terminé</button></div>` :
    S.creerUser ? `<h2>Nouveau compte</h2>
      <form class="form" id="userForm">
        <label>Nom et prénom<input name="nom" id="u_nom" required></label>
        <label>Adresse e-mail<input name="email" id="u_email" type="email" required></label>
        <label>Rôle<select name="role" id="u_role"><option value="responsable">Responsable de restaurant</option><option value="comptable">Comptable (cabinet, lecture seule)</option><option value="admin">Gérant (accès complet)</option></select></label>
        <div style="grid-column:1/-1"><div class="small muted">Sociétés accessibles (responsable ou comptable)</div><div class="row">${socBoxes("nu", [])}</div></div>
        <div class="row" style="grid-column:1/-1"><button class="primary" type="submit">Créer le compte</button><button type="button" id="cancelUser">Annuler</button></div>
      </form>` :
    sel ? `<h2>${esc(sel.nom || sel.email)}</h2>
      <form class="form" id="userEdit">
        <label>Nom et prénom<input name="nom" id="ue_nom" value="${esc(sel.nom || "")}"></label>
        <label>Adresse e-mail<input id="ue_email" value="${esc(sel.email || "")}" disabled></label>
        <label>Rôle<select name="role" id="ue_role" ${sel.uid === S.profil.uid ? "disabled" : ""}>${Object.entries(ROLES).map(([k, l]) => `<option value="${k}" ${sel.role === k ? "selected" : ""}>${l}</option>`).join("")}</select></label>
        <div style="grid-column:1/-1"><div class="small muted">Sociétés accessibles (responsable ou comptable)</div><div class="row">${socBoxes("ue", sel.societes)}</div></div>
        <div class="row" style="grid-column:1/-1"><button class="primary" type="submit">Enregistrer</button><button type="button" id="resetMdp">Envoyer un lien de mot de passe</button></div>
      </form>
      ${sel.uid === S.profil.uid ? `<p class="small muted" style="margin:0">Vous ne pouvez pas modifier votre propre rôle.</p>` : `<p class="small muted" style="margin:0">Pour retirer l'accès à quelqu'un, passez son rôle à « Désactivé ».</p>`}` :
    `<div class="empty">Sélectionnez un compte, ou créez-en un pour un responsable.</div>`}
    </div></div>${blocSignature()}`;
  lierSignature();
  document.querySelectorAll("tr[data-uid]").forEach((tr) => (tr.onclick = () => { S.selUser = tr.dataset.uid; S.creerUser = false; S.nouveauCompte = null; render(); }));
  $("#addUser").onclick = () => { S.creerUser = true; S.nouveauCompte = null; render(); };
  if ($("#cancelUser")) $("#cancelUser").onclick = () => { S.creerUser = false; render(); };
  if ($("#okMdp")) $("#okMdp").onclick = () => { S.nouveauCompte = null; render(); };
  if ($("#cpMdp")) $("#cpMdp").onclick = async () => { try { await navigator.clipboard.writeText(S.nouveauCompte.pwd); toast("Mot de passe copié."); } catch { const r = document.createRange(); r.selectNodeContents($("#mdp")); getSelection().removeAllRanges(); getSelection().addRange(r); } };
  const uf = $("#userForm");
  if (uf) uf.onsubmit = async (e) => {
    e.preventDefault();
    const nom = uf.elements.nom.value.trim(), email = uf.elements.email.value.trim().toLowerCase(), role = uf.elements.role.value;
    const societes = [...uf.querySelectorAll('input[name="soc"]:checked')].map((x) => x.value);
    if ((role === "responsable" || role === "comptable") && !societes.length) { toast("Cochez au moins une société pour ce compte."); return; }
    const btn = uf.querySelector('button[type="submit"]'); btn.disabled = true;
    const pwd = genMdp();
    try {
      const sec = S.sbCreation || (S.sbCreation = supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: "paie-creation" } }));
      const { data, error } = await sec.auth.signUp({ email, password: pwd });
      if (error) throw error;
      if (!data.user || (data.user.identities && data.user.identities.length === 0)) { const e3 = new Error("x"); e3.code = "deja"; throw e3; }
      const uid = data.user.id;
      await S.db.doc("users/" + uid).set({ nom, email, role, societes: role === "admin" ? [] : societes, creeLe: new Date().toISOString(), creePar: S.profil.uid });
      try { await sec.auth.signOut(); } catch {}
      S.creerUser = false; S.nouveauCompte = { email, pwd, confirmation: !data.session }; S.selUser = uid; render();
    } catch (e2) {
      btn.disabled = false;
      const m = e2.message || "";
      const msg = e2.code === "deja" || /already (been )?registered/i.test(m) ? "Cette adresse a déjà un compte. Si la personne avait été désactivée, réactivez-la dans la liste."
        : /signups? not allowed|disabled/i.test(m) ? "Les inscriptions sont désactivées dans Supabase : réactivez « Allow new users to sign up » (guide, étape 2)."
        : /email rate limit|over_email_send_rate_limit/i.test(m + " " + (e2.code || "")) ? "Supabase essaie d'envoyer un e-mail de confirmation et a atteint sa limite d'envoi. Désactivez « Confirm email » dans Supabase (Authentication > Sign In / Providers > Email), puis réessayez."
        : /rate limit/i.test(m) ? "Trop de créations rapprochées : réessayez dans quelques minutes."
        : /invalid/i.test(m) ? "Adresse e-mail invalide."
        : "Création impossible : " + (m || e2.code);
      toast(msg);
    }
  };
  const ue = $("#userEdit");
  if (ue) ue.onsubmit = async (e) => {
    e.preventDefault();
    const d = { nom: ue.elements.nom.value.trim(), societes: [...ue.querySelectorAll('input[name="soc"]:checked')].map((x) => x.value) };
    if (sel.uid !== S.profil.uid) d.role = ue.elements.role.value;
    try { await S.db.doc("users/" + sel.uid).update(d); toast("Compte mis à jour."); } catch (e2) { toast("Enregistrement refusé : " + (e2.message || e2.code)); }
  };
  if ($("#resetMdp")) $("#resetMdp").onclick = async () => {
    try { const { error } = await S.sb.auth.resetPasswordForEmail(sel.email, { redirectTo: location.origin + location.pathname }); if (error) throw error; toast("Lien envoyé à " + sel.email + "."); } catch (e2) { toast(/rate limit/i.test(e2.message || "") ? "Limite d'envoi d'e-mails atteinte : réessayez plus tard." : "Envoi impossible : " + (e2.message || e2.code)); }
  };
}

/* ---------- Connexion ---------- */
function ecran(html) {
  $("#ctx").hidden = true; $("#tabs").hidden = true; $("#userbox").hidden = true;
  $("#view").innerHTML = `<div class="login"><div class="panel">${html}</div></div>`;
}
function msgAuth(e) {
  const m = (e && e.message) || "";
  if (/invalid login credentials/i.test(m)) return "Adresse ou mot de passe incorrect.";
  if (/email not confirmed/i.test(m)) return "Adresse e-mail pas encore confirmée : cliquez sur le lien reçu par e-mail.";
  if (/already registered/i.test(m)) return "Cette adresse a déjà un compte : connectez-vous.";
  if (/password should be|at least/i.test(m)) return "Mot de passe trop court : 8 caractères minimum.";
  if (/rate limit/i.test(m)) return "Trop d'essais. Patientez quelques minutes.";
  if (/failed to fetch|network/i.test(m)) return "Pas de connexion internet, ou adresse Supabase incorrecte dans supabase-config.js.";
  return m || "Erreur inattendue.";
}
async function ecranConnexion() {
  let init = true;
  try { const { data, error } = await S.sb.rpc("base_initialisee"); if (error) throw error; init = !!data; }
  catch (e) {
    ecran(`<h2>Base non préparée</h2><p style="margin:0">Le site n'arrive pas à lire sa base de données. Vérifiez que le script <b>schema.sql</b> a bien été exécuté dans Supabase (guide, étape 3).</p><p class="small muted" style="margin:0">${esc(msgAuth(e))}</p>`);
    return;
  }
  if (!init) {
    ecran(`<h2>Créer le compte du gérant</h2>
      <p class="small muted" style="margin:0">Première ouverture du site : ce compte aura tous les droits. Faites-le maintenant, avant de communiquer l'adresse du site.</p>
      <form class="form one" id="bootForm">
        <label>Nom et prénom<input id="b_nom" required autocomplete="name"></label>
        <label>Adresse e-mail<input id="b_email" type="email" required autocomplete="email"></label>
        <label>Mot de passe (8 caractères minimum)<input id="b_pwd" type="password" minlength="8" required autocomplete="new-password"></label>
        <button class="primary" type="submit">Créer le compte</button>
      </form>`);
    $("#bootForm").onsubmit = async (e) => {
      e.preventDefault(); const btn = e.target.querySelector("button"); btn.disabled = true; S.boot = true;
      try {
        const email = $("#b_email").value.trim().toLowerCase(), password = $("#b_pwd").value;
        let { data, error } = await S.sb.auth.signUp({ email, password });
        if (error && /already registered/i.test(error.message)) ({ data, error } = await S.sb.auth.signInWithPassword({ email, password }));
        if (error) throw error;
        if (!data.session) { S.boot = false; btn.disabled = false; ecran(`<h2>Confirmez votre adresse</h2><p style="margin:0">Supabase vient d'envoyer un e-mail de confirmation à ${esc(email)}. Cliquez sur le lien, puis revenez ici et connectez-vous. Pour éviter cette étape à vos collaborateurs, désactivez « Confirm email » (guide, étape 2).</p><button id="reload" class="primary">J'ai confirmé</button>`); $("#reload").onclick = () => location.reload(); return; }
        const r = await S.sb.rpc("premier_admin", { p_nom: $("#b_nom").value.trim() });
        if (r.error) throw r.error;
        if (r.data !== true) toast("Un gérant existe déjà : ce compte n'a pas reçu de droits.");
        S.boot = false; demarrerSession(data.session.user);
      } catch (e2) { S.boot = false; btn.disabled = false; toast(msgAuth(e2)); }
    };
    return;
  }
  ecran(`<h2>Connexion</h2>
    <form class="form one" id="loginForm">
      <label>Adresse e-mail<input id="l_email" type="email" required autocomplete="username"></label>
      <label>Mot de passe<input id="l_pwd" type="password" required autocomplete="current-password"></label>
      <button class="primary" type="submit">Se connecter</button>
    </form>
    <button class="link" id="forgot" type="button">Mot de passe oublié ?</button>`);
  $("#loginForm").onsubmit = async (e) => {
    e.preventDefault(); const btn = e.target.querySelector("button"); btn.disabled = true;
    const { error } = await S.sb.auth.signInWithPassword({ email: $("#l_email").value.trim().toLowerCase(), password: $("#l_pwd").value });
    if (error) { btn.disabled = false; toast(msgAuth(error)); }
  };
  $("#forgot").onclick = async () => {
    const email = $("#l_email").value.trim();
    if (!email) { toast("Saisissez d'abord votre adresse e-mail."); $("#l_email").focus(); return; }
    const { error } = await S.sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
    toast(error ? (/rate limit/i.test(error.message) ? "Limite d'envoi atteinte : demandez au gérant un mot de passe provisoire." : msgAuth(error)) : "Si un compte existe pour cette adresse, un lien vient d'être envoyé.");
  };
}
function ecranNouveauMdp(titre, apres) {
  ecran(`<h2>${esc(titre)}</h2>
    <form class="form one" id="pwdForm">
      <label>Nouveau mot de passe (8 caractères minimum)<input id="p1" type="password" minlength="8" required autocomplete="new-password"></label>
      <label>Confirmer<input id="p2" type="password" minlength="8" required autocomplete="new-password"></label>
      <div class="row"><button class="primary" type="submit">Enregistrer</button>${apres ? `<button type="button" id="pwdCancel">Annuler</button>` : ""}</div>
    </form>`);
  if ($("#pwdCancel")) $("#pwdCancel").onclick = apres;
  $("#pwdForm").onsubmit = async (e) => {
    e.preventDefault();
    if ($("#p1").value !== $("#p2").value) { toast("Les deux mots de passe ne sont pas identiques."); return; }
    const { error } = await S.sb.auth.updateUser({ password: $("#p1").value });
    if (error) { toast(msgAuth(error)); return; }
    toast("Mot de passe enregistré.");
    const { data } = await S.sb.auth.getSession();
    S.profil = null; S.sessionUid = null;
    if (data.session) demarrerSession(data.session.user); else ecranConnexion();
  };
}

function arreterAbonnements() {
  S.unsub.forEach((f) => f()); S.unsub = [];
  (S.unsubSess || []).forEach((f) => f()); S.unsubSess = [];
}
function sortir() { arreterAbonnements(); S.profil = null; S.admin = false; S.sessionUid = null; S.socs = []; S.salaries = []; S.soc = null; S.sb.auth.signOut(); }
async function demarrerSession(u) {
  if (S.sessionUid === u.id && S.profil) return;
  S.sessionUid = u.id;
  let p;
  try { p = await S.db.doc("users/" + u.id).get(); }
  catch (e) { ecran(`<h2>Accès impossible</h2><p style="margin:0">Le profil de ce compte n'a pas pu être lu. Vérifiez que le script schema.sql a été exécuté (guide, étape 3).</p><button id="out">Se déconnecter</button>`); $("#out").onclick = sortir; return; }
  if (!p.exists) {
    let init = true; try { const r = await S.sb.rpc("base_initialisee"); init = r.error ? true : !!r.data; } catch {}
    if (!init) {
      ecran(`<h2>Finaliser le compte du gérant</h2><p style="margin:0">Votre compte ${esc(u.email)} est créé. Il reste à lui donner les droits de gérant.</p>
        <form class="form one" id="claimForm"><label>Nom et prénom<input id="c_nom" required autocomplete="name"></label><button class="primary" type="submit">Devenir gérant</button></form>`);
      $("#claimForm").onsubmit = async (e) => {
        e.preventDefault(); const r = await S.sb.rpc("premier_admin", { p_nom: $("#c_nom").value.trim() });
        if (r.error || r.data !== true) { toast(r.error ? msgAuth(r.error) : "Un gérant existe déjà."); return; }
        S.sessionUid = null; demarrerSession(u);
      };
      return;
    }
  }
  if (!p.exists || p.data().role === "inactif") {
    ecran(`<h2>Accès non activé</h2><p style="margin:0">Le compte ${esc(u.email)} n'a pas d'accès à la paie. Demandez au gérant de l'activer.</p><button id="out">Se déconnecter</button>`);
    $("#out").onclick = sortir; return;
  }
  arreterAbonnements();
  S.profil = { uid: u.id, ...p.data() }; S.admin = S.profil.role === "admin"; S.compta = S.profil.role === "comptable";
  chargerSignature();
  S.tab = S.admin ? (store.get("paie.tab") || "bulletins") : S.compta ? "archives" : "saisie";
  $("#ctx").hidden = false; $("#tabs").hidden = false; $("#userbox").hidden = false;
  $("#who").textContent = `${S.profil.nom || u.email} · ${S.admin ? "Gérant" : S.compta ? "Comptable" : "Responsable"}`;
  renderTabs(); $("#view").innerHTML = `<div class="empty">Chargement…</div>`;
  if (S.compta) setTimeout(() => journalAcces("connexion", (S.profil.societes || []).join(", ")), 1500);
  const majSocs = () => {
    S.socs.sort((a, b) => (a.ordre ?? 9) - (b.ordre ?? 9) || (a.nom || "").localeCompare(b.nom || ""));
    const saved = store.get("paie.soc"); const prev = S.soc;
    S.soc = S.socs.find((x) => x.id === prev) ? prev : (S.socs.find((x) => x.id === saved) ? saved : (S.socs[0] && S.socs[0].id));
    $("#selSoc").innerHTML = S.socs.map((x) => `<option value="${esc(x.id)}" ${x.id === S.soc ? "selected" : ""}>${esc(x.nom)}</option>`).join("");
    if (S.soc !== prev) resub(); else render();
  };
  S.unsubSess = [];
  if (S.admin) {
    S.unsubSess.push(S.db.collection("societes").onSnapshot((q) => { S.socs = q.docs.map((d) => ({ id: d.id, ...d.data() })); majSocs(); }, err));
    S.unsubSess.push(S.db.collection("users").onSnapshot((q) => { S.users = q.docs.map((d) => ({ uid: d.id, ...d.data() })); if (S.tab === "equipe") render(); }, err));
  } else {
    const ids = S.profil.societes || []; const map = {};
    if (!ids.length) { S.socs = []; render(); }
    ids.forEach((id) => S.unsubSess.push(S.db.doc("societes/" + id).onSnapshot((d) => { if (d.exists) map[id] = { id, ...d.data() }; else delete map[id]; S.socs = Object.values(map); majSocs(); }, err)));
  }
}

/* ---------- Démarrage ---------- */
$("#selSoc").onchange = (e) => { S.facEdit = null; S.precCache = {}; S.soc = e.target.value; store.set("paie.soc", S.soc); S.gest = { caisse: {}, charges: {}, charge: {} }; renderTabs(); resub(); };
$("#selMois").onchange = (e) => { if (!e.target.value) return; S.mois = e.target.value; store.set("paie.mois", S.mois); resub(); };
$("#logout").onclick = sortir;
$("#monMdp").onclick = () => ecranNouveauMdp("Changer mon mot de passe", () => { S.profil = null; S.sessionUid = null; S.sb.auth.getSession().then(({ data }) => data.session ? demarrerSession(data.session.user) : ecranConnexion()); });
/* ===== Gestion : chiffre d'affaires journalier, factures de charges et rentabilité par restaurant ===== */
const CATEGORIES = [
  ["marchandises", "Achats marchandises (matières premières)", "variable"],
  ["emballages", "Emballages et consommables", "variable"],
  ["redevance", "Redevances franchise et marketing", "fixe"],
  ["loyer", "Loyer et charges locatives", "fixe"],
  ["energie", "Électricité, eau, gaz", "fixe"],
  ["telecom", "Téléphone, internet, logiciels, caisse", "fixe"],
  ["entretien", "Entretien, réparations, nettoyage", "fixe"],
  ["assurance", "Assurances", "fixe"],
  ["honoraires", "Honoraires (comptable, juridique…)", "fixe"],
  ["banque", "Frais bancaires et monétique", "fixe"],
  ["interets", "Intérêts d'emprunt", "fixe"],
  ["credit", "Traite de crédit (capital + intérêts)", "fixe"],
  ["communication", "Communication et publicité", "fixe"],
  ["impots", "Impôts et taxes (patente…)", "fixe"],
  ["exterieur", "Personnel extérieur, prestataires", "fixe"],
  ["autres", "Autres charges", "fixe"],
];
const catLib = (k) => (CATEGORIES.find((c) => c[0] === k) || [, k])[1];
const catVariable = (k) => (CATEGORIES.find((c) => c[0] === k) || [])[2] === "variable";
const jourLocal = (d = new Date()) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const joursDuMois = (m) => { const [y, mm] = m.split("-").map(Number); const n = new Date(Date.UTC(y, mm, 0)).getUTCDate(); return Array.from({ length: n }, (_, i) => `${m}-${String(i + 1).padStart(2, "0")}`); };
const nbJours = (a, b) => Math.round((new Date(b + "T00:00:00Z") - new Date(a + "T00:00:00Z")) / 86400000) + 1;
const finMoisDe = (m) => joursDuMois(m).slice(-1)[0];
const num = (v) => { const x = Number(String(v ?? "").replace(/\s/g, "").replace(",", ".")); return isFinite(x) ? x : 0; };

S.gest = { caisse: {}, charges: {}, charge: {} };
function chargerGestion(soc, mois, force) {
  const k = `${soc}_${mois}`;
  if (!force && S.gest.charge[k]) return S.gest.charge[k];
  const p = Promise.all([
    S.db.doc(`caisse/${k}`).get(),
    S.db.collection("charges").where("societe", "==", soc).get(),
  ]).then(([c, q]) => {
    S.gest.caisse[k] = c.exists ? c.data() : { societe: soc, mois, jours: {} };
    S.gest.charges[soc] = q.docs.map((d) => ({ id: d.id, ...d.data() }));
  }).catch((e) => { S.gest.erreur = e.message || String(e); });
  S.gest.charge[k] = p; return p;
}
function chargesDuMois(soc, mois) {
  const deb = `${mois}-01`, fin = finMoisDe(mois);
  return (S.gest.charges[soc] || []).filter((c) => {
    if (c.annulee) return false;
    if (catVariable(c.categorie)) return (c.date || "").slice(0, 7) === mois;
    return (c.periodeDebut || deb) <= fin && (c.periodeFin || fin) >= deb;
  });
}

/* ---------- Montants lisibles : espace entre les milliers dans les cases de saisie (classe « mt ») ---------- */
const fmtMt = (v) => { if (v === null || v === undefined || v === "") return ""; const n = num(v); if (!n && String(v).trim() !== "0") return ""; const [e, d] = String(Math.abs(n)).split("."); return (n < 0 ? "-" : "") + e.replace(/\B(?=(\d{3})+(?!\d))/g, " ") + (d ? "," + d : ""); };
if (!window.__mtLie) {
  window.__mtLie = true;
  document.addEventListener("input", (e) => {
    const i = e.target; if (!(i instanceof HTMLInputElement) || !i.classList.contains("mt")) return;
    const pos = i.selectionStart ?? i.value.length, avant = i.value.slice(0, pos).replace(/[^\d,]/g, "").length;
    const brut = i.value.replace(/[^\d,\-]/g, ""); if (brut === "" || brut === "-") return;
    const v = fmtMt(brut.replace(",", ".")) + (brut.endsWith(",") ? "," : ""); if (v === i.value) return;
    i.value = v; let k = 0, p = 0; while (p < v.length && k < avant) { if (/[\d,]/.test(v[p])) k++; p++; } i.setSelectionRange(p, p);
  }, true);
}

/* ---------- Lecture automatique des factures (dans le navigateur : texte du PDF, sinon reconnaissance de caractères) ---------- */
const chargerScript = (src, test) => test() ? Promise.resolve() : new Promise((ok, ko) => { const e = document.createElement("script"); e.src = src; e.onload = ok; e.onerror = () => ko(new Error("chargement impossible : " + src)); document.head.appendChild(e); });
async function pdfjs() {
  await chargerScript("https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js", () => window.pdfjsLib);
  window.pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
  return window.pdfjsLib;
}
async function ocr(image, etat) {
  await chargerScript("https://cdn.jsdelivr.net/npm/tesseract.js@5.1.0/dist/tesseract.min.js", () => window.Tesseract);
  const r = await window.Tesseract.recognize(image, "fra", { logger: (m) => m.status === "recognizing text" && etat && etat(`Lecture de l'image… ${Math.round(m.progress * 100)} %`) });
  return r.data.text || "";
}
async function texteFacture(file, etat) {
  if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
    const lib = await pdfjs(); const doc = await lib.getDocument({ data: await file.arrayBuffer() }).promise;
    let txt = "";
    for (let i = 1; i <= Math.min(doc.numPages, 4); i++) {
      const pg = await doc.getPage(i), c = await pg.getTextContent();
      let y = null; for (const it of c.items) { const yy = Math.round(it.transform[5]); txt += (y !== null && Math.abs(yy - y) > 3 ? "\n" : " ") + it.str; y = yy; }
      txt += "\n";
    }
    if (txt.replace(/\s/g, "").length > 80) return { txt, mode: "texte du PDF" };
    etat && etat("PDF scanné : lecture de l'image…");
    const pg = await doc.getPage(1), vp = pg.getViewport({ scale: 2.2 }), cv = document.createElement("canvas");
    cv.width = vp.width; cv.height = vp.height; await pg.render({ canvasContext: cv.getContext("2d"), viewport: vp }).promise;
    return { txt: await ocr(cv, etat), mode: "lecture de l'image (PDF scanné)" };
  }
  return { txt: await ocr(file, etat), mode: "lecture de la photo" };
}
const MOIS_FR = { janvier: 1, fevrier: 2, février: 2, mars: 3, avril: 4, mai: 5, juin: 6, juillet: 7, aout: 8, août: 8, septembre: 9, octobre: 10, novembre: 11, decembre: 12, décembre: 12 };
function montantsDe(ligne) {
  // nombres au format calédonien : 12 345 / 12.345 / 12 345,00 / 12345 F
  const out = [], re = /(\d{1,3}(?:[ .  ]\d{3})+|\d+)(?:,(\d{1,2}))?(?!\s*%)/g; let m;
  while ((m = re.exec(ligne))) { const v = Number(m[1].replace(/[ .  ]/g, "")) + (m[2] ? Number("0." + m[2]) : 0); if (v >= 10) out.push(v); }
  return out;
}
function dateDe(t) {
  let m = t.match(/\b(\d{1,2})[\/.\-](\d{1,2})[\/.\-](20\d{2}|\d{2})\b/);
  if (m) { const y = m[3].length === 2 ? "20" + m[3] : m[3]; if (+m[2] >= 1 && +m[2] <= 12 && +m[1] <= 31) return `${y}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`; }
  m = t.toLowerCase().match(/\b(\d{1,2})(?:er)?\s+(janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[ée]cembre)\s+(20\d{2})/);
  if (m) return `${m[3]}-${String(MOIS_FR[m[2].normalize("NFD").replace(/[̀-ͯ]/g, "")] || MOIS_FR[m[2]]).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return null;
}
const MOTS_CAT = [
  ["energie", /\b(eec|enercal|[ée]lectricit[ée]|kwh|calédonienne des eaux|\beau\b|consommation d'eau|gaz)\b/i],
  ["telecom", /\b(opt|mobilis|lagoon|can'?l|internet|t[ée]l[ée]phon|abonnement|logiciel|licence|biborne|izipass|freebird)\b/i],
  ["loyer", /\b(loyer|bail|charges locatives|quittance)\b/i],
  ["assurance", /\b(assurance|axa|allianz|gan|generali|mma|prime d'assurance)\b/i],
  ["redevance", /\b(redevance|royalt|franchise|marketing national|fonds publicitaire)\b/i],
  ["banque", /\b(commission|frais bancaires|tpe|mon[ée]tique|bnc|bci|sgnc|bnp|banque)\b/i],
  ["honoraires", /\b(honoraires|expert[- ]comptable|avocat|commissaire|proxima)\b/i],
  ["entretien", /\b(entretien|r[ée]paration|maintenance|nettoyage|d[ée]pannage|intervention)\b/i],
  ["emballages", /\b(emballage|barquette|gobelet|serviette|sac kraft|couvercle|paille|film alimentaire)\b/i],
  ["impots", /\b(patente|imp[ôo]t|taxe|dsf)\b/i],
  ["marchandises", /\b(viande|poulet|volaille|fromage|boisson|lait|farine|l[ée]gume|fruits?|surgel|sauce|cr[eè]me|caf[ée]|pain|frites|colis|kg)\b/i],
];
function analyserFacture(txt, historique) {
  const lignes = txt.split(/\n+/).map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  const res = { notes: [] }, low = txt.toLowerCase();
  const chercher = (re) => { for (let i = lignes.length - 1; i >= 0; i--) if (re.test(lignes[i])) { const v = montantsDe(lignes[i]); if (v.length) return v[v.length - 1]; const n = lignes[i + 1] && montantsDe(lignes[i + 1]); if (n && n.length) return n[n.length - 1]; } return null; };
  res.ttc = chercher(/(total|montant|net)\s*(g[ée]n[ée]ral\s*)?(ttc|[àa] payer|à r[ée]gler)|net [àa] payer|total ttc|montant d[ûu]/i);
  res.ht = chercher(/(total|montant)\s*(net\s*)?h\.?\s?t\.?\b|hors\s*taxes?|total hors tgc|base h\.?t/i);
  res.tgc = chercher(/\btgc\b(?!.*taux)|montant tgc|total tgc/i);
  if (res.ttc && res.ht && res.ht > res.ttc) [res.ht, res.ttc] = [res.ttc, res.ht];
  if (!res.ht && res.ttc && res.tgc && res.tgc < res.ttc) res.ht = Math.round(res.ttc - res.tgc);
  if (!res.ttc && res.ht && res.tgc) res.ttc = Math.round(res.ht + res.tgc);
  res.date = dateDe((txt.match(/(date\s*(de\s*)?(la\s*)?facture|facture du|date d'[ée]mission|du)\s*:?\s*[^\n]{0,30}/i) || [""])[0]) || dateDe(txt);
  const num = txt.match(/facture\s*(n[°o]|num[ée]ro|#)\s*:?\s*([A-Z0-9\-\/]{3,})/i); if (num) res.numero = num[2];
  const per = txt.match(/p[ée]riode\s*(du)?\s*:?\s*(\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4})\s*(au|[-–])\s*(\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4})/i);
  if (per) { res.periodeDebut = dateDe(per[2]); res.periodeFin = dateDe(per[4]); }
  // Fournisseur : un fournisseur déjà connu cité dans la facture, sinon la première ligne « nom »
  const connus = [...new Map(historique.filter((c) => c.fournisseur).map((c) => [c.fournisseur.toLowerCase(), c])).values()];
  const deja = connus.find((c) => c.fournisseur.length > 2 && low.includes(c.fournisseur.toLowerCase()));
  if (deja) { res.fournisseur = deja.fournisseur; res.categorie = deja.categorie; res.notes.push(`fournisseur reconnu : catégorie reprise de ses factures précédentes`); }
  else {
    const l = lignes.find((x) => /[a-zA-Z]{3}/.test(x) && !/factur|devis|date|page|client|n°|tel|t[ée]l\.|mail|www|bon de/i.test(x) && x.length <= 60);
    if (l) res.fournisseur = l.replace(/[^\w\s&'.\-éèêàçôûî]/g, "").trim().slice(0, 50);
    const cat = MOTS_CAT.find(([, re]) => re.test(txt)); if (cat) res.categorie = cat[0];
  }
  return res;
}
// Photo trop lourde : réduite avant archivage (lisible, 2 000 px maximum)
async function compresserImage(file) {
  if (!/^image\//.test(file.type) || file.size < 900000) return file;
  const img = await createImageBitmap(file).catch(() => null); if (!img) return file;
  const k = Math.min(1, 2000 / Math.max(img.width, img.height)), c = document.createElement("canvas");
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  const blob = await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.82));
  return blob && blob.size < file.size ? new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : file;
}

/* ---------- Onglet « Caisse & factures » (gérant et responsables) ---------- */
function renderCaisse(v) {
  const soc = socDoc(); if (!soc) { v.innerHTML = `<div class="panel empty">Choisissez un restaurant.</div>`; return; }
  const k = cle();
  if (!S.gest.caisse[k]) { v.innerHTML = `<div class="panel"><p class="muted">Chargement…</p></div>`; chargerGestion(S.soc, S.mois).then(() => S.tab === "caisse" && render()); return; }
  const cx = S.gest.caisse[k], auj = jourLocal();
  const jours = joursDuMois(S.mois).filter((d) => d <= auj);
  const tot = jours.reduce((a, d) => { const j = cx.jours[d] || {}; a.ttc += num(j.ttc); a.ht += num(j.ht); a.t += num(j.tickets); return a; }, { ttc: 0, ht: 0, t: 0 });
  const tgc = num(soc.tauxTGC) || 0;
  const ch = chargesDuMois(S.soc, S.mois).sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  const jsem = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."];
  v.innerHTML = `<div class="split">
  <div class="panel"><div class="row"><h2 class="grow">Chiffre d'affaires · ${esc(soc.enseigne || ENSEIGNES[soc.id] || soc.nom)} · ${esc(moisLib(S.mois).toLowerCase())}</h2></div>
    <p class="small muted" style="margin:0">Reportez chaque jour le ticket Z de la caisse (${esc(soc.caisse || "Biborne, Izipass, Freebird…")}). Le montant HT suffit ; s'il manque, il est déduit du TTC${tgc ? ` avec la TGC à ${tgc} %` : " (taux de TGC à renseigner dans l'onglet Rentabilité)"}.</p>
    <div class="tbl-wrap"><table><thead><tr><th>Jour</th><th class="num">CA TTC</th><th class="num">CA HT</th><th class="num">Tickets</th></tr></thead><tbody>
    ${jours.slice().reverse().map((d) => { const j = cx.jours[d] || {}; const w = jsem[new Date(d + "T12:00:00Z").getUTCDay()];
      return `<tr><td>${w} ${esc(frDate(d))}</td>
        <td class="num"><input class="cx mt" data-d="${d}" data-f="ttc" inputmode="numeric" value="${esc(fmtMt(j.ttc))}" style="width:8em" aria-label="CA TTC du ${frDate(d)}"></td>
        <td class="num"><input class="cx mt" data-d="${d}" data-f="ht" inputmode="numeric" value="${esc(fmtMt(j.ht))}" style="width:8em" aria-label="CA HT du ${frDate(d)}"></td>
        <td class="num"><input class="cx mt" data-d="${d}" data-f="tickets" inputmode="numeric" value="${esc(fmtMt(j.tickets))}" style="width:5em" aria-label="Tickets du ${frDate(d)}"></td></tr>`; }).join("")}
    <tr><td><b>Total du mois</b></td><td class="num"><b>${F(tot.ttc)}</b></td><td class="num"><b>${F(tot.ht)}</b></td><td class="num"><b>${F(tot.t)}</b></td></tr>
    </tbody></table></div>
    <p class="small muted" style="margin:0">Enregistrement automatique à chaque saisie.</p>
  </div>
  <div class="panel"><h2>${S.facEdit ? "Modifier la facture" : "Déposer une facture"}</h2>${S.facEdit ? `<p class="small" style="margin:0;color:var(--warn,#b45309)">Vous modifiez une facture déjà enregistrée. L'ancienne version est conservée dans l'historique de la facture. Joignez un fichier seulement pour remplacer la pièce : l'ancien fichier reste aux archives.</p>` : ""}
    <div class="form" id="facForm">
      <label style="grid-column:1/-1">Fichier (PDF ou photo) : les cases se remplissent automatiquement<input type="file" id="fac_fic" accept="image/*,application/pdf"></label>
      <div id="fac_etat" class="small" style="grid-column:1/-1" hidden></div>
      <label>Fournisseur<input id="fac_four" list="fac_fours"><datalist id="fac_fours">${[...new Set((S.gest.charges[S.soc] || []).map((c) => c.fournisseur).filter(Boolean))].map((f) => `<option value="${esc(f)}">`).join("")}</datalist></label>
      <label>Catégorie<select id="fac_cat">${CATEGORIES.map(([kk, l]) => `<option value="${kk}">${esc(l)}</option>`).join("")}</select></label>
      <label>Date de la facture<input id="fac_date" type="date" value="${auj.slice(0, 7) === S.mois ? auj : S.mois + "-01"}"></label>
      <label>Montant HT (F)<input id="fac_ht" class="mt" inputmode="numeric"></label>
      <label>Montant TTC (F)<input id="fac_ttc" class="mt" inputmode="numeric"></label>
      <label>Période couverte : du<input id="fac_deb" type="date" value="${S.mois}-01"></label>
      <label>au<input id="fac_fin" type="date" value="${finMoisDe(S.mois)}"></label>
      <label>N° de facture<input id="fac_num" placeholder="facultatif"></label>
      <label>Échéance de paiement<input id="fac_ech" type="date"></label>
      <label>Paiement<select id="fac_pay"><option value="">À payer</option>${MODES_PAIEMENT.map((m) => `<option value="${m}">Payée · ${m.toLowerCase()}</option>`).join("")}</select></label>
      <label id="fac_payd_l" hidden>Payée le<input id="fac_payd" type="date"></label>
      <label>Note<input id="fac_note" placeholder="facultatif"></label>
    </div>
    <p class="small muted" style="margin:0">Achats de marchandises et emballages : comptés au mois de la facture. Autres charges (loyer, électricité…) : réparties jour par jour sur la période couverte.</p>
    <div class="row"><button class="primary" id="fac_ok">${S.facEdit ? "Enregistrer les modifications" : "Enregistrer et archiver la facture"}</button>${S.facEdit ? `<button id="fac_stop">Abandonner la modification</button>` : ""}</div>
    <div class="row" style="flex-wrap:wrap;align-items:center"><h3 class="grow" style="margin:0">Factures prises en compte en ${esc(moisLib(S.mois).toLowerCase())} (${ch.length})</h3>${(() => { const ap = ch.filter((c) => !c.annulee && etatPaiement(c).etat !== "payee"); return ap.length ? `<span class="chip warn">${ap.length} à payer · ${F(ap.reduce((a, c) => a + etatPaiement(c).reste, 0))} F</span>` : ch.length ? '<span class="chip ok">Toutes payées</span>' : ""; })()}${S.admin ? '<button id="facRappro">Rapprocher un relevé bancaire</button>' : ""}</div>
    <div class="tbl-wrap"><table><thead><tr><th>Date</th><th>Fournisseur</th><th>Catégorie</th><th class="num">HT</th><th>Paiement</th><th></th></tr></thead><tbody>
    ${ch.map((c) => `<tr><td>${esc(frDate(c.date))}</td><td>${esc(c.fournisseur || "")}${c.note ? `<div class="small muted">${esc(c.note)}</div>` : ""}</td><td class="small">${esc(catLib(c.categorie))}${!catVariable(c.categorie) && c.periodeDebut ? `<div class="muted">${esc(frDate(c.periodeDebut))} → ${esc(frDate(c.periodeFin))}</div>` : ""}</td><td class="num">${F(num(c.ht))}${(c.historique || []).length ? `<div class="small muted" title="Modifiée ${c.historique.length} fois">modifiée</div>` : ""}</td>
      <td>${htmlPaiement(c, true)}</td>
      <td class="row" style="gap:6px;flex-wrap:nowrap">${c.fichier ? `<button class="link" data-facv="${esc(c.fichier)}">Voir</button>` : ""}<button class="link" data-face="${esc(c.id)}">Modifier</button>${peutSupprimerFacture(c) ? `<button class="link" data-facx="${esc(c.id)}" title="Supprimer ou déplacer vers le bon restaurant">Supprimer</button>` : ""}</td></tr>`).join("") || `<tr><td colspan="6" class="muted">Aucune facture pour ce mois.</td></tr>`}
    </tbody></table></div>
  </div></div>`;
  lierCaisse(v, k, cx, tgc);
}
function lierCaisse(v, k, cx, tgc) {
  let tmr;
  v.querySelectorAll(".cx").forEach((i) => (i.onchange = () => {
    const d = i.dataset.d, j = cx.jours[d] || (cx.jours[d] = {});
    j[i.dataset.f] = i.value === "" ? null : num(i.value);
    if (i.dataset.f === "ttc" && j.ttc && !j.ht && tgc) { j.ht = Math.round(j.ttc / (1 + tgc / 100)); const h = v.querySelector(`.cx[data-d="${d}"][data-f="ht"]`); if (h) h.value = fmtMt(j.ht); }
    j.par = S.profil.nom || ""; j.le = new Date().toISOString();
    clearTimeout(tmr); tmr = setTimeout(async () => {
      try { await S.db.doc(`caisse/${k}`).set({ societe: S.soc, mois: S.mois, jours: cx.jours }); toast("Chiffre d'affaires enregistré."); }
      catch (e) { toast("Enregistrement refusé : " + (e.message || e.code)); }
    }, 400);
  }));
  const ttc = $("#fac_ttc"), ht = $("#fac_ht");
  ttc.oninput = () => { if (!ht.dataset.touche && tgc && ttc.value) ht.value = fmtMt(Math.round(num(ttc.value) / (1 + tgc / 100))); };
  ht.oninput = () => (ht.dataset.touche = "1");
  $("#fac_cat").onchange = (e) => { const variable = catVariable(e.target.value); $("#fac_deb").disabled = $("#fac_fin").disabled = variable; };
  $("#fac_cat").onchange({ target: $("#fac_cat") });
  const fp = $("#fac_pay"); if (fp) fp.onchange = () => { const l = $("#fac_payd_l"); l.hidden = !fp.value; if (fp.value && !$("#fac_payd").value) $("#fac_payd").value = $("#fac_date").value || today(); };
  v.querySelectorAll("[data-pay]").forEach((b) => (b.onclick = () => ouvrirPaiement((S.gest.charges[S.soc] || []).find((x) => x.id === b.dataset.pay))));
  const rp = $("#facRappro"); if (rp) rp.onclick = () => ouvrirRapprochement(S.soc);
  ["fac_four", "fac_date", "fac_ttc", "fac_num"].forEach((id) => $("#" + id).addEventListener("input", (e) => (e.target.dataset.touche = "1")));
  $("#fac_cat").addEventListener("change", (e) => (e.target.dataset.touche = "1"));
  $("#fac_fic").onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    const etat = $("#fac_etat"), dire = (t, cls = "") => { etat.hidden = false; etat.className = "small " + cls; etat.textContent = t; };
    dire("Analyse de la facture…");
    try {
      const { txt, mode } = await texteFacture(f, dire);
      const tousCharges = Object.values(S.gest.charges).flat();
      const r = analyserFacture(txt, tousCharges);
      const poser = (id, val) => { const el = $("#" + id); if (val != null && val !== "" && !el.dataset.touche) { el.value = val; el.classList.add("auto"); } };
      poser("fac_four", r.fournisseur); poser("fac_date", r.date); poser("fac_num", r.numero);
      if (r.ttc) poser("fac_ttc", fmtMt(Math.round(r.ttc)));
      if (r.ht && !ht.dataset.touche) { ht.value = fmtMt(Math.round(r.ht)); ht.classList.add("auto"); }
      else if (r.ttc && !ht.dataset.touche && tgc) { ht.value = fmtMt(Math.round(r.ttc / (1 + tgc / 100))); ht.classList.add("auto"); }
      if (r.categorie && !$("#fac_cat").dataset.touche) { $("#fac_cat").value = r.categorie; $("#fac_cat").onchange({ target: $("#fac_cat") }); }
      if (r.periodeDebut && r.periodeFin) { $("#fac_deb").value = r.periodeDebut; $("#fac_fin").value = r.periodeFin; }
      else if (r.date && !catVariable($("#fac_cat").value)) { const m = r.date.slice(0, 7); $("#fac_deb").value = `${m}-01`; $("#fac_fin").value = finMoisDe(m); }
      const trouves = [r.fournisseur && "fournisseur", r.date && "date", r.ht && "HT", r.ttc && "TTC", r.numero && "n°", r.categorie && "catégorie"].filter(Boolean);
      dire(`Analyse terminée (${mode}) : ${trouves.length ? trouves.join(", ") + " trouvés" : "rien de lisible"}. Vérifiez les cases surlignées avant d'enregistrer.${r.notes.length ? " " + r.notes.join(" ; ") + "." : ""}`, trouves.length >= 3 ? "" : "warn");
    } catch (err) { dire("Analyse impossible (" + (err.message || err) + ") : remplissez les cases à la main.", "warn"); }
  };
  const enEdition = S.facEdit && (S.gest.charges[S.soc] || []).find((x) => x.id === S.facEdit);
  if (S.facEdit && !enEdition) S.facEdit = null;
  if (enEdition) {
    const c0 = enEdition, pose = (id, val) => { const i = $("#" + id); if (i) { i.value = val ?? ""; i.dataset.touche = "1"; } };
    pose("fac_four", c0.fournisseur); $("#fac_cat").value = c0.categorie || "autre"; $("#fac_cat").dataset.touche = "1"; $("#fac_cat").onchange({ target: $("#fac_cat") });
    pose("fac_date", c0.date); pose("fac_ht", fmtMt(c0.ht)); pose("fac_ttc", c0.ttc ? fmtMt(c0.ttc) : ""); pose("fac_num", c0.numero); pose("fac_note", c0.note); pose("fac_ech", c0.echeance); const rg = $("#fac_pay"); if (rg) { const lab = rg.closest("label"); lab.innerHTML = `Paiement<div class="row" style="gap:8px;align-items:center;min-height:38px">${htmlPaiement(c0, false)}<button type="button" class="ghost" id="fac_paymod">${etatPaiement(c0).etat === "payee" ? "Modifier le paiement" : "Marquer payée"}</button></div>`; $("#fac_payd_l").hidden = true; const majPay = () => { const d = $("#fac_paymod"); if (!d) return; d.previousElementSibling.outerHTML = htmlPaiement(c0, false); d.textContent = etatPaiement(c0).etat === "payee" ? "Modifier le paiement" : "Marquer payée"; }; $("#fac_paymod").onclick = () => ouvrirPaiement(c0, majPay); }
    if (c0.periodeDebut) pose("fac_deb", c0.periodeDebut); if (c0.periodeFin) pose("fac_fin", c0.periodeFin);
    $("#fac_stop").onclick = () => { S.facEdit = null; render(); };
    setTimeout(() => { const f0 = $("#facForm"); if (f0) f0.scrollIntoView({ behavior: "smooth", block: "center" }); }, 50);
  }
  $("#fac_ok").onclick = async (e) => {
    const b = e.target; let f = $("#fac_fic").files[0];
    if (enEdition) return enregistrerModifFacture(enEdition, b, f);
    const c = { societe: S.soc, fournisseur: $("#fac_four").value.trim(), categorie: $("#fac_cat").value, date: $("#fac_date").value,
      ht: num(ht.value), ttc: num(ttc.value) || null, numero: $("#fac_num").value.trim(), note: $("#fac_note").value.trim(), par: S.profil.nom || "", le: new Date().toISOString(), echeance: $("#fac_ech").value || null };
    if ($("#fac_pay") && $("#fac_pay").value) { c.payee = true; c.paiements = [{ le: $("#fac_payd").value || c.date || today(), montant: num(ttc.value) || num(ht.value), mode: $("#fac_pay").value, ref: "indiquée payée au dépôt", par: S.profil.nom || "", saisiLe: new Date().toISOString() }]; }
    if (!catVariable(c.categorie)) { c.periodeDebut = $("#fac_deb").value || `${S.mois}-01`; c.periodeFin = $("#fac_fin").value || finMoisDe(S.mois); if (c.periodeFin < c.periodeDebut) { toast("La fin de période précède le début."); return; } }
    if (!c.date || !c.ht) { toast("Indiquez au moins la date et le montant HT."); return; }
    const doublon = (S.gest.charges[S.soc] || []).find((x) => !x.annulee && x.fournisseur && x.fournisseur === c.fournisseur && ((c.numero && x.numero === c.numero) || (x.date === c.date && num(x.ht) === c.ht)));
    if (doublon && b.dataset.ok !== "1") { b.dataset.ok = "1"; toast("Une facture identique (même fournisseur, même n° ou même date et montant) existe déjà. Cliquez à nouveau pour l'enregistrer quand même."); return; }
    b.disabled = true; b.textContent = "Enregistrement…";
    try {
      if (f) f = await compresserImage(f);
      if (f) {
        const propre = f.name.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w.\-]+/g, "_").slice(-80);
        const chemin = `${S.soc}/${c.date.slice(0, 7)}/${Date.now()}-${propre}`;
        const { error } = await S.sb.storage.from("factures").upload(chemin, f, { contentType: f.type || "application/octet-stream" });
        if (error) throw error; c.fichier = chemin;
      }
      const r = await S.db.collection("charges").add(c);
      (S.gest.charges[S.soc] = S.gest.charges[S.soc] || []).push({ id: r.id, ...c });
      toast(c.fichier ? "Facture enregistrée et archivée." : "Facture enregistrée (sans fichier joint)."); render();
    } catch (e2) { toast("Enregistrement impossible : " + (e2.message || e2)); b.disabled = false; b.textContent = "Enregistrer et archiver la facture"; }
  };
  v.querySelectorAll("[data-facv]").forEach((b) => (b.onclick = async () => {
    const w = window.open("", "_blank");
    const { data, error } = await S.sb.storage.from("factures").createSignedUrl(b.dataset.facv, 120);
    if (error) { if (w) w.close(); toast("Ouverture impossible : " + error.message); return; }
    if (w) w.location = data.signedUrl; else location.assign(data.signedUrl);
  }));
  v.querySelectorAll("[data-face]").forEach((b) => (b.onclick = () => { S.facEdit = b.dataset.face; render(); }));
  v.querySelectorAll("[data-facx]").forEach((b) => (b.onclick = () => { const c = (S.gest.charges[S.soc] || []).find((x) => x.id === b.dataset.facx); if (c) ouvrirSuppressionFacture(c); }));
}
/* Suppression d'une facture déposée par erreur : déplacement vers le bon restaurant, suppression définitive (tracée en base), ou annulation gardée aux archives */
const peutSupprimerFacture = (c) => !c.annulee && !S.compta && (S.admin || (!(c.paiements || []).length && c.le && Date.now() - new Date(c.le).getTime() < 7 * 86400000));
function ouvrirSuppressionFacture(c) {
  const autres = S.socs.filter((x) => x.id !== c.societe), nomS = (id) => { const x = S.socs.find((y) => y.id === id) || {}; return x.enseigne || ENSEIGNES[id] || x.nom || id; };
  const dlg = document.createElement("div"); dlg.className = "modal-fond";
  dlg.innerHTML = `<div class="panel modal" role="dialog" aria-label="Supprimer la facture"><h2>Supprimer cette facture ?</h2>
    <p style="margin:0"><b>${esc(c.fournisseur || "Sans fournisseur")}</b>${c.numero ? ` · n° ${esc(c.numero)}` : ""} · ${frDate(c.date)} · ${F(num(c.ttc) || num(c.ht))} F · déposée sur <b>${esc(nomS(c.societe))}</b></p>
    ${(c.paiements || []).length ? '<p class="small" style="margin:0;color:var(--warn)">Attention : des paiements sont enregistrés sur cette facture.</p>' : ""}
    ${autres.length ? `<fieldset class="pl-rj" style="margin:0"><legend><b>Elle concerne un autre restaurant</b></legend><div class="row" style="gap:8px;align-items:end;flex-wrap:wrap"><label class="grow">Restaurant concerné<select id="sf_soc">${autres.map((x) => `<option value="${esc(x.id)}">${esc(nomS(x.id))}</option>`).join("")}</select></label><button class="primary" id="sf_dep">Déplacer la facture</button></div>
      <p class="small muted" style="margin:4px 0 0">La facture et son fichier passent sur le bon restaurant, sans rien ressaisir.</p></fieldset>` : `<p class="small muted" style="margin:0">Si elle concerne un autre restaurant, supprimez-la ici puis redéposez-la (ou prévenez le gérant).</p>`}
    <fieldset class="pl-rj" style="margin:0"><legend><b>Erreur de saisie ou doublon</b></legend><label>Motif (facultatif)<input id="sf_motif" placeholder="ex. doublon, mauvais restaurant…"></label>
      <button class="danger" id="sf_sup" style="margin-top:6px">Supprimer définitivement</button><p class="small muted" style="margin:4px 0 0">La facture disparaît de l'application. Une trace est conservée en base (qui, quand, pourquoi).</p></fieldset>
    ${S.admin ? `<button class="link" id="sf_ann">Ou annuler en la gardant aux archives (retirée des calculs)</button>` : ""}
    <div class="row"><button id="sf_ko">Fermer</button></div></div>`;
  document.body.appendChild(dlg); const qs = (x) => dlg.querySelector(x), fermer = () => dlg.remove(); qs("#sf_ko").onclick = fermer;
  const apres = (msg) => { fermer(); toast(msg); S.gest = { caisse: {}, charges: {}, charge: {} }; S.arch = null; if (S.dt) S.dt.data = null; render(); };
  if (qs("#sf_dep")) qs("#sf_dep").onclick = async () => { const dest = qs("#sf_soc").value, bt = qs("#sf_dep"); bt.disabled = true; bt.textContent = "Déplacement…";
    try { const m = { societe: dest, deplaceeDe: c.societe, deplaceeLe: new Date().toISOString(), deplaceePar: S.profil.nom || "" };
      if (c.fichier) { const nouveau = c.fichier.replace(/^[^/]+\//, dest + "/"); const { error } = await S.sb.storage.from("factures").copy(c.fichier, nouveau); if (error && !/exists/i.test(error.message)) throw error; m.fichier = nouveau; }
      await S.db.doc("charges/" + c.id).update(m); apres(`Facture déplacée vers ${nomS(dest)}.`);
    } catch (e) { toast("Déplacement impossible : " + (e.message || e)); bt.disabled = false; bt.textContent = "Déplacer la facture"; } };
  qs("#sf_sup").onclick = async () => { if (!confirm("Supprimer définitivement cette facture ?")) return;
    const { error } = await S.sb.rpc("supprimer_facture", { p_id: c.id, p_motif: qs("#sf_motif").value.trim() || null });
    if (error) { toast("Suppression impossible : " + error.message); return; } apres("Facture supprimée."); };
  if (qs("#sf_ann")) qs("#sf_ann").onclick = async () => { try { const m = { annulee: true, annuleeLe: new Date().toISOString(), annuleePar: S.profil.nom || "" };
      await S.db.doc(`charges/${c.id}`).update(m); apres("Facture annulée : retirée des calculs, le fichier reste aux archives."); } catch (e) { toast("Annulation impossible : " + (e.message || e.code)); } };
}

async function enregistrerModifFacture(c0, b, f) {
  const ht = $("#fac_ht"), ttc = $("#fac_ttc");
  const n = { fournisseur: $("#fac_four").value.trim(), categorie: $("#fac_cat").value, date: $("#fac_date").value, ht: num(ht.value), ttc: num(ttc.value) || null, numero: $("#fac_num").value.trim(), note: $("#fac_note").value.trim(), echeance: $("#fac_ech").value || null };
  if (!catVariable(n.categorie)) { n.periodeDebut = $("#fac_deb").value || `${(n.date || S.mois).slice(0, 7)}-01`; n.periodeFin = $("#fac_fin").value || finMoisDe((n.date || S.mois).slice(0, 7)); if (n.periodeFin < n.periodeDebut) { toast("La fin de période précède le début."); return; } }
  else { n.periodeDebut = null; n.periodeFin = null; }
  if (!n.date || !n.ht) { toast("Indiquez au moins la date et le montant HT."); return; }
  const avant = {}; Object.keys(n).forEach((k) => { const a = c0[k] ?? null, z = n[k] ?? null; if (String(a ?? "") !== String(z ?? "")) avant[k] = a; });
  if (!Object.keys(avant).length && !f) { toast("Aucune modification à enregistrer."); return; }
  b.disabled = true; b.textContent = "Enregistrement…";
  try {
    if (f) {
      f = await compresserImage(f);
      const propre = f.name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\w.\-]+/g, "_").slice(-80);
      const chemin = `${S.soc}/${n.date.slice(0, 7)}/${Date.now()}-${propre}`;
      const { error } = await S.sb.storage.from("factures").upload(chemin, f, { contentType: f.type || "application/octet-stream" });
      if (error) throw error; avant.fichier = c0.fichier || null; n.fichier = chemin;
    }
    const m = { ...n, historique: [...(c0.historique || []), { le: new Date().toISOString(), par: S.profil.nom || "", avant }], modifieeLe: new Date().toISOString(), modifieePar: S.profil.nom || "" };
    await S.db.doc(`charges/${c0.id}`).update(m); Object.assign(c0, m);
    if (S.arch && S.arch.liste) { const a = S.arch.liste.find((x) => x.id === c0.id); if (a) Object.assign(a, m); }
    S.facEdit = null; toast("Facture modifiée. L'ancienne version reste dans son historique."); render();
  } catch (e) { toast("Modification impossible : " + (e.message || e.code || e)); b.disabled = false; b.textContent = "Enregistrer les modifications"; }
}

/* ---------- Onglet « Archives comptables » : toutes les factures déposées, conservées 10 ans ---------- */
S.arch = null; S.archF = null;
function renderArchivesCompta(v) {
  if (!S.arch) {
    v.innerHTML = `<div class="panel"><p class="muted">Chargement des archives…</p></div>`;
    S.arch = { charge: true };
    S.db.collection("charges").get().then((q) => { S.arch = { liste: q.docs.map((d) => ({ id: d.id, ...d.data() })) }; if (S.tab === "archives") render(); })
      .catch((e) => { S.arch = { erreur: e.message || String(e) }; if (S.tab === "archives") render(); });
    return;
  }
  if (S.arch.charge) return;
  if (S.arch.erreur) { v.innerHTML = `<div class="panel">Lecture impossible : ${esc(S.arch.erreur)}</div>`; return; }
  const socs = S.socs.map((x) => x.id), nomSoc = (id) => { const x = S.socs.find((y) => y.id === id) || {}; return x.enseigne || ENSEIGNES[id] || x.nom || id; };
  const annees = [...new Set(S.arch.liste.map((c) => (c.date || "").slice(0, 4)).filter(Boolean))].sort().reverse();
  const F0 = S.archF || (S.archF = { soc: S.soc || "", annee: annees[0] || String(new Date().getFullYear()), mois: "", cat: "", txt: "", annulees: false });
  F0.soc = S.soc || "";
  const liste = S.arch.liste.filter((c) => socs.includes(c.societe) && (!F0.soc || c.societe === F0.soc) && (!F0.annee || (c.date || "").startsWith(F0.annee))
    && (!F0.mois || (c.date || "").slice(5, 7) === F0.mois) && (!F0.cat || c.categorie === F0.cat) && (F0.annulees || !c.annulee)
    && (!F0.txt || `${c.fournisseur} ${c.numero} ${c.note}`.toLowerCase().includes(F0.txt.toLowerCase())))
    .sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  const tot = liste.reduce((a, c) => { if (!c.annulee) { a.ht += num(c.ht); a.ttc += num(c.ttc); } return a; }, { ht: 0, ttc: 0 });
  const sansFichier = liste.filter((c) => !c.fichier).length;
  const opt = (val, lib, cur) => `<option value="${esc(val)}" ${val === cur ? "selected" : ""}>${esc(lib)}</option>`;
  v.innerHTML = `<div class="panel"><div class="row"><h2 class="grow">${S.compta ? `Factures · ${esc(nomSoc(S.soc))}` : "Archives comptables"}</h2><button id="arZip">Télécharger les fichiers (ZIP)</button><button id="arXlsx">Export Excel</button></div>
    <p class="small muted" style="margin:0">Toutes les factures déposées, avec leur fichier d'origine. Elles sont conservées au moins 10 ans (durée légale des pièces comptables) : aucun fichier ne peut être supprimé avant ce délai. Une facture annulée reste archivée.</p>
    <div class="row" style="flex-wrap:wrap">
      <select id="arAn" aria-label="Année">${opt("", "Toutes les années", F0.annee)}${annees.map((a) => opt(a, a, F0.annee)).join("")}</select>
      <select id="arMois" aria-label="Mois">${opt("", "Tous les mois", F0.mois)}${["01","02","03","04","05","06","07","08","09","10","11","12"].map((m) => opt(m, moisLib(`2000-${m}`).replace(/ 2000/, "").toLowerCase(), F0.mois)).join("")}</select>
      <select id="arCat" aria-label="Catégorie">${opt("", "Toutes catégories", F0.cat)}${CATEGORIES.map(([k, l]) => opt(k, l, F0.cat)).join("")}</select>
      <input id="arTxt" placeholder="Fournisseur, n°…" value="${esc(F0.txt)}" style="width:12em">
      <label class="check small"><input type="checkbox" id="arAnn" ${F0.annulees ? "checked" : ""}> Afficher les annulées</label>
    </div>
    <div class="tbl-wrap"><table><thead><tr><th>Date</th><th>Restaurant</th><th>Fournisseur</th><th>N°</th><th>Catégorie</th><th class="num">HT</th><th class="num">TTC</th><th>Paiement</th><th>Déposée par</th><th></th></tr></thead><tbody>
    ${liste.map((c) => `<tr${c.annulee ? ' class="muted"' : ""}><td>${esc(frDate(c.date))}</td><td class="small">${esc(nomSoc(c.societe))}</td><td>${esc(c.fournisseur || "")}${c.annulee ? ' <span class="chip">annulée</span>' : ""}</td><td class="small">${esc(c.numero || "")}</td><td class="small">${esc(catLib(c.categorie))}</td><td class="num">${F(num(c.ht))}</td><td class="num">${c.ttc ? F(num(c.ttc)) : ""}</td><td>${c.annulee ? "" : htmlPaiement(c, !S.compta)}</td><td class="small">${esc(c.par || "")}<div class="muted">${esc(frDate((c.le || "").slice(0, 10)))}</div></td><td class="row" style="gap:6px;flex-wrap:nowrap">${c.fichier ? `<button class="link" data-arv="${esc(c.fichier)}">Ouvrir</button>` : '<span class="small muted">sans fichier</span>'}${c.annulee || S.compta ? "" : `<button class="link" data-are="${esc(c.id)}">Modifier</button>`}${peutSupprimerFacture(c) ? `<button class="link" data-arx="${esc(c.id)}">Supprimer</button>` : ""}${S.compta && !c.annulee ? `<button class="link" data-arq="${esc(c.id)}">Question</button>` : ""}</td></tr>`).join("") || `<tr><td colspan="10" class="muted">Aucune facture pour ces critères.</td></tr>`}
    <tr><td colspan="5"><b>Total (${liste.filter((c) => !c.annulee).length} facture(s))</b></td><td class="num"><b>${F(tot.ht)}</b></td><td class="num"><b>${F(tot.ttc)}</b></td><td colspan="3"></td></tr>
    </tbody></table></div>
    ${sansFichier ? `<p class="small muted" style="margin:0">${sansFichier} facture(s) sans fichier joint : pensez à les déposer pour votre comptable.</p>` : ""}
  </div>`;
  const maj = (k, val) => { F0[k] = val; render(); };
  $("#arAn").onchange = (e) => maj("annee", e.target.value);
  $("#arMois").onchange = (e) => maj("mois", e.target.value); $("#arCat").onchange = (e) => maj("cat", e.target.value);
  $("#arAnn").onchange = (e) => maj("annulees", e.target.checked);
  let tm; $("#arTxt").oninput = (e) => { clearTimeout(tm); tm = setTimeout(() => { maj("txt", e.target.value); const i = $("#arTxt"); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 350); };
  v.querySelectorAll("[data-arx]").forEach((b) => (b.onclick = () => { const c = S.arch.liste.find((x) => x.id === b.dataset.arx); if (c) ouvrirSuppressionFacture(c); }));
  v.querySelectorAll("[data-arq]").forEach((b) => (b.onclick = () => { const c = S.arch.liste.find((x) => x.id === b.dataset.arq); if (c) nouvelleDemande({ type: "facture", id: c.id, lib: `Facture ${c.fournisseur || ""} n° ${c.numero || "—"} du ${frDate(c.date)} (${F(montantFacture(c))} F)` }); }));
  v.querySelectorAll("[data-pay]").forEach((b) => (b.onclick = () => ouvrirPaiement(((S.arch && S.arch.liste) || []).find((x) => x.id === b.dataset.pay))));
  v.querySelectorAll("[data-are]").forEach((b) => (b.onclick = () => {
    const c = (S.arch.liste || []).find((x) => x.id === b.dataset.are); if (!c) return;
    const mois = (c.periodeDebut && !catVariable(c.categorie) ? c.periodeDebut : c.date || S.mois).slice(0, 7);
    if (c.societe && c.societe !== S.soc) { S.soc = c.societe; $("#selSoc").value = c.societe; store.set("paie.soc", S.soc); }
    S.gest = { caisse: {}, charges: {}, charge: {} }; S.mois = mois; $("#selMois").value = mois; store.set("paie.mois", mois);
    S.facEdit = c.id; S.tab = "caisse"; renderTabs(); resub();
  }));
  v.querySelectorAll("[data-arv]").forEach((b) => (b.onclick = async () => {
    const w = window.open("", "_blank");
    const { data, error } = await S.sb.storage.from("factures").createSignedUrl(b.dataset.arv, 120); journalAcces("ouverture", b.dataset.arv.split("/").pop());
    if (error) { if (w) w.close(); toast("Ouverture impossible : " + error.message); return; }
    if (w) w.location = data.signedUrl; else location.assign(data.signedUrl);
  }));
  const titreSel = [F0.soc ? nomSoc(F0.soc) : "Tous", F0.annee || "toutes-annees", F0.mois].filter(Boolean).join("_");
  $("#arXlsx").onclick = () => {
    const rows = liste.map((c) => ({ Date: frDate(c.date), Restaurant: nomSoc(c.societe), Fournisseur: c.fournisseur || "", "N° facture": c.numero || "", Catégorie: catLib(c.categorie), "Compte proposé": compteCat(c.categorie), "Montant HT": num(c.ht), "TGC": c.ttc ? num(c.ttc) - num(c.ht) : "", "Montant TTC": c.ttc ? num(c.ttc) : "", "Période": c.periodeDebut ? `${frDate(c.periodeDebut)} - ${frDate(c.periodeFin)}` : "", Statut: c.annulee ? "Annulée" : "", Paiement: c.annulee ? "" : etatPaiement(c).libelle, "Payée le": (c.paiements || []).map((x) => frDate(x.le)).join(", "), "Mode de paiement": [...new Set((c.paiements || []).map((x) => x.mode).filter(Boolean))].join(", "), "Reste dû": c.annulee ? "" : etatPaiement(c).reste, "Déposée par": c.par || "", "Déposée le": frDate((c.le || "").slice(0, 10)), Fichier: c.fichier ? c.fichier.split("/").pop().replace(/^\d+-/, "") : "" }));
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), "Factures");
    enregistrerFichier(nomFichier(`Factures_${titreSel}.xlsx`), XLSX.write(wb, { type: "array", bookType: "xlsx" })); journalAcces("export", `journal des achats ${titreSel}`);
  };
  $("#arZip").onclick = async (e) => {
    const b = e.target, avec = liste.filter((c) => c.fichier); if (!avec.length) { toast("Aucun fichier à télécharger."); return; } journalAcces("téléchargement", `ZIP ${avec.length} factures ${titreSel}`);
    b.disabled = true; const z = new JSZip(); let n = 0;
    try {
      for (const c of avec) {
        b.textContent = `Préparation ${++n}/${avec.length}…`;
        const { data, error } = await S.sb.storage.from("factures").download(c.fichier); if (error) throw error;
        const nomF = `${nomSoc(c.societe)}/${(c.date || "").slice(0, 7)}/${c.date || ""}_${(c.fournisseur || "facture").replace(/[^\w\-]+/g, "_")}_${c.fichier.split("/").pop().replace(/^\d+-/, "")}`;
        z.file(nomF.normalize("NFD").replace(/[̀-ͯ]/g, ""), data);
      }
      await enregistrerFichier(nomFichier(`Factures_${titreSel}.zip`), await z.generateAsync({ type: "blob" }));
    } catch (err) { toast("Téléchargement impossible : " + (err.message || err)); }
    b.disabled = false; b.textContent = "Télécharger les fichiers (ZIP)";
  };
}

/* ---------- Onglet « Rentabilité » (gérant) ---------- */
function masseSalariale(soc) {
  // Coût employeur du mois : clôture si elle existe, sinon calcul en cours ; montant manuel pour un restaurant hors paie
  if (soc.horsPaie || num(soc.masseManuelle)) return { total: num(soc.masseManuelle), source: "montant mensuel saisi dans les paramètres" };
  if (S.cloture && S.cloture.bulletins) return { total: S.cloture.bulletins.reduce((a, x) => a + (x.b.cout || 0), 0), source: "paie clôturée du mois" };
  const act = actifsDuMois(); if (!act.length) return { total: 0, source: "aucun salarié ce mois-ci" };
  return { total: act.reduce((a, s) => a + (calculer(s).cout || 0), 0), source: "paie du mois en cours (non clôturée)" };
}
function calculRentab(soc) {
  const k = cle(), cx = S.gest.caisse[k] || { jours: {} }, auj = jourLocal();
  const tous = joursDuMois(S.mois), n = tous.length, jours = tous.filter((d) => d <= auj);
  const ca = (d) => { const j = cx.jours[d] || {}; return num(j.ht) || (num(j.ttc) && num(soc.tauxTGC) ? num(j.ttc) / (1 + num(soc.tauxTGC) / 100) : num(j.ttc)); };
  const caMois = jours.reduce((a, d) => a + ca(d), 0);
  const ch = chargesDuMois(S.soc, S.mois);
  const achats = ch.filter((c) => catVariable(c.categorie)).reduce((a, c) => a + num(c.ht), 0);
  const moisPasse = S.mois < auj.slice(0, 7);
  const tauxTheo = num(soc.tauxMatiere) || 30;
  const reel = moisPasse && achats > 0 && caMois > 0;
  const tauxMat = reel ? achats / caMois * 100 : tauxTheo;
  const fixeJour = (d) => ch.filter((c) => !catVariable(c.categorie)).reduce((a, c) => {
    const deb = c.periodeDebut || `${S.mois}-01`, fin = c.periodeFin || finMoisDe(S.mois);
    return d >= deb && d <= fin ? a + num(c.ht) / nbJours(deb, fin) : a;
  }, 0);
  const ms = masseSalariale(soc), persoJour = ms.total / n, redev = num(soc.redevancePct);
  const recurrentes = (soc.chargesFixes || []).filter((x) => num(x.montant));
  const recMois = recurrentes.reduce((a, x) => a + num(x.montant), 0), recJour = recMois / n;
  const lignes = jours.map((d) => {
    const c = ca(d), mat = c * tauxMat / 100, red = c * redev / 100, fx = fixeJour(d);
    return { d, ca: c, mat, red, fx, rec: recJour, perso: persoJour, res: c - mat - red - fx - recJour - persoJour, saisi: !!(cx.jours[d] && (cx.jours[d].ht || cx.jours[d].ttc)) };
  });
  const t = lignes.reduce((a, l) => { for (const x of ["ca", "mat", "red", "fx", "rec", "perso", "res"]) a[x] += l[x]; return a; }, { ca: 0, mat: 0, red: 0, fx: 0, rec: 0, perso: 0, res: 0 });
  const saisis = lignes.filter((l) => l.saisi), manquants = lignes.filter((l) => !l.saisi).map((l) => l.d);
  const projCA = saisis.length ? t.ca / saisis.length * n : 0;
  const fixeMois = tous.reduce((a, d) => a + fixeJour(d), 0) + recMois;
  // Double compte possible : facture saisie dans une catégorie déjà couverte par une charge fixe récurrente
  const doublons = [...new Set(ch.filter((c) => !catVariable(c.categorie) && recurrentes.some((x) => x.cat === c.categorie)).map((c) => catLib(c.categorie)))];
  const projRes = projCA - projCA * (tauxMat + redev) / 100 - fixeMois - ms.total;
  return { lignes, t, tauxMat, reel, tauxTheo, achats, ms, redev, manquants, projCA, projRes, fixeMois, n, nbFactures: ch.length, recurrentes, recMois, doublons };
}
function ligneCF(x, i) {
  return `<tr><td><input class="cf-lib" value="${esc(x.lib || "")}" aria-label="Libellé" placeholder="ex. Loyer"></td>
    <td><select class="cf-cat" aria-label="Catégorie">${CATEGORIES.filter(([k]) => !catVariable(k)).map(([k, l]) => `<option value="${k}" ${k === x.cat ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></td>
    <td class="num"><input class="cf-mt mt" inputmode="numeric" value="${esc(fmtMt(x.montant))}" style="width:9em" aria-label="Montant mensuel"></td>
    <td><button class="link cf-del" type="button">Retirer</button></td></tr>`;
}
function lierCF() { document.querySelectorAll(".cf-del").forEach((b) => (b.onclick = () => b.closest("tr").remove())); }
function renderRentab(v) {
  const soc = socDoc(); if (!soc) { v.innerHTML = `<div class="panel empty">Choisissez un restaurant.</div>`; return; }
  const k = cle();
  if (!S.gest.caisse[k]) { v.innerHTML = `<div class="panel"><p class="muted">Chargement…</p></div>`; chargerGestion(S.soc, S.mois).then(() => S.tab === "rentab" && render()); return; }
  const r = calculRentab(soc), t = r.t, hier = r.lignes.filter((l) => l.saisi).slice(-1)[0];
  const cls = (x) => (x >= 0 ? "pos" : "neg");
  const kpi = (lib, val, sous, c = "") => `<div class="kpi"><span class="small muted">${lib}</span><b class="${c}">${val}</b><span class="small muted">${sous || ""}</span></div>`;
  const max = Math.max(1, ...r.lignes.map((l) => Math.abs(l.res)));
  const W = 640, H = 150, bw = W / Math.max(1, r.n);
  const svg = `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" role="img" aria-label="Résultat par jour">
    <line x1="0" x2="${W}" y1="${H / 2}" y2="${H / 2}" stroke="var(--line,#ccd)"/>
    ${r.lignes.map((l, i) => { const h = Math.abs(l.res) / max * (H / 2 - 6); return `<rect x="${i * bw + 1}" y="${l.res >= 0 ? H / 2 - h : H / 2}" width="${Math.max(1, bw - 2)}" height="${h}" fill="${l.res >= 0 ? "#2f8f5b" : "#c0392b"}" opacity="${l.saisi ? 1 : 0.35}"><title>${frDate(l.d)} : ${F(Math.round(l.res))} F</title></rect>`; }).join("")}
  </svg>`;
  v.innerHTML = `<div class="panel"><div class="row" style="flex-wrap:wrap"><h2 class="grow">Rentabilité · ${esc(soc.enseigne || ENSEIGNES[soc.id] || soc.nom)} · ${esc(moisLib(S.mois).toLowerCase())}</h2><button class="primary" id="rbBanque" title="État de gestion des derniers mois et projection, à imprimer ou enregistrer en PDF">🖨 Imprimer un état pour la banque</button></div>
    <div class="kpis">
      ${kpi("Résultat du dernier jour saisi", hier ? F(Math.round(hier.res)) + " F" : "—", hier ? frDate(hier.d) + " · CA HT " + F(Math.round(hier.ca)) + " F" : "aucun CA saisi", hier ? cls(hier.res) : "")}
      ${kpi("Résultat cumulé du mois", F(Math.round(t.res)) + " F", `sur ${r.lignes.length} jour(s)`, cls(t.res))}
      ${kpi("CA HT cumulé", F(Math.round(t.ca)) + " F", r.projCA ? "projection fin de mois " + F(Math.round(r.projCA)) + " F" : "")}
      ${kpi("Projection résultat fin de mois", r.projCA ? F(Math.round(r.projRes)) + " F" : "—", "au rythme actuel", r.projCA ? cls(r.projRes) : "")}
    </div>
    ${svg}
    <ul class="alerts">
      ${r.manquants.length ? `<li class="bad">CA non saisi pour ${r.manquants.length} jour(s) : ${r.manquants.slice(-6).map(frDate).join(", ")}${r.manquants.length > 6 ? "…" : ""} (onglet Caisse & factures).</li>` : ""}
      <li>Coût matière : ${r.reel ? `<b>réel ${r.tauxMat.toFixed(1).replace(".", ",")} %</b> (achats du mois ${F(Math.round(r.achats))} F HT / CA)` : `<b>théorique ${r.tauxTheo} %</b> du CA${r.achats ? ` (achats déjà saisis : ${F(Math.round(r.achats))} F HT ; le taux réel s'appliquera une fois le mois terminé)` : " (aucune facture de marchandises saisie)"}`}.</li>
      <li>Personnel : ${F(Math.round(r.ms.total))} F de coût employeur sur le mois (${esc(r.ms.source)}), soit ${F(Math.round(r.ms.total / r.n))} F par jour.</li>
      <li>Charges fixes récurrentes : ${r.recurrentes.length ? r.recurrentes.map((x) => `${esc(x.lib)} ${F(num(x.montant))} F`).join(" · ") + ` = ${F(r.recMois)} F par mois, soit ${F(Math.round(r.recMois / r.n))} F par jour` : "aucune (à renseigner ci-dessous)"}.</li>
      <li>Autres charges (factures) : ${r.nbFactures ? `${F(Math.round(r.fixeMois - r.recMois))} F HT sur le mois, réparties par jour` : "aucune facture saisie pour ce mois"}.${r.redev ? ` Redevance franchise : ${r.redev} % du CA.` : ""}</li>
      ${r.doublons.length ? `<li class="bad">Attention, double compte possible : des factures « ${esc(r.doublons.join(", "))} » sont saisies alors que cette charge figure déjà dans les charges fixes récurrentes. Annulez la facture ou retirez la charge récurrente.</li>` : ""}
    </ul>
    <div class="tbl-wrap"><table><thead><tr><th>Jour</th><th class="num">CA HT</th><th class="num">Matières</th>${r.redev ? `<th class="num">Redevance</th>` : ""}<th class="num">Personnel</th><th class="num">Charges fixes</th><th class="num">Autres charges</th><th class="num">Résultat</th></tr></thead><tbody>
    ${r.lignes.slice().reverse().map((l) => `<tr${l.saisi ? "" : ' class="muted"'}><td>${esc(frDate(l.d))}${l.saisi ? "" : ' <span class="chip">CA non saisi</span>'}</td><td class="num">${F(Math.round(l.ca))}</td><td class="num">${F(Math.round(l.mat))}</td>${r.redev ? `<td class="num">${F(Math.round(l.red))}</td>` : ""}<td class="num">${F(Math.round(l.perso))}</td><td class="num">${F(Math.round(l.rec))}</td><td class="num">${F(Math.round(l.fx))}</td><td class="num ${cls(l.res)}"><b>${F(Math.round(l.res))}</b></td></tr>`).join("")}
    <tr><td><b>Total</b></td><td class="num"><b>${F(Math.round(t.ca))}</b></td><td class="num"><b>${F(Math.round(t.mat))}</b></td>${r.redev ? `<td class="num"><b>${F(Math.round(t.red))}</b></td>` : ""}<td class="num"><b>${F(Math.round(t.perso))}</b></td><td class="num"><b>${F(Math.round(t.rec))}</b></td><td class="num"><b>${F(Math.round(t.fx))}</b></td><td class="num ${cls(t.res)}"><b>${F(Math.round(t.res))}</b></td></tr>
    </tbody></table></div>
  </div>
  <div class="panel"><h2>Paramètres de calcul · ${esc(soc.enseigne || ENSEIGNES[soc.id] || soc.nom)}</h2>
    <div class="form" id="rbForm">
      <label>Logiciel de caisse<input name="caisse" value="${esc(soc.caisse || "")}" placeholder="Biborne, Izipass, Freebird…"></label>
      <label>Taux de TGC moyen sur les ventes<input value="${soc.tauxTGC != null ? String(soc.tauxTGC).replace(".", ",") + " %" : "à renseigner ci-dessous"}" disabled title="Calculé d'après la ventilation TGC ci-dessous"></label>
      <label>Coût matière théorique (% du CA HT)<input name="tauxMatiere" type="number" step="0.1" value="${esc(soc.tauxMatiere ?? 30)}"></label>
      <label>Redevance franchise (% du CA HT)<input name="redevancePct" type="number" step="0.1" value="${esc(soc.redevancePct ?? "")}" placeholder="si non facturée à part"></label>
      <label>Coût du personnel mensuel (si hors logiciel de paie)<input name="masseManuelle" class="mt" data-num="1" inputmode="numeric" value="${esc(fmtMt(soc.masseManuelle))}" placeholder="${soc.horsPaie ? "obligatoire pour ce restaurant" : "laisser vide : repris de la paie"}"></label>
    </div>
    <h3>TGC sur les ventes</h3>
    <p class="small muted" style="margin:0">Note DSF : 6 % pour les repas (sur place et à emporter prêts à consommer), l'eau et les boissons chaudes · 22 % pour les boissons sucrées · 11 % pour l'alcool importé servi au repas, 22 % hors repas (bar). Indiquez la part estimée du CA de chaque catégorie (d'après les tickets Z) : elle sert au CA HT et au journal des ventes du comptable.</p>
    <div class="tbl-wrap"><table id="tgcTab"><thead><tr><th>Catégorie de ventes</th><th class="num">Taux TGC (%)</th><th class="num">Part du CA (%)</th><th></th></tr></thead><tbody>
    ${ventilationTGC(soc).map((x) => `<tr><td><input class="tg-lib" value="${esc(x.lib)}" style="width:100%"></td><td class="num"><select class="tg-taux">${[3, 6, 11, 22].map((t) => `<option ${num(x.taux) === t ? "selected" : ""}>${t}</option>`).join("")}</select></td><td class="num"><input class="tg-part" type="number" min="0" max="100" step="1" value="${num(x.part)}" style="width:5em;text-align:right"></td><td><button class="link tg-x">✕</button></td></tr>`).join("")}
    </tbody></table></div><div class="row"><button class="link" id="tgAdd">+ Ajouter une catégorie</button><span class="small muted" id="tgSum"></span></div>
    <h3>Charges fixes récurrentes (montant mensuel)</h3>
    <div class="tbl-wrap"><table id="cfTab"><thead><tr><th>Libellé</th><th>Catégorie</th><th class="num">Montant par mois (F)</th><th></th></tr></thead><tbody>
    ${(soc.chargesFixes || []).map((x, i) => ligneCF(x, i)).join("")}
    </tbody></table></div>
    <div class="row"><button class="link" id="cfAdd">+ Ajouter une charge fixe</button><span class="small muted grow">Comptées chaque jour à raison de 1/30e environ (montant ÷ nombre de jours du mois). Ne saisissez pas en plus les factures correspondantes.</span></div>
    <div class="row"><button class="primary" id="rbSave">Enregistrer les paramètres</button><span class="small muted grow">Si la redevance est facturée chaque mois, saisissez plutôt la facture (catégorie « Redevances ») et laissez ce taux vide.</span></div>
  </div>`;
  $("#rbBanque").onclick = ouvrirRapportBanque;
  $("#cfAdd").onclick = () => { const tb = $("#cfTab tbody"); tb.insertAdjacentHTML("beforeend", ligneCF({ lib: "", cat: "autres", montant: "" }, tb.children.length)); lierCF(); };
  lierCF();
  const tgLier = () => { const lignes = [...document.querySelectorAll("#tgcTab tbody tr")], tot = lignes.reduce((a, tr) => a + num(tr.querySelector(".tg-part").value), 0), moy = lignes.reduce((a, tr) => a + num(tr.querySelector(".tg-part").value) * num(tr.querySelector(".tg-taux").value), 0) / 100;
    $("#tgSum").innerHTML = `Total des parts : <b style="color:${tot === 100 ? "inherit" : "var(--bad)"}">${tot} %</b> · taux moyen ${String(Math.round(moy * 100) / 100).replace(".", ",")} %`;
    document.querySelectorAll("#tgcTab .tg-part, #tgcTab .tg-taux").forEach((i) => (i.oninput = i.onchange = tgLier)); document.querySelectorAll("#tgcTab .tg-x").forEach((b) => (b.onclick = () => { b.closest("tr").remove(); tgLier(); })); };
  $("#tgAdd").onclick = () => { $("#tgcTab tbody").insertAdjacentHTML("beforeend", `<tr><td><input class="tg-lib" placeholder="ex. Boissons sucrées" style="width:100%"></td><td class="num"><select class="tg-taux">${[3, 6, 11, 22].map((t) => `<option ${t === 6 ? "selected" : ""}>${t}</option>`).join("")}</select></td><td class="num"><input class="tg-part" type="number" min="0" max="100" value="0" style="width:5em;text-align:right"></td><td><button class="link tg-x">✕</button></td></tr>`); tgLier(); };
  tgLier();
  $("#rbSave").onclick = async () => {
    const f = $("#rbForm"), d = {};
    for (const el of f.querySelectorAll("input[name]")) d[el.name] = el.type === "number" || el.dataset.num ? (el.value === "" ? null : num(el.value)) : el.value.trim();
    const tg = [...document.querySelectorAll("#tgcTab tbody tr")].map((tr) => ({ lib: tr.querySelector(".tg-lib").value.trim() || "Ventes", taux: num(tr.querySelector(".tg-taux").value), part: num(tr.querySelector(".tg-part").value) })).filter((x) => x.part > 0);
    if (tg.length) { const tot = tg.reduce((a, x) => a + x.part, 0); if (Math.abs(tot - 100) > 0.5) { toast(`Les parts de CA de la TGC doivent faire 100 % (actuellement ${tot} %).`); return; } d.tgcVentilation = tg; d.tauxTGC = Math.round(tg.reduce((a, x) => a + x.part * x.taux, 0)) / 100; }
    d.chargesFixes = [...document.querySelectorAll("#cfTab tbody tr")].map((tr) => ({ lib: tr.querySelector(".cf-lib").value.trim(), cat: tr.querySelector(".cf-cat").value, montant: num(tr.querySelector(".cf-mt").value) })).filter((x) => x.lib || x.montant);
    try { await S.db.doc("societes/" + S.soc).update(d); toast("Paramètres enregistrés."); }
    catch (e) { toast("Enregistrement refusé : " + (e.message || e.code)); }
  };
}

/* ---------- Stock : inventaire quotidien, réceptions, seuils, catalogue par restaurant ---------- */
const EUR_XPF = 119.332;
const qte = (v) => { const x = Math.round(num(v) * 100) / 100; return String(x).replace(".", ","); };
S.stk = null; S.stkVue = "inv"; S.stkDate = null; S.stkF = { txt: "", alerte: false };
function chargerStock(force) {
  if (!force && S.stk && S.stk.soc === S.soc) return;
  const soc = S.soc; S.stk = { soc, charge: true };
  S.db.collection("stock").where("societe", "==", soc).get().then((q) => {
    const docs = q.docs.map((d) => ({ id: d.id, ...d.data() }));
    const cat = docs.find((d) => d.id === `${soc}_cat`) || { societe: soc, produits: [] };
    const invs = {}; docs.filter((d) => d.date).forEach((d) => (invs[d.date] = d));
    S.stk = { soc, cat, invs, edit: {} };
    if (S.tab === "stock") render();
  }).catch((e) => { S.stk = { soc, erreur: e.message || String(e) }; if (S.tab === "stock") render(); });
}
const prixUnite = (p) => num(p.prixCond) / (num(p.parCond) || 1);
/* Dernier stock compté strictement avant la date, par produit */
function stockAvant(date) {
  const res = {}; const dates = Object.keys(S.stk.invs).filter((d) => d < date).sort();
  dates.forEach((d) => { const c = S.stk.invs[d].comptes || {}; Object.keys(c).forEach((k) => { if (c[k] !== "" && c[k] != null) res[k] = { q: num(c[k]), d }; }); });
  return res;
}
function etatStock(p, compte) {
  const min = num(p.min);
  if (compte === null) return { cls: "", lib: "—", cmd: 0 };
  const cmd = min ? Math.max(0, Math.ceil((min * 2 - compte) / (num(p.parCond) || 1))) : 0;
  if (compte <= 0) return { cls: "bad", lib: "Rupture", cmd: cmd || 1 };
  if (min && compte < min) return { cls: "warn", lib: "Sous le seuil", cmd };
  return { cls: "ok", lib: "OK", cmd: 0 };
}
function lignesStock(date) {
  const inv = S.stk.invs[date] || {}, ed = S.stk.edit, av = stockAvant(date);
  return (S.stk.cat.produits || []).map((p) => {
    const cS = ed["c_" + p.id] !== undefined ? ed["c_" + p.id] : (inv.comptes || {})[p.id];
    const eS = ed["e_" + p.id] !== undefined ? ed["e_" + p.id] : (inv.entrees || {})[p.id];
    const compte = cS === undefined || cS === "" || cS === null ? null : num(cS);
    const entrees = num(eS) * (num(p.parCond) || 1), prec = av[p.id] ? av[p.id].q : null;
    const conso = compte !== null && prec !== null ? prec + entrees - compte : null;
    const ref = compte !== null ? compte : prec !== null ? prec + entrees : null;
    return { p, cS: cS ?? "", eS: eS ?? "", compte, entrees, prec, precDate: av[p.id] && av[p.id].d, conso, ref, valeur: ref !== null ? ref * prixUnite(p) : 0, etat: etatStock(p, ref) };
  });
}
function enteteStock(nom, extra) {
  const ong = [["inv", "Inventaire du jour"], ["cat", "Produits"], ["hist", "Historique"]];
  return `<div class="row" style="flex-wrap:wrap;align-items:center"><h2 class="grow" style="margin:0">Stock · ${esc(nom)}</h2>
    <div class="seg" role="tablist">${ong.map(([k, l]) => `<button role="tab" aria-selected="${S.stkVue === k}" class="${S.stkVue === k ? "on" : ""}" data-sv="${k}">${l}</button>`).join("")}</div></div>${extra || ""}`;
}
S.stkOpen = S.stkOpen || {}; S.stkSave = { tm: null, etat: "" };
function renderStock(v) {
  chargerStock();
  if (!S.stk || S.stk.charge) { v.innerHTML = `<div class="panel"><p class="muted">Chargement du stock…</p></div>`; return; }
  if (S.stk.erreur) { v.innerHTML = `<div class="panel">Lecture impossible : ${esc(S.stk.erreur)}</div>`; return; }
  const nom = (socDoc() || {}).enseigne || ENSEIGNES[S.soc] || S.soc;
  const lier = () => v.querySelectorAll("[data-sv]").forEach((b) => (b.onclick = () => { S.stkVue = b.dataset.sv; render(); }));
  if (!(S.stk.cat.produits || []).length && S.stkVue !== "cat") S.stkVue = "cat";
  if (S.stkVue === "cat") { renderStockCatalogue(v, nom); lier(); return; }
  if (S.stkVue === "hist") { renderStockHist(v, nom, enteteStock(nom)); lier(); return; }
  const date = S.stkDate || (S.stkDate = jourLocal());
  const L = lignesStock(date), F0 = S.stkF; F0.vue = F0.vue || "tous";
  const alerte = (l) => l.etat.cls === "bad" || l.etat.cls === "warn";
  const valeur = L.reduce((a, l) => a + l.valeur, 0), alertes = L.filter(alerte);
  const consoVal = L.reduce((a, l) => a + (l.conso > 0 ? l.conso * prixUnite(l.p) : 0), 0), comptes = L.filter((l) => l.compte !== null).length;
  const recVal = L.reduce((a, l) => a + l.entrees * prixUnite(l.p), 0);
  const txt = normLib(F0.txt || "");
  const vis = L.filter((l) => (F0.vue === "tous" || (F0.vue === "acompter" && l.compte === null) || (F0.vue === "alertes" && alerte(l))) && (!txt || normLib(`${l.p.lib} ${l.p.code} ${l.p.fourn} ${l.p.cat}`).includes(txt)));
  const cats = [...new Set(vis.map((l) => l.p.cat || "Divers"))].sort();
  const auj = jourLocal(), pctC = L.length ? Math.round(comptes / L.length * 100) : 0;
  const etatSave = S.stkSave.etat || (S.stk.invs[date] && S.stk.invs[date].le ? `Enregistré · ${new Date(S.stk.invs[date].le).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}${S.stk.invs[date].par ? " par " + S.stk.invs[date].par : ""}` : "Rien de saisi ce jour");
  v.innerHTML = `<div class="panel">${enteteStock(nom)}
    <div class="row stk-bar" style="flex-wrap:wrap;gap:8px;align-items:center">
      <div class="row" style="gap:4px"><button id="stPrev" aria-label="Jour précédent">◀</button><input type="date" id="stDate" value="${date}" aria-label="Date de l'inventaire"><button id="stNext" aria-label="Jour suivant">▶</button>${date !== auj ? `<button id="stAuj" class="link">Aujourd'hui</button>` : ""}</div>
      <input id="stTxt" type="search" placeholder="Rechercher un produit…" value="${esc(F0.txt || "")}" style="width:15em">
      <div class="seg small">${[["tous", "Tous"], ["acompter", `À compter (${L.length - comptes})`], ["alertes", `Alertes (${alertes.length})`]].map(([k, l]) => `<button data-vue="${k}" class="${F0.vue === k ? "on" : ""}">${l}</button>`).join("")}</div>
      <span class="grow"></span>
      <button id="stCmd" ${alertes.some((l) => l.etat.cmd) ? "" : "disabled"}>Bon de commande</button><button id="stXlsx">Export Excel</button>
    </div>
    <div class="kpis">
      <div class="kpi"><b>${F(Math.round(valeur))} F</b><span>Valeur du stock (HT)</span></div>
      <div class="kpi"><b class="${alertes.length ? "neg" : "pos"}">${alertes.length}</b><span>En rupture ou sous le seuil</span></div>
      <div class="kpi"><b>${F(Math.round(consoVal))} F</b><span>Consommation du jour</span></div>
      <div class="kpi"><b>${F(Math.round(recVal))} F</b><span>Réceptions du jour</span></div>
    </div>
    <div class="stk-prog" aria-label="Produits comptés"><div style="width:${pctC}%"></div></div>
    <div class="row small" style="justify-content:space-between;margin-top:-4px"><span><b>${comptes}</b> / ${L.length} produits comptés ce jour</span><span class="muted" id="stEtat">${esc(etatSave)}</span></div>
    ${cats.map((c) => { const Lc = vis.filter((l) => (l.p.cat || "Divers") === c), nc = Lc.filter((l) => l.compte !== null).length, na = Lc.filter(alerte).length, ouvert = S.stkOpen[c] !== false;
      return `<details class="stk-cat" data-cat="${esc(c)}" ${ouvert ? "open" : ""}><summary><b>${esc(c)}</b><span class="small muted">${nc}/${Lc.length} comptés</span>${na ? `<span class="chip bad">${na} alerte${na > 1 ? "s" : ""}</span>` : ""}</summary>
        <div class="stk-head small muted"><span>Produit</span><span class="num">Dernier stock</span><span class="num">Reçu (colis)</span><span class="num">Compté</span><span class="num">Conso</span><span>État</span></div>
        ${Lc.map((l) => `<div class="stk-row ${alerte(l) ? "al" : ""}">
          <div class="stk-p"><b>${esc(l.p.lib)}</b><span class="small muted">${[l.p.fourn, num(l.p.parCond) > 1 ? `colis de ${qte(l.p.parCond)} ${esc(l.p.unite || "")}` : l.p.cond].filter(Boolean).map(esc).join(" · ")}</span></div>
          <div class="num" data-lab="Dernier stock">${l.prec !== null ? `${qte(l.prec)} <span class="small muted">${esc(l.p.unite || "")}</span>${l.precDate && l.precDate !== plAdd(date, -1) ? `<div class="small muted">${frDate(l.precDate).slice(0, 5)}</div>` : ""}` : '<span class="muted">—</span>'}</div>
          <label class="num stk-in" data-lab="Reçu"><input inputmode="decimal" data-e="${esc(l.p.id)}" value="${esc(String(l.eS).replace(".", ","))}" placeholder="0" aria-label="Colis reçus : ${esc(l.p.lib)}"><span>colis</span></label>
          <label class="num stk-in" data-lab="Compté"><input inputmode="decimal" data-c="${esc(l.p.id)}" value="${esc(String(l.cS).replace(".", ","))}" placeholder="—" aria-label="Stock compté : ${esc(l.p.lib)}"><span title="${esc(l.p.unite || "")}">${esc(l.p.unite || "u.")}</span></label>
          <div class="num ${l.conso < 0 ? "neg" : ""}" data-lab="Conso">${l.conso !== null ? qte(l.conso) : '<span class="muted">—</span>'}</div>
          <div data-lab="État">${l.etat.cls ? `<span class="chip ${l.etat.cls}">${l.etat.lib}</span>` : '<span class="small muted">non compté</span>'}${l.etat.cmd ? `<div class="small muted">commander ${l.etat.cmd} colis</div>` : ""}</div>
        </div>`).join("")}</details>`; }).join("") || `<p class="muted">Aucun produit pour ces critères.</p>`}
    <p class="small muted" style="margin:6px 0 0">Saisissez les <b>colis reçus</b> et le <b>stock compté</b> en fin de service : tout s'enregistre automatiquement. Entrée passe au produit suivant. Consommation = dernier stock + réceptions − stock compté ; un produit non compté reprend le dernier stock connu.${L.some((l) => l.conso < 0) ? ' <span style="color:var(--bad)">Une consommation négative signale une réception oubliée ou une erreur de comptage.</span>' : ""}</p>
  </div>`;
  lier();
  const allerA = (d) => { S.stkDate = d; S.stkSave.etat = ""; render(); };
  $("#stDate").onchange = (e) => e.target.value && allerA(e.target.value);
  $("#stPrev").onclick = () => allerA(plAdd(date, -1)); $("#stNext").onclick = () => allerA(plAdd(date, 1));
  const ba = $("#stAuj"); if (ba) ba.onclick = () => allerA(auj);
  v.querySelectorAll("[data-vue]").forEach((b) => (b.onclick = () => { F0.vue = b.dataset.vue; render(); }));
  v.querySelectorAll("details.stk-cat").forEach((d) => (d.ontoggle = () => { S.stkOpen[d.dataset.cat] = d.open; }));
  let tm; $("#stTxt").oninput = (e) => { clearTimeout(tm); tm = setTimeout(() => { F0.txt = e.target.value; render(); const i = $("#stTxt"); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 300); };
  const ins = [...v.querySelectorAll("[data-c],[data-e]")];
  ins.forEach((i, idx) => {
    i.onfocus = () => i.select();
    i.onchange = () => {
      const k = i.dataset.c ? "c_" + i.dataset.c : "e_" + i.dataset.e; S.stk.edit[k] = i.value.trim() === "" ? "" : num(i.value);
      sauverInventaire(date);
      setTimeout(() => { const a = document.activeElement, key = a && (a.dataset.c ? "c" + a.dataset.c : a.dataset.e ? "e" + a.dataset.e : null), y = window.scrollY; render(); window.scrollTo(0, y);
        if (key) { const n = v.querySelector(key[0] === "c" ? `[data-c="${CSS.escape(key.slice(1))}"]` : `[data-e="${CSS.escape(key.slice(1))}"]`); if (n) n.focus(); } }, 0);
    };
    i.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); const same = ins.filter((x) => !!x.dataset.c === !!i.dataset.c), nx = same[same.indexOf(i) + 1]; if (nx) nx.focus(); else i.blur(); } };
  });
  $("#stXlsx").onclick = () => {
    const rows = L.map((l) => ({ Catégorie: l.p.cat, Produit: l.p.lib, Fournisseur: l.p.fourn || "", Code: l.p.code || "", Unité: l.p.unite, "Stock précédent": l.prec ?? "", "Réception (unités)": l.entrees || "", "Stock compté": l.compte ?? "", Consommation: l.conso ?? "", "Prix unitaire HT": Math.round(prixUnite(l.p)), "Valeur HT": Math.round(l.valeur), Seuil: num(l.p.min) || "", État: l.etat.lib }));
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), "Stock " + frDate(date).replace(/\//g, "-"));
    enregistrerFichier(nomFichier(`Stock_${nom}_${date}.xlsx`), XLSX.write(wb, { type: "array", bookType: "xlsx" }));
  };
  $("#stCmd").onclick = () => {
    const rows = alertes.filter((l) => l.etat.cmd).sort((a, b) => (a.p.fourn || "").localeCompare(b.p.fourn || "") || a.p.lib.localeCompare(b.p.lib))
      .map((l) => ({ Fournisseur: l.p.fourn || "", Code: l.p.code || "", Produit: l.p.lib, Conditionnement: l.p.cond || "", "Stock actuel": l.ref, Seuil: num(l.p.min), "Colis à commander": l.etat.cmd, "Prix colis HT": num(l.p.prixCond), "Total HT": l.etat.cmd * num(l.p.prixCond) }));
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), "Commande");
    enregistrerFichier(nomFichier(`Commande_${nom}_${date}.xlsx`), XLSX.write(wb, { type: "array", bookType: "xlsx" }));
  };
}
/* Enregistrement automatique de l'inventaire du jour (regroupe les frappes rapprochées) */
function sauverInventaire(date) {
  S.stkSave.etat = "Enregistrement…"; const e = $("#stEtat"); if (e) e.textContent = S.stkSave.etat;
  clearTimeout(S.stkSave.tm);
  S.stkSave.tm = setTimeout(async () => {
    const inv = S.stk.invs[date] || {}, comptes = { ...(inv.comptes || {}) }, entrees = { ...(inv.entrees || {}) }, edit = S.stk.edit; S.stk.edit = {};
    Object.entries(edit).forEach(([k, val]) => { const t = k[0] === "c" ? comptes : entrees, id = k.slice(2); if (val === "") delete t[id]; else t[id] = val; });
    const doc = { societe: S.soc, date, comptes, entrees, par: (S.profil && S.profil.nom) || "", le: new Date().toISOString() };
    try { await S.db.doc(`stock/${S.soc}_${date}`).set(doc); S.stk.invs[date] = { id: `${S.soc}_${date}`, ...doc }; S.stkSave.etat = `Enregistré · ${new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}`; }
    catch (err) { Object.assign(S.stk.edit, edit); S.stkSave.etat = "Non enregistré : " + (err.message || err); toast("Inventaire non enregistré : " + (err.message || err)); }
    const el = $("#stEtat"); if (el) el.textContent = S.stkSave.etat;
  }, 600);
}
function renderStockHist(v, nom, tete) {
  const dates = Object.keys(S.stk.invs).sort().reverse(), P = S.stk.cat.produits || [];
  const ligne = (d) => {
    const inv = S.stk.invs[d], av = stockAvant(d); let val = 0, conso = 0, rec = 0;
    P.forEach((p) => {
      const c = (inv.comptes || {})[p.id], e = num((inv.entrees || {})[p.id]) * (num(p.parCond) || 1), pu = prixUnite(p);
      rec += e * pu; const prec = av[p.id] ? av[p.id].q : null;
      const ref = c !== undefined && c !== "" ? num(c) : prec !== null ? prec + e : null; if (ref !== null) val += ref * pu;
      if (c !== undefined && c !== "" && prec !== null) conso += (prec + e - num(c)) * pu;
    });
    return `<tr><td><button class="link" data-hd="${d}">${esc(frDate(d))}</button></td><td class="num">${Object.keys(inv.comptes || {}).length}</td><td class="num">${F(Math.round(rec))}</td><td class="num">${F(Math.round(conso))}</td><td class="num">${F(Math.round(val))}</td><td class="small">${esc(inv.par || "")}</td></tr>`;
  };
  v.innerHTML = `<div class="panel">${tete}
    <div class="tbl-wrap"><table><thead><tr><th>Date</th><th class="num">Produits comptés</th><th class="num">Réceptions HT</th><th class="num">Consommation HT</th><th class="num">Valeur du stock</th><th>Saisi par</th></tr></thead><tbody>
    ${dates.map(ligne).join("") || `<tr><td colspan="6" class="muted">Aucun inventaire enregistré pour l'instant.</td></tr>`}</tbody></table></div></div>`;
  v.querySelectorAll("[data-hd]").forEach((b) => (b.onclick = () => { S.stkDate = b.dataset.hd; S.stkVue = "inv"; S.stk.edit = {}; render(); }));
}
/* Lecture d'une mercuriale fournisseur (un onglet par fournisseur, ligne d'en-tête « Libellé produit ») */
function lireMercuriale(wb, enEuros) {
  const out = [], vus = new Set();
  wb.SheetNames.forEach((sn) => {
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, defval: null });
    const hi = rows.findIndex((r) => r && r.some((c) => typeof c === "string" && /^libn?[ée]+ll?[ée] produit|^libell[ée]|^d[ée]signation|^produit$/i.test(c.trim())));
    if (hi < 0) return;
    const h = rows[hi].map((c) => String(c || "").trim().toLowerCase());
    const col = (re) => h.findIndex((x) => re.test(x));
    const cL = col(/^lib|^d[ée]signation|^produit$/), cC = col(/^code/), cS = col(/cat[ée]gorie/), cPH = col(/^prix ht/), cV = col(/^valeur cond|^qt[ée] ?\/ ?colis|^colisage/), cN = col(/^nom cond|^conditionnement/), cU = col(/^unit[ée]/), cQ = col(/3 ?mois/), cPT = h.findIndex((x) => x === "prix");
    rows.slice(hi + 1).forEach((r) => {
      if (!r || !r[cL]) return;
      const n0 = (i) => (i >= 0 && typeof r[i] === "number" ? r[i] : i >= 0 ? num(r[i]) : 0);
      const q = n0(cQ), pt = n0(cPT), pc = q && pt ? pt / q : n0(cPH);
      let par = n0(cV) || 1, unite = String((cU >= 0 && r[cU]) || "unité").trim().toLowerCase(), cond = String((cN >= 0 && r[cN]) || "").trim(), min = q ? Math.ceil((q * par) / 13) : 0;
      if (/^unit(e|é)?s?$/.test(unite)) unite = "unité";
      if (par < 1 || par !== Math.round(par)) { min = q ? Math.ceil(q / 13) : 0; par = 1; unite = (cond.toLowerCase().split(/ de |\s/)[0]) || "colis"; }
      const code = String((cC >= 0 && r[cC]) || "").trim(), lib = String(r[cL]).split("|")[0].trim();
      const id = code || lib.replace(/\W+/g, "").slice(0, 24); if (vus.has(id)) return; vus.add(id);
      out.push({ id, lib, cat: String((cS >= 0 && r[cS]) || "Divers").replace(/^[A-Z]+-\d+-/, "").trim(), fourn: sn, code, cond, parCond: par, unite, prixCond: Math.round(pc * (enEuros ? EUR_XPF : 1)), min });
    });
  });
  return out;
}
const coutU = (x) => (x < 1000 && Math.round(x) !== x ? (Math.round(x * 100) / 100).toFixed(2).replace(".", ",") : F(Math.round(x)));
const SRC_LIB = { newrest: "PR Newrest Nouméa", estimation: "Estimation (prix France × coef. d'approche)", manuel: "Saisi manuellement" };
const srcChip = (p) => p.source === "newrest" ? `<div class="small muted" title="${esc(`${F(p.prixNR)} F HT — ${p.uniteNR || ""}`)}">PR Newrest</div>` : p.source === "estimation" ? `<div><span class="chip warn" title="Prix départ France × ${esc(String(p.coef || "").replace(".", ","))} F/€ (coefficient d'approche médian Newrest)">estimé</span></div>` : "";
/* Listes de départ par enseigne (sans prix : à compléter avec vos tarifs fournisseurs) */
const LISTES_DEPART = {
  chamas: [["Pains & galettes", ["Galettes tortillas tacos|unité", "Galettes tortillas grand format|unité"]],
    ["Viandes", ["Poulet mariné|kg", "Viande hachée|kg", "Cordon bleu|unité", "Nuggets|kg", "Tenders|kg", "Merguez|kg", "Viande kebab|kg"]],
    ["Fromages & crèmerie", ["Sauce fromagère|kg", "Cheddar en tranches|unité", "Mozzarella râpée|kg", "Raclette|kg", "Crème liquide|l"]],
    ["Frites & surgelés", ["Frites|kg", "Potatoes|kg", "Mozza sticks|kg", "Onion rings|kg"]],
    ["Sauces", ["Sauce algérienne|l", "Sauce samouraï|l", "Sauce biggy|l", "Sauce blanche|l", "Sauce harissa|l", "Sauce barbecue|l", "Sauce andalouse|l", "Ketchup|l", "Mayonnaise|l"]],
    ["Légumes", ["Oignons|kg", "Salade|kg", "Tomates|kg"]],
    ["Épicerie", ["Huile de friture|l", "Sel|kg", "Épices / assaisonnement|kg"]],
    ["Boissons", ["Canettes 33 cl|unité", "Eau 50 cl|unité"]],
    ["Desserts", ["Chonuts|unité"]],
    ["Emballages", ["Boîtes tacos|unité", "Papier tacos / aluminium|rouleau", "Sacs kraft|unité", "Pots à sauce + couvercles|unité", "Gobelets|unité", "Serviettes|unité", "Gants|boîte"]],
    ["Hygiène & entretien", ["Dégraissant|l", "Produit vaisselle|l", "Sacs poubelle|rouleau"]]],
  pizza: [["Pâte", ["Farine|kg", "Levure|kg", "Sel|kg", "Huile d'olive|l", "Semoule (fleurage)|kg"]],
    ["Bases & fromages", ["Sauce tomate|kg", "Crème fraîche|l", "Mozzarella|kg", "Emmental râpé|kg", "Chèvre|kg", "Gorgonzola|kg", "Parmesan|kg"]],
    ["Viandes", ["Jambon|kg", "Chorizo|kg", "Poulet|kg", "Viande hachée|kg", "Lardons|kg", "Merguez|kg"]],
    ["Légumes & garnitures", ["Champignons|kg", "Olives|kg", "Poivrons|kg", "Oignons|kg", "Tomates|kg", "Ananas|boîte", "Origan|kg"]],
    ["Boissons", ["Canettes 33 cl|unité", "Eau 50 cl|unité"]],
    ["Emballages", ["Boîtes pizza 26 cm|unité", "Boîtes pizza 33 cm|unité", "Sacs|unité", "Serviettes|unité"]],
    ["Hygiène & entretien", ["Dégraissant|l", "Produit vaisselle|l", "Sacs poubelle|rouleau"]]],
};
const normLib = (x) => String(x || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
function lireListeProduits(wb) {
  const out = [];
  wb.SheetNames.forEach((sn) => {
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, defval: null });
    const hi = rows.findIndex((r) => r && r.some((c) => typeof c === "string" && /^(produit|d[ée]signation|libell[ée]|article|nom)/i.test(c.trim())));
    if (hi < 0) return;
    const h = rows[hi].map((c) => normLib(c)), col = (re) => h.findIndex((x) => re.test(x));
    const cL = col(/^(produit|designation|libelle|article|nom)/), cC = col(/^(categorie|famille|rayon)/), cF = col(/^fournisseur/), cR = col(/^(code|ref)/),
      cN = col(/^(conditionnement|colisage|cond)/), cQ = col(/^(unites? par colis|qte par colis|quantite par colis|nb par colis|par colis)/), cU = col(/^(unite|unite de comptage)$/),
      cP = col(/^(prix colis|prix ht|prix|tarif|cout)/), cS = col(/^(seuil|minimum|stock mini|mini)/);
    rows.slice(hi + 1).forEach((r) => {
      if (!r || !r[cL] || !String(r[cL]).trim()) return;
      const v = (i) => (i >= 0 && r[i] != null ? r[i] : ""), n = (i) => (i >= 0 ? (typeof r[i] === "number" ? r[i] : num(r[i])) : 0);
      out.push({ lib: String(r[cL]).trim(), cat: String(v(cC) || "Divers").trim(), fourn: String(v(cF)).trim(), code: String(v(cR)).trim(), cond: String(v(cN)).trim(), parCond: n(cQ) || 1, unite: String(v(cU) || "unité").trim().toLowerCase(), prixCond: Math.round(n(cP)), min: n(cS), source: n(cP) ? "manuel" : undefined });
    });
  });
  return out;
}
function fusionnerProduits(P, lus, idPrefix) {
  let nv = 0, maj = 0;
  lus.forEach((x, k) => {
    const p = P.find((y) => (x.code && y.code && y.code === x.code) || normLib(y.lib) === normLib(x.lib));
    if (p) { ["cat", "fourn", "code", "cond", "unite"].forEach((c) => { if (x[c] && x[c] !== "Divers" && x[c] !== "unité") p[c] = x[c]; }); if (x.prixCond) { p.prixCond = x.prixCond; p.source = "manuel"; delete p.coef; } if (x.parCond > 1) p.parCond = x.parCond; if (x.min) p.min = x.min; maj++; }
    else { P.push({ id: idPrefix + Date.now().toString(36) + k, fourn: "", code: "", cond: "", parCond: 1, unite: "unité", prixCond: 0, min: 0, ...x }); nv++; }
  });
  return { nv, maj };
}
async function sauverCatalogue(P, msg) {
  const doc = { ...S.stk.cat, societe: S.soc, produits: P, majLe: new Date().toISOString() }; delete doc.id;
  if (S.stk.catSource) doc.source = S.stk.catSource;
  try { await S.db.doc(`stock/${S.soc}_cat`).set(doc); S.stk.cat = doc; S.stk.catSource = null; if (msg) toast(msg); return true; }
  catch (e) { toast("Enregistrement impossible : " + (e.message || e)); return false; }
}
function ficheProduit(P, p, estColumbus, apres) {
  const nouveau = !p; p = p || { id: "p" + Date.now().toString(36), lib: "", cat: S.stkF.dernCat || "", fourn: "", code: "", cond: "", parCond: 1, unite: "kg", prixCond: 0, min: 0 };
  const cats = [...new Set(P.map((x) => x.cat || "Divers"))].sort(), fourns = [...new Set(P.map((x) => x.fourn).filter(Boolean))].sort();
  const dlg = document.createElement("div"); dlg.className = "modal-fond";
  dlg.innerHTML = `<form class="panel modal" role="dialog" aria-label="Fiche produit" style="max-width:620px"><h2>${nouveau ? "Nouveau produit" : "Modifier le produit"}</h2>
    <datalist id="fpCats">${cats.map((c) => `<option value="${esc(c)}">`).join("")}</datalist><datalist id="fpFourns">${fourns.map((c) => `<option value="${esc(c)}">`).join("")}</datalist>
    <div class="form">
      <label style="grid-column:1/-1">Nom du produit<input name="lib" required value="${esc(p.lib)}" placeholder="ex. Poulet mariné"></label>
      <label>Catégorie<input name="cat" list="fpCats" value="${esc(p.cat || "")}" placeholder="ex. Viandes"></label>
      <label>Fournisseur<input name="fourn" list="fpFourns" value="${esc(p.fourn || "")}" placeholder="ex. Nouméa Surgelés"></label>
      <label>Conditionnement<input name="cond" value="${esc(p.cond || "")}" placeholder="ex. Carton 10 kg"></label>
      <label>Unité de comptage<input name="unite" value="${esc(p.unite || "")}" placeholder="kg, unité, l, sachet…"></label>
      <label>Unités par colis<input name="parCond" inputmode="decimal" value="${esc(qte(p.parCond || 1))}"></label>
      <label>Prix du colis HT (F)<input name="prixCond" class="mt" inputmode="numeric" value="${num(p.prixCond) ? esc(fmtMt(p.prixCond)) : ""}" placeholder="à renseigner"></label>
      <label>Seuil d'alerte (en unités)<input name="min" inputmode="decimal" value="${num(p.min) ? esc(qte(p.min)) : ""}" placeholder="0"></label>
      <label>Code / référence<input name="code" value="${esc(p.code || "")}"></label>
    </div>
    <p class="small muted" id="fpCout" style="margin:0"></p>
    ${estColumbus && p.source === "newrest" ? `<p class="small muted" style="margin:0">Prix PR Newrest : ${coutU(num(p.prixNR))} F HT — ${esc(p.uniteNR || "")}</p>` : ""}
    <div class="row"><button class="primary" type="submit">Enregistrer</button><button type="button" id="fpKo">Annuler</button><span class="grow"></span>${nouveau ? "" : `<button type="button" class="link" id="fpDel" style="color:var(--bad)">Supprimer ce produit</button>`}</div></form>`;
  document.body.appendChild(dlg);
  const f = dlg.querySelector("form"), fermer = () => dlg.remove();
  const cout = () => { const pc = num(f.prixCond.value), q = num(f.parCond.value) || 1; dlg.querySelector("#fpCout").innerHTML = pc ? `Coût : <b>${coutU(pc / q)} F HT par ${esc(f.unite.value || "unité")}</b>` : "Indiquez le prix du colis pour connaître le coût par unité."; };
  f.oninput = cout; cout(); setTimeout(() => (nouveau ? f.lib : f.prixCond).focus(), 30);
  dlg.querySelector("#fpKo").onclick = fermer; dlg.onclick = (e) => { if (e.target === dlg) fermer(); };
  dlg.onkeydown = (e) => { if (e.key === "Escape") fermer(); };
  const del = dlg.querySelector("#fpDel"); if (del) del.onclick = async () => { if (!confirm(`Supprimer « ${p.lib} » ? Les inventaires passés restent conservés.`)) return; const i = P.findIndex((x) => x.id === p.id); if (i >= 0) P.splice(i, 1); if (await sauverCatalogue(P, "Produit supprimé.")) { fermer(); apres(); } };
  f.onsubmit = async (e) => {
    e.preventDefault(); if (!f.lib.value.trim()) return;
    const n = { ...p, lib: f.lib.value.trim(), cat: f.cat.value.trim() || "Divers", fourn: f.fourn.value.trim(), cond: f.cond.value.trim(), unite: f.unite.value.trim() || "unité", parCond: num(f.parCond.value) || 1, min: num(f.min.value), code: f.code.value.trim() };
    const pc = Math.round(num(f.prixCond.value)); if (pc !== Math.round(num(p.prixCond))) { n.prixCond = pc; n.source = "manuel"; delete n.coef; }
    S.stkF.dernCat = n.cat;
    const i = P.findIndex((x) => x.id === p.id); if (i >= 0) P[i] = n; else P.push(n);
    if (await sauverCatalogue(P, nouveau ? "Produit ajouté." : "Produit enregistré.")) { fermer(); apres(); }
  };
}
function renderStockCatalogue(v, nom) {
  const P = JSON.parse(JSON.stringify(S.stk.cat.produits || []));
  const marque = document.documentElement.dataset.marque || "", estColumbus = marque === "columbus" || P.some((p) => p.source === "newrest");
  const depart = LISTES_DEPART[marque], autres = S.admin ? S.socs.filter((x) => x.id !== S.soc) : [];
  const F0 = S.stkF, txt = normLib(F0.ptxt || ""), sansPrix = P.filter((p) => !num(p.prixCond));
  const vis = P.filter((p) => (!F0.psp || !num(p.prixCond)) && (!txt || normLib(`${p.lib} ${p.fourn} ${p.cat} ${p.code}`).includes(txt)));
  const cats = [...new Set(vis.map((p) => p.cat || "Divers"))].sort();
  const valeurCat = P.length;
  v.innerHTML = `<div class="panel">${enteteStock(nom)}
    <div class="row stk-bar" style="flex-wrap:wrap;gap:8px;align-items:center">
      <input id="pTxt" type="search" placeholder="Rechercher un produit, un fournisseur…" value="${esc(F0.ptxt || "")}" style="width:17em">
      <label class="check small"><input type="checkbox" id="pSp" ${F0.psp ? "checked" : ""}> Sans prix (${sansPrix.length})</label>
      <span class="grow"></span>
      <details class="menu"><summary class="btn">Importer / exporter ▾</summary><div class="menu-list">
        ${depart ? `<button id="stDepart">Ajouter la liste type ${marque === "chamas" ? "Chamas Tacos" : "pizzeria"}</button>` : ""}
        <button id="stModele">Télécharger le modèle Excel</button>
        <button id="stListeB">Importer une liste Excel</button><input type="file" id="stListe" accept=".xlsx,.xls,.csv" hidden>
        ${autres.length ? `<label class="small" style="padding:6px 10px">Copier la liste de<select id="stCopieSoc"><option value="">— choisir —</option>${autres.map((x) => `<option value="${esc(x.id)}">${esc(x.enseigne || ENSEIGNES[x.id] || x.nom)}</option>`).join("")}</select></label>` : ""}
        ${estColumbus ? `<button id="stMercB">Importer une mercuriale (prix en €)</button><input type="file" id="stMerc" accept=".xlsx,.xls" hidden>` : ""}
        <button id="stCatX">Exporter les coûts (Excel)</button>
      </div></details>
      <button class="primary" id="stAdd">+ Nouveau produit</button>
    </div>
    <div class="row small muted" style="justify-content:space-between"><span>${valeurCat} produit(s)${sansPrix.length ? ` · <span style="color:var(--warn,#b45309)">${sansPrix.length} sans prix</span>` : ""}</span>${S.stk.cat.source ? `<span>Source : ${esc(S.stk.cat.source)}</span>` : ""}</div>
    ${cats.map((c) => { const Lc = vis.filter((p) => (p.cat || "Divers") === c).sort((a, b) => a.lib.localeCompare(b.lib)), ouvert = S.stkOpen["p:" + c] !== false;
      return `<details class="stk-cat" data-cat="p:${esc(c)}" ${ouvert ? "open" : ""}><summary><b>${esc(c)}</b><span class="small muted">${Lc.length} produit(s)</span></summary>
        <div class="cat-head small muted"><span>Produit</span><span>Conditionnement</span><span class="num">Prix colis HT</span><span class="num">Coût / unité</span><span class="num">Seuil</span><span></span></div>
        ${Lc.map((p) => `<div class="cat-row" data-pid="${esc(p.id)}" tabindex="0" role="button" aria-label="Modifier ${esc(p.lib)}">
          <div><b>${esc(p.lib)}</b><span class="small muted">${[p.fourn, p.code].filter(Boolean).map(esc).join(" · ")}</span></div>
          <div class="small">${esc(p.cond || "")}${num(p.parCond) > 1 ? `<span class="muted"> · ${qte(p.parCond)} ${esc(p.unite || "")}</span>` : !p.cond ? `<span class="muted">${esc(p.unite || "")}</span>` : ""}</div>
          <div class="num">${num(p.prixCond) ? `${F(num(p.prixCond))} F` : '<span class="chip warn">à renseigner</span>'}${estColumbus ? (p.source === "newrest" ? '<div class="small muted">PR Newrest</div>' : p.source === "estimation" ? '<div class="small muted">estimé</div>' : "") : ""}</div>
          <div class="num">${num(p.prixCond) ? `<b>${coutU(prixUnite(p))} F</b><span class="small muted"> / ${esc(p.unite || "u.")}</span>` : '<span class="muted">—</span>'}</div>
          <div class="num">${num(p.min) ? `${qte(p.min)} <span class="small muted">${esc(p.unite || "")}</span>` : '<span class="muted">—</span>'}</div>
          <div class="num"><span class="link">Modifier</span></div></div>`).join("")}</details>`; }).join("") || `<p class="muted">${P.length ? "Aucun produit pour ces critères." : `Aucun produit pour l'instant. ${depart ? "Ouvrez « Importer / exporter » puis « Ajouter la liste type », ou " : "Cliquez sur « + Nouveau produit », ou "}importez le modèle Excel rempli avec les prix de vos fournisseurs.`}</p>`}
    <p class="small muted" style="margin:6px 0 0">Cliquez sur un produit pour le modifier. Le <b>prix colis</b> est le prix HT payé pour un conditionnement (carton, sac, bidon…) ; le coût par unité en découle. Le <b>seuil</b> déclenche l'alerte de stock bas ; la commande suggérée remonte le stock à deux fois le seuil. Les changements sont enregistrés aussitôt.</p>
  </div>`;
  const refaire = () => { const y = window.scrollY; render(); window.scrollTo(0, y); };
  v.querySelectorAll("details.stk-cat").forEach((d) => (d.ontoggle = () => { S.stkOpen[d.dataset.cat] = d.open; }));
  v.querySelectorAll(".cat-row").forEach((r) => { const ouvrir = () => ficheProduit(P, P.find((x) => x.id === r.dataset.pid), estColumbus, refaire); r.onclick = ouvrir; r.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); ouvrir(); } }; });
  $("#stAdd").onclick = () => ficheProduit(P, null, estColumbus, refaire);
  $("#pSp").onchange = (e) => { F0.psp = e.target.checked; render(); };
  let tm; $("#pTxt").oninput = (e) => { clearTimeout(tm); tm = setTimeout(() => { F0.ptxt = e.target.value; render(); const i = $("#pTxt"); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 300); };
  const fermerMenu = () => { const m = v.querySelector("details.menu"); if (m) m.open = false; };
  $("#stCatX").onclick = () => { fermerMenu();
    const rows = P.map((p) => ({ Catégorie: p.cat, Produit: p.lib, Fournisseur: p.fourn || "", Code: p.code || "", Conditionnement: p.cond || "", "Unités / colis": num(p.parCond) || 1, "Unité": p.unite, ...(estColumbus ? { "Prix PR Newrest (F CFP HT)": p.source === "newrest" ? num(p.prixNR) : "", "Unité PR Newrest": p.source === "newrest" ? p.uniteNR || "" : "" } : {}), "Prix colis HT (F)": num(p.prixCond), "Coût unitaire HT (F)": Math.round(prixUnite(p) * 100) / 100, "Origine du prix": SRC_LIB[p.source] || "", Seuil: num(p.min) || "" }));
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), "Coûts produits");
    enregistrerFichier(nomFichier(`Couts_produits_${nom}_${jourLocal()}.xlsx`), XLSX.write(wb, { type: "array", bookType: "xlsx" }));
  };
  $("#stModele").onclick = () => { fermerMenu();
    const rows = (P.length ? P : [{ cat: "Viandes", lib: "Exemple : poulet mariné", fourn: "Nouméa Surgelés", code: "", cond: "Carton 10 kg", parCond: 10, unite: "kg", prixCond: 0, min: 5 }])
      .map((p) => ({ Produit: p.lib, Catégorie: p.cat || "", Fournisseur: p.fourn || "", Code: p.code || "", Conditionnement: p.cond || "", "Unités par colis": num(p.parCond) || 1, Unité: p.unite || "unité", "Prix colis HT": num(p.prixCond) || "", Seuil: num(p.min) || "" }));
    const ws = XLSX.utils.json_to_sheet(rows); ws["!cols"] = [{ wch: 34 }, { wch: 18 }, { wch: 18 }, { wch: 10 }, { wch: 18 }, { wch: 15 }, { wch: 10 }, { wch: 14 }, { wch: 8 }];
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Produits");
    enregistrerFichier(nomFichier(`Produits_stock_${nom}.xlsx`), XLSX.write(wb, { type: "array", bookType: "xlsx" }));
  };
  const lireFichier = (input, lecteur, libSource) => { input.onchange = (e) => { const f = e.target.files[0]; if (!f) return; const fr = new FileReader();
    fr.onload = async () => { try { const lus = lecteur(XLSX.read(fr.result, { type: "array" })); if (!lus.length) { toast("Aucun produit trouvé : il faut une colonne « Produit » (utilisez le modèle Excel)."); return; }
      const r = libSource.fusion(lus); S.stk.catSource = libSource.src(f.name); if (await sauverCatalogue(P, `${r.nv} produit(s) ajouté(s), ${r.maj} mis à jour.`)) refaire(); } catch (err) { toast("Lecture du fichier impossible : " + (err.message || err)); } };
    fr.readAsArrayBuffer(f); e.target.value = ""; }; };
  $("#stListeB").onclick = () => { fermerMenu(); $("#stListe").click(); };
  lireFichier($("#stListe"), lireListeProduits, { fusion: (lus) => fusionnerProduits(P, lus, "x"), src: (n) => `${n} (importé le ${frDate(jourLocal())})` });
  if ($("#stMercB")) { $("#stMercB").onclick = () => { fermerMenu(); $("#stMerc").click(); };
    lireFichier($("#stMerc"), (wb) => lireMercuriale(wb, true), { fusion: (lus) => { let nv = 0, maj = 0; lus.forEach((x) => { const p = P.find((y) => y.id === x.id); if (p) { p.prixCond = x.prixCond; p.cond = x.cond || p.cond; maj++; } else { P.push(x); nv++; } }); return { nv, maj }; }, src: (n) => `${n} (importé le ${frDate(jourLocal())}, prix € convertis à ${String(EUR_XPF).replace(".", ",")} XPF/€)` }); }
  const dep = $("#stDepart"); if (dep) dep.onclick = async () => { fermerMenu();
    const lus = depart.flatMap(([cat, L]) => L.map((x) => { const [lib, unite] = x.split("|"); return { lib, cat, unite }; }));
    const { nv } = fusionnerProduits(P, lus, "d"); if (!nv) { toast("Tous ces produits sont déjà dans la liste."); return; }
    if (await sauverCatalogue(P, `${nv} produit(s) ajouté(s) sans prix : cliquez sur chacun pour compléter.`)) refaire(); };
  const cs = $("#stCopieSoc"); if (cs) cs.onchange = async () => { const id = cs.value; if (!id) return; fermerMenu();
    try { const d = await S.db.doc(`stock/${id}_cat`).get(); const L = d.exists ? d.data().produits || [] : [];
      if (!L.length) { toast("Ce restaurant n'a pas encore de liste de produits."); cs.value = ""; return; }
      const { nv, maj } = fusionnerProduits(P, L.map(({ id: _i, ...x }) => x), "c"); if (await sauverCatalogue(P, `${nv} produit(s) copié(s), ${maj} déjà présent(s).`)) refaire();
    } catch (err) { toast("Copie impossible : " + (err.message || err)); cs.value = ""; } };
}

/* ---------- Planning : saisi par les responsables, il alimente directement les bulletins ---------- */
const JOURS_PL = ["Lun.", "Mar.", "Mer.", "Jeu.", "Ven.", "Sam.", "Dim."];
const plAdd = (d, n) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
/* Semaines du mois de paie : du lundi au dimanche, rattachées au mois de leur dimanche */
function semainesPaie(mois) {
  const [y, m] = mois.split("-").map(Number); const out = [];
  let d = `${mois}-01`; while (new Date(d + "T00:00:00Z").getUTCDay() !== 0) d = plAdd(d, 1); // premier dimanche
  const fin = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  for (; d <= fin; d = plAdd(d, 7)) out.push(plAdd(d, -6));
  return out;
}
const moisDecale = (mois, n) => { const [y, m] = mois.split("-").map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 1)); return d.toISOString().slice(0, 7); };
const hTxt = (h) => { if (!h) return ""; const mn = Math.round(h * 60); return `${Math.floor(mn / 60)}h${mn % 60 ? String(mn % 60).padStart(2, "0") : ""}`; };
/* Lecture d'une case : « 9-14 », « 9h-14h30 18h-22h », « 7h » (durée), « cp », « mal 5 », « abs 4 », vide = repos */
function lireCase(txt, defH) {
  const t = String(txt || "").trim().toLowerCase().replace(/,/g, ".").replace(/[–—]/g, "-");
  const res = { txt: "", h: 0, cp: false, ne: 0, mal: 0 };
  if (!t || /^(r|repos|-|x)$/.test(t)) return res;
  let m;
  if (/^(cp|c\.p\.?|cong[ée]s?)$/.test(t)) return { ...res, txt: "CP", cp: true };
  const dur = (a, b) => (a === undefined ? null : Number(a) + (b ? Number(b) / 60 : 0));
  if ((m = t.match(/^(m|mal|maladie|am|arr[eê]t)\s*(?:(\d+(?:\.\d+)?)\s*h?\s*(\d{2})?)?$/))) { const x = dur(m[2], m[3]) ?? defH; return { ...res, txt: `MAL ${hTxt(x)}`, mal: x }; }
  if ((m = t.match(/^(rec|recup|récup|r[ée]cup[ée]ration|rc)\s*(?:(\d+(?:\.\d+)?)\s*h?\s*(\d{2})?)?$/))) { const x = dur(m[2], m[3]) ?? defH; return { ...res, txt: `RÉCUP ${hTxt(x)}`, rec: x }; }
  if ((m = t.match(/^(abs|absent|absence|ne|nj)\s*(?:(\d+(?:\.\d+)?)\s*h?\s*(\d{2})?)?$/))) { const x = dur(m[2], m[3]) ?? defH; return { ...res, txt: `ABS ${hTxt(x)}`, ne: x }; }
  let tt = t, extraNe = 0, extraMal = 0;
  tt = tt.replace(/\b(abs|absent|ne|nj|mal|maladie|am)\s*(\d+(?:\.\d+)?)\s*h?\s*(\d{2})?/g, (x, k, h, mn) => { const v = Number(h) + (mn ? Number(mn) / 60 : 0); if (/^(mal|maladie|am)$/.test(k)) extraMal += v; else extraNe += v; return " "; });
  const re = /(\d{1,2})(?:[h:.](\d{2})?)?\s*(?:-|à|a)\s*(\d{1,2})(?:[h:.](\d{2})?)?/g; const plages = [];
  while ((m = re.exec(tt))) {
    const a = Number(m[1]) + Number(m[2] || 0) / 60; let b = Number(m[3]) + Number(m[4] || 0) / 60;
    if (a > 24 || b > 24) return { ...res, err: "Heure invalide" };
    if (b <= a) b += 24; plages.push([a, b]);
  }
  if (plages.length) {
    const h = plages.reduce((s, [a, b]) => s + b - a, 0);
    const f = (x) => { x = x % 24; const mn = Math.round(x * 60); return `${Math.floor(mn / 60)}h${mn % 60 ? String(mn % 60).padStart(2, "0") : ""}`; };
    return { ...res, txt: plages.map(([a, b]) => `${f(a)}-${f(b)}`).join(" ") + (extraNe ? ` ABS ${hTxt(extraNe)}` : "") + (extraMal ? ` MAL ${hTxt(extraMal)}` : ""), h: Math.round(h * 100) / 100, plages, ne: extraNe, mal: extraMal };
  }
  if ((m = t.match(/^(\d{1,2})\s*h\s*(\d{2})$/))) { const h = Number(m[1]) + Number(m[2]) / 60; return { ...res, txt: hTxt(h), h }; }
  if ((m = t.match(/^(\d+(?:\.\d+)?)\s*h?$/)) && Number(m[1]) <= 24) { const h = Number(m[1]); return { ...res, txt: hTxt(h), h }; }
  return { ...res, err: "Format non reconnu" };
}
/* Équipe visible par les responsables (sans salaires) : copiée dans la fiche société par l'administrateur */
function equipePlanningDe(sals) {
  return sals.filter((s) => s.statut !== "archive" && !s.sansPlanning).map((s) => ({ cle: PAIE.normNom((s.planningNoms && s.planningNoms.length ? s.planningNoms : [s.prenom])[0]), prenom: s.prenom, nom: s.nom, hebdo: Number(s.hebdo) || 39, entree: s.entree || "", sortie: s.sortie || "", statut: s.statut || "actif", emploi: s.emploi || "", ordre: s.ordre ?? 99 }))
    .sort((a, b) => a.ordre - b.ordre || a.prenom.localeCompare(b.prenom));
}
function synchroEquipePlanning() {
  if (!S.admin || !S.soc || !S.salaries || !S.salaries.length || S.salaries[0].societe !== S.soc) return;
  const soc = socDoc(); if (!soc || soc.horsPaie) return;
  const eq = equipePlanningDe(S.salaries);
  if (JSON.stringify(eq) === JSON.stringify(soc.equipePlanning || [])) return;
  soc.equipePlanning = eq; S.db.doc("societes/" + S.soc).update({ equipePlanning: eq }).catch(() => {});
}
S.pl = { sem: null, dirty: false, tm: null, vue: "semaine" };
function plEquipe(semaine) {
  const fin = plAdd(semaine, 6);
  const eq = S.admin && S.salaries.length && S.salaries[0].societe === S.soc ? equipePlanningDe(S.salaries) : ((socDoc() || {}).equipePlanning || []);
  return eq.filter((e) => (!e.entree || e.entree <= fin) && (!e.sortie || e.sortie >= semaine));
}
function plCase(cle, d) { const sh = (S.saisie && S.saisie.shifts) || {}; if (sh[cle] && sh[cle][d] !== undefined) return sh[cle][d];
  const p = S.saisie && S.saisie.planning && S.saisie.planning[cle]; const j = p && p.jours.find((x) => x.d === d);
  if (!j) return ""; if (j.cp) return "CP"; if (j.mal) return `MAL ${hTxt(j.mal)}`; if (j.ne && !j.h) return `ABS ${hTxt(j.ne)}`; return j.h ? hTxt(j.h) : ""; }
function renderPlanning(v) {
  const soc = socDoc(); if (!soc) { v.innerHTML = `<div class="panel empty">Choisissez un restaurant.</div>`; return; }
  const sems = semainesPaie(S.mois);
  if (!S.pl.sem || !sems.includes(S.pl.sem)) { const auj = jourLocal(); S.pl.sem = sems.find((l) => auj >= l && auj <= plAdd(l, 6)) || sems[0]; }
  const L = S.pl.sem, jours = [0, 1, 2, 3, 4, 5, 6].map((i) => plAdd(L, i)), feries = new Set(soc.feries || []);
  const clos = S.cloture || (S.saisie && S.saisie.cloture);
  const eq = plEquipe(L);
  const R = chargerRegles(soc);
  const auj0 = jourLocal(), dow = (new Date(auj0 + "T00:00:00Z").getUTCDay() + 6) % 7, prochaine = plAdd(auj0, 7 - dow);
  const pVide = sems.includes(prochaine) ? !eq.some((e) => [0, 1, 2, 3, 4, 5, 6].some((i) => { const t = plCase(e.cle, plAdd(prochaine, i)); return t && !/^(CP|MAL|ABS)/.test(t); })) : null;
  const banniere = dow >= 3 && L !== prochaine && pVide !== false && !clos ? `<div class="pl-ban row" style="align-items:center;gap:10px;flex-wrap:wrap"><span>📅 <b>Planning de la semaine du ${frDate(prochaine).slice(0, 5)} au ${frDate(plAdd(prochaine, 6)).slice(0, 5)}</b> ${pVide ? "pas encore fait" : "à préparer"} : l'outil peut le générer à partir des heures de contrat et des besoins par créneau.</span><button class="primary" id="plBan">Générer la semaine prochaine</button></div>` : "";
  if (S.pl.autoGen === L && R && S.saisieOk && eq.length) { S.pl.autoGen = null; setTimeout(() => lancerGeneration(soc, L, [0, 1, 2, 3, 4, 5, 6].map((i) => plAdd(L, i)), eq), 0); }
  const nav = `<div class="row" style="flex-wrap:wrap;gap:6px">
      <button id="plPrev" title="Semaine précédente">◀</button>
      ${sems.map((l, i) => `<button class="${l === L ? "primary" : ""}" data-plsem="${l}">S${i + 1} · ${frDate(l).slice(0, 5)}–${frDate(plAdd(l, 6)).slice(0, 5)}</button>`).join("")}
      <button id="plNext" title="Semaine suivante">▶</button>
      <button class="${S.pl.vue === "recap" ? "primary" : ""}" id="plRecap">Récap du mois</button></div>`;
  if (!eq.length) { v.innerHTML = `<div class="panel"><h2>Planning</h2>${nav}<p class="muted">L'équipe de ce restaurant n'est pas encore disponible${S.admin ? " : ajoutez les salariés dans l'onglet Salariés." : " : l'administrateur doit ouvrir le logiciel une fois pour la partager."}</p></div>`; lierPlanningNav(v, sems); return; }
  if (S.pl.vue === "recap") { renderPlanningRecap(v, soc, sems, nav); lierPlanningNav(v, sems); return; }
  const act = document.activeElement && document.activeElement.classList && document.activeElement.classList.contains("pl-in") ? { li: document.activeElement.dataset.li, ci: document.activeElement.dataset.ci, val: document.activeElement.value, modif: document.activeElement.value !== document.activeElement.defaultValue } : null;
  S.pl.act = act;
  const lignes = eq.map((e) => {
    const defH = Math.round(e.hebdo / 6 * 4) / 4;
    const cases = jours.map((d) => { const hors = (e.entree && d < e.entree) || (e.sortie && d > e.sortie); const r = lireCase(plCase(e.cle, d), defH); return { d, hors, r, brut: plCase(e.cle, d) }; });
    const w = cases.reduce((a, c) => a + c.r.h, 0);
    const hc = e.hebdo < 39 ? Math.max(Math.min(w, 39) - e.hebdo, 0) : 0, hs = Math.max(w - 39, 0);
    const absH = cases.reduce((a, c) => a + c.r.mal + c.r.ne, 0) + cases.filter((c) => c.r.cp).length * defH;
    const alertes = [];
    if (w > 48) alertes.push("plus de 48 h dans la semaine");
    cases.forEach((c) => { if (c.r.h > 12) alertes.push(`${JOURS_PL[jours.indexOf(c.d)]} : plus de 12 h`); });
    if (cases.filter((c) => c.r.h > 0).length > 6) alertes.push("aucun jour de repos");
    return { e, cases, w, hc, hs, absH, alertes, defH };
  });
  const totJour = jours.map((d, i) => lignes.reduce((a, l) => a + l.cases[i].r.h, 0));
  const cls = (r) => (r.err ? "pl-err" : r.cp ? "pl-cp" : r.mal ? "pl-mal" : r.ne ? "pl-ne" : r.h ? "pl-on" : "");
  v.innerHTML = `<div class="panel"><div class="row" style="flex-wrap:wrap"><h2 class="grow">Planning · ${esc(soc.enseigne || ENSEIGNES[soc.id] || soc.nom)} · paie de ${esc(moisLib(S.mois).toLowerCase())}</h2>
      <span class="small muted" id="plEtat">${clos ? "Mois clôturé : lecture seule" : S.saisie && S.saisie.planningMaj ? `Enregistré ${esc(frDate(S.saisie.planningMaj.slice(0, 10)))}${S.saisie.planningPar ? " par " + esc(S.saisie.planningPar) : ""}` : ""}</span></div>
    ${banniere}${nav}
    <div class="row" style="flex-wrap:wrap;gap:6px">
      <button id="plCopie" ${clos ? "disabled" : ""}>Copier la semaine précédente</button>
      <button id="plVide" ${clos ? "disabled" : ""}>Vider la semaine</button>
      <button id="plPrint">Imprimer / afficher</button>
      <button id="plAuto" class="primary" ${clos ? "disabled" : ""} title="Remplit la semaine selon les heures de contrat et les besoins par créneau">⚡ Générer automatiquement</button>
      <button id="plRegles">Règles du planning</button>
      <span class="grow"></span>
      <span class="small muted">Saisie : <b>9-14</b> · <b>9h-14h30 18h-22h</b> (coupure) · <b>7</b> (durée) · <b>cp</b> · <b>mal</b> ou <b>mal 5</b> · <b>abs 4</b> (heures non effectuées) · vide = repos. Entrée = case du dessous.</span>
    </div>
    <div class="tbl-wrap"><table class="pl"><thead><tr><th>Salarié</th>${jours.map((d, i) => `<th class="${feries.has(d) ? "pl-fer" : ""}">${JOURS_PL[i]} ${frDate(d).slice(0, 5)}${feries.has(d) ? "<div class=\"small\">férié</div>" : ""}</th>`).join("")}<th class="num">Semaine</th></tr></thead><tbody>
    ${lignes.map((l, li) => `<tr><td><b>${esc(l.e.prenom)}</b> <span class="small muted">${esc((l.e.nom || "").slice(0, 1))}.</span><div class="small muted">contrat ${hTxt(l.e.hebdo)}</div></td>
      ${l.cases.map((c, ci) => c.hors ? `<td class="pl-hors small muted">hors contrat</td>` : `<td class="${cls(c.r)}"><input class="pl-in" data-k="${esc(l.e.cle)}" data-d="${c.d}" data-li="${li}" data-ci="${ci}" value="${esc(c.r.err ? c.brut : c.r.txt)}" ${clos ? "disabled" : ""} aria-label="${esc(l.e.prenom)} ${JOURS_PL[ci]} ${frDate(c.d)}"><div class="small ${c.r.err ? "" : "muted"}">${c.r.err ? esc(c.r.err) : c.r.h && c.r.plages ? hTxt(c.r.h) : "&nbsp;"}${(() => { const po = c.r.h && ((S.saisie && S.saisie.postes && S.saisie.postes[l.e.cle]) || {})[c.d]; return po ? ` · <button class="link pl-po pl-po-${po}" data-po="${esc(l.e.cle)}|${c.d}" title="Changer de poste" ${clos ? "disabled" : ""}>${esc(POSTES_PL[po] || po)}</button>` : ""; })()}</div></td>`).join("")}
      <td class="num"><b>${hTxt(l.w) || "0h"}</b>${l.hc ? `<div class="small" style="color:var(--warn)">+${hTxt(l.hc)} compl.</div>` : ""}${l.hs ? `<div class="small" style="color:var(--bad)">+${hTxt(l.hs)} sup. (récup)</div>` : ""}${!l.hc && !l.hs && l.w + l.absH < l.e.hebdo - 0.01 ? `<div class="small muted">−${hTxt(l.e.hebdo - l.w - l.absH)} / contrat</div>` : ""}${l.alertes.map((a) => `<div class="small" style="color:var(--bad)">⚠ ${esc(a)}</div>`).join("")}</td></tr>`).join("")}
    <tr class="total"><td>Heures planifiées</td>${totJour.map((t) => `<td class="num">${hTxt(t) || "—"}</td>`).join("")}<td class="num">${hTxt(totJour.reduce((a, b) => a + b, 0))}</td></tr>
    </tbody></table></div>
    ${(() => { if (!R) return ""; const cv = couvertureSemaine(R, eq, jours); if (!cv) return ""; const d = S.pl.dernier && S.pl.dernier.L === L ? S.pl.dernier : null; const mq = lignesManques(cv.G, L, cv.manques);
      return `<div class="pl-couv ${mq.length ? "warn" : "ok"}"><b>${mq.length ? `⚠ Besoins non couverts (${mq.length})` : "✓ Tous les besoins en cuisine et en caisse sont couverts"}</b>${mq.length ? `<ul>${mq.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}${d && d.ecarts.length ? `<div class="small" style="margin-top:4px">Heures de contrat non atteintes ou dépassées : ${d.ecarts.map(esc).join(" · ")}</div>` : ""}<div class="small muted">Comparaison avec les règles du planning (${R.defaut ? "règles par défaut, à vérifier" : "règles enregistrées"}). Les postes « cuisine / caisse » sous les cases se changent d'un clic.</div></div>`; })()}
    <p class="small muted" style="margin:0">Le planning est enregistré automatiquement et sert directement au calcul des fiches de paie du mois (heures complémentaires, supplémentaires, congés, absences). Les semaines vont du lundi au dimanche ; une semaine est payée sur le mois de son dimanche.</p>
  </div>`;
  lierPlanningNav(v, sems);
  if (act) { const f = v.querySelector(`.pl-in[data-li="${act.li}"][data-ci="${act.ci}"]`); if (f) { if (act.modif) f.value = act.val; f.focus(); if (!act.modif) f.select(); } }
  $("#plRegles").onclick = () => ouvrirRegles(soc, eq);
  const bn = $("#plBan"); if (bn) bn.onclick = () => { S.pl.autoGen = prochaine; S.pl.vue = "semaine";
    if (sems.includes(prochaine)) { S.pl.sem = prochaine; render(); return; }
    const m = plAdd(prochaine, 6).slice(0, 7); S.pl.sem = prochaine; S.mois = m; $("#selMois").value = m; store.set("paie.mois", m); resub(); };
  if (clos) { $("#plPrint").onclick = () => imprimerPlanning(soc, L, jours, lignes); return; }
  $("#plAuto").onclick = () => lancerGeneration(soc, L, jours, eq);
  v.querySelectorAll("[data-po]").forEach((b) => (b.onclick = () => { const [k, d] = b.dataset.po.split("|");
    const opts = Object.keys(POSTES_PL), cur = S.saisie.postes[k][d], nx = opts[(opts.indexOf(cur) + 1) % opts.length]; S.saisie.postes[k][d] = nx; planifierSauvegarde(); render(); }));
  const ins = [...v.querySelectorAll(".pl-in")];
  const aller = (li, ci) => { const f = v.querySelector(`.pl-in[data-li="${li}"][data-ci="${ci}"]`); if (f) f.focus(); };
  ins.forEach((i) => {
    i.onchange = () => { majCase(i.dataset.k, i.dataset.d, i.value); setTimeout(render, 0); };
    i.onkeydown = (e) => {
      const li = Number(i.dataset.li), ci = Number(i.dataset.ci);
      if (e.key === "Enter" || e.key === "ArrowDown") { e.preventDefault(); aller(li + 1, ci); }
      else if (e.key === "ArrowUp") { e.preventDefault(); aller(li - 1, ci); }
      else if (e.key === "Escape") { i.value = i.defaultValue; i.blur(); }
    };
    i.onfocus = () => i.select();
  });
  $("#plCopie").onclick = async () => {
    const prev = plAdd(L, -7); const src = {};
    let base = S.saisie;
    if (!semainesPaie(S.mois).includes(prev)) { try { const d = await S.db.doc(`saisies/${S.soc}_${moisDecale(S.mois, -1)}`).get(); base = d.exists ? d.data() : null; } catch (e) { base = null; } }
    const lire = (k, d) => { const sh = (base && base.shifts) || {}; if (sh[k] && sh[k][d] !== undefined) return sh[k][d]; const p = base && base.planning && base.planning[k]; const j = p && p.jours.find((x) => x.d === d); if (!j) return ""; if (j.cp) return "CP"; if (j.mal) return `MAL ${hTxt(j.mal)}`; return j.h ? hTxt(j.h) : ""; };
    let n = 0; eq.forEach((e) => jours.forEach((d, i) => { const t = lire(e.cle, plAdd(prev, i)); if (t) n++; src[e.cle + "|" + d] = /^(CP|MAL|ABS)/.test(t) ? "" : t; }));
    if (!n) { toast("La semaine précédente est vide."); return; }
    if (jours.some((d) => eq.some((e) => plCase(e.cle, d))) && !confirm("Remplacer les horaires déjà saisis cette semaine par ceux de la semaine précédente ?")) return;
    Object.entries(src).forEach(([k, t]) => { const [cle, d] = k.split("|"); majCase(cle, d, t, true); }); planifierSauvegarde(); render(); toast("Semaine précédente copiée (sans les congés et absences).");
  };
  $("#plVide").onclick = () => { if (!confirm("Effacer tous les horaires de cette semaine ?")) return; eq.forEach((e) => jours.forEach((d) => majCase(e.cle, d, "", true))); planifierSauvegarde(); render(); };
  $("#plPrint").onclick = () => imprimerPlanning(soc, L, jours, lignes);
}
function lierPlanningNav(v, sems) {
  v.querySelectorAll("[data-plsem]").forEach((b) => (b.onclick = () => { S.pl.sem = b.dataset.plsem; S.pl.vue = "semaine"; render(); }));
  const aller = (n) => { const i = sems.indexOf(S.pl.sem) + n; if (S.pl.vue === "recap") S.pl.vue = "semaine";
    if (i >= 0 && i < sems.length) { S.pl.sem = sems[i]; render(); return; }
    const m = moisDecale(S.mois, n > 0 ? 1 : -1); const s2 = semainesPaie(m); S.pl.sem = n > 0 ? s2[0] : s2[s2.length - 1];
    S.mois = m; $("#selMois").value = m; store.set("paie.mois", m); resub(); };
  const p = $("#plPrev"), n = $("#plNext"), r = $("#plRecap");
  if (p) p.onclick = () => aller(-1); if (n) n.onclick = () => aller(1); if (r) r.onclick = () => { S.pl.vue = S.pl.vue === "recap" ? "semaine" : "recap"; render(); };
}
/* Met à jour une case puis reconstruit le planning du salarié au format lu par le moteur de paie */
function majCase(cle, d, txt, sansSauver) {
  if (!S.saisie) S.saisie = { societe: S.soc, mois: S.mois, cloture: false, nouveau: true };
  const e = plEquipe(plAdd(d, -((new Date(d + "T00:00:00Z").getUTCDay() + 6) % 7))).find((x) => x.cle === cle) || { hebdo: 39, prenom: cle };
  const defH = Math.round(e.hebdo / 6 * 4) / 4; const r = lireCase(txt, defH);
  const shifts = S.saisie.shifts = S.saisie.shifts || {}; const sh = shifts[cle] = shifts[cle] || {};
  sh[d] = r.err ? String(txt).trim() : r.txt;
  const sems = semainesPaie(S.mois), planning = S.saisie.planning = S.saisie.planning || {};
  const ancien = planning[cle];
  const jours = [];
  sems.forEach((l) => { for (let i = 0; i < 7; i++) { const dd = plAdd(l, i); let x;
    if (sh[dd] !== undefined) { const rr = lireCase(sh[dd], defH); x = { d: dd, h: rr.err ? 0 : rr.h, cp: rr.cp, ne: rr.ne, mal: rr.mal, rec: rr.rec || 0 }; if (rr.mal) x.malJour = true; }
    else { const j = ancien && ancien.jours.find((y) => y.d === dd); x = j ? { ...j } : { d: dd, h: 0, cp: false, ne: 0, mal: 0 }; }
    jours.push(x); } });
  if (ancien && ancien.jours) { const vus = new Set(jours.map((x) => x.d)); ancien.jours.forEach((x) => { if (x.d && !vus.has(x.d)) jours.push({ ...x }); }); jours.sort((x, y) => (x.d < y.d ? -1 : 1)); }
  planning[cle] = { libelle: (ancien && ancien.libelle) || (e.prenom || cle).toUpperCase(), semaines: sems, jours };
  if (!sansSauver) planifierSauvegarde();
}
function planifierSauvegarde() {
  S.pl.dirty = true; const etat = $("#plEtat"); if (etat) etat.textContent = "Enregistrement…";
  clearTimeout(S.pl.tm); S.pl.tm = setTimeout(sauverPlanning, 700);
}
async function sauverPlanning() {
  if (!S.saisie || !S.pl.dirty) return; S.pl.dirty = false;
  const k = cle(), maj = { planning: S.saisie.planning, shifts: S.saisie.shifts, postes: S.saisie.postes || {}, planningAuto: S.saisie.planningAuto || null, planningMaj: new Date().toISOString(), planningPar: (S.profil && S.profil.nom) || "", source: "planning" };
  try {
    if (S.saisie.nouveau) { const doc = { societe: S.soc, mois: S.mois, cloture: false, alertes: [], ...maj }; await S.db.doc("saisies/" + k).set(doc); delete S.saisie.nouveau; }
    else await S.db.doc("saisies/" + k).update(maj);
    const etat = $("#plEtat"); if (etat) etat.textContent = "Enregistré ✓";
  } catch (e) { S.pl.dirty = true; toast("Planning non enregistré : " + (e.message || e.code || e)); const etat = $("#plEtat"); if (etat) etat.textContent = "Non enregistré"; }
}
window.addEventListener("beforeunload", (e) => { if (S.pl && S.pl.dirty) { sauverPlanning(); e.preventDefault(); e.returnValue = ""; } });
function renderPlanningRecap(v, soc, sems, nav) {
  const feries = new Set(soc.feries || []);
  const eq = [...new Map(sems.flatMap((l) => plEquipe(l)).map((e) => [e.cle, e])).values()];
  const rows = eq.map((e) => {
    const defH = Math.round(e.hebdo / 6 * 4) / 4; let tot = 0, hc = 0, hs25 = 0, hs50 = 0, cp = 0, mal = 0, ne = 0, fer = 0; const parSem = [];
    sems.forEach((l) => { let w = 0; for (let i = 0; i < 7; i++) { const d = plAdd(l, i); if ((e.entree && d < e.entree) || (e.sortie && d > e.sortie)) continue; const r = lireCase(plCase(e.cle, d), defH); w += r.h; mal += r.mal; ne += r.ne; if (r.cp && i < 6) cp++; if (feries.has(d)) fer += r.h; }
      parSem.push(w); tot += w; if (e.hebdo < 39) hc += Math.max(Math.min(w, 39) - e.hebdo, 0); hs25 += Math.min(Math.max(w - 39, 0), 8); hs50 += Math.max(w - 47, 0); });
    return { e, parSem, tot, hc, hs25, hs50, cp, mal, ne, fer };
  });
  const c = (x) => (x ? hTxt(x) : "—");
  v.innerHTML = `<div class="panel"><div class="row"><h2 class="grow">Récap du planning · paie de ${esc(moisLib(S.mois).toLowerCase())}</h2></div>${nav}
    <p class="small muted" style="margin:0">Ce que le planning transmet à la paie. Les montants sont calculés dans l'onglet Bulletins.</p>
    <div class="tbl-wrap"><table><thead><tr><th>Salarié</th>${sems.map((l, i) => `<th class="num">S${i + 1}</th>`).join("")}<th class="num">Total</th><th class="num">H. compl.</th><th class="num">H. sup. 25 %</th><th class="num">H. sup. 50 %</th><th class="num">Fériés travaillés</th><th class="num">CP (jours)</th><th class="num">Maladie</th><th class="num">Non effectuées</th></tr></thead><tbody>
    ${rows.map((r) => `<tr><td><b>${esc(r.e.prenom)}</b> <span class="small muted">${esc(r.e.nom)} · ${hTxt(r.e.hebdo)}</span></td>${r.parSem.map((w) => `<td class="num">${c(w)}</td>`).join("")}<td class="num"><b>${c(r.tot)}</b></td><td class="num">${c(r.hc)}</td><td class="num">${c(r.hs25)}</td><td class="num">${c(r.hs50)}</td><td class="num">${c(r.fer)}</td><td class="num">${r.cp || "—"}</td><td class="num">${c(r.mal)}</td><td class="num">${c(r.ne)}</td></tr>`).join("")}
    </tbody></table></div></div>`;
}
function imprimerPlanning(soc, L, jours, lignes) {
  const w = window.open("", "_blank"); if (!w) { toast("Autorisez les fenêtres pour imprimer."); return; }
  const nom = soc.enseigne || ENSEIGNES[soc.id] || soc.nom;
  w.document.write(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Planning ${esc(nom)} ${frDate(L)}</title><style>
    body{font:12px system-ui,sans-serif;margin:16px;color:#111} h1{font-size:17px;margin:0 0 8px} table{border-collapse:collapse;width:100%} th,td{border:1px solid #999;padding:5px 6px;text-align:center;vertical-align:middle} th{background:#eee} td.n{text-align:left;white-space:nowrap} .cp{background:#ffd9a8}.mal{background:#ffc6f3}.ne{background:#ffc9c9} @page{size:landscape;margin:10mm}</style></head><body>
    <h1>Planning ${esc(nom)} — semaine du ${frDate(L)} au ${frDate(plAdd(L, 6))}</h1>
    <table><thead><tr><th>Salarié</th>${jours.map((d, i) => `<th>${JOURS_PL[i]} ${frDate(d).slice(0, 5)}</th>`).join("")}<th>Total</th></tr></thead><tbody>
    ${lignes.map((l) => `<tr><td class="n"><b>${esc(l.e.prenom)} ${esc(l.e.nom)}</b></td>${l.cases.map((c) => `<td class="${c.r.cp ? "cp" : c.r.mal ? "mal" : c.r.ne ? "ne" : ""}">${c.hors ? "" : esc(c.r.txt || "repos")}</td>`).join("")}<td><b>${hTxt(l.w) || "0h"}</b></td></tr>`).join("")}
    </tbody></table><script>window.onload=()=>window.print()<\/script></body></html>`);
  w.document.close();
}

/* ---------- Planning automatique : règles du restaurant (besoins par créneau et par poste) + génération de la semaine ---------- */
const POSTES_PL = { cuisine: "Cuisine", caisse: "Caisse" };
const fH = (x) => { x = ((x % 24) + 24) % 24; const mn = Math.round(x * 60); return `${Math.floor(mn / 60)}h${mn % 60 ? String(mn % 60).padStart(2, "0") : ""}`; };
const lireH = (t) => { const m = String(t || "").trim().replace(",", ".").match(/^(\d{1,2})(?:\s*[h:.]\s*(\d{1,2})?)?$/); if (!m) return null; const v = Number(m[1]) + Number(m[2] || 0) / 60; return v <= 24 ? v : null; };
function reglesDefaut(soc) {
  const chamas = /chamas/i.test(`${soc.enseigne || ""} ${ENSEIGNES[soc.id] || ""} ${soc.nom || ""}`) || ["SNDRR", "PALLAS"].includes(soc.id);
  const jour = (fin, rushSoir) => chamas ? [
    { de: 9, a: 10.5, cuisine: 1, caisse: 0 }, { de: 10.5, a: 11.5, cuisine: 1, caisse: 1 }, { de: 11.5, a: 13.5, cuisine: 2, caisse: 1 },
    { de: 13.5, a: 18, cuisine: 1, caisse: 1 }, { de: 18, a: fin - 1.5, cuisine: rushSoir, caisse: 1 }, { de: fin - 1.5, a: fin, cuisine: 1, caisse: 1 }]
    : [{ de: 7, a: 8, cuisine: 1, caisse: 0 }, { de: 8, a: 17, cuisine: 1, caisse: 1 }];
  return { jours: [0, 1, 2, 3, 4, 5, 6].map((i) => ({ ouvert: true, besoins: jour(i === 4 || i === 5 ? 23.5 : 22.5, i === 4 || i === 5 ? 3 : 2) })),
    postes: {}, repos: {}, maxJour: 10, amplitude: 13, reposMin: 11, coupure: 1.5, shiftMin: 3, maxJours: 6, defaut: true };
}
function postesDe(R, e) {
  if (R.postes && R.postes[e.cle] && R.postes[e.cle].length) return R.postes[e.cle];
  const em = (e.emploi || "").toLowerCase();
  if (/cuisin|cuisto|commis|plong|chef|pizzai/.test(em) && !/polyval/.test(em)) return ["cuisine"];
  if (/caiss|vente|vendeu|serveu|accueil|barista|h[ôo]te/.test(em) && !/polyval/.test(em)) return ["caisse"];
  return ["cuisine", "caisse"];
}
S.pl.regles = null;
function chargerRegles(soc) {
  if (S.pl.regles && S.pl.regles.soc === soc.id) return S.pl.regles.charge ? null : S.pl.regles.R;
  S.pl.regles = { soc: soc.id, charge: true };
  S.db.doc(`saisies/${soc.id}_regles`).get().then((d) => { const R = d.exists && d.data().regles ? d.data().regles : reglesDefaut(soc); S.pl.regles = { soc: soc.id, R, existe: d.exists }; if (S.tab === "planning") render(); })
    .catch(() => { S.pl.regles = { soc: soc.id, R: reglesDefaut(soc) }; if (S.tab === "planning") render(); });
  return null;
}
async function sauverRegles(soc, R) {
  delete R.defaut;
  await S.db.doc(`saisies/${soc.id}_regles`).set({ societe: soc.id, cloture: false, type: "regles-planning", regles: R, majLe: new Date().toISOString(), par: (S.profil && S.profil.nom) || "" });
  S.pl.regles = { soc: soc.id, R, existe: true };
}
/* Besoin par demi-heure : need[j][s] = {cuisine, caisse}, avec t0 = première heure de la semaine */
function grilleBesoins(R) {
  const all = R.jours.flatMap((j) => (j.ouvert ? j.besoins : [])); if (!all.length) return null;
  const t0 = Math.min(...all.map((b) => b.de)), t1 = Math.max(...all.map((b) => (b.a <= b.de ? b.a + 24 : b.a))), n = Math.round((t1 - t0) * 2);
  const need = R.jours.map((j) => { const g = Array.from({ length: n }, () => ({ cuisine: 0, caisse: 0 })); if (!j.ouvert) return g;
    j.besoins.forEach((b) => { const a = b.a <= b.de ? b.a + 24 : b.a; for (let s = Math.round((b.de - t0) * 2); s < Math.round((a - t0) * 2); s++) if (g[s]) { g[s].cuisine = Math.max(g[s].cuisine, num(b.cuisine)); g[s].caisse = Math.max(g[s].caisse, num(b.caisse)); } });
    return g; });
  const bornes = R.jours.map((j) => { if (!j.ouvert || !j.besoins.length) return null; const pts = new Set(); j.besoins.forEach((b) => { pts.add(b.de); pts.add(b.a <= b.de ? b.a + 24 : b.a); });
    const p = [...pts].sort((a, b) => a - b); return { O: p[0], F: p[p.length - 1], pts: p }; });
  return { t0, n, need, bornes };
}
const slotsDe = (G, blocs) => { const out = []; blocs.forEach(([a, b]) => { for (let s = Math.round((a - G.t0) * 2); s < Math.round((b - G.t0) * 2); s++) if (s >= 0 && s < G.n) out.push(s); }); return out; };
const dureeBlocs = (bl) => bl.reduce((x, [a, b]) => x + b - a, 0);
/* Couverture : chaque salarié présent compte pour son poste du jour (ou le poste le plus en manque s'il est polyvalent sans poste fixé) */
function couverture(G, affect) {
  const cov = G.need.map(() => Array.from({ length: G.n }, () => ({ cuisine: 0, caisse: 0 })));
  affect.filter((x) => x.poste).forEach((x) => slotsDe(G, x.blocs).forEach((s) => cov[x.j][s][x.poste]++));
  affect.filter((x) => !x.poste).forEach((x) => slotsDe(G, x.blocs).forEach((s) => { const c = cov[x.j][s], nd = G.need[x.j][s];
    const p = x.postes.slice().sort((a, b) => (nd[b] - c[b]) - (nd[a] - c[a]))[0] || "cuisine"; c[p]++; }));
  return cov;
}
function manques(G, cov) {
  const out = []; G.need.forEach((g, j) => ["cuisine", "caisse"].forEach((p) => { let deb = null, n = 0;
    for (let s = 0; s <= G.n; s++) { const m = s < G.n ? Math.max(0, g[s][p] - cov[j][s][p]) : 0;
      if (m && deb === null) { deb = s; n = m; } else if (deb !== null && m !== n) { out.push({ j, p, de: G.t0 + deb / 2, a: G.t0 + s / 2, n }); deb = m ? s : null; n = m; } } }));
  return out;
}
function genererPlanning(R, eq, jours, existant) {
  const G = grilleBesoins(R); if (!G) return { erreur: "Aucun besoin défini : indiquez les créneaux dans les règles." };
  const P = { maxJour: num(R.maxJour) || 10, amp: num(R.amplitude) || 13, repos: num(R.reposMin) || 11, coup: num(R.coupure) || 1.5, min: num(R.shiftMin) || 3, maxJours: num(R.maxJours) || 6 };
  const E = eq.map((e) => { const defH = Math.round(e.hebdo / 6 * 4) / 4, st = { e, postes: postesDe(R, e), h: 0, cible: e.hebdo, jours: Array(7).fill(null), indispo: Array(7).fill(false) };
    jours.forEach((d, j) => { if ((e.entree && d < e.entree) || (e.sortie && d > e.sortie)) { st.indispo[j] = true; st.cible -= defH; }
      if ((R.repos && R.repos[e.cle] || []).includes(j)) st.indispo[j] = true;
      const r = lireCase(existant(e.cle, d), defH);
      if (r.cp || r.mal || r.ne) { st.indispo[j] = true; st.cible -= r.cp ? defH : r.mal + r.ne; if (r.h) st.jours[j] = { blocs: r.plages || [], fixe: true, poste: null }; }
      else if (r.plages && r.plages.length) st.jours[j] = { blocs: r.plages, fixe: true, poste: existant.poste ? existant.poste(e.cle, d) : null }; });
    st.h = st.jours.reduce((a, x) => a + (x ? dureeBlocs(x.blocs) : 0), 0); st.cible = Math.max(0, Math.round(st.cible * 2) / 2); return st; });
  const affect = () => E.flatMap((st) => st.jours.map((x, j) => (x ? { j, blocs: x.blocs, poste: x.poste, postes: st.postes } : null)).filter(Boolean));
  let cov = couverture(G, affect());
  const candidats = G.bornes.map((b) => { if (!b) return []; const pts = new Set(b.pts); for (let t = b.O; t <= b.F; t += 0.5) if (Math.abs(t - Math.round(t)) < 0.01) pts.add(t);
    const p = [...pts].filter((t) => t >= b.O && t <= b.F).sort((x, y) => x - y), out = [];
    for (let i = 0; i < p.length; i++) for (let k = i + 1; k < p.length; k++) { const L = p[k] - p[i]; if (L >= P.min && L <= P.maxJour) out.push([[p[i], p[k]]]); }
    const ps = [...new Set(b.pts.flatMap((t) => [t - 1, t, t + 1]))].filter((t) => t >= b.O && t <= b.F).sort((x, y) => x - y);
    for (let i = 0; i < ps.length; i++) for (let k = i + 1; k < ps.length; k++) for (let m = k + 1; m < ps.length; m++) for (let q = m + 1; q < ps.length; q++) {
      const a = ps[k] - ps[i], c = ps[q] - ps[m], g = ps[m] - ps[k]; if (a < 2 || c < 2 || g < P.coup || g > 6 || a + c > P.maxJour || ps[q] - ps[i] > P.amp) continue; out.push([[ps[i], ps[k]], [ps[m], ps[q]]]); }
    return out; });
  const finJour = (st, j) => { const x = st.jours[j]; return x && x.blocs.length ? Math.max(...x.blocs.map((b) => b[1])) : null; };
  const debJour = (st, j) => { const x = st.jours[j]; return x && x.blocs.length ? Math.min(...x.blocs.map((b) => b[0])) : null; };
  const reposOk = (st, j, blocs) => { const deb = Math.min(...blocs.map((b) => b[0])), fin = Math.max(...blocs.map((b) => b[1]));
    const fp = j > 0 ? finJour(st, j - 1) : null, dn = j < 6 ? debJour(st, j + 1) : null;
    return (fp === null || deb + 24 - fp >= P.repos) && (dn === null || dn + 24 - fin >= P.repos); };
  const nbJours = (st) => st.jours.filter(Boolean).length;
  const evalue = (j, blocs, poste) => { let gain = 0, perte = 0; const nj = G.need[j], cj = cov[j];
    for (let k = 0; k < blocs.length; k++) { const s1 = Math.max(0, Math.round((blocs[k][0] - G.t0) * 2)), s2 = Math.min(G.n, Math.round((blocs[k][1] - G.t0) * 2));
      for (let s = s1; s < s2; s++) { if (cj[s][poste] < nj[s][poste]) gain += 0.5; else perte += 0.5; } } return { gain, perte }; };
  /* Morceaux de besoin qu'un service laisserait orphelins (trop courts pour un autre service) */
  const orphelins = (j, bl, po) => { let pen = 0; bl.forEach(([a, b]) => { [[Math.round((a - G.t0) * 2) - 1, -1], [Math.round((b - G.t0) * 2), 1]].forEach(([s0, dir]) => { let r = 0;
      for (let s = s0; s >= 0 && s < G.n; s += dir) { if (bl.some(([x, y]) => s >= Math.round((x - G.t0) * 2) && s < Math.round((y - G.t0) * 2))) break; if (cov[j][s][po] < G.need[j][s][po]) r += 0.5; else break; }
      if (r > 0 && r < P.min) pen += r; }); }); return pen; };
  const libre = (st, j) => !st.jours[j] && !st.indispo[j] && nbJours(st) < Math.min(P.maxJours, 6);
  /* Phase 1 : couvrir les besoins sans dépasser les heures du contrat ; phase 3 : manques restants avec heures en plus (4 h max) */
  const remplir = (marge, seuil) => { for (let it = 0; it < 400; it++) { let best = null;
      E.forEach((st) => { const reste = st.cible + marge - st.h; if (reste < P.min) return;
        for (let j = 0; j < 7; j++) { if (!libre(st, j)) continue;
          candidats[j].forEach((bl) => { const L = dureeBlocs(bl); if (L > reste + 0.01 || !reposOk(st, j, bl)) return;
            st.postes.forEach((po) => { const { gain, perte } = evalue(j, bl, po); if (gain < seuil) return; let sc = gain - 1.1 * perte - 0.5 + 0.02 * L; if (best && sc <= best.sc) return; sc -= 1.2 * orphelins(j, bl, po);
              if (!best || sc > best.sc) best = { sc, st, j, bl, po }; }); }); } });
      if (!best || best.sc <= 0) break;
      best.st.jours[best.j] = { blocs: best.bl, poste: best.po }; best.st.h += dureeBlocs(best.bl); cov = couverture(G, affect()); } };
  /* Rognage : on retire les demi-heures en trop aux extrémités des services (personnel déjà suffisant), pour libérer des heures */
  const rogner = () => { E.forEach((st) => st.jours.forEach((x, j) => { if (!x || x.fixe) return; const po = x.poste || st.postes[0];
    x.blocs.forEach((bl) => { let ok = true; while (ok && bl[1] - bl[0] - 0.5 >= 2 && dureeBlocs(x.blocs) - 0.5 >= P.min) { ok = false;
      for (const bout of [0, 1]) { const s0 = Math.round(((bout ? bl[1] - 0.5 : bl[0]) - G.t0) * 2); const c = cov[j][s0], nd = G.need[j][s0];
        if (c && c[po] > nd[po]) { if (bout) bl[1] -= 0.5; else bl[0] += 0.5; st.h -= 0.5; c[po]--; ok = true; break; } } } }); })); };
  /* Allongements utiles (gain > 0) dans la limite des heures permises */
  const allonger = (marge) => { for (let it = 0; it < 300; it++) { let best = null;
    E.forEach((st) => { if (st.cible + marge - st.h < 0.5) return; st.jours.forEach((x, j) => { if (!x || x.fixe || !G.bornes[j]) return; const b = G.bornes[j], po = x.poste || st.postes[0];
      x.blocs.forEach((bl, bi) => [[-0.5, 0], [0, 0.5]].forEach(([da, db]) => { const nb = x.blocs.map((y, k) => (k === bi ? [y[0] + da, y[1] + db] : y)), n2 = nb[bi];
        if (n2[0] < b.O || n2[1] > b.F || dureeBlocs(nb) > P.maxJour || Math.max(...nb.map((y) => y[1])) - Math.min(...nb.map((y) => y[0])) > P.amp) return;
        if (nb.length === 2 && nb[1][0] - nb[0][1] < P.coup - 0.01) return; if (!reposOk({ ...st, jours: st.jours.map((y, k) => (k === j ? null : y)) }, j, nb)) return;
        const { gain } = evalue(j, [da ? [n2[0], n2[0] + 0.5] : [n2[1] - 0.5, n2[1]]], po); if (gain <= 0) return;
        const sc = gain - (st.h + 0.5 > st.cible ? 0.1 : 0); if (!best || sc > best.sc) best = { st, j, nb, sc }; })); }); });
    if (!best) break; best.st.jours[best.j] = { ...best.st.jours[best.j], blocs: best.nb }; best.st.h += 0.5; cov = couverture(G, affect()); } };
  remplir(0, 1); rogner(); cov = couverture(G, affect()); allonger(0); remplir(0, 1); rogner(); cov = couverture(G, affect()); allonger(0);
  /* Phase 2 : compléter les heures de contrat (allonger un service ou ajouter un jour), là où c'est le plus utile */
  for (let it = 0; it < 300; it++) { let best = null;
    E.forEach((st) => { const reste = st.cible - st.h; if (reste < 0.5) return;
      st.jours.forEach((x, j) => { if (!x || x.fixe || !G.bornes[j]) return; const b = G.bornes[j];
        x.blocs.forEach((bl, bi) => [[-0.5, 0], [0, 0.5]].forEach(([da, db]) => { const nb = x.blocs.map((y, k) => (k === bi ? [y[0] + da, y[1] + db] : y));
          const n2 = nb[bi]; if (n2[0] < b.O || n2[1] > b.F || dureeBlocs(nb) > P.maxJour || Math.max(...nb.map((y) => y[1])) - Math.min(...nb.map((y) => y[0])) > P.amp) return;
          if (nb.length === 2 && nb[1][0] - nb[0][1] < P.coup) return; if (!reposOk({ ...st, jours: st.jours.map((y, k) => (k === j ? null : y)) }, j, nb)) return;
          const { gain, perte } = evalue(j, [da ? [n2[0], n2[0] + 0.5] : [n2[1] - 0.5, n2[1]]], x.poste || st.postes[0]); const sc = gain - 0.4 * perte - (dureeBlocs(nb) > 8 ? 0.15 : 0);
          if (!best || sc > best.sc) best = { sc, st, j, nb }; })); });
      if (reste >= P.min) for (let j = 0; j < 7; j++) { if (!libre(st, j)) continue;
        candidats[j].forEach((bl) => { const L = dureeBlocs(bl); if (L > reste + 0.01 || !reposOk(st, j, bl)) return;
          st.postes.forEach((po) => { const { gain, perte } = evalue(j, bl, po); const sc = (gain - 0.4 * perte) / L * 0.5 + 0.01 * L; if (!best || sc > best.sc) best = { sc, st, j, bl, po }; }); }); } });
    if (!best) break;
    if (best.nb) { best.st.h += dureeBlocs(best.nb) - dureeBlocs(best.st.jours[best.j].blocs); best.st.jours[best.j] = { ...best.st.jours[best.j], blocs: best.nb }; }
    else { best.st.jours[best.j] = { blocs: best.bl, poste: best.po }; best.st.h += dureeBlocs(best.bl); }
    cov = couverture(G, affect()); }
  allonger(4); remplir(4, 1);
  E.forEach((st) => { if (st.h <= st.cible) return; const cible = st.cible; st.jours.forEach((x, j) => { if (!x || x.fixe) return; const po = x.poste || st.postes[0];
    x.blocs.forEach((bl) => { let ok = true; while (ok && st.h - 0.5 >= cible && bl[1] - bl[0] - 0.5 >= 2 && dureeBlocs(x.blocs) - 0.5 >= P.min) { ok = false;
      for (const bout of [0, 1]) { const s0 = Math.round(((bout ? bl[1] - 0.5 : bl[0]) - G.t0) * 2), c = cov[j][s0], nd = G.need[j][s0];
        if (c && c[po] > nd[po]) { if (bout) bl[1] -= 0.5; else bl[0] += 0.5; st.h -= 0.5; c[po]--; ok = true; break; } } } }); }); });
  /* Fusion des blocs contigus après allongement */
  E.forEach((st) => st.jours.forEach((x) => { if (!x || x.blocs.length < 2) return; const b = x.blocs.slice().sort((a, c) => a[0] - c[0]); const out = [b[0].slice()];
    for (let i = 1; i < b.length; i++) { const l = out[out.length - 1]; if (b[i][0] <= l[1] + 0.01) l[1] = Math.max(l[1], b[i][1]); else out.push(b[i].slice()); } x.blocs = out; }));
  cov = couverture(G, affect());
  return { G, E, cov, manques: manques(G, cov) };
}
function lignesManques(G, L, liste) {
  return liste.map((m) => `${JOURS_PL[m.j]} ${fH(m.de)}–${fH(m.a)} : il manque ${m.n} en ${POSTES_PL[m.p].toLowerCase()}`);
}
async function lancerGeneration(soc, L, jours, eq) {
  const R = chargerRegles(soc); if (!R) { toast("Règles du planning en cours de chargement, réessayez."); return; }
  const deja = eq.some((e) => jours.some((d) => { const t = plCase(e.cle, d); return t && !/^(CP|MAL|ABS)/.test(t); }));
  let garder = true;
  if (deja) { const rep = prompt("Des horaires sont déjà saisis cette semaine.\n1 = les garder et compléter autour\n2 = tout régénérer (les congés, maladies et absences sont toujours conservés)", "1"); if (rep === null) return; garder = rep.trim() !== "2"; }
  const existant = (k, d) => { const t = plCase(k, d); return garder || /^(CP|MAL|ABS)/.test(t) ? t : ""; };
  existant.poste = (k, d) => ((S.saisie && S.saisie.postes && S.saisie.postes[k]) || {})[d] || null;
  const res = genererPlanning(R, eq, jours, existant); if (res.erreur) { toast(res.erreur); return; }
  if (!S.saisie) S.saisie = { societe: S.soc, mois: S.mois, cloture: false, nouveau: true };
  const postes = S.saisie.postes = S.saisie.postes || {};
  res.E.forEach((st) => jours.forEach((d, j) => { const x = st.jours[j], t = plCase(st.e.cle, d);
    if (/^(CP|MAL|ABS)/.test(t)) return; if ((st.e.entree && d < st.e.entree) || (st.e.sortie && d > st.e.sortie)) return;
    majCase(st.e.cle, d, x ? x.blocs.map(([a, b]) => `${fH(a)}-${fH(b)}`).join(" ") : "", true);
    (postes[st.e.cle] = postes[st.e.cle] || {})[d] = x ? x.poste || null : null; }));
  S.saisie.planningAuto = { semaine: L, le: new Date().toISOString(), par: (S.profil && S.profil.nom) || "" };
  planifierSauvegarde(); S.pl.dernier = { L, manques: lignesManques(res.G, L, res.manques), ecarts: res.E.filter((st) => Math.abs(st.cible - st.h) >= 0.5).map((st) => `${st.e.prenom} : ${hTxt(st.h) || "0h"} planifiées pour ${hTxt(st.cible)} au contrat`) };
  render(); toast(res.manques.length ? `Planning généré : ${res.manques.length} créneau(x) restent à couvrir (voir sous le tableau).` : "Planning généré : tous les besoins sont couverts.");
}
function couvertureSemaine(R, eq, jours) {
  const G = grilleBesoins(R); if (!G) return null;
  const aff = []; eq.forEach((e) => { const pts = postesDe(R, e); jours.forEach((d, j) => { const r = lireCase(plCase(e.cle, d), 7); if (r.plages && r.plages.length) aff.push({ j, blocs: r.plages, poste: ((S.saisie && S.saisie.postes && S.saisie.postes[e.cle]) || {})[d] || null, postes: pts }); }); });
  return { G, manques: manques(G, couverture(G, aff)) };
}
function ouvrirRegles(soc, eq) {
  const R0 = chargerRegles(soc); if (!R0) { toast("Chargement…"); return; }
  const R = JSON.parse(JSON.stringify(R0));
  const dlg = document.createElement("div"); dlg.className = "modal-fond";
  const dessiner = () => {
    dlg.innerHTML = `<div class="panel modal" role="dialog" aria-label="Règles du planning" style="max-width:min(1050px,96vw);width:96vw;max-height:92vh;overflow:auto"><h2>Règles du planning · ${esc(soc.enseigne || ENSEIGNES[soc.id] || soc.nom)}</h2>
      ${R.defaut ? `<p class="small" style="margin:0;color:var(--warn)">Règles proposées par défaut, à vérifier et ajuster : horaires d'ouverture et nombre de personnes par créneau.</p>` : ""}
      <p class="small muted" style="margin:0">Pour chaque jour, indiquez les créneaux et le nombre de personnes nécessaires en cuisine et en caisse. Exemple Chamas : 1 en cuisine et 1 en caisse, 2 en cuisine aux rushs, 3 en cuisine le vendredi et le samedi soir.</p>
      <div class="pl-regles">${R.jours.map((jr, j) => `<div class="pl-rj"><div class="row" style="align-items:center;gap:8px"><b style="min-width:5em">${["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"][j]}</b>
          <label class="check small"><input type="checkbox" data-rgo="${j}" ${jr.ouvert ? "checked" : ""}> ouvert</label><span class="grow"></span>
          <button class="link small" data-rgcp="${j}">Copier ce jour sur…</button></div>
        ${jr.ouvert ? `<table class="pl-rt"><thead><tr><th>De</th><th>À</th><th>Cuisine</th><th>Caisse</th><th></th></tr></thead><tbody>
          ${jr.besoins.map((b, k) => `<tr><td><input data-rg="${j}|${k}|de" value="${fH(b.de)}" size="5"></td><td><input data-rg="${j}|${k}|a" value="${fH(b.a)}" size="5"></td>
            <td><input type="number" min="0" max="9" data-rg="${j}|${k}|cuisine" value="${num(b.cuisine)}" style="width:3.5em"></td><td><input type="number" min="0" max="9" data-rg="${j}|${k}|caisse" value="${num(b.caisse)}" style="width:3.5em"></td>
            <td><button class="link" data-rgx="${j}|${k}" title="Supprimer ce créneau">✕</button></td></tr>`).join("")}
          </tbody></table><button class="link small" data-rgadd="${j}">+ créneau</button>` : '<p class="small muted" style="margin:4px 0">Fermé</p>'}</div>`).join("")}</div>
      <h3>Postes et repos des salariés</h3>
      <div class="tbl-wrap"><table><thead><tr><th>Salarié</th><th>Contrat</th><th>Cuisine</th><th>Caisse</th><th>Jours de repos imposés</th></tr></thead><tbody>
      ${eq.map((e) => { const po = postesDe(R, e), rp = (R.repos && R.repos[e.cle]) || [];
        return `<tr><td><b>${esc(e.prenom)}</b> <span class="small muted">${esc(e.emploi || "")}</span></td><td>${hTxt(e.hebdo)}</td>
          <td><input type="checkbox" data-rgp="${esc(e.cle)}|cuisine" ${po.includes("cuisine") ? "checked" : ""} aria-label="Cuisine"></td><td><input type="checkbox" data-rgp="${esc(e.cle)}|caisse" ${po.includes("caisse") ? "checked" : ""} aria-label="Caisse"></td>
          <td class="row" style="gap:4px;flex-wrap:wrap">${JOURS_PL.map((jl, j) => `<label class="check small"><input type="checkbox" data-rgr="${esc(e.cle)}|${j}" ${rp.includes(j) ? "checked" : ""}>${jl}</label>`).join("")}</td></tr>`; }).join("")}
      </tbody></table></div>
      <h3>Limites</h3>
      <div class="form"><label>Heures max par jour<input type="number" step="0.5" data-rgl="maxJour" value="${num(R.maxJour) || 10}"></label>
        <label>Amplitude max (début → fin)<input type="number" step="0.5" data-rgl="amplitude" value="${num(R.amplitude) || 13}"></label>
        <label>Repos entre deux journées (h)<input type="number" step="0.5" data-rgl="reposMin" value="${num(R.reposMin) || 11}"></label>
        <label>Coupure minimum (h)<input type="number" step="0.5" data-rgl="coupure" value="${num(R.coupure) || 1.5}"></label>
        <label>Service minimum (h)<input type="number" step="0.5" data-rgl="shiftMin" value="${num(R.shiftMin) || 3}"></label>
        <label>Jours travaillés max / semaine<input type="number" min="1" max="6" data-rgl="maxJours" value="${num(R.maxJours) || 6}"></label></div>
      <div class="row"><button class="primary" id="rg_ok">Enregistrer les règles</button><button id="rg_ko">Fermer</button><span class="grow"></span><button class="link small" id="rg_def">Revenir aux règles par défaut</button></div></div>`;
    const q = (s) => dlg.querySelectorAll(s);
    q("[data-rg]").forEach((i) => (i.onchange = () => { const [j, k, f] = i.dataset.rg.split("|"); const b = R.jours[j].besoins[k];
      if (f === "de" || f === "a") { const v = lireH(i.value); if (v === null) { toast("Heure invalide (ex. 11h30)."); i.value = fH(b[f]); return; } b[f] = v === 0 && f === "a" ? 24 : v; } else b[f] = Math.max(0, Math.round(num(i.value))); }));
    q("[data-rgo]").forEach((i) => (i.onchange = () => { const jr = R.jours[i.dataset.rgo]; jr.ouvert = i.checked; if (jr.ouvert && !jr.besoins.length) jr.besoins = [{ de: 11, a: 14, cuisine: 1, caisse: 1 }]; dessiner(); }));
    q("[data-rgadd]").forEach((b) => (b.onclick = () => { const L = R.jours[b.dataset.rgadd].besoins, der = L[L.length - 1]; L.push({ de: der ? der.a : 11, a: der ? Math.min(der.a + 2, 24) : 14, cuisine: 1, caisse: 1 }); dessiner(); }));
    q("[data-rgx]").forEach((b) => (b.onclick = () => { const [j, k] = b.dataset.rgx.split("|"); R.jours[j].besoins.splice(k, 1); dessiner(); }));
    q("[data-rgcp]").forEach((b) => (b.onclick = () => { const j = Number(b.dataset.rgcp); const rep = prompt("Copier sur quels jours ? (ex. « 1-4 » pour lundi à jeudi, « 5 6 », « tous »)", "tous"); if (!rep) return;
      let cibles = []; if (/tous/i.test(rep)) cibles = [0, 1, 2, 3, 4, 5, 6]; else rep.replace(/(\d)\s*-\s*(\d)/g, (m, a, c) => { for (let x = +a; x <= +c; x++) cibles.push(x - 1); return " "; }).split(/[\s,;]+/).forEach((x) => { if (/^[1-7]$/.test(x)) cibles.push(+x - 1); });
      cibles.filter((c) => c !== j && c >= 0 && c < 7).forEach((c) => (R.jours[c] = JSON.parse(JSON.stringify(R.jours[j])))); dessiner(); }));
    q("[data-rgp]").forEach((i) => (i.onchange = () => { const [k, p] = i.dataset.rgp.split("|"); const e = eq.find((x) => x.cle === k); R.postes = R.postes || {};
      const cur = new Set(postesDe(R, e)); if (i.checked) cur.add(p); else cur.delete(p); if (!cur.size) { toast("Il faut au moins un poste."); i.checked = true; return; } R.postes[k] = [...cur]; }));
    q("[data-rgr]").forEach((i) => (i.onchange = () => { const [k, j] = i.dataset.rgr.split("|"); R.repos = R.repos || {}; const cur = new Set(R.repos[k] || []); if (i.checked) cur.add(+j); else cur.delete(+j); R.repos[k] = [...cur].sort(); }));
    q("[data-rgl]").forEach((i) => (i.onchange = () => (R[i.dataset.rgl] = num(i.value))));
    dlg.querySelector("#rg_ko").onclick = () => dlg.remove();
    dlg.querySelector("#rg_def").onclick = () => { if (!confirm("Remplacer les créneaux par les règles par défaut ? (postes et repos des salariés conservés)")) return; const d = reglesDefaut(soc); R.jours = d.jours; dessiner(); };
    dlg.querySelector("#rg_ok").onclick = async () => {
      for (const jr of R.jours) for (const b of jr.besoins) if (!(b.a > b.de)) { toast("Un créneau a une heure de fin avant son début."); return; }
      R.jours.forEach((jr) => jr.besoins.sort((a, b) => a.de - b.de));
      try { await sauverRegles(soc, R); dlg.remove(); toast("Règles du planning enregistrées."); render(); } catch (e) { toast("Enregistrement impossible : " + (e.message || e)); } };
  };
  document.body.appendChild(dlg); dessiner();
}

/* ---------- Bons cadeaux : édition des PDF d'impression par enseigne + suivi (vente, décaissement, solde, expiration) ---------- */
const C128 = ["212222","222122","222221","121223","121322","131222","122213","122312","132212","221213","221312","231212","112232","122132","122231","113222","123122","123221","223211","221132","221231","213212","223112","312131","311222","321122","321221","312212","322112","322211","212123","212321","232121","111323","131123","131321","112313","132113","132311","211313","231113","231311","112133","112331","132131","113123","113321","133121","313121","211331","231131","213113","213311","213131","311123","311321","331121","312113","312311","332111","314111","221411","431111","111224","111422","121124","121421","141122","141221","112214","112412","122114","122411","142112","142211","241211","221114","413111","241112","134111","111242","121142","121241","114212","124112","124211","411212","421112","421211","212141","214121","412121","111143","111341","131141","114113","114311","411113","411311","113141","114131","311141","411131","211412","211214","211232","2331112"];
function code128(txt) { const codes = [104]; for (const ch of txt) codes.push(ch.charCodeAt(0) - 32); let sum = 104; codes.slice(1).forEach((c, i) => (sum += c * (i + 1))); codes.push(sum % 103, 106);
  return codes.map((c) => C128[c]).join(""); }
function dessinerCodeBarre(ctx, txt, x, y, w, h) { const motif = code128(txt), mods = [...motif].reduce((a, d) => a + Number(d), 0) + 20, m = w / mods; let cx = x + 10 * m;
  [...motif].forEach((d, i) => { const l = Number(d) * m; if (i % 2 === 0) ctx.fillRect(cx, y, l, h); cx += l; }); }
const PREFIXE_BON = { SNDRR: "CHAMAS", PALLAS: "CHAMAS", TABBY: "COLUMBUS", PIZZA: "PIZZA", BUFFALO: "BUFFALO" };
/* Enseignes qui partagent la même numérotation (compteur commun en base) */
const GROUPE_BON = { SNDRR: "CHAMAS", PALLAS: "CHAMAS" };
const SOCS_GROUPE_BON = (g) => Object.keys(GROUPE_BON).filter((k) => GROUPE_BON[k] === g);
const prefixeBon = (soc) => PREFIXE_BON[soc.id] || String(soc.id).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 9);
const STYLES_BON = {
  buffalo: { fond: "bons/buffalo-fond.jpg", texte: "#f3ead8", accent: "#c8362f", titre: '"Bebas Neue"', corps: '"Oswald"', logo: "logos/buffalo.png", carteFond: "#1d1b19", lignes: "rgba(243,234,216,.75)" },
  chamas: { couleur: "#1d1d1b", bande: "#f2c230", texte: "#ffffff", accent: "#f2c230", titre: '"Archivo Black"', corps: '"Oswald"', logo: "logos/chamas.png", lignes: "rgba(255,255,255,.7)", majuscules: true },
  columbus: { couleur: "#f6ab00", bande: "#2b2d3a", texte: "#2b2d3a", accent: "#2b2d3a", titre: '"Bree Serif"', corps: '"Instrument Sans"', logo: "logos/columbus.jpg", lignes: "rgba(43,45,58,.7)", logoCadre: true },
  pizza: { couleur: "#ffffff", bande: "#111111", texte: "#111111", accent: "#111111", titre: '"Kaushan Script"', corps: '"Instrument Sans"', logo: "logos/pizza.png", lignes: "rgba(17,17,17,.6)" },
  defaut: { couleur: "#0b6e78", bande: "#ffffff", texte: "#ffffff", accent: "#ffffff", titre: '"Archivo Black"', corps: '"Instrument Sans"', logo: "", lignes: "rgba(255,255,255,.7)" },
};
const chargerImage = (src) => new Promise((ok, ko) => { if (!src) return ok(null); const i = new Image(); i.onload = () => ok(i); i.onerror = () => ko(new Error("Image introuvable : " + src)); i.src = src; });
const nomEnseigneBon = (soc) => soc.enseigne || ENSEIGNES[soc.id] || soc.nom;
function conditionsBon(soc, mois, produit) {
  if (produit) return `Ce bon donne droit au produit indiqué, à retirer en une seule fois chez ${nomEnseigneBon(soc)} en Nouvelle-Calédonie. En cas de perte ou de vol, il ne sera ni remplacé ni remboursé. Il ne peut être échangé contre des espèces ni contre un autre produit sans l'accord de l'établissement. Ce bon est valable ${mois % 12 === 0 ? (mois / 12 === 1 ? "1 an" : mois / 12 + " ans") : mois + " mois"} à compter de son activation ; il ne sera plus accepté après la date d'expiration.`;
  return `Ce bon est un moyen de paiement. En cas de perte ou de vol, il ne sera ni remplacé ni remboursé. Une fois activé, il peut être utilisé chez ${nomEnseigneBon(soc)} en Nouvelle-Calédonie. Il ne peut être échangé contre des espèces et aucune monnaie ne sera rendue si le montant des achats est inférieur à sa valeur. La valeur restante pourra être utilisée en une ou plusieurs fois lors d'achats futurs. Ce bon est valable ${mois % 12 === 0 ? (mois / 12 === 1 ? "1 an" : mois / 12 + " ans") : mois + " mois"} à compter de son activation ; toute valeur résiduelle sera définitivement perdue après la date d'expiration.`;
}
/* Mise en page à 300 dpi : 216 × 106 mm (210 × 100 mm + 3 mm de fond perdu) */
const PXMM = 11.811, BW = Math.round(216 * PXMM), BH = Math.round(106 * PXMM);
function ligneTexte(ctx, txt, x, y, maxW, lh) { const mots = txt.split(" "); let l = "", n = 0; mots.forEach((m) => { const t = l ? l + " " + m : m; if (ctx.measureText(t).width > maxW && l) { ctx.fillText(l, x, y + n * lh); n++; l = m; } else l = t; }); if (l) ctx.fillText(l, x, y + n * lh); return n + 1; }
async function dessinerBon(soc, st, imgs, opt, numero) {
  const cv = document.createElement("canvas"); cv.width = BW; cv.height = BH; const c = cv.getContext("2d"), mm = (v) => v * PXMM, X = (v) => mm(v + 3), Y = (v) => mm(v + 3);
  if (imgs.fond) c.drawImage(imgs.fond, 0, 0, BW, BH); else { c.fillStyle = st.couleur; c.fillRect(0, 0, BW, BH);
    if (numero !== null) { c.fillStyle = st.bande; c.fillRect(0, 0, mm(8), BH); c.fillRect(mm(10), 0, mm(1), BH); } }
  if (numero === null) { /* verso */
    if (imgs.logo) { const h = mm(62), w = h * imgs.logo.width / imgs.logo.height; if (st.logoCadre) { c.fillStyle = "#fff"; } c.drawImage(imgs.logo, (BW - w) / 2, (BH - h) / 2, w, h); }
    else { c.fillStyle = st.texte; c.font = `${mm(14)}px ${st.titre}`; c.textAlign = "center"; c.fillText(nomEnseigneBon(soc), BW / 2, BH / 2); }
    return cv; }
  c.textAlign = "left"; c.textBaseline = "alphabetic"; c.fillStyle = st.texte;
  const titre = st.majuscules || st.titre.includes("Bebas") ? "BON CADEAU" : "Bon cadeau"; let tz = mm(st.titre.includes("Kaushan") ? 17 : st.titre.includes("Bebas") ? 22 : 15);
  c.font = `${tz}px ${st.titre}`; const tw = c.measureText(titre).width; if (tw > mm(118)) { tz *= mm(118) / tw; c.font = `${tz}px ${st.titre}`; } c.fillText(titre, X(14), Y(24));
  c.font = `italic ${mm(3.2)}px ${st.corps}`; c.fillStyle = st.accent === st.texte ? st.texte : st.accent; c.fillText(opt.slogan.toUpperCase(), X(14.5), Y(31.5));
  const champs = [["OFFERT À", ""], ["DE LA PART DE", ""], opt.produit ? ["VALABLE POUR", opt.produit] : opt.montant ? ["MONTANT", F(opt.montant), "F"] : ["MONTANT OU PRODUIT", ""], ["VALABLE JUSQU'AU", opt.validite ? frDate(opt.validite) : ""]];
  champs.forEach(([lib, val, suf], i) => { const y = Y(42 + i * 9); c.fillStyle = st.texte; c.font = `${mm(st.titre.includes("Bebas") ? 5.6 : 4.2)}px ${st.titre.includes("Bebas") ? st.titre : st.corps}`; if (!st.titre.includes("Bebas")) c.font = `600 ${mm(4)}px ${st.corps}`;
    c.fillText(lib, X(14), y); const x0 = X(14) + c.measureText(lib).width + mm(2), x1 = X(suf ? 117 : 120);
    c.strokeStyle = st.lignes; c.setLineDash([mm(0.5), mm(0.9)]); c.lineWidth = mm(0.3); c.beginPath(); c.moveTo(x0, y); c.lineTo(x1, y); c.stroke(); c.setLineDash([]);
    if (val) { c.font = `600 ${mm(4.6)}px ${st.corps}`; c.fillText(val, x0 + mm(3), y - mm(0.8)); }
    if (suf) { c.font = `600 ${mm(4.6)}px ${st.corps}`; c.fillText(suf, X(119), y); } });
  c.fillStyle = st.accent; c.font = `600 ${mm(2.3)}px ${st.corps}`; c.fillText("CONDITIONS DE VENTE", X(14), Y(82));
  c.fillStyle = st.texte; c.globalAlpha = 0.85; c.font = `${mm(1.75)}px ${st.corps}`; ligneTexte(c, conditionsBon(soc, opt.mois, opt.produit), X(14), Y(85.3), mm(132), mm(2.3)); c.globalAlpha = 1;
  if (imgs.logo) { const box = st.logoCadre ? mm(36) : mm(44), w0 = imgs.logo.width, h0 = imgs.logo.height, k = Math.min(box / w0, box / h0), w = w0 * k, h = h0 * k, cx = X(172) - w / 2, cy = Y(10);
    if (st.logoCadre) { c.save(); c.beginPath(); c.roundRect ? c.roundRect(cx - mm(1.5), cy - mm(1.5), w + mm(3), h + mm(3), mm(3)) : c.rect(cx, cy, w, h); c.clip(); c.drawImage(imgs.logo, cx, cy, w, h); c.restore(); } else c.drawImage(imgs.logo, cx, cy, w, h); }
  c.fillStyle = "#ffffff"; const bx = X(146), by = Y(66), bw = mm(52), bh = mm(22); c.fillRect(bx, by, bw, bh);
  c.fillStyle = "#111"; dessinerCodeBarre(c, numero, bx + mm(2), by + mm(2), bw - mm(4), mm(12)); c.font = `600 ${mm(2.8)}px "JetBrains Mono", monospace`; c.textAlign = "center"; c.fillText(numero.split("").join(" ").replace(/ /g, " "), bx + bw / 2, by + mm(18.5));
  return cv;
}
async function genererPDFBons(soc, numeros, opt) {
  const st = STYLES_BON[marqueDe(soc)] || STYLES_BON.defaut;
  await Promise.all(['22px "Bebas Neue"', '22px "Oswald"', '600 22px "Oswald"', 'italic 22px "Oswald"', '22px "Archivo Black"', '22px "Bree Serif"', '22px "Kaushan Script"', '600 22px "Instrument Sans"', '600 22px "JetBrains Mono"'].map((f) => document.fonts.load(f).catch(() => null)));
  const imgs = { fond: st.fond ? await chargerImage(st.fond) : null, logo: st.logo ? await chargerImage(st.logo).catch(() => null) : null };
  const { jsPDF } = window.jspdf, PW = 230, PH = 120, ox = 7, oy = 7;
  const repere = (doc, txt) => { doc.setDrawColor(0); doc.setLineWidth(0.15); const tx = [ox + 3, ox + 213], ty = [oy + 3, oy + 103];
    tx.forEach((x) => ty.forEach((y) => { const dx = x < PW / 2 ? -1 : 1, dy = y < PH / 2 ? -1 : 1; doc.line(x, y + dy * 4, x, y + dy * 7.5); doc.line(x + dx * 4, y, x + dx * 7.5, y); }));
    doc.setFontSize(6); doc.setTextColor(90); doc.text(txt, ox, PH - 2.5); };
  const doc = new jsPDF({ unit: "mm", format: [PW, PH], orientation: "landscape" });
  for (let i = 0; i < numeros.length; i++) { if (i) doc.addPage([PW, PH], "landscape");
    const cv = await dessinerBon(soc, st, imgs, opt, numeros[i]); doc.addImage(cv.toDataURL("image/jpeg", 0.9), "JPEG", ox, oy, 216, 106);
    repere(doc, `Bon cadeau ${nomEnseigneBon(soc)} ${String(i + 1).padStart(2, "0")}/${numeros.length} – RECTO – ${numeros[i]} – format fini 210 × 100 mm – fond perdu 3 mm`);
    if (i % 5 === 4) await new Promise((r) => setTimeout(r, 0)); }
  const v = new jsPDF({ unit: "mm", format: [PW, PH], orientation: "landscape" }); const cvv = await dessinerBon(soc, st, imgs, opt, null);
  v.addImage(cvv.toDataURL("image/jpeg", 0.9), "JPEG", ox, oy, 216, 106); repere(v, `Bon cadeau ${nomEnseigneBon(soc)} – VERSO (commun aux ${numeros.length} bons) – format fini 210 × 100 mm – fond perdu 3 mm`);
  const base = `Bons_cadeaux_${nomEnseigneBon(soc).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9]+/g, "_")}`;
  doc.save(`${base}_RECTO_${numeros[0]}-${numeros[numeros.length - 1]}.pdf`); setTimeout(() => v.save(`${base}_VERSO.pdf`), 600);
}
/* Données : caisse/SOC_bons = { societe, prochain, bons: [{ n, serie, emisLe, montant, validite, statut, vente, expire, utilisations }] } */
S.bc = null;
function etatBon(b) {
  if (b.statut === "annule") return { k: "annule", t: "Annulé", cls: "" };
  if (!b.vente) return { k: "stock", t: "En stock (non vendu)", cls: "info" };
  if (b.vente.produit) { const vu = (b.utilisations || []).length > 0, val = num(b.vente.montant);
    if (vu) return { k: "utilise", t: "Utilisé", cls: "ok", reste: 0, uti: val, produit: true };
    if (b.expire && b.expire < jourLocal()) return { k: "expire", t: "Expiré", cls: "bad", reste: val, uti: 0, produit: true };
    return { k: "actif", t: "Actif", cls: "warn", reste: val, uti: 0, produit: true }; }
  const uti = (b.utilisations || []).reduce((a, u) => a + num(u.montant), 0), reste = Math.max(0, num(b.vente.montant) - uti);
  if (reste <= 0) return { k: "utilise", t: "Utilisé", cls: "ok", reste: 0, uti };
  if (b.expire && b.expire < jourLocal()) return { k: "expire", t: "Expiré", cls: "bad", reste, uti };
  return { k: "actif", t: uti ? "Utilisé en partie" : "Actif", cls: "warn", reste, uti };
}
async function lireBons(socId, frais) {
  if (!frais && S.bc && S.bc.soc === socId && S.bc.data) return S.bc.data;
  const d = await S.db.doc(`caisse/${socId}_bons`).get(); const data = d.exists ? d.data() : { societe: socId, prochain: 1, bons: [] };
  data.bons = data.bons || []; S.bc = { ...(S.bc || {}), soc: socId, data }; return data;
}
async function majBons(socId, fn) { const data = await lireBons(socId, true); fn(data); data.majLe = new Date().toISOString(); data.majPar = (S.profil && S.profil.nom) || "";
  await S.db.doc(`caisse/${socId}_bons`).set({ ...data, societe: socId }); S.bc = { ...(S.bc || {}), soc: socId, data }; return data; }
function renderBons(v) {
  const soc = socDoc(); if (!soc) { v.innerHTML = '<div class="panel empty">Sélectionnez une société.</div>'; return; }
  if (!S.bc || S.bc.soc !== soc.id || (!S.bc.data && !S.bc.charge)) { S.bc = { soc: soc.id, charge: true, filtre: (S.bc && S.bc.filtre) || "tous" };
    lireBons(soc.id, true).then(() => { S.bc.charge = false; if (S.tab === "bons") render(); }).catch((e) => { S.bc = { soc: soc.id, erreur: e.message || String(e) }; if (S.tab === "bons") render(); }); }
  if (S.bc.erreur) { v.innerHTML = `<div class="panel"><p class="warn">Chargement impossible : ${esc(S.bc.erreur)}</p></div>`; return; }
  if (!S.bc.data) { v.innerHTML = '<div class="panel"><p class="muted">Chargement des bons cadeaux…</p></div>'; return; }
  const D = S.bc.data, bons = D.bons, mois = S.mois, etats = bons.map((b) => ({ b, e: etatBon(b) }));
  const somme = (l, f) => l.reduce((a, x) => a + f(x), 0);
  const circ = etats.filter((x) => x.e.k === "actif"), stock = etats.filter((x) => x.e.k === "stock"), exp = etats.filter((x) => x.e.k === "expire");
  const vendusMois = etats.filter((x) => x.b.vente && (x.b.vente.le || "").slice(0, 7) === mois);
  const decMois = bons.flatMap((b) => (b.utilisations || []).filter((u) => (u.le || "").slice(0, 7) === mois).map((u) => ({ b, u })));
  const f = S.bc.filtre || "tous", q = (S.bc.q || "").trim().toUpperCase();
  const liste = etats.filter((x) => (f === "tous" || x.e.k === f) && (!q || x.b.n.includes(q) || `${(x.b.vente || {}).offertA || ""} ${(x.b.vente || {}).dePart || ""} ${(x.b.vente || {}).produit || ""}`.toUpperCase().includes(q) || (q.replace(/\D/g, "").length >= 4 && String((x.b.vente || {}).tel || "").replace(/\D/g, "").includes(q.replace(/\D/g, ""))))).sort((a, b) => b.b.n.localeCompare(a.b.n));
  const pre = prefixeBon(soc);
  v.innerHTML = `<div class="panel"><div class="row" style="align-items:center;flex-wrap:wrap"><h2 class="grow" style="margin:0">Bons cadeaux · ${esc(nomEnseigneBon(soc))}</h2></div>
    <div class="kpis">
      <div class="kpi"><b>${F(somme(circ, (x) => x.e.reste))} F</b><span>${circ.length} bon(s) en circulation<br><span class="small muted">reste à honorer</span></span></div>
      <div class="kpi"><b>${F(somme(vendusMois, (x) => num(x.b.vente.montant)))} F</b><span>${vendusMois.length} vendu(s) / offert(s) en ${esc(moisLib(mois).toLowerCase())}</span></div>
      <div class="kpi"><b>${F(somme(decMois, (x) => num(x.u.montant)))} F</b><span>${decMois.length} décaissement(s) en ${esc(moisLib(mois).toLowerCase())}</span></div>
      <div class="kpi"><b>${stock.length}</b><span>bon(s) imprimé(s) en stock</span></div>
      ${exp.length ? `<div class="kpi"><b>${F(somme(exp, (x) => x.e.reste))} F</b><span>${exp.length} expiré(s) non utilisé(s)</span></div>` : ""}
    </div>
    <div class="bc-scan row" style="align-items:end;gap:8px;flex-wrap:wrap"><label class="grow">Numéro du bon <span class="small muted">(scannez le code-barres ou tapez le numéro)</span><input id="bc_scan" placeholder="${pre}000001" autocomplete="off" style="font-family:var(--f-mono);font-size:18px"></label><button class="primary" id="bc_go">Ouvrir le bon</button></div>
  </div>
  <div class="panel"><div class="row" style="align-items:center;flex-wrap:wrap;gap:8px"><h3 class="grow" style="margin:0">Suivi des bons (${bons.length})</h3>
      <div class="seg">${[["tous", "Tous"], ["actif", "En circulation"], ["stock", "En stock"], ["utilise", "Utilisés"], ["expire", "Expirés"], ["annule", "Annulés"]].map(([k, l]) => `<button data-bcf="${k}" aria-pressed="${f === k}">${l}</button>`).join("")}</div>
      <input id="bc_q" placeholder="Rechercher (n°, nom, téléphone)" value="${esc(S.bc.q || "")}" style="max-width:200px"><button id="bc_xls">Exporter (Excel)</button></div>
    <div class="tbl-wrap"><table><thead><tr><th>N°</th><th>État</th><th>Vendu le</th><th>Offert à</th><th class="num">Montant</th><th class="num">Utilisé</th><th class="num">Reste</th><th>Expire le</th><th></th></tr></thead><tbody>
    ${liste.slice(0, 300).map(({ b, e }) => `<tr><td style="font-family:var(--f-mono)">${esc(b.n)}</td><td><span class="chip ${e.cls}">${e.t}</span></td><td>${b.vente ? frDate(b.vente.le) : ""}</td><td class="small">${esc((b.vente || {}).offertA || "")}${(b.vente || {}).dePart ? `<span class="muted"> · de ${esc(b.vente.dePart)}</span>` : ""}${(b.vente || {}).tel ? `<div class="muted">📞 ${esc(b.vente.tel)}</div>` : ""}</td>
      <td class="num">${b.vente ? (b.vente.produit ? `<span class="chip">${esc(b.vente.produit)}</span>${num(b.vente.montant) ? `<div class="small muted">${F(num(b.vente.montant))} F</div>` : ""}` : F(num(b.vente.montant))) : b.produit ? `<span class="muted">${esc(b.produit)}</span>` : b.montant ? `<span class="muted">${F(b.montant)}</span>` : ""}</td><td class="num">${e.produit ? (e.k === "utilise" ? "remis" : "") : e.uti ? F(e.uti) : ""}</td><td class="num">${e.produit ? (e.k === "actif" || e.k === "expire" ? "1 produit" : "") : e.reste ? `<b>${F(e.reste)}</b>` : ""}</td><td>${b.expire ? frDate(b.expire) : ""}</td>
      <td><button class="link" data-bco="${esc(b.n)}">Ouvrir</button></td></tr>`).join("") || `<tr><td colspan="9" class="muted">${bons.length ? "Aucun bon pour ce filtre." : "Aucun bon édité pour l'instant : utilisez « Éditer des bons » ci-dessous."}</td></tr>`}
    </tbody></table></div>${liste.length > 300 ? `<p class="small muted">300 premiers affichés sur ${liste.length} : affinez la recherche.</p>` : ""}</div>
  <div class="panel"><h3 style="margin-top:0">Éditer des bons à imprimer</h3>
    <p class="small muted" style="margin:0">Génère deux PDF prêts pour l'imprimeur, au même format que le modèle Buffalo (210 × 100 mm, fond perdu 3 mm, traits de coupe) : un recto par bon, numéroté avec son code-barres, et un verso commun au logo de l'enseigne. Les numéros sont enregistrés « en stock » et deviennent actifs à la vente.</p>
    <div class="form"><label>Nombre de bons<input type="number" id="bc_nb" min="1" max="500" value="50"></label>
      <label>Type de bon<select id="bc_type"><option value="montant">Montant</option><option value="produit">Produit</option></select></label>
      <label id="bc_mt_l">Montant imprimé (F)<input type="number" id="bc_mt" min="0" step="500" placeholder="vide = à écrire à la main"></label>
      <label id="bc_pr_l" hidden>Produit offert<input id="bc_pr" placeholder="ex. 1 XTreme Tacos" list="bc_prods"></label>
      <label id="bc_va_l" hidden>Valeur du produit (F, facultatif)<input type="number" id="bc_va" min="0" step="100"></label>
      <label>Validité après activation<select id="bc_val"><option value="12">1 an</option><option value="6">6 mois</option><option value="24">2 ans</option></select></label>
      <label>Phrase d'accroche<input id="bc_slo" value="À offrir, à partager, à savourer"></label></div>
    <div class="row" style="align-items:center;gap:10px;flex-wrap:wrap"><button class="primary" id="bc_gen">Générer les PDF (recto + verso)</button><button id="bc_apercu">Aperçu d'un bon</button>
      <span class="small muted">${GROUPE_BON[soc.id] ? `Numérotation commune à tous les ${esc(GROUPE_BON[soc.id] === "CHAMAS" ? "Chamas Tacos" : GROUPE_BON[soc.id])} (${SOCS_GROUPE_BON(GROUPE_BON[soc.id]).map((k) => esc(ENSEIGNES[k] || k)).join(" + ")}) : les numéros suivent ceux déjà édités par l'autre restaurant.` : `Prochains numéros : ${pre}${String(D.prochain || 1).padStart(6, "0")} et suivants.`}</span></div>
    <div id="bc_prev" style="margin-top:8px"></div></div>`;
  const ouvrir = (n) => { n = String(n || "").trim().toUpperCase().replace(/\s+/g, ""); if (!n) return; const b = bons.find((x) => x.n === n) || (/^\d+$/.test(n) ? bons.find((x) => x.n === pre + n.padStart(6, "0")) : null);
    if (!b) { const g = GROUPE_BON[soc.id], code = /^\d+$/.test(n) ? pre + n.padStart(6, "0") : n;
      if (g) { const autres = SOCS_GROUPE_BON(g).filter((k) => k !== soc.id);
        Promise.all(autres.map((k) => S.db.doc(`caisse/${k}_bons`).get().then((d) => (d.exists && (d.data().bons || []).some((x) => x.n === code) ? k : null)).catch(() => null))).then((r) => { const k = r.find(Boolean);
          if (k) { if (S.admin && confirm(`Le bon ${code} a été édité par ${ENSEIGNES[k] || k}. Ouvrir cette société pour l'enregistrer ?`)) { const sel = $("#selSoc"); S.bc = null; sel.value = k; sel.dispatchEvent(new Event("change")); setTimeout(() => { const sc2 = $("#bc_scan"); if (sc2) { sc2.value = code; sc2.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" })); } }, 1500); } else if (!S.admin) toast(`Le bon ${code} a été édité par ${ENSEIGNES[k] || k} : demandez au gérant de l'enregistrer.`); }
          else toast(`Bon ${code} introuvable dans les Chamas Tacos.`); }); return; }
      toast(`Bon ${n} introuvable pour ${nomEnseigneBon(soc)}.`); return; } ouvrirBon(soc, b.n); };
  const sc = $("#bc_scan"); sc.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); ouvrir(sc.value); sc.value = ""; } }; $("#bc_go").onclick = () => { ouvrir(sc.value); sc.value = ""; };
  if (!("ontouchstart" in window)) setTimeout(() => sc.focus(), 0);
  v.querySelectorAll("[data-bcf]").forEach((b) => (b.onclick = () => { S.bc.filtre = b.dataset.bcf; render(); }));
  v.querySelectorAll("[data-bco]").forEach((b) => (b.onclick = () => ouvrirBon(soc, b.dataset.bco)));
  const qi = $("#bc_q"); qi.oninput = () => { S.bc.q = qi.value; clearTimeout(S.bc.t); S.bc.t = setTimeout(() => { render(); const n = $("#bc_q"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 300); };
  $("#bc_xls").onclick = () => { const rows = etats.map(({ b, e }) => ({ "N°": b.n, "État": e.t, "Imprimé le": frDate(b.emisLe), "Vendu le": b.vente ? frDate(b.vente.le) : "", "Mode de paiement": (b.vente || {}).mode || "", "Offert à": (b.vente || {}).offertA || "", "Téléphone": (b.vente || {}).tel || "", "De la part de": (b.vente || {}).dePart || "", "Produit": (b.vente || {}).produit || b.produit || "", "Montant / valeur": b.vente ? num(b.vente.montant) : "", "Utilisé": e.uti || 0, "Reste": e.reste || 0, "Expire le": b.expire ? frDate(b.expire) : "", "Décaissements": (b.utilisations || []).map((u) => `${frDate(u.le)} : ${u.montant} F`).join(" ; ") }));
    const ws = XLSX.utils.json_to_sheet(rows), wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Bons cadeaux"); XLSX.writeFile(wb, `Bons_cadeaux_${soc.id}_${jourLocal()}.xlsx`); };
  const ty = $("#bc_type"); ty.onchange = () => { const p = ty.value === "produit"; $("#bc_mt_l").hidden = p; $("#bc_pr_l").hidden = !p; $("#bc_va_l").hidden = !p; };
  if (!$("#bc_prods")) { const dl = document.createElement("datalist"); dl.id = "bc_prods"; document.body.appendChild(dl); }
  $("#bc_prods").innerHTML = [...new Set(bons.map((b) => (b.vente && b.vente.produit) || b.produit).filter(Boolean))].map((x) => `<option value="${esc(x)}">`).join("");
  const opts = () => ({ produit: ty.value === "produit" ? $("#bc_pr").value.trim() : "", valeur: ty.value === "produit" ? num($("#bc_va").value) || 0 : 0, montant: ty.value === "produit" ? 0 : num($("#bc_mt").value) || 0, mois: Number($("#bc_val").value) || 12, slogan: $("#bc_slo").value.trim() || "À offrir, à partager, à savourer", validite: null });
  $("#bc_apercu").onclick = async () => { const st = STYLES_BON[marqueDe(soc)] || STYLES_BON.defaut; const pv = $("#bc_prev"); pv.innerHTML = '<p class="muted small">Préparation de l\'aperçu…</p>';
    try { await Promise.all(['22px "Bebas Neue"', '22px "Oswald"', '600 22px "Oswald"', '22px "Archivo Black"', '22px "Bree Serif"', '22px "Kaushan Script"', '600 22px "Instrument Sans"', '600 22px "JetBrains Mono"'].map((x) => document.fonts.load(x).catch(() => null)));
      const imgs = { fond: st.fond ? await chargerImage(st.fond) : null, logo: st.logo ? await chargerImage(st.logo).catch(() => null) : null };
      const r = await dessinerBon(soc, st, imgs, opts(), pre + String(D.prochain || 1).padStart(6, "0")), ve = await dessinerBon(soc, st, imgs, opts(), null);
      pv.innerHTML = `<div class="bc-prev"><figure><img src="${r.toDataURL("image/jpeg", 0.8)}" alt="Aperçu du recto"><figcaption class="small muted">Recto</figcaption></figure><figure><img src="${ve.toDataURL("image/jpeg", 0.8)}" alt="Aperçu du verso"><figcaption class="small muted">Verso</figcaption></figure></div>`;
    } catch (e) { pv.innerHTML = `<p class="warn">${esc(e.message || String(e))}</p>`; } };
  $("#bc_gen").onclick = async () => { const nb = Math.round(num($("#bc_nb").value)); if (!(nb >= 1 && nb <= 500)) { toast("Entre 1 et 500 bons par édition."); return; }
    const o = opts(), btn = $("#bc_gen"); if (ty.value === "produit" && !o.produit) { toast("Indiquez le produit offert (ex. 1 XTreme Tacos)."); return; }
    if (!confirm(`Éditer ${nb} bons ${nomEnseigneBon(soc)}${o.produit ? ` valables pour « ${o.produit} »` : o.montant ? ` de ${F(o.montant)} F` : " (montant ou produit à écrire à la main)"} ? Les numéros seront réservés.`)) return;
    btn.disabled = true; btn.textContent = "Génération en cours…";
    try { let numeros = [], debut = null;
      if (GROUPE_BON[soc.id]) { const r = await S.sb.rpc("reserver_bons", { p_groupe: GROUPE_BON[soc.id], p_societe: soc.id, p_nb: nb }); if (r.error) throw new Error(r.error.message); debut = Number(r.data); }
      await majBons(soc.id, (d) => { const p0 = debut || d.prochain || 1, serie = new Date().toISOString(); numeros = Array.from({ length: nb }, (_, i) => pre + String(p0 + i).padStart(6, "0"));
        numeros.forEach((n) => d.bons.push({ n, serie, emisLe: jourLocal(), montant: o.montant || null, produit: o.produit || null, valeur: o.valeur || null, mois: o.mois, statut: "stock" })); d.prochain = Math.max(d.prochain || 1, p0 + nb); });
      await genererPDFBons(soc, numeros, o); toast(`${nb} bons générés (${numeros[0]} à ${numeros[numeros.length - 1]}). Les deux PDF sont téléchargés.`); render();
    } catch (e) { toast("Génération impossible : " + (e.message || e)); btn.disabled = false; btn.textContent = "Générer les PDF (recto + verso)"; } };
}
function ouvrirBon(soc, n) {
  const D = S.bc.data, b = D.bons.find((x) => x.n === n); if (!b) return; const e = etatBon(b);
  const dlg = document.createElement("div"); dlg.className = "modal-fond"; const auj = jourLocal();
  const expDe = (d, mois) => { const x = new Date(d + "T00:00:00Z"); x.setUTCMonth(x.getUTCMonth() + (mois || 12)); x.setUTCDate(x.getUTCDate() - 1); return x.toISOString().slice(0, 10); };
  dlg.innerHTML = `<div class="panel modal" role="dialog" aria-label="Bon cadeau ${esc(n)}"><div class="row" style="align-items:center"><h2 class="grow" style="margin:0;font-family:var(--f-mono)">${esc(n)}</h2><span class="chip ${e.cls}">${e.t}</span></div>
    ${b.vente ? `<p style="margin:0">Vendu le <b>${frDate(b.vente.le)}</b> · ${b.vente.produit ? `<b>${esc(b.vente.produit)}</b>${num(b.vente.montant) ? ` (valeur ${F(num(b.vente.montant))} F)` : ""}` : `${F(num(b.vente.montant))} F`} · ${esc(b.vente.mode || "")}${b.vente.offertA ? ` · offert à <b>${esc(b.vente.offertA)}</b>` : ""}${b.vente.dePart ? ` de la part de ${esc(b.vente.dePart)}` : ""}${b.vente.tel ? ` · 📞 <a href="tel:${esc(b.vente.tel.replace(/\s/g, ""))}">${esc(b.vente.tel)}</a>` : ""}<br>Valable jusqu'au <b>${frDate(b.expire)}</b>${b.vente.par ? ` <span class="small muted">· enregistré par ${esc(b.vente.par)}</span>` : ""}</p>` : `<p class="muted" style="margin:0">Imprimé le ${frDate(b.emisLe)}${b.produit ? ` · imprimé pour « ${esc(b.produit)} »` : b.montant ? ` · montant imprimé ${F(b.montant)} F` : ""} · pas encore vendu.</p>`}
    ${(b.utilisations || []).length ? `<div><b>Décaissements</b>${b.utilisations.map((u, i) => `<div class="row small" style="gap:8px;align-items:center">${frDate(u.le)} · <b>${u.produit ? esc(u.produit) + " remis" : F(num(u.montant)) + " F"}</b>${u.par ? ` · ${esc(u.par)}` : ""}${u.note ? ` · ${esc(u.note)}` : ""}${S.admin ? ` <button class="link" data-bcu="${i}">Supprimer</button>` : ""}</div>`).join("")}</div>` : ""}
    ${e.k === "actif" || e.k === "expire" ? (e.produit ? `<p style="margin:0;font-size:18px">Bon valable pour : <b>${esc(b.vente.produit)}</b></p>` : `<p style="margin:0;font-size:18px">Reste sur le bon : <b>${F(e.reste)} F</b></p>`) : ""}
    ${e.k === "stock" ? `<h3 style="margin:4px 0 0">Vendre / offrir ce bon</h3><div class="form">
        <label>Le bon vaut<select id="bv_type"><option value="montant" ${b.produit ? "" : "selected"}>un montant</option><option value="produit" ${b.produit ? "selected" : ""}>un produit</option></select></label>
        <label id="bv_pr_l" ${b.produit ? "" : "hidden"}>Produit<input id="bv_pr" value="${esc(b.produit || "")}" placeholder="ex. 1 XTreme Tacos" list="bc_prods"></label>
        <label id="bv_mt_l"><span id="bv_mt_t">${b.produit ? "Valeur du produit (F, facultatif)" : "Montant (F)"}</span><input type="number" id="bv_mt" min="0" step="100" value="${b.produit ? b.valeur || "" : b.montant || ""}"></label>
        <label>Paiement<select id="bv_mode">${["Espèces", "Carte", "Virement", "Chèque", "Offert (geste commercial)"].map((m) => `<option>${m}</option>`).join("")}</select></label>
        <label>Date de vente<input type="date" id="bv_le" value="${auj}"></label>
        <label>Offert à<input id="bv_a"></label><label>Téléphone du bénéficiaire <span class="small muted">(facultatif)</span><input id="bv_tel" type="tel" inputmode="tel" placeholder="ex. 79 12 34"></label><label>De la part de<input id="bv_de"></label>
        <label>Expire le<input type="date" id="bv_exp" value="${expDe(auj, b.mois)}"></label></div>
        <p class="small muted" style="margin:0">Écrivez la date d'expiration sur le bon. Le bon n'est pas du chiffre d'affaires : il le devient quand il est décaissé.</p>` : ""}
    ${e.k === "actif" && e.produit ? `<h3 style="margin:4px 0 0">Utiliser le bon (produit remis au client)</h3><div class="form"><label>Date<input type="date" id="bu_le" value="${auj}"></label><label>Note (n° de ticket…)<input id="bu_note"></label></div>` : ""}
    ${e.k === "actif" && !e.produit ? `<h3 style="margin:4px 0 0">Décaisser (le client paie avec le bon)</h3><div class="form">
        <label>Montant utilisé (F)<input type="number" id="bu_mt" min="0" max="${e.reste}" value="${e.reste}"></label><label>Date<input type="date" id="bu_le" value="${auj}"></label><label>Note (n° de ticket…)<input id="bu_note"></label></div>` : ""}
    ${e.k === "expire" ? `<p class="small" style="margin:0;color:var(--bad)">Ce bon a expiré le ${frDate(b.expire)} : il ne doit plus être accepté.${S.admin ? " Vous pouvez le prolonger si vous faites un geste." : ""}</p>${S.admin ? `<div class="form"><label>Nouvelle date d'expiration<input type="date" id="bp_exp" value="${expDe(auj, 3)}"></label></div>` : ""}` : ""}
    <div class="row" style="flex-wrap:wrap">${e.k === "stock" ? '<button class="primary" id="bv_ok">Enregistrer la vente</button>' : ""}${e.k === "actif" ? `<button class="primary" id="bu_ok">${e.produit ? "Produit remis : bon utilisé" : "Décaisser"}</button>` : ""}${e.k === "stock" ? '<button id="b_rei">Réimprimer ce bon</button>' : ""}${e.k === "expire" && S.admin ? '<button id="bp_ok">Prolonger</button>' : ""}
      <button id="b_ko">Fermer</button><span class="grow"></span>${S.admin && e.k !== "annule" ? '<button class="link" id="b_ann">Annuler ce bon</button>' : ""}${S.admin && b.vente && !(b.utilisations || []).length ? '<button class="link" id="b_dv">Annuler la vente</button>' : ""}</div></div>`;
  document.body.appendChild(dlg);
  const fermer = () => dlg.remove(), qs = (s) => dlg.querySelector(s); qs("#b_ko").onclick = fermer;
  const agir = async (fn, msg) => { try { await majBons(soc.id, (d) => { const x = d.bons.find((y) => y.n === n); if (!x) throw new Error("bon introuvable"); fn(x); }); fermer(); toast(msg); render(); } catch (err) { toast("Enregistrement impossible : " + (err.message || err)); } };
  const par = (S.profil && S.profil.nom) || "";
  const bt = qs("#bv_type"); if (bt) bt.onchange = () => { const p = bt.value === "produit"; qs("#bv_pr_l").hidden = !p; qs("#bv_mt_t").textContent = p ? "Valeur du produit (F, facultatif)" : "Montant (F)"; };
  if (qs("#b_rei")) qs("#b_rei").onclick = async () => { try { await genererPDFBons(soc, [n], { produit: b.produit || "", montant: b.montant || 0, mois: b.mois || 12, slogan: "À offrir, à partager, à savourer", validite: null }); toast(`PDF du bon ${n} téléchargé.`); } catch (err) { toast("Impression impossible : " + (err.message || err)); } };
  if (qs("#bv_ok")) qs("#bv_ok").onclick = () => { const estP = qs("#bv_type").value === "produit", produit = estP ? qs("#bv_pr").value.trim() : "", mt = num(qs("#bv_mt").value);
    if (estP && !produit) { toast("Indiquez le produit offert."); return; } if (!estP && !(mt > 0)) { toast("Indiquez le montant du bon."); return; }
    const le = qs("#bv_le").value || auj, exp = qs("#bv_exp").value || expDe(le, b.mois);
    agir((x) => { x.vente = { le, montant: mt || 0, produit: produit || null, mode: qs("#bv_mode").value, offertA: qs("#bv_a").value.trim(), tel: qs("#bv_tel").value.trim(), dePart: qs("#bv_de").value.trim(), par, saisiLe: new Date().toISOString() }; x.expire = exp; x.statut = "vendu"; }, `Bon ${n} activé : ${produit || F(mt) + " F"}, valable jusqu'au ${frDate(exp)}.`); };
  if (qs("#bu_ok") && e.produit) qs("#bu_ok").onclick = () => agir((x) => { (x.utilisations = x.utilisations || []).push({ le: qs("#bu_le").value || auj, montant: num(x.vente.montant), produit: x.vente.produit, note: qs("#bu_note").value.trim(), par, saisiLe: new Date().toISOString() }); }, `Bon ${n} utilisé : ${b.vente.produit} remis.`);
  else if (qs("#bu_ok")) qs("#bu_ok").onclick = () => { const mt = num(qs("#bu_mt").value); if (!(mt > 0)) { toast("Indiquez le montant utilisé."); return; }
    if (mt > e.reste) { toast(`Le bon n'a plus que ${F(e.reste)} F.`); return; }
    agir((x) => { (x.utilisations = x.utilisations || []).push({ le: qs("#bu_le").value || auj, montant: mt, note: qs("#bu_note").value.trim(), par, saisiLe: new Date().toISOString() }); },
      mt === e.reste ? `Bon ${n} entièrement utilisé (${F(mt)} F).` : `${F(mt)} F décaissés : il reste ${F(e.reste - mt)} F sur le bon ${n}.`); };
  if (qs("#bp_ok")) qs("#bp_ok").onclick = () => { const d = qs("#bp_exp").value; if (!d) return; agir((x) => { x.expire = d; (x.historique = x.historique || []).push({ le: new Date().toISOString(), par, action: `prolongé jusqu'au ${d}` }); }, `Bon prolongé jusqu'au ${frDate(d)}.`); };
  if (qs("#b_ann")) qs("#b_ann").onclick = () => { if (!confirm(`Annuler le bon ${n} ? (bon perdu, abîmé ou erreur) Il ne pourra plus être utilisé.`)) return; agir((x) => { x.statut = "annule"; (x.historique = x.historique || []).push({ le: new Date().toISOString(), par, action: "annulé" }); }, `Bon ${n} annulé.`); };
  if (qs("#b_dv")) qs("#b_dv").onclick = () => { if (!confirm("Annuler la vente ? Le bon redevient « en stock ».")) return; agir((x) => { (x.historique = x.historique || []).push({ le: new Date().toISOString(), par, action: "vente annulée", vente: x.vente }); delete x.vente; delete x.expire; x.statut = "stock"; }, "Vente annulée."); };
  dlg.querySelectorAll("[data-bcu]").forEach((bt) => (bt.onclick = () => { if (!confirm("Supprimer ce décaissement ?")) return; const i = Number(bt.dataset.bcu); agir((x) => { const u = x.utilisations.splice(i, 1)[0]; (x.historique = x.historique || []).push({ le: new Date().toISOString(), par, action: "décaissement supprimé", u }); }, "Décaissement supprimé."); }));
}

/* ---------- Espace comptable : factures, chiffre d'affaires, paie, récapitulatif mensuel, questions ---------- */
const TABS_COMPTA = [["archives", "Factures"], ["cpt_ca", "Chiffre d'affaires"], ["cpt_paie", "Paie"], ["cpt_recap", "Récapitulatif mensuel"], ["cpt_dem", "Questions"]];
const COMPTES_CAT = { marchandises: "601 Achats de matières premières", emballages: "6026 Emballages", redevance: "651 Redevances de franchise", loyer: "6132 Locations immobilières", energie: "6061 Fournitures non stockables (eau, énergie)", telecom: "626 Frais postaux et télécommunications", entretien: "615 Entretien et réparations", assurance: "616 Primes d'assurance", honoraires: "6226 Honoraires", banque: "627 Services bancaires", interets: "6611 Intérêts des emprunts", credit: "164 Emprunts (capital) / 6611 intérêts", communication: "623 Publicité", impots: "635 Impôts et taxes", exterieur: "621 Personnel extérieur", autres: "628 Divers" };
const compteCat = (k) => COMPTES_CAT[k] || "628 Divers";
function journalAcces(action, detail) { if (!S.compta) return; try { S.sb.from("journal_acces").insert({ societe: S.soc, action, detail: detail || null }).then(() => {}, () => {}); } catch (e) { /* ignoré */ } }
const ventilationTGC = (soc) => (Array.isArray(soc.tgcVentilation) && soc.tgcVentilation.length ? soc.tgcVentilation : (num(soc.tauxTGC) ? [{ lib: "Ventes", taux: num(soc.tauxTGC), part: 100 }] : []));
function ventilerCA(soc, ttc) { const V = ventilationTGC(soc); if (!V.length) return { ht: ttc, tgc: 0, lignes: [], estime: true };
  const lignes = V.map((x) => { const t = ttc * num(x.part) / 100, h = t / (1 + num(x.taux) / 100); return { lib: x.lib, taux: num(x.taux), part: num(x.part), ttc: t, ht: h, tgc: t - h }; });
  return { ht: lignes.reduce((a, l) => a + l.ht, 0), tgc: lignes.reduce((a, l) => a + l.tgc, 0), lignes, estime: true }; }
S.cpt = { cache: {} };
function cptCharger(cle, fn) { const c = S.cpt.cache; if (cle in c) return c[cle]; c[cle] = undefined; fn().then((r) => { c[cle] = r; render(); }).catch((e) => { c[cle] = { erreur: e.message || String(e) }; render(); }); return undefined; }
const cptCaisse = (soc, mois) => cptCharger(`caisse_${soc}_${mois}`, () => S.db.doc(`caisse/${soc}_${mois}`).get().then((d) => (d.exists ? d.data() : { jours: {} })));
const cptCloture = (soc, mois) => cptCharger(`clo_${soc}_${mois}`, () => S.db.doc(`clotures/${soc}_${mois}`).get().then((d) => (d.exists ? d.data() : null)));
const cptCloCompta = (soc, mois) => cptCharger(`cc_${soc}_${mois}`, () => S.db.doc(`compta/${soc}_${mois}`).get().then((d) => (d.exists ? d.data() : null)));
const cptCharges = (soc) => cptCharger(`ch_${soc}`, () => S.db.collection("charges").where("societe", "==", soc).get().then((q) => q.docs.map((d) => ({ id: d.id, ...d.data() }))));
const cptDemandes = (soc) => cptCharger(`dem_${soc}`, () => S.db.collection("compta").where("societe", "==", soc).get().then((q) => q.docs.map((d) => ({ id: d.id, ...d.data() })).filter((x) => x.type === "demande")));
const cptReset = () => { S.cpt.cache = {}; };
const chargement = (v) => { v.innerHTML = '<div class="panel"><p class="muted">Chargement…</p></div>'; };
function renderCompta(v) {
  if (S.tab === "archives") return renderArchivesCompta(v);
  if (S.tab === "cpt_ca") return renderComptaCA(v);
  if (S.tab === "cpt_paie") return renderComptaPaie(v);
  if (S.tab === "cpt_recap") return renderComptaRecap(v, false);
  if (S.tab === "cpt_dem") return renderComptaDemandes(v);
  S.tab = "archives"; renderTabs(); return renderArchivesCompta(v);
}
/* Chiffre d'affaires du mois, jour par jour */
function renderComptaCA(v) {
  const soc = socDoc(), cx = cptCaisse(soc.id, S.mois); if (cx === undefined) return chargement(v); if (cx && cx.erreur) { v.innerHTML = `<div class="panel">Lecture impossible : ${esc(cx.erreur)}</div>`; return; }
  const jours = Object.keys(cx.jours || {}).filter((d) => d.startsWith(S.mois)).sort(), J = (d) => cx.jours[d] || {};
  const tot = jours.reduce((a, d) => { const j = J(d); a.ttc += num(j.ttc); a.tk += num(j.tickets); a.borne += num(j.borne); a.uber += num(j.uber); a.dl += num(j.deliveroo); return a; }, { ttc: 0, tk: 0, borne: 0, uber: 0, dl: 0 });
  const V = ventilerCA(soc, tot.ttc), Vt = ventilationTGC(soc);
  v.innerHTML = `<div class="panel"><div class="row" style="flex-wrap:wrap"><h2 class="grow">Chiffre d'affaires · ${esc(nomEnseigneBon(soc))} · ${esc(moisLib(S.mois).toLowerCase())}</h2><button id="caX">Exporter le journal des ventes (Excel)</button></div>
    <div class="kpis"><div class="kpi"><b>${F(tot.ttc)}</b><span>CA TTC du mois (F)</span></div><div class="kpi"><b>${F(V.ht)}</b><span>CA HT (F)</span></div><div class="kpi"><b>${F(V.tgc)}</b><span>TGC collectée (F)</span></div><div class="kpi"><b>${F(tot.tk)}</b><span>Tickets · ${jours.length} jour(s)</span></div></div>
    <div class="tbl-wrap"><table><thead><tr><th>Ventilation TGC</th><th class="num">Part</th><th class="num">Taux</th><th class="num">TTC</th><th class="num">HT</th><th class="num">TGC</th></tr></thead><tbody>
      ${V.lignes.map((l) => `<tr><td>${esc(l.lib)}</td><td class="num">${l.part} %</td><td class="num">${l.taux} %</td><td class="num">${F(l.ttc)}</td><td class="num">${F(l.ht)}</td><td class="num">${F(l.tgc)}</td></tr>`).join("") || '<tr><td colspan="6" class="muted">Taux de TGC non renseignés pour cette société.</td></tr>'}</tbody></table></div>
    <p class="small muted" style="margin:0">Taux appliqués selon la note de la DSF sur la TGC en restauration : 6 % pour les repas (sur place et à emporter prêts à consommer), l'eau et les boissons chaudes ; 22 % pour les boissons sucrées ; 11 % pour l'alcool importé servi au repas, 22 % hors repas. La caisse ne transmet que le CA total : la répartition entre taux est une <b>estimation</b> à recouper avec la ventilation TGC des tickets Z.</p>
    <div class="tbl-wrap"><table><thead><tr><th>Date</th><th class="num">Tickets</th><th class="num">Caisse / borne</th><th class="num">Uber Eats</th><th class="num">Deliveroo</th><th class="num">CA TTC</th><th class="num">CA HT</th><th>Source</th>${S.compta ? "<th></th>" : ""}</tr></thead><tbody>
    ${jours.map((d) => { const j = J(d); return `<tr><td>${frDate(d)}</td><td class="num">${F(num(j.tickets))}</td><td class="num">${F(num(j.borne) || (num(j.ttc) - num(j.uber) - num(j.deliveroo)))}</td><td class="num">${num(j.uber) ? F(num(j.uber)) : ""}</td><td class="num">${num(j.deliveroo) ? F(num(j.deliveroo)) : ""}</td><td class="num"><b>${F(num(j.ttc))}</b></td><td class="num">${F(ventilerCA(soc, num(j.ttc)).ht)}</td><td class="small muted">${esc(j.source === "biborne" ? "Biborne" : j.source || "saisie")}</td>${S.compta ? `<td><button class="link" data-cq="${d}">Question</button></td>` : ""}</tr>`; }).join("") || `<tr><td colspan="9" class="muted">Aucun chiffre d'affaires enregistré pour ce mois.</td></tr>`}
    ${jours.length ? `<tr class="total"><td>Total</td><td class="num">${F(tot.tk)}</td><td class="num">${F(tot.borne || tot.ttc - tot.uber - tot.dl)}</td><td class="num">${F(tot.uber)}</td><td class="num">${F(tot.dl)}</td><td class="num">${F(tot.ttc)}</td><td class="num">${F(V.ht)}</td><td></td>${S.compta ? "<td></td>" : ""}</tr>` : ""}
    </tbody></table></div></div>`;
  v.querySelectorAll("[data-cq]").forEach((b) => (b.onclick = () => nouvelleDemande({ type: "jour", id: b.dataset.cq, lib: `CA du ${frDate(b.dataset.cq)}` })));
  $("#caX").onclick = () => { const rows = jours.map((d) => { const j = J(d), vv = ventilerCA(soc, num(j.ttc)); const r = { Date: frDate(d), Tickets: num(j.tickets), "Caisse / borne": num(j.borne) || num(j.ttc) - num(j.uber) - num(j.deliveroo), "Uber Eats": num(j.uber), Deliveroo: num(j.deliveroo), "CA TTC": num(j.ttc), "CA HT": Math.round(vv.ht), "TGC": Math.round(vv.tgc) };
      vv.lignes.forEach((l) => { r[`HT ${l.taux} % (${l.lib})`] = Math.round(l.ht); r[`TGC ${l.taux} % (${l.lib})`] = Math.round(l.tgc); }); return r; });
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), "Ventes");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(Vt.map((x) => ({ "Catégorie": x.lib, "Taux TGC": x.taux + " %", "Part estimée du CA": x.part + " %" }))), "Taux TGC");
    enregistrerFichier(nomFichier(`Journal_ventes_${soc.id}_${S.mois}.xlsx`), XLSX.write(wb, { type: "array", bookType: "xlsx" })); journalAcces("export", `journal des ventes ${S.mois}`); };
}
/* Paie : uniquement les mois clôturés */
function renderComptaPaie(v) {
  const soc = socDoc(), clo = cptCloture(soc.id, S.mois); if (clo === undefined) return chargement(v);
  if (clo && clo.erreur) { v.innerHTML = `<div class="panel">Lecture impossible : ${esc(clo.erreur)}</div>`; return; }
  if (soc.horsPaie) { v.innerHTML = `<div class="panel empty">La paie de ${esc(nomEnseigneBon(soc))} n'est pas gérée dans ce logiciel.</div>`; return; }
  if (!clo) { v.innerHTML = `<div class="panel"><h2>Paie · ${esc(moisLib(S.mois).toLowerCase())}</h2><p class="muted" style="margin:0">La paie de ce mois n'est pas encore clôturée. Les bulletins apparaîtront ici dès la clôture par le gérant. Changez de mois en haut de l'écran pour consulter un mois clôturé.</p></div>`; return; }
  const res = clo.bulletins || [], tot = res.reduce((a, { b }) => ({ brut: a.brut + b.brut, ts: a.ts + (b.ts || 0), tp: a.tp + (b.tp || 0), net: a.net + b.net, nap: a.nap + b.nap, cout: a.cout + b.cout }), { brut: 0, ts: 0, tp: 0, net: 0, nap: 0, cout: 0 });
  v.innerHTML = `<div class="panel"><div class="row" style="flex-wrap:wrap"><h2 class="grow">Paie · ${esc(moisLib(S.mois).toLowerCase())}</h2><span class="chip info">Clôturée le ${esc(frDate(clo.le.slice(0, 10)))}</span>
      <button class="primary" id="cpPdf">Bulletins (PDF)</button><button id="cpXls">Journal de paie (Excel)</button></div>
    <div class="kpis"><div class="kpi"><b>${F(tot.brut)}</b><span>Brut total</span></div><div class="kpi"><b>${F(tot.ts)}</b><span>Cotisations salariales</span></div><div class="kpi"><b>${F(tot.tp)}</b><span>Cotisations patronales</span></div><div class="kpi"><b>${F(tot.nap)}</b><span>Net à payer</span></div><div class="kpi"><b>${F(tot.cout)}</b><span>Coût employeur</span></div></div>
    <div class="tbl-wrap"><table><thead><tr><th>Salarié</th><th class="num">Brut</th><th class="num">Cot. salariales</th><th class="num">Net imposable</th><th class="num">Net à payer</th><th class="num">Cot. patronales</th><th class="num">Coût employeur</th></tr></thead><tbody>
    ${res.map(({ s, b }) => `<tr><td>${esc(s.prenom)} ${esc(s.nom)}</td><td class="num">${F(b.brut)}</td><td class="num">${F(b.ts || 0)}</td><td class="num">${F(b.net)}</td><td class="num">${F(b.nap)}</td><td class="num">${F(b.tp || 0)}</td><td class="num">${F(b.cout)}</td></tr>`).join("")}
    <tr class="total"><td>Total</td><td class="num">${F(tot.brut)}</td><td class="num">${F(tot.ts)}</td><td class="num">${F(tot.net)}</td><td class="num">${F(tot.nap)}</td><td class="num">${F(tot.tp)}</td><td class="num">${F(tot.cout)}</td></tr></tbody></table></div></div>`;
  $("#cpPdf").onclick = () => { exporterPdf(res); journalAcces("téléchargement", `bulletins ${S.mois}`); };
  $("#cpXls").onclick = () => { exporterRecap(res); journalAcces("export", `journal de paie ${S.mois}`); };
}
/* Récapitulatif mensuel (vu par le comptable et par le gérant) */
function donneesRecap(soc) {
  const cx = cptCaisse(soc.id, S.mois), ch = cptCharges(soc.id), clo = soc.horsPaie ? null : cptCloture(soc.id, S.mois), cc = cptCloCompta(soc.id, S.mois);
  if ([cx, ch, clo, cc].some((x) => x === undefined)) return null;
  const jours = Object.keys((cx && cx.jours) || {}).filter((d) => d.startsWith(S.mois)), ttc = jours.reduce((a, d) => a + num(cx.jours[d].ttc), 0), V = ventilerCA(soc, ttc);
  const fact = (Array.isArray(ch) ? ch : []).filter((c) => !c.annulee && (c.date || "").startsWith(S.mois));
  const parCat = {}; fact.forEach((c) => { const k = c.categorie || "autres", x = parCat[k] = parCat[k] || { n: 0, ht: 0, ttc: 0 }; x.n++; x.ht += num(c.ht); x.ttc += num(c.ttc) || num(c.ht); });
  const paie = clo && clo.bulletins ? clo.bulletins.reduce((a, { b }) => ({ n: a.n + 1, brut: a.brut + b.brut, tp: a.tp + (b.tp || 0), nap: a.nap + b.nap, cout: a.cout + b.cout }), { n: 0, brut: 0, tp: 0, nap: 0, cout: 0 }) : null;
  const apres = cc && cc.le ? fact.filter((c) => c.le && c.le > cc.le) : [];
  return { ttc, V, jours: jours.length, fact, parCat, paie, clo, cc, apres, sansFichier: fact.filter((c) => !c.fichier).length };
}
function htmlRecap(soc, R) {
  const tot = Object.values(R.parCat).reduce((a, x) => ({ n: a.n + x.n, ht: a.ht + x.ht, ttc: a.ttc + x.ttc }), { n: 0, ht: 0, ttc: 0 });
  return `<h3 style="margin:6px 0">Chiffre d'affaires</h3><table><tbody><tr><td>CA TTC (${R.jours} jour(s))</td><td class="num"><b>${F(R.ttc)}</b></td></tr><tr><td>CA HT</td><td class="num">${F(R.V.ht)}</td></tr><tr><td>TGC collectée (estimée)</td><td class="num">${F(R.V.tgc)}</td></tr>
      ${R.V.lignes.map((l) => `<tr><td class="small muted">dont ${esc(l.lib)} – ${l.taux} %</td><td class="num small">${F(l.ht)} HT · ${F(l.tgc)} TGC</td></tr>`).join("")}</tbody></table>
    <h3 style="margin:10px 0 6px">Achats et charges (${tot.n} facture(s))</h3><table><thead><tr><th>Catégorie</th><th>Compte proposé</th><th class="num">Nb</th><th class="num">HT</th><th class="num">TGC</th><th class="num">TTC</th></tr></thead><tbody>
      ${Object.entries(R.parCat).sort((a, b) => b[1].ht - a[1].ht).map(([k, x]) => `<tr><td>${esc(catLib(k))}</td><td class="small">${esc(compteCat(k))}</td><td class="num">${x.n}</td><td class="num">${F(x.ht)}</td><td class="num">${F(x.ttc - x.ht)}</td><td class="num">${F(x.ttc)}</td></tr>`).join("") || '<tr><td colspan="6" class="muted">Aucune facture ce mois-ci.</td></tr>'}
      <tr class="total"><td colspan="3">Total</td><td class="num">${F(tot.ht)}</td><td class="num">${F(tot.ttc - tot.ht)}</td><td class="num">${F(tot.ttc)}</td></tr></tbody></table>
    ${R.sansFichier ? `<p class="small" style="margin:4px 0 0;color:var(--warn)">${R.sansFichier} facture(s) sans fichier joint.</p>` : ""}
    <h3 style="margin:10px 0 6px">Paie</h3>${soc.horsPaie ? '<p class="muted small" style="margin:0">Paie non gérée dans le logiciel.</p>' : R.paie ? `<table><tbody><tr><td>Bulletins</td><td class="num">${R.paie.n}</td></tr><tr><td>Salaires bruts</td><td class="num">${F(R.paie.brut)}</td></tr><tr><td>Cotisations patronales</td><td class="num">${F(R.paie.tp)}</td></tr><tr><td>Net à payer</td><td class="num">${F(R.paie.nap)}</td></tr><tr><td>Coût employeur total</td><td class="num"><b>${F(R.paie.cout)}</b></td></tr></tbody></table>` : '<p class="muted small" style="margin:0">Paie du mois pas encore clôturée.</p>'}`;
}
function renderComptaRecap(v, gerant) {
  const soc = socDoc(), R = donneesRecap(soc); if (!R) return chargement(v);
  const cc = R.cc;
  v.innerHTML = `<div class="panel"><div class="row" style="flex-wrap:wrap;align-items:center"><h2 class="grow">Récapitulatif · ${esc(nomEnseigneBon(soc))} · ${esc(moisLib(S.mois).toLowerCase())}</h2>
      ${cc ? `<span class="chip ok">Mois clôturé pour le comptable le ${frDate(cc.le.slice(0, 10))}</span>` : '<span class="chip warn">Mois pas encore clôturé par le gérant</span>'}
      <button id="rcPrint">Imprimer</button>${gerant ? (cc ? '<button id="rcRouvrir">Rouvrir le mois</button>' : '<button class="primary" id="rcClore">Clôturer le mois pour le comptable</button>') : ""}</div>
    ${R.apres.length ? `<div class="pl-couv warn"><b>${R.apres.length} facture(s) ajoutée(s) après la clôture</b><ul>${R.apres.map((c) => `<li>${esc(c.fournisseur || "")} n° ${esc(c.numero || "—")} du ${frDate(c.date)} · ${F(montantFacture(c))} F, déposée le ${frDate(c.le.slice(0, 10))}</li>`).join("")}</ul></div>` : ""}
    <div id="rcCorps" class="tbl-wrap">${htmlRecap(soc, R)}</div></div>
    ${gerant ? renderBlocGerantCompta(soc) : ""}`;
  $("#rcPrint").onclick = () => { const w = window.open("", "_blank"); if (!w) return; w.document.write(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Récapitulatif ${esc(soc.nom)} ${S.mois}</title><style>body{font-family:system-ui,sans-serif;font-size:12px;margin:24px}table{border-collapse:collapse;width:100%;margin-bottom:8px}td,th{border-bottom:1px solid #ddd;padding:4px 6px;text-align:left}.num{text-align:right}.muted{color:#777}.small{font-size:11px}h1{font-size:18px}h3{font-size:14px}</style></head><body><h1>${esc(soc.nom)} – ${esc(nomEnseigneBon(soc))}<br><small>Récapitulatif comptable de ${esc(moisLib(S.mois).toLowerCase())}</small></h1>${htmlRecap(soc, R)}<p class="small muted">Édité le ${frDate(jourLocal())}${cc ? ` · mois clôturé le ${frDate(cc.le.slice(0, 10))}` : ""}</p><script>print()<\/script></body></html>`); w.document.close(); journalAcces("impression", `récapitulatif ${S.mois}`); };
  if (gerant) lierBlocGerantCompta(v, soc, R);
}
/* Questions / pièces manquantes */
function nouvelleDemande(cible) {
  const dlg = document.createElement("div"); dlg.className = "modal-fond";
  dlg.innerHTML = `<div class="panel modal" role="dialog" aria-label="Question au gérant"><h2>${cible ? "Pièce manquante ou question" : "Nouvelle question"}</h2>${cible ? `<p style="margin:0">Concerne : <b>${esc(cible.lib)}</b></p>` : ""}
    <label>Type<select id="dm_t"><option value="piece">Pièce manquante</option><option value="question">Question</option><option value="erreur">Erreur à corriger</option></select></label>
    <label>Message<textarea id="dm_m" rows="4" placeholder="ex. Il manque la facture originale, le montant HT ne correspond pas…"></textarea></label>
    <div class="row"><button class="primary" id="dm_ok">Envoyer au gérant</button><button id="dm_ko">Annuler</button></div></div>`;
  document.body.appendChild(dlg); dlg.querySelector("#dm_ko").onclick = () => dlg.remove();
  dlg.querySelector("#dm_ok").onclick = async () => { const m = dlg.querySelector("#dm_m").value.trim(); if (!m) { toast("Écrivez votre message."); return; }
    const id = `${S.soc}_dem_${Date.now()}`, d = { societe: S.soc, type: "demande", nature: dlg.querySelector("#dm_t").value, cible: cible || { type: "general", lib: `${moisLib(S.mois)}` }, mois: S.mois, message: m, par: S.profil.uid, parNom: S.profil.nom || S.profil.email || "", le: new Date().toISOString(), statut: "ouverte", echanges: [] };
    try { await S.db.doc("compta/" + id).set(d); dlg.remove(); cptReset(); toast("Message envoyé au gérant."); render(); } catch (e) { toast("Envoi impossible : " + (e.message || e)); } };
}
const NATURES_DEM = { piece: "Pièce manquante", question: "Question", erreur: "Erreur à corriger" };
function htmlDemandes(liste, gerant) {
  if (!liste.length) return '<p class="muted" style="margin:0">Aucune question pour l\'instant.</p>';
  return liste.sort((a, b) => (a.statut === "ouverte" ? 0 : 1) - (b.statut === "ouverte" ? 0 : 1) || b.le.localeCompare(a.le)).map((d) => `<div class="pl-rj" style="margin:6px 0">
    <div class="row" style="align-items:center;gap:8px;flex-wrap:wrap"><span class="chip ${d.statut === "ouverte" ? "warn" : "ok"}">${d.statut === "ouverte" ? "En attente" : "Réglée"}</span><b>${esc(NATURES_DEM[d.nature] || "Question")}</b><span class="small muted">· ${esc((d.cible || {}).lib || "")} · ${esc(d.parNom || "")} le ${frDate(d.le.slice(0, 10))}</span></div>
    <p style="margin:6px 0">${esc(d.message)}</p>
    ${(d.echanges || []).map((e) => `<div class="small" style="margin:2px 0 2px 12px"><b>${esc(e.nom || "")}</b> <span class="muted">${frDate((e.le || "").slice(0, 10))}</span> : ${esc(e.texte)}</div>`).join("")}
    ${(d.cible || {}).type === "facture" ? `<button class="link small" data-dmv="${esc(d.cible.id)}">Voir la facture</button>` : ""}
    <div class="row" style="gap:6px;margin-top:4px"><input data-dmr="${esc(d.id)}" placeholder="Répondre…" style="flex:1"><button data-dmenv="${esc(d.id)}">Envoyer</button>${d.statut === "ouverte" ? `<button class="link" data-dmok="${esc(d.id)}">Marquer réglée</button>` : `<button class="link" data-dmre="${esc(d.id)}">Rouvrir</button>`}</div></div>`).join("");
}
function lierDemandes(v, liste) {
  const maj = async (id, fn) => { const d = liste.find((x) => x.id === id); if (!d) return; const nv = { ...d }; delete nv.id; fn(nv); try { await S.db.doc("compta/" + id).set(nv); cptReset(); render(); } catch (e) { toast("Enregistrement impossible : " + (e.message || e)); } };
  v.querySelectorAll("[data-dmenv]").forEach((b) => (b.onclick = () => { const i = v.querySelector(`[data-dmr="${b.dataset.dmenv}"]`), t = i.value.trim(); if (!t) return;
    maj(b.dataset.dmenv, (d) => { (d.echanges = d.echanges || []).push({ nom: S.profil.nom || S.profil.email || "", role: S.compta ? "comptable" : "gérant", le: new Date().toISOString(), texte: t }); }); }));
  v.querySelectorAll("[data-dmok]").forEach((b) => (b.onclick = () => maj(b.dataset.dmok, (d) => { d.statut = "reglee"; d.regleeLe = new Date().toISOString(); })));
  v.querySelectorAll("[data-dmre]").forEach((b) => (b.onclick = () => maj(b.dataset.dmre, (d) => { d.statut = "ouverte"; })));
  v.querySelectorAll("[data-dmv]").forEach((b) => (b.onclick = () => { const c = (cptCharges(S.soc) || []).find((x) => x.id === b.dataset.dmv); if (!c) { toast("Facture introuvable (supprimée ou déplacée)."); return; }
    if (c.fichier) S.sb.storage.from("factures").createSignedUrl(c.fichier, 120).then(({ data, error }) => { if (error) toast(error.message); else window.open(data.signedUrl, "_blank"); }); else toast(`${c.fournisseur} n° ${c.numero || "—"} du ${frDate(c.date)} : pas de fichier joint.`); }));
}
function renderComptaDemandes(v) {
  const dem = cptDemandes(S.soc), ch = cptCharges(S.soc); if (dem === undefined || ch === undefined) return chargement(v);
  const liste = Array.isArray(dem) ? dem : [];
  v.innerHTML = `<div class="panel"><div class="row"><h2 class="grow">Questions au gérant · ${esc(nomEnseigneBon(socDoc()))}</h2><button class="primary" id="dmNew">Nouvelle question</button></div>
    <p class="small muted" style="margin:0">Pour une facture ou une journée de CA précise, utilisez le bouton « Question » sur la ligne concernée (onglets Factures et Chiffre d'affaires).</p>${htmlDemandes(liste, false)}</div>`;
  $("#dmNew").onclick = () => nouvelleDemande(null); lierDemandes(v, liste);
}
/* Côté gérant : clôture pour le comptable, questions, journal des accès */
function renderBlocGerantCompta(soc) {
  const dem = cptDemandes(soc.id); const j = cptCharger(`jr_${soc.id}`, () => S.sb.from("journal_acces").select("*").eq("societe", soc.id).order("le", { ascending: false }).limit(40).then(({ data, error }) => { if (error) throw error; return data; }));
  const comptables = (S.users || []).filter((u) => u.role === "comptable" && (u.societes || []).includes(soc.id));
  const liste = Array.isArray(dem) ? dem : [];
  return `<div class="panel"><h2>Questions du comptable${liste.filter((d) => d.statut === "ouverte").length ? ` <span class="chip warn">${liste.filter((d) => d.statut === "ouverte").length} en attente</span>` : ""}</h2>${dem === undefined ? '<p class="muted">Chargement…</p>' : htmlDemandes(liste, true)}</div>
    <div class="panel"><h2>Accès comptable</h2>${comptables.length ? `<p style="margin:0">Comptes ayant accès à ${esc(nomEnseigneBon(soc))} : ${comptables.map((u) => `<b>${esc(u.nom || u.email)}</b> <span class="small muted">${esc(u.email || "")}</span>`).join(", ")}</p>` : `<p style="margin:0">Aucun comptable n'a encore accès à cette société. Créez son compte dans l'onglet <b>Équipe</b> avec le rôle « Comptable (cabinet) » et cochez les sociétés.</p>`}
      <h3>Dernières actions</h3>${j === undefined ? '<p class="muted">Chargement…</p>' : Array.isArray(j) && j.length ? `<div class="tbl-wrap"><table><thead><tr><th>Date</th><th>Compte</th><th>Action</th></tr></thead><tbody>${j.map((x) => { const u = (S.users || []).find((y) => y.uid === x.uid) || {}; return `<tr><td class="small">${new Date(x.le).toLocaleString("fr-FR")}</td><td class="small">${esc(u.nom || u.email || "?")}</td><td class="small">${esc(x.action)}${x.detail ? " · " + esc(x.detail) : ""}</td></tr>`; }).join("")}</tbody></table></div>` : '<p class="muted small" style="margin:0">Aucune action enregistrée.</p>'}</div>`;
}
function lierBlocGerantCompta(v, soc, R) {
  const cl = $("#rcClore"); if (cl) cl.onclick = async () => { if (!confirm(`Clôturer ${moisLib(S.mois).toLowerCase()} pour le comptable ? Il saura que les factures et le CA du mois sont complets.`)) return;
    try { await S.db.doc(`compta/${soc.id}_${S.mois}`).set({ societe: soc.id, type: "cloture", mois: S.mois, le: new Date().toISOString(), par: S.profil.nom || "", nbFactures: R.fact.length, caTTC: Math.round(R.ttc) }); cptReset(); toast("Mois clôturé pour le comptable."); render(); } catch (e) { toast("Clôture impossible : " + (e.message || e)); } };
  const ro = $("#rcRouvrir"); if (ro) ro.onclick = async () => { if (!confirm("Rouvrir le mois pour le comptable ?")) return; try { await S.db.doc(`compta/${soc.id}_${S.mois}`).delete(); cptReset(); render(); } catch (e) { toast("Impossible : " + (e.message || e)); } };
  lierDemandes(v, Array.isArray(cptDemandes(soc.id)) ? cptDemandes(soc.id) : []);
}
function renderEspaceComptable(v) { return renderComptaRecap(v, true); }

/* ---------- Dettes fournisseurs : factures à payer, échéances, paiements ---------- */
const FOURN_SUIVIS = ["SERDIS", "NOUMEA SURGELES", "RABOT", "SULLIVAN", "BARGIBANT", "LE FROID", "GBNC", "NEWREST"];
const MODES_PAIEMENT = ["Virement", "Espèces", "Chèque", "Carte", "Prélèvement", "Compensation"];
/* État de paiement d'une facture : payée (et comment), partiellement payée, à payer */
function etatPaiement(c) {
  const tot = montantFacture(c), paye = payeAu(c), reste = Math.max(0, Math.round(tot - paye)), ps = c.paiements || [];
  const modes = [...new Set(ps.map((p) => p.mode).filter(Boolean))].join(" + ").toLowerCase(), der = ps.map((p) => p.le).filter(Boolean).sort().pop();
  if ((c.payee || reste <= 1) && ps.length) return { etat: "payee", reste: 0, txt: `Payée${modes ? " · " + modes : ""}${der ? " le " + frDate(der) : ""}`, libelle: `Payée${modes ? " (" + modes + ")" : ""}`, releve: ps.some((p) => p.source === "releve") };
  if (paye > 0) return { etat: "partielle", reste, txt: `Partielle · reste ${F(reste)} F`, libelle: "Partiellement payée" };
  return { etat: "apayer", reste: Math.round(tot), txt: "À payer", libelle: "À payer" };
}
function htmlPaiement(c, bouton) {
  const e = etatPaiement(c), ech = c.date ? echeanceDe(c) : null, retard = ech ? Math.round((new Date(today()) - new Date(ech)) / 86400000) : 0;
  const chip = e.etat === "payee" ? `<span class="chip ok" title="${esc((c.paiements || []).map((p) => `${F(num(p.montant))} F le ${frDate(p.le)} · ${p.mode || "mode non précisé"}${p.source === "releve" ? " (vu sur le relevé)" : ""}`).join("\n"))}">${esc(e.txt)}${e.releve ? " ✓ relevé" : ""}</span>`
    : e.etat === "partielle" ? `<span class="chip warn">${esc(e.txt)}</span>` : `<span class="chip ${retard > 0 ? "bad" : "warn"}">À payer${ech ? ` · éch. ${frDate(ech)}` : ""}</span>`;
  return `<div class="row" style="gap:6px;flex-wrap:wrap;align-items:center">${chip}${bouton && !c.annulee ? `<button class="link" data-pay="${esc(c.id)}">${e.etat === "payee" ? "Paiements" : "Payer"}</button>` : ""}</div>`;
}
const suivisDe = (soc) => { const x = (S.socs.find((y) => y.id === soc) || {}).fournisseursSuivis; return Array.isArray(x) ? x : FOURN_SUIVIS; };
const tousSuivis = () => [...new Set(S.socs.flatMap((x) => suivisDe(x.id)))];
const normFourn = (nom) => String(nom || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z0-9 ]+/g, " ")
  .replace(/\b(SARL|SAS|SASU|SA|EURL|SNC|NC|STE|SOCIETE|ETS|ETABLISSEMENTS|CIE|GROUPE)\b/g, " ").replace(/\s+/g, " ").trim();
function cleFourn(nom) {
  const k = normFourn(nom);
  const suivi = tousSuivis().find((f) => k === f || k.startsWith(f + " ") || k.includes(" " + f) || k.replace(/ /g, "") === f.replace(/ /g, ""));
  return suivi || k || "SANS FOURNISSEUR";
}
const montantFacture = (c) => num(c.ttc) || num(c.ht);
const payeAu = (c, jour) => (c.paiements || []).filter((p) => !jour || (p.le || "") <= jour).reduce((a, p) => a + num(p.montant), 0);
const infoFourn = (soc, cle) => ((S.socs.find((x) => x.id === soc) || {}).fournisseurs || {})[cle] || {};
function delaiFourn(soc, cle) { const f = ((S.socs.find((x) => x.id === soc) || {}).fournisseurs || {})[cle]; return f && f.delai != null ? Number(f.delai) : 30; }
/* Échéance selon les conditions du fournisseur : X jours net, ou X jours fin de mois (date + X jours, reportée au dernier jour de ce mois) */
const finDeMois = (d) => { const [y, m] = d.split("-").map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };
const echeanceCalc = (soc, cle, date) => { const d = plAdd(date, delaiFourn(soc, cle)); return infoFourn(soc, cle).fdm ? finDeMois(d) : d; };
const conditionTxt = (soc, cle) => `${delaiFourn(soc, cle)} j${infoFourn(soc, cle).fdm ? " fin de mois" : " net"}`;
const echeanceDe = (c) => c.echeance || echeanceCalc(c.societe, cleFourn(c.fournisseur), c.date);
S.dt = { tous: false, ouvert: null, data: null, jour: null };
function chargerDettes(force) {
  const cle = S.dt.tous ? "*" : S.soc;
  if (!force && S.dt.data && S.dt.data.cle === cle) return;
  S.dt.data = { cle, charge: true };
  const q = S.dt.tous ? S.db.collection("charges").get() : S.db.collection("charges").where("societe", "==", S.soc).get();
  q.then((r) => { S.dt.data = { cle, liste: r.docs.map((d) => ({ id: d.id, ...d.data() })).filter((c) => !c.annulee && c.date) }; if (S.tab === "dettes") render(); })
   .catch((e) => { S.dt.data = { cle, erreur: e.message || String(e) }; if (S.tab === "dettes") render(); });
}
function dettesAu(liste, jour) {
  const parF = {};
  liste.forEach((c) => {
    if (c.date > jour) return;
    const du = Math.round(montantFacture(c) - payeAu(c, jour)); if (du <= 0) return;
    const k = cleFourn(c.fournisseur), ech = echeanceDe(c), retard = Math.round((new Date(jour) - new Date(ech)) / 86400000);
    const f = parF[k] = parF[k] || { cle: k, nom: k, factures: [], du: 0, echu: 0, sous7: 0, plusVieille: null, socs: new Set() };
    if (tousSuivis().includes(k)) f.nom = k; else if (c.fournisseur && f.nom === k) f.nom = c.fournisseur;
    f.factures.push({ c, du, ech, retard }); f.du += du; f.socs.add(c.societe);
    if (retard > 0) f.echu += du; else if (retard >= -7) f.sous7 += du;
    if (!f.plusVieille || ech < f.plusVieille) f.plusVieille = ech;
  });
  /* Soldes saisis à la main : la partie pas encore justifiée par des factures s'ajoute à la dette */
  const socs = S.dt.tous ? S.socs.map((x) => x.id) : [S.soc];
  socs.forEach((sid) => Object.entries(((S.socs.find((x) => x.id === sid) || {}).fournisseurs) || {}).forEach(([k, inf]) => {
    const sd = inf.solde; if (!sd || !num(sd.montant) || !sd.au || sd.au > jour) return;
    const justif = liste.filter((c) => c.societe === sid && cleFourn(c.fournisseur) === k && c.date <= sd.au).reduce((a, c) => a + Math.max(0, montantFacture(c) - payeAu(c, sd.au)), 0);
    const regle = (sd.paiements || []).filter((x) => (x.le || "") <= jour).reduce((a, x) => a + num(x.montant), 0);
    const reste = Math.round(num(sd.montant) - justif - regle);
    const f = parF[k] = parF[k] || { cle: k, nom: k, factures: [], du: 0, echu: 0, sous7: 0, plusVieille: null, socs: new Set() };
    f.solde = { ...sd, sid, justif: Math.round(justif), regle, reste, ecart: Math.round(justif + regle - num(sd.montant)) };
    if (reste <= 0) return;
    const ech = echeanceCalc(sid, k, sd.au), retard = Math.round((new Date(jour) - new Date(ech)) / 86400000);
    f.factures.push({ manuel: true, sid, du: reste, ech, retard, sd }); f.du += reste; f.socs.add(sid);
    if (retard > 0) f.echu += reste; else if (retard >= -7) f.sous7 += reste;
    if (!f.plusVieille || ech < f.plusVieille) f.plusVieille = ech;
  }));
  return parF;
}
function courbeDettes(liste, jour) {
  const pts = []; for (let i = 59; i >= 0; i--) { const d = plAdd(jour, -i); pts.push([d, Math.round(Object.values(dettesAu(liste, d)).reduce((a, f) => a + f.du, 0))]); }
  const max = Math.max(...pts.map((p) => p[1]), 1), W = 600, H = 90;
  const xy = pts.map((p, i) => `${(i / (pts.length - 1) * W).toFixed(1)},${(H - 6 - p[1] / max * (H - 16)).toFixed(1)}`).join(" ");
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" style="width:100%;height:90px;display:block" role="img" aria-label="Évolution des dettes fournisseurs sur 60 jours">
    <polyline points="0,${H} ${xy} ${W},${H}" fill="var(--soft)" stroke="none"/><polyline points="${xy}" fill="none" stroke="var(--accent,#0b6e78)" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>
    <div class="row small muted" style="justify-content:space-between"><span>${frDate(pts[0][0])} : ${F(pts[0][1])} F</span><span>max ${F(max)} F</span><span>${frDate(jour)} : ${F(pts[pts.length - 1][1])} F</span></div>`;
}
function renderDettes(v) {
  chargerDettes();
  const D = S.dt.data;
  if (!D || D.charge) { v.innerHTML = `<div class="panel"><p class="muted">Chargement des factures…</p></div>`; return; }
  if (D.erreur) { v.innerHTML = `<div class="panel">Lecture impossible : ${esc(D.erreur)}</div>`; return; }
  const jour = S.dt.jour || today(), parF = dettesAu(D.liste, jour);
  const suivisVue = S.dt.tous ? tousSuivis() : suivisDe(S.soc);
  suivisVue.forEach((k) => { if (!parF[k]) parF[k] = { cle: k, nom: k, factures: [], du: 0, echu: 0, sous7: 0, plusVieille: null, socs: new Set() }; });
  /* Toutes les factures saisies (payées comprises) alimentent la fiche du fournisseur */
  D.liste.forEach((c) => { if (c.date > jour) return; const k = cleFourn(c.fournisseur);
    const f = parF[k] = parF[k] || { cle: k, nom: c.fournisseur || k, factures: [], du: 0, echu: 0, sous7: 0, plusVieille: null, socs: new Set() };
    (f.toutes = f.toutes || []).push(c); f.facture = (f.facture || 0) + montantFacture(c); f.regle = (f.regle || 0) + payeAu(c, jour); f.socs.add(c.societe);
    if (!f.derniere || c.date > f.derniere) f.derniere = c.date; });
  const fours = Object.values(parF).sort((a, b) => b.echu - a.echu || b.du - a.du || (b.facture || 0) - (a.facture || 0) || a.nom.localeCompare(b.nom));
  const tot = fours.reduce((a, f) => a + f.du, 0), echu = fours.reduce((a, f) => a + f.echu, 0), s7 = fours.reduce((a, f) => a + f.sous7, 0), nf = fours.reduce((a, f) => a + f.factures.filter((x) => !x.manuel).length, 0);
  const socNom = (id) => (S.socs.find((x) => x.id === id) || {}).enseigne || ENSEIGNES[id] || id;
  const noms = [...new Set([...suivisVue, ...D.liste.map((c) => c.fournisseur).filter(Boolean)])].sort();
  v.innerHTML = `<div class="panel"><div class="row" style="flex-wrap:wrap"><h2 class="grow">Dettes fournisseurs · ${S.dt.tous ? "toutes les sociétés" : esc(socNom(S.soc))}</h2>
      <label class="small">Situation au <input type="date" id="dtJour" value="${jour}"></label>
      ${S.admin ? `<label class="check small"><input type="checkbox" id="dtTous" ${S.dt.tous ? "checked" : ""}> Toutes les sociétés</label><button id="dtRappro">Rapprocher un relevé bancaire</button>` : ""}</div>
    <div class="kpis">
      <div class="kpi"><b>${F(tot)}</b><span>Total dû aux fournisseurs (F TTC)</span></div>
      <div class="kpi"><b class="${echu ? "neg" : "pos"}">${F(echu)}</b><span>Dont échu (en retard)</span></div>
      <div class="kpi"><b>${F(s7)}</b><span>À payer dans les 7 jours</span></div>
      <div class="kpi"><b>${nf}</b><span>Facture(s) non réglée(s)</span></div>
    </div>
    ${courbeDettes(D.liste, jour)}
    <div class="tbl-wrap"><table><thead><tr><th>Fournisseur</th><th class="num">Factures</th><th class="num">Total facturé</th><th class="num">Réglé</th><th class="num">Reste dû</th><th class="num">Dont échu</th><th>Plus ancienne échéance</th><th>Conditions de paiement</th><th></th>${S.admin && !S.dt.tous ? "<th></th>" : ""}</tr></thead><tbody>
    ${fours.map((f) => { const retard = f.plusVieille ? Math.round((new Date(jour) - new Date(f.plusVieille)) / 86400000) : null; const ouvert = S.dt.ouvert === f.cle;
      const socDelai = S.dt.tous ? null : S.soc;
      return `<tr class="${f.echu ? "" : ""}"><td><b>${esc(f.nom)}</b>${S.dt.tous && f.socs.size ? `<div class="small muted">${[...f.socs].map(socNom).map(esc).join(", ")}</div>` : ""}</td>
        <td class="num">${(f.toutes || []).length || "—"}${f.factures.filter((x) => !x.manuel).length ? `<div class="small muted">${f.factures.filter((x) => !x.manuel).length} à payer</div>` : ""}</td><td class="num">${f.facture ? F(f.facture) : "—"}${f.derniere ? `<div class="small muted">dernière ${frDate(f.derniere)}</div>` : ""}</td><td class="num">${f.regle ? F(f.regle) : "—"}</td><td class="num"><b>${f.du ? F(f.du) : "—"}</b>${f.factures.some((x) => x.manuel) ? '<div class="small muted">dont solde saisi</div>' : ""}</td>
        <td class="num ${f.echu ? "neg" : ""}">${f.echu ? F(f.echu) : "—"}</td>
        <td>${f.plusVieille ? `${frDate(f.plusVieille)} ${retard > 0 ? `<span class="chip bad">${retard} j de retard</span>` : retard >= -7 ? `<span class="chip warn">sous ${-retard} j</span>` : ""}` : '<span class="small muted">rien à payer</span>'}</td>
        <td style="white-space:nowrap">${socDelai && S.admin ? `<input type="number" min="0" step="1" data-delai="${esc(f.cle)}" value="${delaiFourn(socDelai, f.cle)}" style="width:4.2em;text-align:right" aria-label="Délai en jours"> j <select data-fdm="${esc(f.cle)}" aria-label="Type de délai"><option value="">net</option><option value="1" ${infoFourn(socDelai, f.cle).fdm ? "selected" : ""}>fin de mois</option></select>` : socDelai ? conditionTxt(socDelai, f.cle) : '<span class="small muted">par société</span>'}</td>
        <td>${f.factures.length || (f.toutes || []).length ? `<button class="link" data-dtf="${esc(f.cle)}">${ouvert ? "Masquer" : "Détail"}</button>` : ""}</td>${S.admin && !S.dt.tous ? `<td>${suivisDe(S.soc).includes(f.cle) ? `<button class="link" data-dtsup="${esc(f.cle)}" title="Retirer de la liste des fournisseurs suivis">Retirer</button>` : ""}</td>` : ""}</tr>
        ${(() => { const inf = infoFourn(S.dt.tous ? [...f.socs][0] || S.soc : S.soc, f.cle), ed = S.admin && !S.dt.tous;
          return `<tr class="dt-info"><td colspan="${S.admin && !S.dt.tous ? 10 : 9}"><div class="row" style="flex-wrap:wrap;gap:8px 18px;align-items:center">
            <label class="small" style="flex:2 1 300px;display:flex;gap:6px;align-items:center;margin:0">Produits commandés ici ${ed ? `<input data-dtinfo="produits" data-f="${esc(f.cle)}" value="${esc(inf.produits || "")}" placeholder="ex. viande, frites surgelées, sauces…" style="flex:1">` : `<span>${esc(inf.produits || "—")}</span>`}</label>
            ${(() => { const sd = inf.solde || {}, st = f.solde; if (!ed && !st) return "";
              return `<div class="small" style="flex:1 1 100%;order:3;display:flex;flex-wrap:wrap;gap:6px 8px;align-items:center">Solde dû saisi à la main
                ${ed ? `<input class="mt" inputmode="numeric" data-dtsolde="montant" data-f="${esc(f.cle)}" value="${sd.montant ? esc(fmtMt(sd.montant)) : ""}" placeholder="montant TTC" style="width:8.5em;flex:none;text-align:right"> F au <input type="date" data-dtsolde="au" data-f="${esc(f.cle)}" value="${esc(sd.au || today())}" style="width:10.5em;flex:none">` : `<b>${F(num(sd.montant))} F</b> au ${frDate(sd.au)}`}
                ${st ? `<span class="muted">→ ${st.justif ? `${F(st.justif)} F rattachés aux factures` : "aucune facture rattachée"}${st.regle ? `, ${F(st.regle)} F réglés` : ""}${st.reste > 0 ? `, <b>${F(st.reste)} F restent à justifier</b>` : st.ecart > 0 ? `, <span style="color:var(--bad)">factures supérieures au solde de ${F(st.ecart)} F</span>` : ", <b>entièrement justifié</b>"}</span>` : ""}
                ${ed && sd.montant ? `<button class="link" data-dtsoldex="${esc(f.cle)}">Effacer</button>` : ""}</div>`; })()}
            <label class="small" style="flex:1 1 240px;display:flex;gap:6px;align-items:center;margin:0">E-mail du contact ${ed ? `<input type="email" data-dtinfo="email" data-f="${esc(f.cle)}" value="${esc(inf.email || "")}" placeholder="commandes@fournisseur.nc" style="flex:1">` : ""}${inf.email ? `<a href="mailto:${esc(inf.email)}" title="Écrire au fournisseur">${ed ? "✉" : esc(inf.email)}</a>` : ed ? "" : "<span>—</span>"}</label>
          </div></td></tr>`; })()}
        ${ouvert ? `<tr><td colspan="10" style="background:var(--soft)"><table><thead><tr>${S.dt.tous ? "<th>Société</th>" : ""}<th>Facture</th><th>Date</th><th>Échéance</th><th class="num">Montant</th><th class="num">Déjà réglé</th><th class="num">Reste dû</th><th></th></tr></thead><tbody>
          ${[...f.factures.filter((x) => x.manuel), ...(f.toutes || []).map((c) => { const du = Math.max(0, Math.round(montantFacture(c) - payeAu(c, jour))), ech = echeanceDe(c); return { c, du, ech, retard: du ? Math.round((new Date(jour) - new Date(ech)) / 86400000) : 0 }; })].sort((a, b) => (b.du > 0) - (a.du > 0) || (a.du ? a.ech.localeCompare(b.ech) : (b.c ? b.c.date : "").localeCompare(a.c ? a.c.date : ""))).map((x) => x.manuel ? `<tr>${S.dt.tous ? `<td>${esc(socNom(x.sid))}</td>` : ""}<td colspan="2"><i>Solde saisi au ${frDate(x.sd.au)}, pas encore justifié par des factures</i></td><td>${frDate(x.ech)}${x.retard > 0 ? ` <span class="chip bad">+${x.retard} j</span>` : ""}<div class="small muted">calculée</div></td>
            <td class="num">${F(num(x.sd.montant))}</td><td class="num">${f.solde && (f.solde.justif + f.solde.regle) ? F(f.solde.justif + f.solde.regle) : "—"}</td><td class="num"><b>${F(x.du)}</b></td>
            <td>${S.admin && !S.dt.tous ? `<button class="link" data-dtps="${esc(f.cle)}">Enregistrer un paiement</button>` : ""}</td></tr>` : `<tr>${S.dt.tous ? `<td>${esc(socNom(x.c.societe))}</td>` : ""}<td>${esc(x.c.numero || "sans n°")}${x.c.fichier ? ` <button class="link" data-dtv="${esc(x.c.fichier)}">voir</button>` : ""}</td><td>${frDate(x.c.date)}</td>
            <td>${frDate(x.ech)}${x.retard > 0 ? ` <span class="chip bad">+${x.retard} j</span>` : ""}${x.c.echeance ? "" : '<div class="small muted">calculée</div>'}</td>
            <td class="num">${F(montantFacture(x.c))}</td><td class="num">${payeAu(x.c, jour) ? F(payeAu(x.c, jour)) : "—"}</td><td class="num"><b>${x.du ? F(x.du) : "—"}</b></td>
            <td>${x.du ? (!S.compta ? `<button class="link" data-dtp="${esc(x.c.id)}">Enregistrer un paiement</button>` : '<span class="chip warn">À payer</span>') : htmlPaiement(x.c, !S.compta)}</td></tr>`).join("")}
        </tbody></table></td></tr>` : ""}`; }).join("")}
    </tbody></table></div>
    ${S.admin && !S.dt.tous ? `<div class="row" style="flex-wrap:wrap"><input id="dtNouv" placeholder="Nom du fournisseur à suivre" style="width:16em"><button id="dtAjF">+ Ajouter le fournisseur</button><span class="small muted">Un fournisseur suivi reste affiché même sans dette. Un fournisseur retiré réapparaît tant qu'il a des factures impayées.</span></div>` : ""}
    <p class="small muted" style="margin:0">Vous pouvez saisir à la main le solde dû à un fournisseur, à une date : tant que les factures ne sont pas enregistrées, c'est ce montant qui compte. Chaque facture ajoutée datée de ce jour ou avant vient s'y rattacher (le total ne bouge pas, la part « à justifier » diminue) ; les factures postérieures s'y ajoutent.<br>Les dettes viennent des factures déposées dans « Caisse &amp; factures » ou saisies ci-dessous. L'échéance est celle de la facture, sinon elle est calculée avec les conditions du fournisseur : « 30 j net » = date de facture + 30 jours ; « 30 j fin de mois » = date + 30 jours, reportée au dernier jour de ce mois (30 j net par défaut, modifiable). Montants TTC.</p>
  </div>
  ${S.admin || S.profil ? `<div class="panel" id="dtAjout"><h2>Ajouter une facture fournisseur à payer</h2>
    <datalist id="dtNoms">${noms.map((n) => `<option value="${esc(n)}">`).join("")}</datalist>
    <div class="form">
      ${S.dt.tous ? `<label>Société<select id="dt_soc">${S.socs.filter((x) => !x.horsPaie || true).map((x) => `<option value="${esc(x.id)}" ${x.id === S.soc ? "selected" : ""}>${esc(socNom(x.id))}</option>`).join("")}</select></label>` : ""}
      <label>Fournisseur<input id="dt_four" list="dtNoms" placeholder="ex. Serdis"></label>
      <label>N° de facture<input id="dt_num"></label>
      <label>Date de la facture<input id="dt_date" type="date" value="${today()}"></label>
      <label>Échéance<input id="dt_ech" type="date" placeholder="facultatif"></label>
      <label>Montant TTC (F)<input id="dt_ttc" class="mt" inputmode="numeric"></label>
      <label>Montant HT (F)<input id="dt_ht" class="mt" inputmode="numeric" placeholder="facultatif"></label>
      <label>Catégorie<select id="dt_cat">${CATEGORIES.map(([k, l]) => `<option value="${k}" ${k === "marchandises" ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>
      <label>Note<input id="dt_note" placeholder="facultatif"></label>
    </div>
    <div class="row"><button class="primary" id="dt_ok">Ajouter la facture</button><span class="small muted">Elle compte aussi dans la rentabilité du restaurant. Pour joindre le PDF, déposez plutôt la facture dans « Caisse &amp; factures ».</span></div></div>` : ""}`;
  $("#dtJour").onchange = (e) => { S.dt.jour = e.target.value || null; render(); };
  const rb = $("#dtRappro"); if (rb) rb.onclick = () => ouvrirRapprochement(S.soc);
  const t = $("#dtTous"); if (t) t.onchange = (e) => { S.dt.tous = e.target.checked; render(); };
  v.querySelectorAll("[data-dtf]").forEach((b) => (b.onclick = () => { S.dt.ouvert = S.dt.ouvert === b.dataset.dtf ? null : b.dataset.dtf; render(); }));
  v.querySelectorAll("[data-dtv]").forEach((b) => (b.onclick = async () => { const { data, error } = await S.sb.storage.from("factures").createSignedUrl(b.dataset.dtv, 300); if (error) toast("Fichier introuvable : " + error.message); else window.open(data.signedUrl, "_blank"); }));
  v.querySelectorAll("[data-dtinfo]").forEach((i) => (i.onchange = async () => {
    const champ = i.dataset.dtinfo, val = i.value.trim();
    if (champ === "email" && val && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val)) { toast("Adresse e-mail invalide."); return; }
    const soc = socDoc(); const fr = { ...(soc.fournisseurs || {}) }; fr[i.dataset.f] = { ...(fr[i.dataset.f] || {}), [champ]: val };
    try { await S.db.doc("societes/" + S.soc).update({ fournisseurs: fr }); soc.fournisseurs = fr; toast(champ === "email" ? "E-mail du contact enregistré." : "Produits enregistrés."); const y = window.scrollY; render(); window.scrollTo(0, y); } catch (e) { toast("Enregistrement impossible : " + (e.message || e)); }
  }));
  const majSolde = async (k, modif, msg) => { const soc = socDoc(); const fr = { ...(soc.fournisseurs || {}) }; const cur = { ...(fr[k] || {}) };
    cur.solde = modif(cur.solde ? { ...cur.solde } : null); if (!cur.solde) delete cur.solde; fr[k] = cur;
    try { await S.db.doc("societes/" + S.soc).update({ fournisseurs: fr }); soc.fournisseurs = fr; toast(msg); const y = window.scrollY; render(); window.scrollTo(0, y); } catch (e) { toast("Enregistrement impossible : " + (e.message || e)); } };
  v.querySelectorAll("[data-dtsolde]").forEach((i) => (i.onchange = () => { const k = i.dataset.f, champ = i.dataset.dtsolde;
    const val = champ === "montant" ? Math.round(num(i.value)) : i.value;
    majSolde(k, (sd) => { sd = sd || { au: today() }; if (champ === "montant") { if (!val) return null; sd.montant = val; if (!sd.au) sd.au = today(); } else { if (!val) return sd; sd.au = val; } sd.par = S.profil.nom || ""; sd.saisiLe = new Date().toISOString(); return sd; }, "Solde enregistré."); }));
  v.querySelectorAll("[data-dtsoldex]").forEach((b) => (b.onclick = () => { if (confirm("Effacer le solde saisi à la main pour ce fournisseur ? Les factures ne sont pas touchées.")) majSolde(b.dataset.dtsoldex, () => null, "Solde effacé."); }));
  v.querySelectorAll("[data-dtps]").forEach((b) => (b.onclick = () => { const k = b.dataset.dtps, st = parF[k] && parF[k].solde; if (!st) return;
    const mt = num(prompt(`Montant payé sur le solde de ${k} (reste ${F(st.reste)} F) :`, String(st.reste)) || 0); if (!mt) return;
    const le = prompt("Date du paiement (AAAA-MM-JJ) :", today()) || today(); if (!/^\d{4}-\d{2}-\d{2}$/.test(le)) { toast("Date invalide."); return; }
    majSolde(k, (sd) => ({ ...sd, paiements: [...((sd && sd.paiements) || []), { le, montant: mt, par: S.profil.nom || "", saisiLe: new Date().toISOString() }] }), "Paiement sur le solde enregistré."); }));
  v.querySelectorAll("[data-fdm]").forEach((i) => (i.onchange = async () => {
    const soc = socDoc(); const fr = { ...(soc.fournisseurs || {}) }; fr[i.dataset.fdm] = { ...(fr[i.dataset.fdm] || {}), fdm: !!i.value };
    try { await S.db.doc("societes/" + S.soc).update({ fournisseurs: fr }); soc.fournisseurs = fr; toast(`Conditions : ${conditionTxt(S.soc, i.dataset.fdm)}.`); const y = window.scrollY; render(); window.scrollTo(0, y); } catch (e) { toast("Enregistrement impossible : " + (e.message || e)); }
  }));
  v.querySelectorAll("[data-delai]").forEach((i) => (i.onchange = async () => {
    const soc = socDoc(); const fr = { ...(soc.fournisseurs || {}) }; fr[i.dataset.delai] = { ...(fr[i.dataset.delai] || {}), delai: Math.max(0, Math.round(num(i.value))) };
    try { await S.db.doc("societes/" + S.soc).update({ fournisseurs: fr }); soc.fournisseurs = fr; toast("Délai de paiement enregistré."); render(); } catch (e) { toast("Enregistrement impossible : " + (e.message || e)); }
  }));
  const majSuivis = async (liste, msg) => { const soc = socDoc();
    try { await S.db.doc("societes/" + S.soc).update({ fournisseursSuivis: liste }); soc.fournisseursSuivis = liste; toast(msg); render(); } catch (e) { toast("Enregistrement impossible : " + (e.message || e)); } };
  const aj = $("#dtAjF"); if (aj) aj.onclick = () => { const k = normFourn($("#dtNouv").value); if (!k) { toast("Indiquez le nom du fournisseur."); return; }
    const l = suivisDe(S.soc); if (l.includes(k)) { toast("Ce fournisseur est déjà suivi."); return; } majSuivis([...l, k].sort(), `${k} ajouté aux fournisseurs suivis.`); };
  const ni = $("#dtNouv"); if (ni) ni.onkeydown = (e) => { if (e.key === "Enter") aj.onclick(); };
  v.querySelectorAll("[data-dtsup]").forEach((b) => (b.onclick = () => { const k = b.dataset.dtsup, f = parF[k];
    if (!confirm(`Retirer ${k} de la liste des fournisseurs suivis ?${f && f.du ? `

Il reste ${F(f.du)} F de factures impayées : elles restent comptées et le fournisseur restera affiché tant qu'elles ne sont pas réglées.` : ""}`)) return;
    majSuivis(suivisDe(S.soc).filter((x) => x !== k), `${k} retiré des fournisseurs suivis.`); }));
  v.querySelectorAll("[data-pay]").forEach((b) => (b.onclick = () => ouvrirPaiement(D.liste.find((c) => c.id === b.dataset.pay))));
  v.querySelectorAll("[data-dtp]").forEach((b) => (b.onclick = () => ouvrirPaiement(D.liste.find((c) => c.id === b.dataset.dtp))));
  const ok = $("#dt_ok"); if (ok) ok.onclick = async () => {
    const soc = S.dt.tous ? $("#dt_soc").value : S.soc, ttc = num($("#dt_ttc").value), ht = num($("#dt_ht").value) || ttc;
    const c = { societe: soc, fournisseur: $("#dt_four").value.trim(), numero: $("#dt_num").value.trim(), date: $("#dt_date").value, echeance: $("#dt_ech").value || null, ttc, ht, categorie: $("#dt_cat").value, note: $("#dt_note").value.trim(), par: S.profil.nom || "", le: new Date().toISOString(), source: "dettes" };
    if (!c.fournisseur || !c.date || !ttc) { toast("Indiquez le fournisseur, la date et le montant TTC."); return; }
    if (!catVariable(c.categorie)) { c.periodeDebut = `${c.date.slice(0, 7)}-01`; c.periodeFin = finMoisDe(c.date.slice(0, 7)); }
    if (!num($("#dt_ht").value)) c.note = (c.note ? c.note + " · " : "") + "HT non renseigné (TTC repris)";
    ok.disabled = true;
    try { const r = await S.db.collection("charges").add(c); D.liste.push({ id: r.id, ...c }); S.gest = { caisse: {}, charges: {}, charge: {} }; toast("Facture ajoutée aux dettes."); render(); }
    catch (e) { toast("Ajout impossible : " + (e.message || e)); ok.disabled = false; }
  };
}
function ouvrirPaiement(c, apres) {
  const rafraichir = () => (apres ? apres() : render());
  if (!c) return;
  const reste = Math.round(montantFacture(c) - payeAu(c));
  const dlg = document.createElement("div"); dlg.className = "modal-fond";
  dlg.innerHTML = `<div class="panel modal" role="dialog" aria-label="Paiement de facture"><h2>Paiement · ${esc(c.fournisseur || "")}</h2>
    <p class="small muted" style="margin:0">Facture ${esc(c.numero || "sans n°")} du ${frDate(c.date)} · montant ${F(montantFacture(c))} F · reste dû <b>${F(reste)} F</b></p>
    <div class="form"><label>Montant payé (F)<input id="pm_mt" class="mt" inputmode="numeric" value="${fmtMt(reste)}"></label>
      <label>Date du paiement<input id="pm_date" type="date" value="${today()}"></label>
      <label>Mode<select id="pm_mode">${MODES_PAIEMENT.map((m) => `<option>${m}</option>`).join("")}</select></label>
      <label>Référence<input id="pm_ref" placeholder="n° de chèque, virement…"></label></div>
    ${(c.paiements || []).length ? `<div class="small"><b>Déjà enregistré</b>${c.paiements.map((p, i) => `<div class="row" style="gap:8px;align-items:center">${F(num(p.montant))} F le ${frDate(p.le)} · <select data-pmm="${i}" style="width:auto;padding:2px 6px">${(p.mode && !MODES_PAIEMENT.includes(p.mode) ? [p.mode, ...MODES_PAIEMENT] : ["", ...MODES_PAIEMENT]).map((m) => `<option value="${esc(m)}" ${m === (p.mode || "") ? "selected" : ""}>${m ? esc(m) : "mode non précisé"}</option>`).join("")}</select>${p.source === "releve" ? ' <span class="chip info">vu sur le relevé</span>' : ""}${p.par ? ` <span class="muted">par ${esc(p.par)}</span>` : ""}${S.admin || !p.source ? ` <button class="link" data-pmx="${i}">Supprimer</button>` : ""}</div>`).join("")}</div>` : ""}
    <div class="row"><button class="primary" id="pm_ok">Enregistrer le paiement</button><button id="pm_ko">Annuler</button></div></div>`;
  document.body.appendChild(dlg);
  const fermer = () => dlg.remove(); dlg.querySelector("#pm_ko").onclick = fermer; dlg.onclick = (e) => { if (e.target === dlg) fermer(); };
  if (reste <= 1) { dlg.querySelector("#pm_mt").value = ""; }
  dlg.querySelectorAll("[data-pmm]").forEach((sl) => (sl.onchange = async () => {
    const paiements = (c.paiements || []).map((p, i) => (i === Number(sl.dataset.pmm) ? { ...p, mode: sl.value, modifieLe: new Date().toISOString(), modifiePar: S.profil.nom || "" } : p));
    try { await S.db.doc("charges/" + c.id).update({ paiements }); c.paiements = paiements; toast("Mode de paiement modifié."); rafraichir(); } catch (e) { toast("Modification impossible : " + (e.message || e)); }
  }));
  dlg.querySelectorAll("[data-pmx]").forEach((b) => (b.onclick = async () => {
    if (!confirm("Supprimer ce paiement ? La facture redeviendra à payer pour ce montant.")) return;
    const paiements = (c.paiements || []).filter((_, i) => i !== Number(b.dataset.pmx)), payee = paiements.length > 0 && paiements.reduce((a, p) => a + num(p.montant), 0) >= montantFacture(c) - 1;
    try { await S.db.doc("charges/" + c.id).update({ paiements, payee }); c.paiements = paiements; c.payee = payee; fermer(); toast("Paiement supprimé."); rafraichir(); } catch (e) { toast("Suppression impossible : " + (e.message || e)); }
  }));
  dlg.querySelector("#pm_ok").onclick = async () => {
    const mt = num(dlg.querySelector("#pm_mt").value), le = dlg.querySelector("#pm_date").value;
    if (!mt || !le) { toast("Indiquez le montant et la date."); return; }
    if (mt > reste + 1 && !confirm(`Le montant dépasse le reste dû (${F(reste)} F). Enregistrer quand même ?`)) return;
    const paiements = [...(c.paiements || []), { le, montant: mt, mode: dlg.querySelector("#pm_mode").value, ref: dlg.querySelector("#pm_ref").value.trim(), par: S.profil.nom || "", saisiLe: new Date().toISOString() }];
    const payee = paiements.reduce((a, p) => a + num(p.montant), 0) >= montantFacture(c) - 1;
    try { await S.db.doc("charges/" + c.id).update({ paiements, payee }); c.paiements = paiements; c.payee = payee; fermer(); toast(payee ? "Facture soldée." : "Paiement partiel enregistré."); rafraichir(); }
    catch (e) { toast("Enregistrement impossible : " + (e.message || e)); }
  };
}

/* ---------- Rapprochement bancaire : lecture d'un relevé (Excel/CSV, OFX, PDF) et pointage des factures payées ---------- */
function montantReleve(v) {
  if (typeof v === "number") return v;
  let s = String(v == null ? "" : v).replace(/[\s  ]/g, "").replace(/(XPF|CFP|F|€)$/i, "");
  if (!s || !/\d/.test(s)) return null;
  let neg = /^-|-$|^\(.*\)$/.test(s); s = s.replace(/[()+-]/g, "");
  if (s.includes(",") && s.includes(".")) s = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  else if (s.includes(",")) s = /,\d{1,2}$/.test(s) ? s.replace(/,(?=\d{3}(\D|$))/g, "").replace(",", ".") : s.replace(/,/g, "");
  else if (s.includes(".") && !/\.\d{1,2}$/.test(s)) s = s.replace(/\./g, "");
  const n = Number(s); return isFinite(n) ? (neg ? -n : n) : null;
}
function dateReleve(v, an) {
  if (v instanceof Date && !isNaN(v)) return new Date(v.getTime() - v.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  if (typeof v === "number" && v > 30000 && v < 70000) return new Date(Math.round((v - 25569) * 86400000)).toISOString().slice(0, 10);
  const t = String(v == null ? "" : v).trim(); let m;
  if ((m = t.match(/^(\d{4})-(\d{2})-(\d{2})/))) return `${m[1]}-${m[2]}-${m[3]}`;
  if ((m = t.match(/^(\d{4})(\d{2})(\d{2})/))) return `${m[1]}-${m[2]}-${m[3]}`;
  if ((m = t.match(/^(\d{1,2})[\/.\-](\d{1,2})(?:[\/.\-](\d{2,4}))?(?!\d)/))) {
    const y = m[3] ? (m[3].length === 2 ? "20" + m[3] : m[3]) : an; if (!y || +m[2] < 1 || +m[2] > 12 || +m[1] < 1 || +m[1] > 31) return null;
    return `${y}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  }
  return null;
}
const anneeDe = (txt) => { const m = String(txt).match(/\b(20\d{2})\b/g); if (!m) return String(new Date().getFullYear()); const c = {}; m.forEach((y) => (c[y] = (c[y] || 0) + 1)); return Object.entries(c).sort((a, b) => b[1] - a[1])[0][0]; };
function lireOFX(txt) {
  const ops = [];
  (txt.match(/<STMTTRN>[\s\S]*?(?=<\/STMTTRN>|<STMTTRN>|<\/BANKTRANLIST>)/gi) || []).forEach((b) => {
    const g = (k) => { const m = b.match(new RegExp("<" + k + ">([^<\\r\\n]*)", "i")); return m ? m[1].trim() : ""; };
    const d = dateReleve(g("DTPOSTED")), mt = montantReleve(g("TRNAMT"));
    if (d && mt != null) ops.push({ date: d, lib: [g("NAME"), g("MEMO")].filter(Boolean).join(" "), montant: mt });
  });
  return ops;
}
function lireTableauReleve(rows) {
  const ops = [], txtAll = rows.slice(0, 40).map((r) => r.join(" ")).join(" "), an = anneeDe(txtAll);
  const norm = (x) => String(x == null ? "" : x).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  let h = -1, col = {};
  for (let i = 0; i < Math.min(rows.length, 40); i++) {
    const r = rows[i].map(norm); const di = r.findIndex((x) => /^date/.test(x) || x === "date"); const mi = r.findIndex((x) => /debit|montant/.test(x));
    if (di >= 0 && mi >= 0) { h = i; col.date = di; col.lib = r.findIndex((x) => !/^date/.test(x) && /libell|designation|operation|motif|description|nature|detail|intitule/.test(x));
      col.deb = r.findIndex((x) => /debit/.test(x)); col.cre = r.findIndex((x) => /credit/.test(x)); col.mt = r.findIndex((x) => /montant/.test(x)); break; }
  }
  if (h >= 0) {
    for (let i = h + 1; i < rows.length; i++) {
      const r = rows[i], d = dateReleve(r[col.date], an);
      const lib = col.lib >= 0 ? String(r[col.lib] ?? "").trim() : r.filter((x) => typeof x === "string" && !dateReleve(x, an)).sort((a, b) => b.length - a.length)[0] || "";
      if (!d) { if (ops.length && lib && !/solde|total/i.test(lib)) ops[ops.length - 1].lib += " " + lib; continue; }
      let mt = null;
      if (col.deb >= 0 || col.cre >= 0) { const db = col.deb >= 0 ? montantReleve(r[col.deb]) : null, cr = col.cre >= 0 ? montantReleve(r[col.cre]) : null;
        if (db) mt = -Math.abs(db); else if (cr) mt = Math.abs(cr); }
      else if (col.mt >= 0) mt = montantReleve(r[col.mt]);
      if (mt && !/^solde|^total/i.test(lib)) ops.push({ date: d, lib, montant: mt });
    }
    return ops;
  }
  rows.forEach((r) => { const di = r.findIndex((x) => dateReleve(x, an)); if (di < 0) return;
    const nums = r.slice(di + 1).map((x) => (typeof x === "number" ? x : /^[\s\d.,  ()+-]+$/.test(String(x ?? "")) ? montantReleve(x) : null)).filter((x) => x);
    const lib = r.filter((x) => typeof x === "string" && !dateReleve(x, an) && /[a-z]/i.test(x)).sort((a, b) => b.length - a.length)[0] || "";
    if (nums.length && !/^solde|^total/i.test(lib)) ops.push({ date: dateReleve(r[di], an), lib, montant: nums[0] < 0 ? nums[0] : -Math.abs(nums[0]), signeInconnu: nums[0] > 0 }); });
  return ops;
}
async function lirePDFReleve(file) {
  const lib = await pdfjs(), doc = await lib.getDocument({ data: await file.arrayBuffer() }).promise, ops = [];
  let xDeb = null, xCre = null, an = null, toutTxt = "";
  for (let p = 1; p <= doc.numPages; p++) {
    const c = await (await doc.getPage(p)).getTextContent(), lignes = [];
    c.items.forEach((it) => { if (!it.str.trim()) return; const y = it.transform[5], x = it.transform[4];
      let l = lignes.find((L) => Math.abs(L.y - y) < 2.5); if (!l) lignes.push((l = { y, items: [] })); l.items.push({ s: it.str.trim(), x, xf: x + (it.width || 0) }); });
    lignes.sort((a, b) => b.y - a.y).forEach((l) => l.items.sort((a, b) => a.x - b.x));
    toutTxt += lignes.map((l) => l.items.map((i) => i.s).join(" ")).join("\n"); if (!an) an = anneeDe(toutTxt);
    for (const l of lignes) {
      const d0 = l.items.find((i) => /^d[ée]bit/i.test(i.s)), c0 = l.items.find((i) => /^cr[ée]dit/i.test(i.s));
      if (d0 && c0) { xDeb = d0.xf; xCre = c0.xf; continue; }
      const t = l.items.map((i) => i.s).join(" "), d = dateReleve(l.items[0].s, an);
      const montants = l.items.filter((i, k) => k > 0 && /^-?\(?\d{1,3}(?:[ .  ]\d{3})*(?:,\d{1,2})?\)?-?$|^-?\d+(?:,\d{1,2})?$/.test(i.s) && !dateReleve(i.s, an));
      const libl = l.items.filter((i, k) => k > 0 && !montants.includes(i) && !dateReleve(i.s, an)).map((i) => i.s).join(" ");
      if (!d) { if (ops.length && !montants.length && !l.items.some((i) => /^-?\d{1,3}(?:[ .  ]\d{3})+(?:,\d{1,2})?$/.test(i.s)) && t.length < 80 && !/solde|total|report|page/i.test(t)) ops[ops.length - 1].lib += " " + t; continue; }
      if (!montants.length || /solde|total|report/i.test(libl)) continue;
      const m = montants[montants.length - 1], v = Math.abs(montantReleve(m.s));
      if (!v) continue;
      if (/^-|-$|^\(/.test(m.s)) ops.push({ date: d, lib: libl, montant: -v });
      else if (xDeb != null && xCre != null) ops.push({ date: d, lib: libl, montant: Math.abs(m.xf - xDeb) <= Math.abs(m.xf - xCre) ? -v : v });
      else ops.push({ date: d, lib: libl, montant: -v, signeInconnu: true });
    }
  }
  return ops;
}
async function lireReleve(file) {
  const nom = file.name.toLowerCase();
  if (/\.(ofx|qfx)$/.test(nom)) return lireOFX(await file.text());
  if (/\.pdf$/.test(nom) || file.type === "application/pdf") return lirePDFReleve(file);
  if (/\.(csv|txt)$/.test(nom)) { const t = await file.text(); if (/<OFX>|<STMTTRN>/i.test(t)) return lireOFX(t);
    const sep = (t.split("\n")[0].match(/;/g) || []).length >= (t.split("\n")[0].match(/,/g) || []).length ? ";" : ",";
    return lireTableauReleve(t.split(/\r?\n/).map((l) => l.split(sep).map((x) => x.replace(/^"|"$/g, "").trim()))); }
  const wb = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true });
  return wb.SheetNames.flatMap((sn) => lireTableauReleve(XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, defval: null, raw: true })));
}
const modeDeLibelle = (l) => /\b(CHQ|CHEQUE|CH[ÈE]QUE)\b/i.test(l) ? "Chèque" : /\b(PRLV|PRELEV|PR[ÉE]L[ÈE]VEMENT|PRL)\b/i.test(l) ? "Prélèvement" : /\b(CB|CARTE|PAIEMENT CARTE|FACT CB)\b/i.test(l) ? "Carte" : /\b(RETRAIT|ESPECES)\b/i.test(l) ? "Espèces" : "Virement";
const cleOp = (o) => `${o.date}|${Math.round(Math.abs(o.montant))}|${normFourn(o.lib).slice(0, 40)}`;
function proposerRapprochements(ops, factures) {
  const dejaVus = new Set(factures.flatMap((c) => (c.paiements || []).map((p) => p.releve).filter(Boolean)));
  const ouvertes = factures.filter((c) => !c.annulee && c.date).map((c) => ({ c, reste: Math.round(montantFacture(c) - payeAu(c)), cle: cleFourn(c.fournisseur),
    mots: normFourn(c.fournisseur).split(" ").filter((w) => w.length >= 4) })).filter((x) => x.reste > 1);
  const prises = new Set();
  const nomOk = (x, L) => (x.cle && x.cle !== "SANS FOURNISSEUR" && L.includes(x.cle)) || x.mots.some((w) => L.includes(w)) || (x.cle && L.replace(/ /g, "").includes(x.cle.replace(/ /g, "")));
  return ops.filter((o) => o.montant < 0).map((o) => {
    const amt = Math.round(Math.abs(o.montant)), L = " " + normFourn(o.lib) + " ", cle = cleOp(o);
    if (dejaVus.has(cle)) return { o, amt, cle, deja: true, choix: [] };
    const dispo = ouvertes.filter((x) => !prises.has(x.c.id) && x.c.date <= plAdd(o.date, 3));
    const memeNom = dispo.filter((x) => nomOk(x, L));
    const choix = [];
    memeNom.filter((x) => Math.abs(x.reste - amt) <= 1).sort((a, b) => echeanceDe(a.c).localeCompare(echeanceDe(b.c))).forEach((x) => choix.push({ fs: [x], sur: true }));
    if (!choix.length && memeNom.length > 1) {
      const parCle = {}; memeNom.forEach((x) => (parCle[x.cle] = parCle[x.cle] || []).push(x));
      Object.values(parCle).forEach((g) => { const n = Math.min(g.length, 16); g = g.sort((a, b) => a.c.date.localeCompare(b.c.date)).slice(0, n);
        for (let mask = 1; mask < 1 << n && choix.length < 3; mask++) { let s = 0; for (let i = 0; i < n; i++) if (mask & (1 << i)) s += g[i].reste;
          if (Math.abs(s - amt) <= 1 && (mask & (mask - 1))) choix.push({ fs: g.filter((_, i) => mask & (1 << i)), sur: true }); } });
    }
    if (!choix.length) { const memeNomUne = memeNom.filter((x) => x.reste > amt).sort((a, b) => a.c.date.localeCompare(b.c.date))[0]; if (memeNomUne) choix.push({ fs: [memeNomUne], partiel: true, sur: false }); }
    dispo.filter((x) => !memeNom.includes(x) && Math.abs(x.reste - amt) <= 1).slice(0, 4).forEach((x) => choix.push({ fs: [x], sur: false }));
    if (choix[0] && choix[0].sur) choix[0].fs.forEach((x) => prises.add(x.c.id));
    return { o, amt, cle, choix, coche: !!(choix[0] && choix[0].sur) };
  });
}
async function ouvrirRapprochement(socDefaut) {
  const socNom = (id) => (S.socs.find((x) => x.id === id) || {}).enseigne || ENSEIGNES[id] || id;
  const dlg = document.createElement("div"); dlg.className = "modal-fond";
  dlg.innerHTML = `<div class="panel modal" role="dialog" aria-label="Rapprochement bancaire" style="max-width:min(1100px,96vw);width:96vw"><h2>Rapprocher un relevé bancaire</h2>
    <p class="small muted" style="margin:0">Déposez le relevé de compte de la société (export Excel/CSV de la banque, fichier OFX, ou PDF du relevé). Chaque débit est comparé aux factures non payées : même montant et nom du fournisseur dans le libellé, ou plusieurs factures du même fournisseur dont le total correspond. Rien n'est enregistré avant votre validation.</p>
    <div class="form"><label>Société<select id="rb_soc">${S.socs.map((x) => `<option value="${esc(x.id)}" ${x.id === socDefaut ? "selected" : ""}>${esc(socNom(x.id))}</option>`).join("")}</select></label>
      <label>Relevé de compte<input type="file" id="rb_fic" accept=".csv,.txt,.xls,.xlsx,.ofx,.qfx,.pdf,application/pdf"></label></div>
    <div id="rb_res"></div><div class="row"><button class="primary" id="rb_ok" hidden>Enregistrer les paiements cochés</button><button id="rb_ko">Fermer</button></div></div>`;
  document.body.appendChild(dlg);
  const fermer = () => dlg.remove(); dlg.querySelector("#rb_ko").onclick = fermer;
  const res = dlg.querySelector("#rb_res"), ok = dlg.querySelector("#rb_ok"); let lignes = [], factures = [];
  dlg.querySelector("#rb_fic").onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return; const soc = dlg.querySelector("#rb_soc").value;
    res.innerHTML = `<p class="muted">Lecture du relevé…</p>`; ok.hidden = true;
    try {
      const [ops, q] = await Promise.all([lireReleve(f), S.db.collection("charges").where("societe", "==", soc).get()]);
      factures = q.docs.map((d) => ({ id: d.id, ...d.data() }));
      if (!ops.length) { res.innerHTML = `<p class="warn">Aucune opération lisible dans ce fichier. Essayez l'export Excel/CSV ou OFX de votre banque en ligne (plus fiable que le PDF).</p>`; return; }
      lignes = proposerRapprochements(ops, factures);
      const deb = ops.filter((o) => o.montant < 0), cre = ops.filter((o) => o.montant > 0), trouv = lignes.filter((l) => l.choix.length), dej = lignes.filter((l) => l.deja).length;
      const periode = ops.map((o) => o.date).sort();
      const libChoix = (ch) => ch.partiel ? `Acompte sur ${ch.fs[0].c.fournisseur} n° ${ch.fs[0].c.numero || "—"} du ${frDate(ch.fs[0].c.date)} (reste ${F(ch.fs[0].reste)} F)` : ch.fs.length > 1 ? `${ch.fs.length} factures ${ch.fs[0].c.fournisseur} : ${ch.fs.map((x) => `n° ${x.c.numero || "—"} (${F(x.reste)})`).join(", ")}` : `${ch.fs[0].c.fournisseur || "?"} · n° ${ch.fs[0].c.numero || "—"} du ${frDate(ch.fs[0].c.date)} · ${F(ch.fs[0].reste)} F${ch.sur ? "" : " (montant identique, nom non reconnu)"}`;
      res.innerHTML = `<p class="small" style="margin:0"><b>${ops.length} opérations</b> du ${frDate(periode[0])} au ${frDate(periode[periode.length - 1])} : ${deb.length} débits, ${cre.length} crédits (ignorés). <b>${trouv.length} débit(s) correspondent à des factures</b>${dej ? `, ${dej} déjà rapproché(s) lors d'un import précédent` : ""}. ${ops.some((o) => o.signeInconnu) ? '<span class="warn">Débit/crédit non identifiés dans ce PDF : vérifiez bien chaque ligne.</span>' : ""}</p>
        <div class="tbl-wrap" style="max-height:55vh;overflow:auto"><table><thead><tr><th></th><th>Date</th><th>Libellé du relevé</th><th class="num">Débit</th><th>Facture(s) à marquer payée(s)</th><th>Mode</th></tr></thead><tbody>
        ${lignes.map((l, i) => `<tr${l.deja ? ' class="muted"' : ""}><td>${l.choix.length && !l.deja ? `<input type="checkbox" data-rbc="${i}" ${l.coche ? "checked" : ""} aria-label="Rapprocher">` : ""}</td><td>${frDate(l.o.date)}</td><td class="small">${esc(l.o.lib)}</td><td class="num">${F(l.amt)}</td>
          <td class="small">${l.deja ? "déjà rapproché" : l.choix.length ? `<select data-rbs="${i}" style="max-width:420px">${l.choix.map((ch, k) => `<option value="${k}">${esc(libChoix(ch))}</option>`).join("")}</select>` : '<span class="muted">aucune facture correspondante</span>'}</td>
          <td class="small">${l.choix.length && !l.deja ? `<select data-rbm="${i}">${MODES_PAIEMENT.map((m) => `<option ${m === modeDeLibelle(l.o.lib) ? "selected" : ""}>${m}</option>`).join("")}</select>` : ""}</td></tr>`).join("")}
        </tbody></table></div>
        <p class="small muted" style="margin:0">Cochées d'office : correspondance sûre (montant et nom du fournisseur). Les autres propositions sont à vérifier avant de cocher. Les débits sans facture (salaires, loyers, frais bancaires…) peuvent signaler une facture pas encore déposée.</p>`;
      ok.hidden = !lignes.some((l) => l.choix.length && !l.deja);
    } catch (err) { res.innerHTML = `<p class="warn">Lecture impossible : ${esc(err.message || String(err))}</p>`; }
  };
  ok.onclick = async () => {
    const aFaire = [...res.querySelectorAll("[data-rbc]:checked")].map((cb) => { const i = Number(cb.dataset.rbc), l = lignes[i];
      return { l, ch: l.choix[Number(res.querySelector(`[data-rbs="${i}"]`).value)], mode: res.querySelector(`[data-rbm="${i}"]`).value }; });
    if (!aFaire.length) { toast("Cochez au moins une ligne."); return; }
    const parFacture = {};
    aFaire.forEach(({ l, ch, mode }) => { let restant = l.amt;
      ch.fs.forEach((x, k) => { const mt = k === ch.fs.length - 1 ? restant : Math.min(x.reste, restant); restant -= mt; if (mt <= 0) return;
        (parFacture[x.c.id] = parFacture[x.c.id] || { c: x.c, ps: [] }).ps.push({ le: l.o.date, montant: mt, mode, ref: l.o.lib.slice(0, 120), source: "releve", releve: l.cle, par: S.profil.nom || "", saisiLe: new Date().toISOString() }); }); });
    ok.disabled = true; ok.textContent = "Enregistrement…"; let n = 0;
    try {
      for (const { c, ps } of Object.values(parFacture)) {
        const paiements = [...(c.paiements || []), ...ps], payee = paiements.reduce((a, p) => a + num(p.montant), 0) >= montantFacture(c) - 1;
        await S.db.doc("charges/" + c.id).update({ paiements, payee }); n++;
      }
      toast(`${n} facture(s) mise(s) à jour à partir du relevé.`); fermer();
      S.gest = { caisse: {}, charges: {}, charge: {} }; S.dt.data = null; S.arch = null; render();
    } catch (err) { toast(`Enregistrement interrompu après ${n} facture(s) : ${err.message || err}`); ok.disabled = false; ok.textContent = "Enregistrer les paiements cochés"; }
  };
}

/* ---------- État de gestion pour la banque : historique 3/6 mois + projection, imprimable ---------- */
const moisDecaleR = (m, n) => { const [y, mm] = m.split("-").map(Number); return new Date(Date.UTC(y, mm - 1 + n, 1)).toISOString().slice(0, 7); };
const moisCourt = (m) => { const [y, mm] = m.split("-"); return ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."][Number(mm) - 1] + " " + y.slice(2); };
async function chargerRapport(soc, mois) {
  const id = soc.id, g = (c, k) => S.db.doc(`${c}/${k}`).get().then((d) => (d.exists ? d.data() : null)).catch(() => null);
  const [charges, ...par] = await Promise.all([
    S.db.collection("charges").where("societe", "==", id).get().then((q) => q.docs.map((d) => ({ id: d.id, ...d.data() }))).catch(() => []),
    ...mois.map((m) => Promise.all([g("caisse", `${id}_${m}`), g("clotures", `${id}_${m}`), g("documents", `hist_${id}_${m}`), g("saisies", `${id}_${m}`), g("ajustements", `${id}_${m}`)]))]);
  const out = {}; mois.forEach((m, i) => { const [caisse, clo, hist, saisie, ajust] = par[i]; out[m] = { caisse, clo, hist, saisie, ajust }; });
  return { charges: charges.filter((c) => !c.annulee), mois: out };
}
function masseDuMois(soc, m, d) {
  if (soc.horsPaie || num(soc.masseManuelle)) return { v: num(soc.masseManuelle), src: "montant mensuel saisi", est: false };
  if (d.clo && d.clo.bulletins) return { v: d.clo.bulletins.reduce((a, x) => a + (x.b.cout || 0), 0), src: "paie clôturée" };
  const deb = m + "-01", fin = finMoisDe(m);
  const sals = (S.salaries || []).filter((s) => s.societe === soc.id && s.statut !== "futur" && !(s.statut === "archive" && !s.sortie) && (!s.entree || s.entree <= fin) && (!s.sortie || s.sortie >= deb));
  const calc = () => sals.reduce((a, s) => {
    const sv = (d.saisie && d.saisie.variables) || {}, noms = (s.planningNoms && s.planningNoms.length ? s.planningNoms : [s.prenom]).map(PAIE.normNom);
    let repas = 0, acompte = 0; for (const k of noms) if (sv[k]) { repas += Number(sv[k].repas) || 0; acompte += Number(sv[k].acompte) || 0; }
    const plan = d.saisie && d.saisie.planning ? PAIE.planPour(d.saisie.planning, s.planningNoms && s.planningNoms.length ? s.planningNoms : [s.prenom]) : null;
    try { const b = PAIE.calcul(soc, s, plan, { repas, acompte, ...((d.ajust && d.ajust.par && d.ajust.par[s.id]) || {}) }, m); return { cout: a.cout + (b.cout || 0), brut: a.brut + (b.brut || 0) }; } catch (e) { return a; }
  }, { cout: 0, brut: 0 });
  if (d.hist && d.hist.lignes) {
    const brut = Object.values(d.hist.lignes).reduce((a, l) => a + num(l.brut), 0), c = calc(), ratio = c.brut ? c.cout / c.brut : 1.4;
    return { v: brut * ratio, src: "bulletins de l'ancien prestataire (charges patronales estimées)", est: true };
  }
  const c = calc(); return { v: c.cout, src: d.saisie ? "paie calculée (mois non clôturé)" : "salaires de base (pas de planning saisi)", est: !d.saisie };
}
function chiffresMois(soc, m, d, charges) {
  const jours = (d.caisse && d.caisse.jours) || {}, tgc = num(soc.tauxTGC);
  let ttc = 0, ht = 0, tickets = 0, nj = 0;
  Object.entries(jours).forEach(([j, x]) => { if (j.slice(0, 7) !== m) return; const t = num(x.ttc), h = num(x.ht) || (t && tgc ? t / (1 + tgc / 100) : t); if (t || h) nj++; ttc += t || h; ht += h; tickets += num(x.tickets); });
  const deb = m + "-01", fin = finMoisDe(m), auj = jourLocal(), complet = fin < auj;
  const achats = charges.filter((c) => catVariable(c.categorie) && (c.date || "").slice(0, 7) === m).reduce((a, c) => a + num(c.ht), 0);
  const autres = charges.filter((c) => !catVariable(c.categorie)).reduce((a, c) => {
    const pd = c.periodeDebut || (c.date || deb).slice(0, 7) + "-01", pf = c.periodeFin || finMoisDe((c.date || deb).slice(0, 7));
    const o1 = pd > deb ? pd : deb, o2 = pf < fin ? pf : fin; return o2 >= o1 ? a + num(c.ht) * nbJours(o1, o2) / nbJours(pd, pf) : a; }, 0);
  const tauxTheo = num(soc.tauxMatiere) || 30, reel = complet && achats > 0 && ht > 0 && achats / ht > 0.15;
  const mat = reel ? achats : ht * tauxTheo / 100;
  const fixes = (soc.chargesFixes || []).filter((x) => num(x.montant)).map((x) => ({ lib: x.lib || catLib(x.cat), v: num(x.montant) }));
  const red = ht * num(soc.redevancePct) / 100, ms = masseDuMois(soc, m, d);
  const totFixes = fixes.reduce((a, x) => a + x.v, 0), res = ht - mat - red - ms.v - totFixes - autres;
  return { m, ttc, ht, tickets, nj, complet, mat, matReel: reel, tauxMat: ht ? mat / ht * 100 : tauxTheo, red, ms, fixes, totFixes, autres, res };
}
function projeter(soc, hist, h) {
  const base = hist.slice(-3), n = base.length || 1, moy = (k) => base.reduce((a, x) => a + x[k], 0) / n;
  const caBase = moy("ht"), out = []; let dernier = hist[hist.length - 1].m;
  for (let i = 1; i <= h.nb; i++) {
    const m = moisDecaleR(dernier, i), ht = caBase * Math.pow(1 + h.croissance / 100, i);
    const mat = ht * h.tauxMat / 100, red = ht * num(soc.redevancePct) / 100;
    const fixes = (soc.chargesFixes || []).filter((x) => num(x.montant)).map((x) => ({ lib: x.lib || catLib(x.cat), v: num(x.montant) }));
    if (h.nouvMt) fixes.push({ lib: h.nouvLib || "Nouvelle charge", v: h.nouvMt });
    const totFixes = fixes.reduce((a, x) => a + x.v, 0);
    out.push({ m, proj: true, ht, ttc: ht * (1 + num(soc.tauxTGC) / 100), tickets: 0, mat, red, ms: { v: h.masse }, fixes, totFixes, autres: h.autres, res: ht - mat - red - h.masse - totFixes - h.autres, tauxMat: h.tauxMat });
  }
  return out;
}
function htmlRapport(soc, hist, proj, h) {
  const tous = [...hist, ...proj], nomS = `${soc.forme ? soc.forme + " " : ""}${soc.nom}`, ens = soc.enseigne || ENSEIGNES[soc.id] || "";
  const f = (x) => F(Math.round(x)), pct = (x) => (Number.isFinite(x) ? x.toFixed(1).replace(".", ",") + " %" : "—");
  const somme = (L, k) => L.reduce((a, x) => a + (typeof k === "function" ? k(x) : x[k]), 0);
  const libsFixes = [...new Set(tous.flatMap((x) => x.fixes.map((y) => y.lib)))];
  const ligne = (lib, get, opt = {}) => `<tr class="${opt.cls || ""}"><td>${lib}</td>${tous.map((x) => `<td class="n ${x.proj ? "p" : ""}">${get(x)}</td>`).join("")}<td class="n t">${opt.tot !== undefined ? opt.tot : ""}</td></tr>`;
  const caH = somme(hist, "ht"), resH = somme(hist, "res"), nH = hist.length;
  const evol = hist.length > 1 && hist[0].ht ? (hist[hist.length - 1].ht / hist[0].ht - 1) * 100 : NaN;
  // graphique
  const W = 680, H = 210, pad = 34, bw = (W - pad) / tous.length, max = Math.max(1, ...tous.map((x) => x.ht), ...tous.map((x) => x.res)), minR = Math.min(0, ...tous.map((x) => x.res));
  const y = (v) => H - 24 - (v - minR) / (max - minR) * (H - 44), yr = y;
  const svg = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="CA HT et résultat par mois">
    <defs><pattern id="hach" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="#d9eef0"/><line x1="0" y1="0" x2="0" y2="6" stroke="#0b6e78" stroke-width="2"/></pattern></defs>
    ${(minR < 0 ? [minR / max, 0, 0.5, 1] : [0, 0.5, 1]).map((r) => `<line x1="${pad}" x2="${W}" y1="${y(max * r)}" y2="${y(max * r)}" stroke="${r === 0 ? "#9fb3b8" : "#e3e6e8"}"/><text x="${pad - 4}" y="${y(max * r) + 3}" font-size="9" text-anchor="end" fill="#667">${F(Math.round(max * r / 1000))}k</text>`).join("")}
    ${tous.map((x, i) => `<rect x="${pad + i * bw + bw * 0.18}" y="${y(x.ht)}" width="${bw * 0.64}" height="${Math.max(0, y(0) - y(x.ht))}" fill="${x.proj ? "url(#hach)" : "#0b6e78"}" rx="2"><title>${moisCourt(x.m)} : CA HT ${f(x.ht)} F</title></rect>
      <text x="${pad + i * bw + bw / 2}" y="${H - 8}" font-size="10" text-anchor="middle" fill="#334">${moisCourt(x.m)}</text>`).join("")}
    <polyline points="${tous.map((x, i) => `${pad + i * bw + bw / 2},${yr(x.res)}`).join(" ")}" fill="none" stroke="#d4882a" stroke-width="2.2"/>
    ${tous.map((x, i) => `<circle cx="${pad + i * bw + bw / 2}" cy="${yr(x.res)}" r="3.2" fill="${x.res >= 0 ? "#2f8f5b" : "#c0392b"}"><title>${moisCourt(x.m)} : résultat ${f(x.res)} F</title></circle>`).join("")}
  </svg>
  <div class="leg"><span><i style="background:#0b6e78"></i>CA HT réalisé</span>${proj.length ? `<span><i style="background:url(#hach);background:repeating-linear-gradient(45deg,#d9eef0 0 3px,#0b6e78 3px 5px)"></i>CA HT projeté</span>` : ""}<span><i style="background:#d4882a;height:3px"></i>Résultat de gestion</span></div>`;
  const notesEst = [];
  if (hist.some((x) => !x.matReel)) notesEst.push(`Coût matière estimé à ${num(soc.tauxMatiere) || 30} % du CA HT lorsque les factures d'achat du mois ne sont pas toutes saisies (mois marqués *).`);
  if (hist.some((x) => x.ms.est)) notesEst.push("Masse salariale estimée pour certains mois (bulletins de l'ancien prestataire ou salaires de base), marquée †.");
  if (!num(soc.tauxTGC)) notesEst.push("Taux de TGC non renseigné : le CA HT est assimilé au CA TTC.");
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>État de gestion ${esc(nomS)} ${moisCourt(hist[0].m)}–${moisCourt(tous[tous.length - 1].m)}</title>
  <style>
    @page{size:A4 landscape;margin:12mm}*{box-sizing:border-box}body{font:11px/1.35 system-ui,-apple-system,"Segoe UI",sans-serif;color:#1d2327;margin:0;padding:18px;background:#fff}
    .bar{position:sticky;top:0;background:#0b6e78;color:#fff;padding:10px 14px;margin:-18px -18px 16px;display:flex;gap:12px;align-items:center}.bar button{font:inherit;padding:7px 14px;border:0;border-radius:6px;background:#fff;color:#0b6e78;font-weight:600;cursor:pointer}
    header{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #0b6e78;padding-bottom:8px;margin-bottom:12px}h1{font-size:19px;margin:0;color:#0b6e78}h2{font-size:13px;margin:16px 0 6px;color:#0b6e78;text-transform:uppercase;letter-spacing:.04em}
    .id{font-size:10.5px;color:#556;text-align:right}.kp{display:grid;grid-template-columns:repeat(5,1fr);gap:8px;margin:8px 0 4px}.kp div{border:1px solid #dde3e6;border-radius:6px;padding:8px}.kp b{display:block;font-size:15px}.kp span{color:#667;font-size:10px}
    table{border-collapse:collapse;width:100%;font-size:10.5px}th,td{padding:4px 6px;border-bottom:1px solid #e6eaec}th{background:#f1f5f6;text-align:right;font-weight:600}th:first-child,td:first-child{text-align:left}
    td.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}td.p,th.p{background:#f3fafb;color:#2c4f55}td.t{font-weight:600;background:#fafbfb}tr.st td{font-weight:700;border-top:1.5px solid #9fb3b8}tr.sub td:first-child{padding-left:16px;color:#556}
    tr.res td{font-weight:700;font-size:11.5px;background:#eef6f7}.neg{color:#b33a2b}.pos{color:#24734a}.leg{display:flex;gap:16px;font-size:10px;color:#556;margin-top:2px}.leg i{display:inline-block;width:14px;height:9px;margin-right:4px;vertical-align:middle}
    .hyp{display:grid;grid-template-columns:repeat(3,1fr);gap:4px 16px;font-size:10.5px}.notes{font-size:9.5px;color:#667;margin-top:10px}.sign{margin-top:18px;display:flex;justify-content:flex-end;font-size:10.5px}
    @media print{.bar{display:none}body{padding:0}.page{break-inside:avoid}}
  </style></head><body>
  <div class="bar"><button onclick="window.print()">Imprimer / Enregistrer en PDF</button><span>Astuce : choisissez « Enregistrer au format PDF » pour l'envoyer par e-mail à la banque.</span></div>
  <header><div><h1>État de gestion${proj.length ? " et prévisionnel" : ""}</h1><div style="font-size:13px;font-weight:600">${esc(nomS)}${ens ? " — " + esc(ens) : ""}</div>
    <div style="color:#556">Période réalisée : ${moisLib(hist[0].m).toLowerCase()} à ${moisLib(hist[hist.length - 1].m).toLowerCase()}${proj.length ? ` · projection : ${moisLib(proj[0].m).toLowerCase()} à ${moisLib(proj[proj.length - 1].m).toLowerCase()}` : ""}</div></div>
    <div class="id">${soc.ridet ? "RIDET " + esc(soc.ridet) + "<br>" : ""}${soc.adresse ? esc(soc.adresse).replace(/\n/g, "<br>") + "<br>" : ""}Établi le ${frDate(jourLocal())}</div></header>
  <div class="kp">
    <div><span>CA HT réalisé (${nH} mois)</span><b>${f(caH)} F</b></div>
    <div><span>CA HT moyen mensuel</span><b>${f(caH / nH)} F</b></div>
    <div><span>Évolution du CA sur la période</span><b class="${evol >= 0 ? "pos" : "neg"}">${Number.isFinite(evol) ? (evol >= 0 ? "+" : "") + pct(evol) : "—"}</b></div>
    <div><span>Résultat de gestion cumulé</span><b class="${resH >= 0 ? "pos" : "neg"}">${f(resH)} F</b></div>
    <div><span>Marge de gestion</span><b class="${resH >= 0 ? "pos" : "neg"}">${caH ? pct(resH / caH * 100) : "—"}</b></div>
  </div>
  <div class="page">${svg}</div>
  <h2>Compte de résultat de gestion mensuel (F CFP)</h2>
  <table><thead><tr><th></th>${tous.map((x) => `<th class="${x.proj ? "p" : ""}">${moisCourt(x.m)}${x.proj ? "<br><small>prévision</small>" : !x.complet ? "<br><small>en cours</small>" : ""}</th>`).join("")}<th>Total réalisé</th></tr></thead><tbody>
    ${ligne("Chiffre d'affaires TTC", (x) => f(x.ttc), { tot: f(somme(hist, "ttc")) })}
    ${ligne("<b>Chiffre d'affaires HT</b>", (x) => `<b>${f(x.ht)}</b>`, { tot: f(caH), cls: "st" })}
    ${hist.some((x) => x.tickets) ? ligne("Nombre de commandes", (x) => (x.proj ? "" : F(x.tickets)), { tot: F(somme(hist, "tickets")), cls: "sub" }) + ligne("Panier moyen TTC", (x) => (x.proj || !x.tickets ? "" : f(x.ttc / x.tickets)), { cls: "sub" }) : ""}
    ${ligne("Achats de matières", (x) => `${f(x.mat)}${!x.proj && !x.matReel ? "*" : ""}`, { tot: f(somme(hist, "mat")) })}
    ${ligne("&nbsp;&nbsp;en % du CA HT", (x) => pct(x.tauxMat), { cls: "sub" })}
    ${num(soc.redevancePct) ? ligne("Redevance de franchise", (x) => f(x.red), { tot: f(somme(hist, "red")) }) : ""}
    ${ligne("<b>Marge brute</b>", (x) => `<b>${f(x.ht - x.mat - x.red)}</b>`, { tot: f(somme(hist, (x) => x.ht - x.mat - x.red)), cls: "st" })}
    ${ligne("Personnel (coût employeur)", (x) => `${f(x.ms.v)}${x.ms.est ? "†" : ""}`, { tot: f(somme(hist, (x) => x.ms.v)) })}
    ${ligne("&nbsp;&nbsp;en % du CA HT", (x) => (x.ht ? pct(x.ms.v / x.ht * 100) : "—"), { cls: "sub" })}
    ${libsFixes.map((l) => ligne(esc(l), (x) => { const v = x.fixes.filter((y) => y.lib === l).reduce((a, y) => a + y.v, 0); return v ? f(v) : "—"; }, { tot: f(somme(hist, (x) => x.fixes.filter((y) => y.lib === l).reduce((a, y) => a + y.v, 0))), cls: "sub" })).join("")}
    ${ligne("Autres charges (factures)", (x) => f(x.autres), { tot: f(somme(hist, "autres")) })}
    ${ligne("Résultat de gestion", (x) => `<span class="${x.res >= 0 ? "pos" : "neg"}">${f(x.res)}</span>`, { tot: `<span class="${resH >= 0 ? "pos" : "neg"}">${f(resH)}</span>`, cls: "res" })}
    ${ligne("&nbsp;&nbsp;marge en % du CA HT", (x) => (x.ht ? pct(x.res / x.ht * 100) : "—"), { tot: caH ? pct(resH / caH * 100) : "", cls: "sub" })}
  </tbody></table>
  ${proj.length ? `<h2>Hypothèses de la projection</h2><div class="hyp">
    <div>Base : moyenne des ${Math.min(3, hist.length)} derniers mois réalisés (CA HT ${f(somme(hist.slice(-3), "ht") / Math.min(3, hist.length))} F/mois)</div>
    <div>Évolution du CA : ${h.croissance >= 0 ? "+" : ""}${String(h.croissance).replace(".", ",")} % par mois</div>
    <div>Coût matière : ${String(h.tauxMat).replace(".", ",")} % du CA HT</div>
    <div>Personnel : ${f(h.masse)} F par mois</div>
    <div>Autres charges : ${f(h.autres)} F par mois</div>
    ${h.nouvMt ? `<div>${esc(h.nouvLib || "Nouvelle charge")} : ${f(h.nouvMt)} F par mois</div>` : ""}
  </div>` : ""}
  ${h.commentaire ? `<h2>Commentaire</h2><p style="white-space:pre-wrap;margin:0">${esc(h.commentaire)}</p>` : ""}
  <div class="notes"><b>Méthode.</b> CA issu du logiciel de caisse${soc.caisse ? ` (${esc(soc.caisse)})` : ""}, relevé quotidiennement ; personnel issu du logiciel de paie (coût employeur, charges patronales comprises) ; charges fixes mensuelles déclarées ; autres charges issues des factures enregistrées, réparties sur leur période. Le résultat de gestion est un indicateur de pilotage avant amortissements, frais financiers et impôts ; les échéances de crédit éventuellement incluses dans les charges fixes comprennent le capital remboursé. Il ne remplace pas les comptes établis par l'expert-comptable.${notesEst.length ? "<br>" + notesEst.join("<br>") : ""}</div>
  <div class="sign"><div>Pour ${esc(nomS)},<br>${esc(soc.representant || "Le gérant")}${soc.qualiteRep ? ", " + esc(soc.qualiteRep) : ""}</div></div>
  </body></html>`;
}
function ouvrirRapportBanque() {
  const soc = socDoc(); if (!soc) return;
  const auj = jourLocal(), moisCourant = auj.slice(0, 7);
  const dlg = document.createElement("div"); dlg.className = "modal-fond";
  dlg.innerHTML = `<div class="panel modal" role="dialog" aria-label="État de gestion pour la banque" style="max-width:640px"><h2>État de gestion pour la banque · ${esc(soc.enseigne || ENSEIGNES[soc.id] || soc.nom)}</h2>
    <div class="form">
      <label>Période réalisée<select id="rb_nb"><option value="3">3 derniers mois</option><option value="6" selected>6 derniers mois</option><option value="12">12 derniers mois</option></select></label>
      <label>Jusqu'au mois de<select id="rb_fin">${[0, 1, 2, 3].map((i) => { const m = moisDecaleR(moisCourant, -i); return `<option value="${m}" ${i === 1 ? "selected" : ""}>${moisLib(m).toLowerCase()}${i === 0 ? " (en cours)" : ""}</option>`; }).join("")}</select></label>
      <label>Projection<select id="rb_proj"><option value="0">Aucune</option><option value="3" selected>3 mois</option><option value="6">6 mois</option></select></label>
    </div>
    <p class="small muted" style="margin:0" id="rb_etat">Chargement des données…</p>
    <div id="rb_hyp" style="display:none"><h3 style="margin:6px 0">Hypothèses de projection</h3><div class="form">
      <label>Évolution du CA (% par mois)<input id="rb_cr" type="number" step="0.5" value="0"></label>
      <label>Coût matière (% du CA HT)<input id="rb_tm" type="number" step="0.5"></label>
      <label>Personnel par mois (F)<input id="rb_ms" class="mt" inputmode="numeric"></label>
      <label>Autres charges par mois (F)<input id="rb_au" class="mt" inputmode="numeric"></label>
      <label>Nouvelle charge (ex. échéance du prêt demandé)<input id="rb_nl" placeholder="libellé"></label>
      <label>Montant mensuel (F)<input id="rb_nm" class="mt" inputmode="numeric" placeholder="0"></label>
    </div></div>
    <label class="small" style="display:block;margin-top:6px">Commentaire à joindre (facultatif)<textarea id="rb_com" rows="2" style="width:100%" placeholder="ex. ouverture de Koutio en septembre, travaux prévus…"></textarea></label>
    <div id="rb_apercu" class="small" style="margin-top:6px"></div>
    <div class="row"><button class="primary" id="rb_go" disabled>Aperçu et impression</button><button id="rb_ko">Fermer</button></div></div>`;
  document.body.appendChild(dlg);
  const fermer = () => dlg.remove(); dlg.querySelector("#rb_ko").onclick = fermer; dlg.onclick = (e) => { if (e.target === dlg) fermer(); };
  const q = (s) => dlg.querySelector(s); let data = null, histCache = null, defaut = null;
  const recharger = async () => {
    const nb = Number(q("#rb_nb").value), fin = q("#rb_fin").value, mois = Array.from({ length: nb }, (_, i) => moisDecaleR(fin, i - nb + 1));
    q("#rb_go").disabled = true; q("#rb_etat").textContent = "Chargement des données…";
    try { data = await chargerRapport(soc, mois); } catch (e) { q("#rb_etat").textContent = "Lecture impossible : " + (e.message || e); return; }
    histCache = mois.map((m) => chiffresMois(soc, m, data.mois[m], data.charges)).filter((x, i, a) => x.ht || a.slice(0, i).some((y) => y.ht));
    if (!histCache.length) { q("#rb_etat").textContent = "Aucun chiffre d'affaires enregistré sur cette période."; return; }
    const b = histCache.slice(-3), n = b.length;
    defaut = { tauxMat: Math.round(b.reduce((a, x) => a + x.tauxMat, 0) / n * 10) / 10, masse: Math.round(b.reduce((a, x) => a + x.ms.v, 0) / n), autres: Math.round(b.reduce((a, x) => a + x.autres, 0) / n) };
    q("#rb_tm").value = defaut.tauxMat; q("#rb_ms").value = fmtMt(defaut.masse); q("#rb_au").value = fmtMt(defaut.autres);
    q("#rb_etat").textContent = `${histCache.length} mois de données trouvés (${moisCourt(histCache[0].m)} → ${moisCourt(histCache[histCache.length - 1].m)}).`;
    q("#rb_go").disabled = false; majHyp();
  };
  const hyp = () => ({ nb: Number(q("#rb_proj").value), croissance: num(q("#rb_cr").value), tauxMat: num(q("#rb_tm").value), masse: num(q("#rb_ms").value), autres: num(q("#rb_au").value), nouvLib: q("#rb_nl").value.trim(), nouvMt: num(q("#rb_nm").value), commentaire: q("#rb_com").value.trim() });
  const majHyp = () => {
    q("#rb_hyp").style.display = Number(q("#rb_proj").value) ? "" : "none";
    if (!histCache) return; const h = hyp(), pr = h.nb ? projeter(soc, histCache, h) : [];
    const resH = histCache.reduce((a, x) => a + x.res, 0), resP = pr.reduce((a, x) => a + x.res, 0);
    q("#rb_apercu").innerHTML = `Réalisé : CA HT ${F(Math.round(histCache.reduce((a, x) => a + x.ht, 0)))} F, résultat <b class="${resH >= 0 ? "pos" : "neg"}">${F(Math.round(resH))} F</b>${pr.length ? ` · Projection ${pr.length} mois : CA HT ${F(Math.round(pr.reduce((a, x) => a + x.ht, 0)))} F, résultat <b class="${resP >= 0 ? "pos" : "neg"}">${F(Math.round(resP))} F</b>` : ""}`;
  };
  ["#rb_nb", "#rb_fin"].forEach((s) => (q(s).onchange = recharger));
  ["#rb_proj", "#rb_cr", "#rb_tm", "#rb_ms", "#rb_au", "#rb_nm"].forEach((s) => (q(s).oninput = q(s).onchange = majHyp));
  q("#rb_go").onclick = () => {
    const h = hyp(), pr = h.nb ? projeter(soc, histCache, h) : [];
    const w = window.open("", "_blank"); if (!w) { toast("Autorisez l'ouverture de fenêtres pour imprimer."); return; }
    w.document.write(htmlRapport(soc, histCache, pr, h)); w.document.close();
  };
  recharger();
}

/* Détection d'une nouvelle version publiée : bandeau « Mettre à jour » */
(function surveillerVersion() {
  const cur = ((document.querySelector('script[src*="app.js?v="]') || {}).src || "").split("v=")[1]; if (!cur) return;
  const verifier = async () => { try { const r = await fetch(`index.html?t=${Date.now()}`, { cache: "no-store" }); const t = await r.text(); const m = t.match(/app\.js\?v=([0-9a-z]+)/);
    if (m && m[1] !== cur && !document.getElementById("majDispo")) { const d = document.createElement("div"); d.id = "majDispo";
      d.style.cssText = "position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:9999;background:#1d1d1b;color:#fff;padding:10px 14px;border-radius:10px;box-shadow:0 4px 18px rgba(0,0,0,.3);display:flex;gap:12px;align-items:center;font-size:14px";
      d.innerHTML = 'Une nouvelle version du logiciel est disponible. <button style="background:#f2c230;color:#111;border:0;border-radius:6px;padding:6px 12px;font-weight:600;cursor:pointer">Mettre à jour</button>';
      d.querySelector("button").onclick = () => { location.href = location.pathname + "?maj=" + m[1]; }; document.body.appendChild(d); } } catch (e) { /* hors ligne */ } };
  setTimeout(verifier, 5000); setInterval(verifier, 3 * 60 * 1000); document.addEventListener("visibilitychange", () => { if (!document.hidden) verifier(); });
})();
if (!window.supabase || !window.SUPABASE_URL || /REMPLACER/.test(window.SUPABASE_URL + window.SUPABASE_ANON_KEY)) {
  ecran(`<h2>Site non configuré</h2><p style="margin:0">Le site n'est pas encore relié à sa base de données. Complétez le fichier <b>supabase-config.js</b> (guide, étape 4).</p>`);
} else {
  S.sb = supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
  S.db = SUPADB.create(S.sb);
  let recuperation = false;
  S.sb.auth.onAuthStateChange((event, session) => {
    setTimeout(() => {
      if (event === "PASSWORD_RECOVERY") { recuperation = true; ecranNouveauMdp("Choisir un nouveau mot de passe"); return; }
      if (recuperation && event !== "USER_UPDATED" && event !== "SIGNED_OUT") return;
      if (event === "USER_UPDATED") { recuperation = false; return; }
      if (event === "TOKEN_REFRESHED") return;
      if (!session) { arreterAbonnements(); S.profil = null; S.admin = false; S.sessionUid = null; S.socs = []; S.salaries = []; S.soc = null; ecranConnexion(); return; }
      if (!S.boot) demarrerSession(session.user);
    }, 0);
  });
}

})();
