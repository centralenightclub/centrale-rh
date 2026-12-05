/* Centrale RH — Administration. Toute la logique de paie et de contrôle réseau est côté Supabase (schema.sql). */
(function () {
  const CFG = window.CENTRALE_CONFIG || {};
  if (!window.supabase || !CFG.SUPABASE_URL || CFG.SUPABASE_URL.includes("VOTRE")) {
    document.getElementById("lg").innerHTML = '<div class="lgb"><h2>Configuration manquante</h2><p>Renseignez <b>config.js</b> (URL et clé anon Supabase).</p></div>';
    return;
  }
  const sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY);
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const F = (n) => Math.round(+n || 0).toLocaleString("fr-FR");
  const t5 = (t) => (t ? String(t).slice(0, 5) : "");
  const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
  const JN = ["Dim", "Lun", "Mar", "Mer", "Jeu", "Ven", "Sam"], JORDER = [4, 5, 6, 0, 1, 2, 3];
  const moisLabel = (m) => MOIS[+m.slice(5, 7) - 1] + " " + m.slice(0, 4);
  const S = { tab: "dash", mois: "", jour: "", emps: [], fonctions: [], params: null, paie: [], sel: 0, amt: false, att: true, timer: null };

  const IC = {
    home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.5 3.2-5.5 6.5-5.5s5.9 2 6.5 5.5"/><path d="M16 4.5a3.5 3.5 0 010 7M18 14.8c2 .6 3.3 2.4 3.7 5.2"/>',
    pin: '<path d="M12 21s7-6.2 7-11.5a7 7 0 10-14 0C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
    cal: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
    file: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h7"/>',
    pen: '<path d="M4 20l1-4L16.5 4.5a2.1 2.1 0 013 3L8 19z"/><path d="M13.5 7.5l3 3"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    wallet: '<path d="M4 7h15a1 1 0 011 1v11a1 1 0 01-1 1H5a2 2 0 01-2-2V6a2 2 0 012-2h12"/><circle cx="16" cy="13.5" r="1.2"/>',
    alert: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.01"/>',
  };
  const ic = (n) => '<svg viewBox="0 0 24 24">' + IC[n] + "</svg>";
  const NAV = [["dash", "home", "Accueil"], ["emp", "users", "Employés"], ["pt", "pin", "Pointage"], ["pre", "cal", "Présences"], ["bul", "file", "Bulletins"], ["eme", "pen", "Émargement"], ["prm", "gear", "Réglages"]];
  const TITLES = {
    dash: ["Bonjour 👋", "Voici un aperçu de votre journée"], emp: ["Employés", "Équipe, comptes, congés et primes"],
    pt: ["Pointage", "Arrivées et départs en temps réel"], pre: ["Présences", "Absences, retards et congés du mois"],
    bul: ["Bulletins de paie", "Aperçu, clôture et impression"], eme: ["Fiche d’émargement", "Règlement en espèces"],
    prm: ["Réglages", "Horaires par fonction, réseau Wi-Fi, administrateurs"],
  };

  /* ---------- utilitaires UI ---------- */
  function ask(msg, ok) {
    const o = document.createElement("div"); o.id = "md";
    o.innerHTML = '<div class="mb"><p></p><div>' + (ok ? '<button class="btn" id="mn">Annuler</button>' : "") + '<button class="btn p" id="my">' + (ok ? "Confirmer" : "OK") + "</button></div></div>";
    o.querySelector("p").textContent = msg; document.body.appendChild(o);
    const c = () => o.remove();
    o.querySelector("#my").onclick = () => { c(); if (ok) ok(); };
    if (ok) o.querySelector("#mn").onclick = c;
    o.onclick = (e) => { if (e.target === o) c(); };
  }
  const run = async (q) => { const r = await q; if (r.error) { ask("Erreur : " + r.error.message); throw r.error; } return r.data; };

  /* Formulaire modal générique. champs : {n,l,t,opts,def,hint,req,inherit} */
  function formModal(title, fields, vals, onSave, saveLabel, extra) {
    vals = vals || {};
    const o = document.createElement("div"); o.id = "md";
    const t5on = (f, v) => (f.t === "time" ? t5(v) : v);
    const inp = (f) => {
      const v = vals[f.n] != null ? vals[f.n] : f.def != null ? f.def : "";
      if (f.t === "select") return '<select name="' + f.n + '">' + f.opts.map((x) => '<option value="' + esc(x[0]) + '"' + (String(v) === String(x[0]) ? " selected" : "") + ">" + esc(x[1]) + "</option>").join("") + "</select>";
      if (f.t === "days") { const cur = vals[f.n] || f.def || []; return '<div class="jr fl" style="flex-direction:row">' + JORDER.map((d) => '<label><input type="checkbox" data-d="' + d + '"' + (cur.includes(d) ? " checked" : "") + ">" + JN[d] + "</label>").join("") + "</div>"; }
      return '<input name="' + f.n + '" type="' + (f.t || "text") + '" value="' + esc(t5on(f, v)) + '"' + (f.step ? ' step="' + f.step + '"' : "") + (f.req ? " required" : "") + (f.ro ? " readonly" : "") + (f.ph ? ' placeholder="' + esc(f.ph) + '"' : "") + (f.min != null ? ' min="' + f.min + '"' : "") + ">";
    };
    o.innerHTML = '<div class="mb2" style="max-height:92vh;overflow:auto"><form><h2>' + esc(title) + "</h2>" +
      fields.map((f) => '<div class="fl"><span>' + esc(f.l) + "</span>" + inp(f) + (f.hint ? '<small class="mu">' + f.hint + "</small>" : "") + "</div>").join("") +
      '<div class="acts">' + (extra ? '<button type="button" class="btn d" id="fe">' + esc(extra.label) + '</button><span class="sp"></span>' : "") + '<button type="button" class="btn" id="fc">Annuler</button><button class="btn p" type="submit">' + (saveLabel || "Enregistrer") + "</button></div></form></div>";
    document.body.appendChild(o);
    const close = () => o.remove();
    $("#fc", o).onclick = close;
    if (extra) $("#fe", o).onclick = async () => { try { await extra.fn(); close(); } catch (er) { /* erreur déjà affichée */ } };
    $("form", o).onsubmit = async (e) => {
      e.preventDefault();
      const out = {};
      fields.forEach((f) => {
        if (f.t === "days") {
          const l = [...o.querySelectorAll("[data-d]")].filter((x) => x.checked).map((x) => +x.dataset.d).sort();
          const same = f.inherit && JSON.stringify(l) === JSON.stringify([...f.inherit].sort());
          out[f.n] = !l.length || same ? null : l; return;
        }
        let v = o.querySelector('[name="' + f.n + '"]').value;
        if (v === "") v = null; else if (f.t === "number" || f.n === "fonction_id") v = +v;
        out[f.n] = v;
      });
      try { await onSave(out); close(); } catch (er) { /* erreur déjà affichée */ }
    };
    const first = o.querySelector("input:not([readonly]),select"); if (first) first.focus();
  }

  /* ---------- données ---------- */
  const fn = (id) => S.fonctions.find((f) => f.id == id) || {};
  const nz = (a) => (a && a.length ? a : null);
  function horaire(e) {
    const f = fn(e.fonction_id), p = S.params;
    return { debut: t5(e.heure_arrivee || f.heure_arrivee || p.heure_arrivee), fin: t5(e.heure_depart || f.heure_depart || p.heure_depart), jours: nz(e.jours) || nz(f.jours) || p.jours };
  }
  async function loadBase() {
    const [emps, fonctions, params, etat] = await Promise.all([
      run(sb.from("rh_employes").select("*").order("nom")),
      run(sb.from("rh_fonctions").select("*").order("nom")),
      run(sb.from("rh_parametres").select("*").eq("id", 1).single()),
      run(sb.rpc("rh_etat")),
    ]);
    S.emps = emps; S.fonctions = fonctions; S.params = params; S.etat = etat; S.jourOuvre = etat.jour;
    if (!S.jour) S.jour = etat.jour;
    if (!S.mois) S.mois = etat.jour.slice(0, 7);
  }
  async function loadPaie() { S.paie = await run(sb.rpc("rh_paie_mois", { p_mois: S.mois })); }
  const hm = (ts) => (ts ? new Date(ts).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: S.params.fuseau }) : "—");
  const slug = (n) => n.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").join(".").slice(0, 36);
  const pwgen = () => { const a = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789", v = crypto.getRandomValues(new Uint8Array(10)); return [...v].map((x) => a[x % a.length]).join(""); };

  /* ---------- authentification ---------- */
  function loginError(m) { $("#lg").hidden = false; $("#app").hidden = true; $("#lge").textContent = m; console.error(m); }
  async function start() {
    try {
      const { data: { session } } = await sb.auth.getSession();
      if (!session) { $("#lg").hidden = false; $("#app").hidden = true; return; }
      const r = await sb.rpc("rh_devenir_admin");
      if (r.error) return loginError("Base non prête : " + r.error.message + " (le script schema.sql a-t-il été exécuté en entier ?)");
      if (!r.data) { await sb.auth.signOut(); return loginError("Ce compte n’est pas administrateur."); }
      $("#lg").hidden = true; $("#app").hidden = false;
      S.email = session.user.email; $("#avi").textContent = (S.email || "A")[0].toUpperCase();
      await loadBase();
      $("#per").value = S.mois;
      $("#nav").innerHTML = NAV.map((n) => '<button data-t="' + n[0] + '">' + ic(n[1]) + "<span>" + n[2] + "</span></button>").join("");
      show();
    } catch (e) { loginError("Erreur au chargement : " + (e && e.message ? e.message : e)); }
  }
  $("#lgf").onsubmit = async (e) => {
    e.preventDefault(); $("#lge").textContent = "";
    const { error } = await sb.auth.signInWithPassword({ email: $("#lgm").value.trim(), password: $("#lgp").value });
    if (error) { $("#lge").textContent = /confirm/i.test(error.message) ? "Compte non confirmé : dans Supabase, cochez Auto Confirm User." : "E-mail ou mot de passe incorrect (" + error.message + ")."; return; }
    $("#lgp").value = ""; start();
  };
  $("#lo").onclick = async () => { await sb.auth.signOut(); location.reload(); };
  $("#nav").onclick = (e) => { const b = e.target.closest("button"); if (b) { S.tab = b.dataset.t; show(); } };
  $("#per").onchange = async function () { if (this.value) { S.mois = this.value; show(); } };

  async function show() {
    clearInterval(S.timer);
    const T = TITLES[S.tab]; $("#pgt").textContent = T[0]; $("#pgs").textContent = T[1];
    document.querySelectorAll(".sn button").forEach((b) => b.classList.toggle("on", b.dataset.t === S.tab));
    $("#main").innerHTML = '<p class="mu">Chargement…</p>';
    try { await ({ dash, emp, pt, pre, bul, eme, prm })[S.tab](); } catch (e) { console.error(e); }
    window.scrollTo(0, 0);
  }

  /* ---------- Accueil ---------- */
  async function dash() {
    await loadBase(); await loadPaie();
    const pts = await run(sb.from("rh_pointages").select("matricule,arrivee,depart,retard").eq("jour", S.jourOuvre).order("arrivee", { ascending: false }));
    const cs = await run(sb.from("rh_comptes").select("matricule"));
    const actifs = S.emps.filter((e) => e.actif), nom = {}; S.emps.forEach((e) => (nom[e.matricule] = e.nom));
    const net = S.paie.reduce((a, b) => a + (+b.net_projete || 0) * (b.clos ? 0 : 1) + (b.clos ? +b.net : 0), 0);
    const kpi = (i, b, l, d) => '<div class="kp"><span class="ki">' + ic(i) + "</span><div><span>" + l + "</span><b>" + b + "</b><em>" + d + "</em></div></div>";
    const retards = pts.filter((p) => p.retard).length;
    const grp = {}; actifs.forEach((e) => { const k = fn(e.fonction_id).nom || "Sans fonction"; grp[k] = (grp[k] || 0) + 1; });
    const top = S.paie.slice().sort((a, b) => b.net - a.net).slice(0, 8), mx = Math.max(1, ...top.map((x) => +x.net));
    const reseauOk = S.params.ips.length > 0, tout = actifs.length > 0 && cs.length >= actifs.length;
    const todo = [[S.fonctions.length > 0, "Configurer les horaires par fonction", "prm"], [reseauOk, "Enregistrer le Wi-Fi du club", "prm"], [actifs.length > 0, "Créer les employés", "emp"], [tout, "Créer les comptes employés", "emp"], [S.paie.length > 0 && S.paie.every((x) => x.clos), "Clôturer " + moisLabel(S.mois), "bul"]];
    $("#main").innerHTML =
      (reseauOk ? "" : '<div class="ban">⚠ Aucun réseau Wi-Fi n’est enregistré : <b>les employés ne pourront pas pointer</b>. Allez dans <a href="#" data-go="prm">Réglages › Réseau</a> depuis le Wi-Fi du club.</div>') +
      '<div class="kg">' + kpi("users", actifs.length, "Employés actifs", "Effectif actuel") +
      kpi("pin", pts.length + " / " + actifs.length, "Présents aujourd’hui", "Jour ouvré " + S.jourOuvre) +
      kpi("clock", retards, "Retards aujourd’hui", "Tolérance " + S.params.tolerance_min + " min") +
      kpi("wallet", F(net), "Masse nette (F CFA)", moisLabel(S.mois)) + "</div>" +
      '<div class="dg"><div class="tw cp"><h3>Activité du jour <small class="mu">(actualisée automatiquement)</small></h3><div id="act">' +
      (pts.slice(0, 8).map((x) => '<div class="ac"><span class="ai">' + esc((nom[x.matricule] || "?")[0]) + "</span><span><b>" + esc(nom[x.matricule] || x.matricule) + '</b><br><span class="mu">Arrivée ' + hm(x.arrivee) + (x.depart ? " · départ " + hm(x.depart) : "") + '</span></span><span class="chip ' + (x.retard ? "ko" : "ok") + '">' + (x.retard ? "Retard" : "À l’heure") + "</span></div>").join("") || '<span class="mu">Aucun pointage pour le moment.</span>') +
      '</div></div><div class="tw cp"><h3>Répartition par fonction</h3>' + Object.keys(grp).map((k) => '<div class="bx" style="grid-template-columns:140px 1fr 30px"><span>' + esc(k) + '</span><i style="width:' + Math.round((grp[k] / actifs.length) * 100) + '%"></i><b>' + grp[k] + "</b></div>").join("") + "</div></div>" +
      '<div class="dg3"><div class="tw cp"><h3>Net à payer — plus élevés</h3>' + top.map((e) => '<div class="bx"><span>' + esc(e.nom) + '</span><i style="width:' + Math.round((Math.max(e.net, 0) / mx) * 100) + '%"></i><b>' + F(e.net) + "</b></div>").join("") + "</div>" +
      '<div class="tw cp"><h3>À faire</h3>' + todo.map((t) => '<div class="td" data-go="' + t[2] + '"><span class="ck' + (t[0] ? " on" : "") + '"></span>' + t[1] + "</div>").join("") + "</div>" +
      '<div class="tw cp"><h3>Sans pointage aujourd’hui</h3><div class="mu">' + (actifs.filter((e) => horaire(e).jours.includes(new Date(S.jourOuvre + "T12:00:00Z").getUTCDay()) && !pts.some((p) => p.matricule === e.matricule)).map((e) => esc(e.nom)).join(", ") || "Tout le monde a pointé ou n’est pas prévu.") + "</div></div></div>";
    document.querySelectorAll("[data-go]").forEach((x) => (x.onclick = (ev) => { ev.preventDefault(); S.tab = x.dataset.go; show(); }));
    S.timer = setInterval(() => { if (S.tab === "dash") show(); }, 60000);
  }

  /* ---------- Employés ---------- */
  const empFields = () => [
    { n: "nom", l: "Nom & prénoms", req: 1 },
    { n: "fonction_id", l: "Fonction", t: "select", opts: [["", "— Aucune —"]].concat(S.fonctions.map((f) => [f.id, f.nom])) },
    { n: "salaire", l: "Salaire mensuel de base (F CFA)", t: "number", req: 1, min: 0, def: 0 },
    { n: "date_embauche", l: "Date d’embauche", t: "date" },
    { n: "telephone", l: "Téléphone", ph: "optionnel" },
    { n: "heure_arrivee", l: "Heure d’arrivée (dérogation, sinon celle de la fonction)", t: "time" },
    { n: "heure_depart", l: "Heure de départ (dérogation)", t: "time" },
    { n: "jours", l: "Jours de travail (dérogation)", t: "days" },
    { n: "actif", l: "Statut", t: "select", opts: [["true", "Actif"], ["false", "Inactif (sorti)"]] },
    { n: "peut_fermer", l: "Autorisé à fermer la soirée (manager / propriétaire)", t: "select", opts: [["false", "Non"], ["true", "Oui — bouton « Fermer la soirée »"]] },
  ];
  function empForm(e) {
    const fields = empFields(), h = e ? horaire(e) : { jours: S.params.jours };
    const f = fields.find((x) => x.n === "jours");
    f.def = h.jours; f.inherit = e ? nz(fn(e.fonction_id).jours) || S.params.jours : S.params.jours;
    const vals = e ? { ...e, jours: nz(e.jours), actif: String(e.actif), peut_fermer: String(!!e.peut_fermer) } : { actif: "true", peut_fermer: "false" };
    formModal(e ? "Modifier l’employé" : "Nouvel employé", fields, vals, async (o) => {
      o.actif = o.actif === "true"; o.peut_fermer = o.peut_fermer === "true";
      if (e) await run(sb.from("rh_employes").update(o).eq("matricule", e.matricule));
      else await run(sb.from("rh_employes").insert(o));
      await loadBase(); emp();
    });
  }
  async function emp() {
    await loadBase();
    const cs = await run(sb.from("rh_comptes").select("matricule,identifiant,provisoire")), by = {}; cs.forEach((c) => (by[c.matricule] = c));
    const rows = S.emps.map((e) => { const h = horaire(e), c = by[e.matricule];
      return '<tr><td data-label="Matricule">' + esc(e.matricule) + '</td><td data-label="Nom"><b>' + esc(e.nom) + '</b></td><td data-label="Fonction">' + esc(fn(e.fonction_id).nom || "—") + '</td><td data-label="Horaire">' + h.debut + " → " + h.fin + '</td><td data-label="Salaire" class="tr">' + F(e.salaire) + '</td><td data-label="Compte">' + (c ? '<span class="tag ' + (c.provisoire ? "wr" : "ok") + '">' + esc(c.identifiant) + "</span>" : '<span class="tag ko">Aucun</span>') + '</td><td data-label="Statut">' + (e.actif ? "Actif" : "Inactif") + '</td><td data-label=""><button class="btn" data-ed="' + e.matricule + '">Modifier</button> <button class="btn" data-fi="' + e.matricule + '">Primes / congés</button> <button class="btn d" data-del="' + e.matricule + '">Supprimer</button></td></tr>'; }).join("");
    $("#main").innerHTML = '<div class="sum"><div><b>' + S.emps.filter((e) => e.actif).length + '</b><span>Employés actifs</span></div><div><b>' + cs.length + "</b><span>Comptes créés</span></div></div>" +
      '<div class="bar"><button class="btn p" id="add">+ Ajouter un employé</button><button class="btn" id="cpt">Comptes employés (accès téléphone)</button></div>' +
      '<div class="tw"><table class="g cards"><thead><tr><th>Matricule</th><th>Nom</th><th>Fonction</th><th>Horaire</th><th>Salaire</th><th>Compte</th><th>Statut</th><th></th></tr></thead><tbody>' + (rows || '<tr><td colspan="8" class="mu">Aucun employé.</td></tr>') + "</tbody></table></div>";
    $("#add").onclick = () => empForm(null); $("#cpt").onclick = comptesModal;
    $("#main").onclick = (ev) => { const t = ev.target, g = (k) => S.emps.find((e) => e.matricule === t.dataset[k]);
      if (t.dataset.ed) empForm(g("ed")); else if (t.dataset.fi) fiche(g("fi"));
      else if (t.dataset.del) { const e = g("del"); ask("Supprimer définitivement " + e.nom + " et tout son historique (pointages, bulletins) ?\nAstuce : passez-le plutôt en « Inactif » pour conserver l’historique.", async () => { await run(sb.from("rh_employes").delete().eq("matricule", e.matricule)); emp(); }); } };
  }

  async function comptesModal() {
    const cs = await run(sb.from("rh_comptes").select("matricule,identifiant,provisoire")), by = {}, acc = {}; cs.forEach((c) => (by[c.matricule] = c));
    const o = document.createElement("div"); o.id = "md";
    const act = S.emps.filter((e) => e.actif);
    const used = () => Object.values(by).map((c) => c.identifiant);
    const uniq = (b) => { let u = b || "employe", k = 1; while (used().includes(u)) { k++; u = (b || "employe") + k; } return u; };
    const pwd = () => $("#dp", o).value.trim() || pwgen();
    const draw = () => { $("#cl", o).innerHTML = act.map((e) => { const a = acc[e.matricule], c = by[e.matricule];
      return '<div class="bi"><span>' + esc(e.nom) + '<br><small class="mu">' + (c ? "Identifiant : <b>" + esc(c.identifiant) + "</b>" + (c.provisoire ? " · mot de passe provisoire" : " · mot de passe personnalisé") : "Pas de compte") + "</small></span>" +
        (a ? '<span style="font:600 13px ui-monospace,Consolas,monospace;text-align:right">' + esc(a.u) + '<br><b style="font-size:15px;color:var(--acc)">' + esc(a.p) + "</b></span>" : '<button class="btn" data-a="' + e.matricule + '">' + (c ? "Réinitialiser" : "Créer le compte") + "</button>") + "</div>"; }).join(""); };
    const gen = async (m) => { const e = S.emps.find((x) => x.matricule === m), u = by[m] ? by[m].identifiant : uniq(slug(e.nom)), p = pwd();
      await run(sb.rpc("rh_compte_creer", { p_matricule: m, p_identifiant: u, p_mdp: p })); acc[m] = { u, p }; by[m] = { matricule: m, identifiant: u, provisoire: true }; draw(); };
    o.innerHTML = '<div class="mb2" style="max-height:92vh;overflow:auto"><h2>Comptes employés</h2><p class="mu" style="margin:0 0 12px">Chaque employé se connecte avec son identifiant et le mot de passe provisoire, puis <b>doit le changer</b> à sa première connexion.</p>' +
      '<div class="fl"><span>Mot de passe provisoire (vide = mot de passe aléatoire par employé)</span><input id="dp" value="1234" autocomplete="off"></div><div id="cl" style="max-height:42vh;overflow:auto"></div>' +
      '<div class="acts"><button class="btn" id="ar">Réinitialiser tout le monde</button><button class="btn" id="ag">Créer les comptes manquants</button><button class="btn" id="ap">Imprimer les accès</button><span class="sp"></span><button class="btn p" id="ax">Fermer</button></div></div>';
    document.body.appendChild(o); draw();
    $("#ax", o).onclick = () => { o.remove(); emp(); };
    o.onclick = (ev) => { const m = ev.target.dataset.a; if (m) gen(m).catch(() => {}); };
    $("#ag", o).onclick = async () => { for (const e of act) if (!by[e.matricule]) { try { await gen(e.matricule); } catch (x) { break; } } };
    $("#ar", o).onclick = () => ask("Réinitialiser le mot de passe de TOUS les employés actifs ?\nCeux qui l’avaient personnalisé devront de nouveau utiliser le mot de passe provisoire.", async () => { for (const e of act) { try { await gen(e.matricule); } catch (x) { break; } } });
    $("#ap", o).onclick = () => { const l = act.filter((e) => by[e.matricule]); if (!l.length) return ask("Aucun compte à imprimer.");
      pr('<div class="doc em"><div class="dh"><div class="l"><img src="logo.png" alt=""><div class="c">' + esc(S.params.etablissement.toUpperCase()) + '<br><small>Accès à l’espace employé</small></div></div></div><p>Adresse : <b>' + esc(new URL("espace.html", location.href).href) + '</b><br>À utiliser <b>depuis le Wi-Fi du club</b>. Le mot de passe provisoire doit être changé dès la première connexion.</p><table><thead><tr><th>Employé</th><th>Identifiant</th><th>Mot de passe provisoire</th></tr></thead><tbody>' +
        l.map((e) => { const c = by[e.matricule], a = acc[e.matricule]; return "<tr><td>" + esc(e.nom) + "</td><td>" + esc(c.identifiant) + '</td><td class="c"><b>' + esc(a ? a.p : c.provisoire ? $("#dp", o).value.trim() || "(remis séparément)" : "personnalisé") + "</b></td></tr>"; }).join("") + "</tbody></table><p>Document confidentiel : à remettre individuellement puis à détruire.</p></div>", "Acces_employes"); };
  }

  /* Fiche : ajustements du mois (prime / avance / pénalité) et congés */
  async function fiche(e) {
    const aj = await run(sb.from("rh_ajustements").select("*").eq("matricule", e.matricule).eq("mois", S.mois).order("date"));
    const cg = await run(sb.from("rh_conges").select("*").eq("matricule", e.matricule).order("du", { ascending: false }).limit(20));
    const o = document.createElement("div"); o.id = "md"; const L = { prime: "Prime", avance: "Avance", penalite: "Pénalité" };
    const redo = () => { o.remove(); fiche(e); };
    o.innerHTML = '<div class="mb2" style="max-height:90vh;overflow:auto"><div class="bar"><h2 style="margin:0">' + esc(e.nom) + '</h2><span class="sp"></span><button class="btn p" id="fx">Fermer</button></div>' +
      '<h3 class="fh">Primes, avances et pénalités — ' + moisLabel(S.mois) + "</h3>" +
      (aj.map((a) => '<div class="bi"><span>' + L[a.type] + " — <b>" + F(a.montant) + " F</b> " + esc(a.motif || "") + '</span><button class="btn d" data-ra="' + a.id + '">×</button></div>').join("") || '<p class="mu">Aucun ajustement ce mois.</p>') +
      '<div class="bar" style="margin-top:8px"><select id="a1"><option value="prime">Prime</option><option value="avance">Avance</option><option value="penalite">Pénalité</option></select><input type="number" id="a2" min="0" placeholder="Montant" style="width:110px"><input id="a3" placeholder="Motif"><button class="btn" id="a4">Ajouter</button></div>' +
      '<p class="mu">Les retards sont retenus automatiquement (' + F(S.params.retenue_retard) + " F par retard par défaut) — inutile de les saisir ici.</p>" +
      '<h3 class="fh">Congés et permissions</h3>' + (cg.map((c) => '<div class="bi"><span>' + c.du + " → " + c.au + " · " + esc(c.type) + '</span><button class="btn d" data-rc="' + c.id + '">×</button></div>').join("") || '<p class="mu">Aucun congé.</p>') +
      '<div class="bar" style="margin-top:8px"><input type="date" id="c1"><input type="date" id="c2"><select id="c3"><option>Congé payé</option><option>Maladie</option><option>Permission</option><option>Sans solde</option></select><button class="btn" id="c4">Ajouter</button></div><p class="mu">Congé payé, maladie, permission : aucune retenue. Sans solde : compté comme absence.</p></div>';
    document.body.appendChild(o);
    $("#fx", o).onclick = () => o.remove();
    $("#a4", o).onclick = async () => { const m = +$("#a2", o).value; if (!m) return; await run(sb.from("rh_ajustements").insert({ matricule: e.matricule, mois: S.mois, type: $("#a1", o).value, montant: m, motif: $("#a3", o).value || null })); redo(); };
    $("#c4", o).onclick = async () => { const a = $("#c1", o).value, b = $("#c2", o).value || a; if (!a || b < a) return ask("Dates invalides."); await run(sb.from("rh_conges").insert({ matricule: e.matricule, du: a, au: b, type: $("#c3", o).value })); redo(); };
    o.onclick = async (ev) => { const t = ev.target; if (t === o) o.remove();
      if (t.dataset.ra) { await run(sb.from("rh_ajustements").delete().eq("id", t.dataset.ra)); redo(); }
      if (t.dataset.rc) { await run(sb.from("rh_conges").delete().eq("id", t.dataset.rc)); redo(); } };
  }

  /* ---------- Pointage (jour) ---------- */
  const moisClos = async (jour) => (await run(sb.from("rh_bulletins").select("matricule").eq("mois", jour.slice(0, 7)).limit(1))).length > 0;
  async function editPointage(mat, jour, arr, dep, existe, apres) {
    if (await moisClos(jour)) return ask("Le mois de " + moisLabel(jour.slice(0, 7)) + " est clôturé : rouvrez-le dans « Bulletins » avant de modifier un pointage.");
    const e = S.emps.find((x) => x.matricule === mat), h = horaire(e);
    formModal((existe ? "Modifier le pointage — " : "Saisir un pointage — ") + e.nom, [
      { n: "jour", l: "Jour ouvré (date de début du service)", t: "date", ro: 1 },
      { n: "arrivee", l: "Heure d’arrivée", t: "time", req: 1 },
      { n: "depart", l: "Heure de départ (vide si l’employé n’est pas encore parti)", t: "time" },
      { n: "note", l: "Motif (facultatif)", ph: "ex. oubli de pointage, téléphone en panne" },
    ], { jour, arrivee: arr || h.debut, depart: existe ? dep : dep || h.fin, note: "" }, async (o) => {
      await run(sb.rpc("rh_pointage_modifier", { p_mat: mat, p_jour: jour, p_arrivee: o.arrivee, p_depart: o.depart, p_note: o.note }));
      apres();
    }, "Enregistrer", existe ? { label: "Supprimer ce pointage", fn: async () => { await run(sb.rpc("rh_marquer", { p_mat: mat, p_jour: jour, p_etat: "A" })); apres(); } } : null);
  }
  async function pt() {
    await loadBase();
    const d = S.jour, pts = await run(sb.from("rh_pointages").select("*").eq("jour", d).order("arrivee"));
    const nom = {}; S.emps.forEach((e) => (nom[e.matricule] = e.nom));
    const dev = {}; pts.forEach((p) => { if (p.appareil) (dev[p.appareil] = dev[p.appareil] || new Set()).add(p.matricule); });
    const dow = new Date(d + "T12:00:00Z").getUTCDay();
    const absents = S.emps.filter((e) => e.actif && horaire(e).jours.includes(dow) && !pts.some((p) => p.matricule === e.matricule));
    $("#main").innerHTML = '<div class="bar"><label class="mu">Jour ouvré <input type="date" id="pj" value="' + d + '"></label><button class="btn p" id="padd">+ Saisir un pointage</button><span class="sp"></span><span class="mu">Le jour ouvré commence à ' + t5(S.params.heure_bascule) + " : un service de nuit reste rattaché au jour où il débute.</span></div>" +
      '<div class="tw"><table class="g"><thead><tr><th>Employé</th><th>Arrivée</th><th>Départ</th><th>Statut</th><th>Appareil</th><th>Source</th><th></th></tr></thead><tbody>' +
      (pts.map((p) => { const multi = p.appareil && dev[p.appareil].size > 1;
        return "<tr><td><b>" + esc(nom[p.matricule] || p.matricule) + "</b></td><td>" + hm(p.arrivee) + "</td><td>" + hm(p.depart) + (p.depart_anticipe ? ' <span class="tag wr">avant l’heure</span>' : "") + '</td><td><span class="chip ' + (p.retard ? "ko" : "ok") + '">' + (p.retard ? "Retard " + p.retard_min + " min" : "À l’heure") + "</span></td><td>" + (multi ? '<span class="tag ko" title="Cet appareil a pointé pour plusieurs employés">⚠ appareil partagé</span>' : '<span class="mu">' + esc((p.appareil || "").slice(0, 8)) + "</span>") + "</td><td>" + (p.source === "admin" ? '<span class="tag">Admin</span>' : "Téléphone") + '</td><td class="right"><button class="btn" data-ed="' + p.matricule + '">Modifier</button></td></tr>'; }).join("") || '<tr><td colspan="7" class="mu">Aucun pointage ce jour.</td></tr>') + "</tbody></table></div>" +
      "<h3 style='margin-top:20px'>Pas encore pointé (" + absents.length + ")</h3><div class='tw'><table class='g'><tbody>" + (absents.map((e) => "<tr><td>" + esc(e.nom) + '</td><td class="mu">' + esc(fn(e.fonction_id).nom || "") + " · prévu à " + horaire(e).debut + '</td><td class="right"><button class="btn" data-add="' + e.matricule + '">Saisir le pointage</button></td></tr>').join("") || '<tr><td class="mu">Personne.</td></tr>') + "</tbody></table></div>";
    $("#pj").onchange = function () { if (this.value) { S.jour = this.value; pt(); } };
    $("#padd").onclick = () => formModal("Saisir un pointage", [
      { n: "mat", l: "Employé", t: "select", opts: S.emps.filter((e) => e.actif).map((e) => [e.matricule, e.nom]) }], {}, async (o) => { setTimeout(() => { const p = pts.find((x) => x.matricule === o.mat); editPointage(o.mat, d, p ? hm(p.arrivee) : "", p && p.depart ? hm(p.depart) : "", !!p, pt); }, 0); }, "Continuer");
    $("#main").onclick = (ev) => { const b = ev.target.closest("button"); if (!b) return;
      if (b.dataset.ed) { const p = pts.find((x) => x.matricule === b.dataset.ed); editPointage(p.matricule, d, hm(p.arrivee), p.depart ? hm(p.depart) : "", true, pt); }
      if (b.dataset.add) editPointage(b.dataset.add, d, "", "", false, pt); };
    S.timer = setInterval(() => { if (S.tab === "pt" && !document.getElementById("md")) pt(); }, 30000);
  }

  /* ---------- Présences (mois) ---------- */
  async function pre() {
    await loadBase(); await loadPaie();
    const ym = S.mois, y = +ym.slice(0, 4), m = +ym.slice(5, 7), nd = new Date(y, m, 0).getDate(), clos = S.paie.length && S.paie.every((x) => x.clos);
    let hd = ""; for (let d = 1; d <= nd; d++) { const w = new Date(y, m - 1, d).getDay(); hd += '<th class="dy">' + d + "<br><small>" + JN[w][0] + "</small></th>"; }
    const rows = S.paie.map((b, i) => { const map = {}; b.jours.forEach((j) => (map[+j.jour.slice(8)] = j.st)); let cl = "";
      for (let d = 1; d <= nd; d++) { const st = map[d]; const lab = { P: "✓", R: "R", A: "A", C: "C", "?": "•", F: "" }[st] || "·";
        cl += '<td class="pc ' + (st || "off") + '"' + (st && st !== "C" && st !== "F" ? ' data-m="' + b.matricule + "|" + d + "|" + st + '"' : "") + ">" + lab + "</td>"; }
      return '<tr><td class="pn">' + esc(b.nom) + "</td>" + cl + '<td class="pt">' + b.absences + '</td><td class="pt">' + b.retards + '</td><td class="pt">' + b.jours_travailles + "/" + b.jours_prevus + '</td><td class="pt tr">' + F(b.penalite_retards) + "</td></tr>"; }).join("");
    $("#main").innerHTML = (clos ? '<div class="ban">🔒 Ce mois est clôturé : les bulletins sont figés. Rouvrez le mois (onglet Bulletins) pour modifier.</div>' : "") +
      '<div class="bar"><div class="lg"><span><b class="pc P">✓</b>Présent</span><span><b class="pc R">R</b>Retard (retenue ' + F(S.params.retenue_retard) + ' F)</span><span><b class="pc A">A</b>Absent (− 1 jour)</span><span><b class="pc C">C</b>Congé / permission</span></div></div>' +
      '<p class="mu">Les pointages arrivent automatiquement depuis les téléphones. Cliquez sur une case pour saisir ou corriger les heures d’arrivée et de départ. Les jours non prévus au planning de l’employé sont grisés.</p>' +
      '<div class="tw"><table class="g pgrid"><thead><tr><th class="pn">Employé</th>' + hd + '<th class="pt">Abs.</th><th class="pt">Ret.</th><th class="pt">Jours</th><th class="pt">Retenue</th></tr></thead><tbody>' + (rows || '<tr><td class="mu">Aucun employé.</td></tr>') + "</tbody></table></div>";
    $("#main").onclick = (ev) => { const t = ev.target.closest("[data-m]"); if (!t) return;
      const [mat, d, st] = t.dataset.m.split("|"), ds = ym + "-" + String(d).padStart(2, "0");
      if (ds > S.jourOuvre) return ask("Ce jour n’est pas encore passé.");
      const b = S.paie.find((x) => x.matricule === mat), j = b && b.jours.find((x) => x.jour === ds), ex = st === "P" || st === "R";
      editPointage(mat, ds, (j && j.arrivee) || "", (j && j.depart) || "", ex, pre); };
  }

  /* ---------- Bulletins ---------- */
  const bulHTML = (b) => '<div class="doc"><div class="dh"><div class="l"><img src="logo.png"><div class="c">' + esc(S.params.etablissement.toUpperCase()) + "<br><small>Bulletin de paie</small></div></div><div class=\"r\"><b class=\"f\">" + moisLabel(b.mois) + "</b><br>Matricule " + esc(b.matricule) + "</div></div>" +
    '<div class="di"><div><span>Nom &amp; prénoms</span><b>' + esc(b.nom) + "</b></div><div><span>Fonction</span><b>" + esc(b.fonction || "—") + "</b></div><div><span>Salaire mensuel de base</span>" + F(b.salaire) + " F CFA</div><div><span>Salaire journalier</span>" + F(b.salaire_jour) + " F CFA</div></div>" +
    '<div class="att"><span>Jours prévus : <b>' + b.jours_prevus + "</b></span><span>Jours travaillés : <b>" + b.jours_travailles + "</b></span><span>Absences : <b>" + b.absences + "</b></span><span>Retards : <b>" + b.retards + "</b></span><span>Congés : <b>" + b.conges + "</b></span></div>" +
    '<div class="dl"><div><span>Salaire de base <small>(' + b.jours_travailles + " j × " + F(b.salaire_jour) + ")</small></span><span>" + F(b.base) + " F</span></div><div><span>Prime</span><span>+ " + F(b.prime) + ' F</span></div><div><span>Retenues retards <small>(' + b.retards + " × " + F(b.retenue_unitaire) + ')</small></span><span class="neg">− ' + F(b.penalite_retards) + ' F</span></div><div><span>Pénalités</span><span class="neg">− ' + F(b.penalites_manuelles) + ' F</span></div><div><span>Avance sur salaire</span><span class="neg">− ' + F(b.avance) + " F</span></div></div>" +
    '<div class="net"><span class="f">Net à payer</span><b>' + F(b.net) + ' F CFA</b></div>' + (b.clos ? "" : '<p class="mu" style="padding:0 18px">Mois en cours : montant à ce jour (estimé fin de mois : ' + F(b.net_projete) + " F).</p>") + '<div class="sg"><span><i>Employeur</i></span><span><i>Employé</i></span></div></div>';
  function pr(h, titre) { const old = document.title; if (titre) document.title = titre; $("#pa").innerHTML = h; window.print(); setTimeout(() => { document.title = old; }, 800); }
  function saveBlob(blob, name) { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 800); }
  function exportCSV(name, head, rows) { const q = (v) => '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"'; saveBlob(new Blob(["\ufeff" + [head].concat(rows).map((r) => r.map(q).join(";")).join("\r\n")], { type: "text/csv;charset=utf-8" }), name + ".csv"); }
  function exportXLS(name, titre, head, rows) {
    const html = '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel"><head><meta charset="utf-8"><!--[if gte mso 9]><xml><x:ExcelWorkbook><x:ExcelWorksheets><x:ExcelWorksheet><x:Name>' + esc(titre) + "</x:Name><x:WorksheetOptions><x:DisplayGridlines/></x:WorksheetOptions></x:ExcelWorksheet></x:ExcelWorksheets></x:ExcelWorkbook></xml><![endif]--></head><body><table border=\"1\"><tr>" + head.map((h) => '<th style="background:#0067c0;color:#fff">' + esc(h) + "</th>").join("") + "</tr>" + rows.map((r) => "<tr>" + r.map((v) => "<td>" + esc(v) + "</td>").join("") + "</tr>").join("") + "</table></body></html>";
    saveBlob(new Blob(["\ufeff" + html], { type: "application/vnd.ms-excel" }), name + ".xls");
  }
  const BUL_HEAD = ["Matricule", "Nom", "Fonction", "Salaire", "Jours prévus", "Jours travaillés", "Absences", "Retards", "Congés", "Base", "Prime", "Retenues retards", "Pénalités", "Avance", "Net à payer"];
  const bulRows = () => S.paie.map((x) => [x.matricule, x.nom, x.fonction || "", x.salaire, x.jours_prevus, x.jours_travailles, x.absences, x.retards, x.conges, x.base, x.prime, x.penalite_retards, x.penalites_manuelles, x.avance, x.net]);
  const fname = (s) => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "");
  window.addEventListener("afterprint", () => { $("#pa").innerHTML = ""; });

  async function bul() {
    await loadBase(); await loadPaie();
    if (S.sel >= S.paie.length) S.sel = 0;
    const b = S.paie[S.sel], clos = S.paie.length && S.paie.every((x) => x.clos);
    $("#main").innerHTML = '<div class="bar"><button class="btn" id="pv" title="Précédent">‹</button><select id="sl">' + S.paie.map((x, i) => '<option value="' + i + '"' + (i === S.sel ? " selected" : "") + ">" + esc(x.nom) + '</option>').join("") + '</select><button class="btn" id="nx" title="Suivant">›</button><span class="sp"></span>' +
      (clos ? '<button class="btn d" id="ro">Rouvrir le mois</button>' : '<button class="btn p" id="cl">Clôturer ' + moisLabel(S.mois) + "</button>") + "</div>" +
      '<div class="bar"><span class="mu">Exporter :</span><button class="btn" id="p1">PDF — ce bulletin</button><button class="btn" id="pall">PDF — tous les bulletins</button><button class="btn" id="xls">Excel (.xls)</button><button class="btn" id="csv">CSV</button></div>' +
      (clos ? '<div class="ban ok">🔒 Mois clôturé : les montants sont figés et visibles par les employés dans « Fiche de paie ».</div>' : '<div class="ban">Mois non clôturé : les montants évoluent avec les pointages. Clôturez en fin de mois pour figer les bulletins.</div>') +
      (b ? bulHTML(b) : "<p>Aucun employé.</p>");
    const go = (d) => { if (S.paie.length) { S.sel = (S.sel + d + S.paie.length) % S.paie.length; bul(); } };
    $("#pv").onclick = () => go(-1); $("#nx").onclick = () => go(1); $("#sl").onchange = function () { S.sel = +this.value; bul(); };
    $("#p1").onclick = () => b && pr(bulHTML(b), "Bulletin_" + fname(b.nom) + "_" + S.mois);
    $("#pall").onclick = () => S.paie.length && pr(S.paie.map((x, i) => bulHTML(x) + (i < S.paie.length - 1 ? '<div class="pb"></div>' : "")).join(""), "Bulletins_" + S.mois);
    $("#xls").onclick = () => exportXLS("Paie_" + S.mois, "Paie " + S.mois, BUL_HEAD, bulRows());
    $("#csv").onclick = () => exportCSV("Paie_" + S.mois, BUL_HEAD, bulRows());
    if ($("#cl")) $("#cl").onclick = () => ask("Clôturer " + moisLabel(S.mois) + " ?\nLes bulletins de tous les employés actifs seront figés (les retards, absences, primes et avances ne pourront plus modifier ces montants).", async () => { const n = await run(sb.rpc("rh_cloturer_mois", { p_mois: S.mois })); ask(n + " bulletin(s) clôturé(s)."); bul(); });
    if ($("#ro")) $("#ro").onclick = () => ask("Rouvrir " + moisLabel(S.mois) + " ? Les bulletins figés seront supprimés et recalculés à partir des pointages.", async () => { await run(sb.rpc("rh_rouvrir_mois", { p_mois: S.mois })); bul(); });
  }

  /* ---------- Émargement ---------- */
  const emHTML = () => { const a = S.amt, t = S.att, tot = S.paie.reduce((s, b) => s + +b.net, 0);
    return '<div class="doc em"><div class="dh" style="padding:0 0 10px"><div class="l"><img src="logo.png"><div class="c">' + esc(S.params.etablissement.toUpperCase()) + '</div></div><div class="r"><b class="f">Fiche d’émargement</b><br>Paie de <b>' + moisLabel(S.mois) + "</b><br>Règlement : <b>Espèces (main à main)</b></div></div>" +
      "<p>Les employés ci-dessous reconnaissent avoir reçu en espèces, de la main à la main, " + (a ? "le montant net indiqué" : "le règlement") + " de leur salaire. La signature vaut quittance.</p>" +
      "<table><thead><tr><th>N°</th><th>Nom &amp; prénoms</th><th>Fonction</th>" + (t ? "<th>Abs.</th><th>Retards</th>" : "") + (a ? "<th>Net (F CFA)</th>" : "<th>Date</th>") + "<th>Signature</th></tr></thead><tbody>" +
      S.paie.map((b, i) => '<tr><td class="c">' + (i + 1) + "</td><td>" + esc(b.nom) + "</td><td>" + esc(b.fonction || "") + "</td>" + (t ? '<td class="c">' + b.absences + '</td><td class="c">' + b.retards + "</td>" : "") + (a ? '<td class="r">' + F(b.net) + "</td>" : '<td style="width:62px"></td>') + '<td style="width:130px;height:34px"></td></tr>').join("") + "</tbody>" +
      (a ? '<tfoot><tr><td colspan="' + (3 + (t ? 2 : 0)) + '">TOTAL — ' + S.paie.length + ' employés</td><td class="r">' + F(tot) + "</td><td></td></tr></tfoot>" : "") + '</table><div class="sg"><span><i>Le Gérant</i></span><span><i>Le Comptable / Caissier</i></span></div></div>'; };
  async function eme() {
    await loadBase(); await loadPaie();
    const head = ["N°", "Nom & prénoms", "Fonction", "Absences", "Retards", "Net (F CFA)"], rows = () => S.paie.map((b, i) => [i + 1, b.nom, b.fonction || "", b.absences, b.retards, b.net]);
    const draw = () => { $("#main").innerHTML = '<div class="bar"><div class="opt"><label><input type="checkbox" id="oa"' + (S.amt ? " checked" : "") + '> Afficher les montants</label><label><input type="checkbox" id="ot"' + (S.att ? " checked" : "") + '> Afficher absences et retards</label></div><span class="sp"></span><button class="btn" id="ex">Excel (.xls)</button><button class="btn p" id="pe">Exporter en PDF / Imprimer</button></div>' + emHTML();
      $("#oa").onchange = function () { S.amt = this.checked; draw(); }; $("#ot").onchange = function () { S.att = this.checked; draw(); };
      $("#pe").onclick = () => pr(emHTML(), "Emargement_" + S.mois); $("#ex").onclick = () => exportXLS("Emargement_" + S.mois, "Émargement", head, rows()); };
    draw();
  }

  /* ---------- Réglages ---------- */
  const fnFields = () => [
    { n: "nom", l: "Nom de la fonction", req: 1 },
    { n: "heure_arrivee", l: "Heure d’arrivée", t: "time", hint: "Vide = horaire général" }, { n: "heure_depart", l: "Heure de départ", t: "time" },
    { n: "tolerance_min", l: "Tolérance de retard (minutes)", t: "number", min: 0, hint: "Vide = tolérance générale" },
    { n: "retenue_retard", l: "Retenue par retard (F CFA)", t: "number", min: 0, hint: "Vide = retenue générale" },
    { n: "salaire_base", l: "Salaire de base indicatif (F CFA)", t: "number", min: 0 },
    { n: "jours", l: "Jours de travail (vide = jours généraux)", t: "days", def: S.params.jours, inherit: S.params.jours },
  ];
  async function prm() {
    await loadBase(); const p = S.params;
    let diag = null; try { diag = await run(sb.rpc("rh_diagnostic_reseau")); } catch (e) {}
    const admins = await run(sb.from("rh_admins").select("user_id"));
    $("#main").innerHTML =
      '<div class="card2"><h3>📶 Réseau Wi-Fi du club</h3><p class="mu" style="margin:0 0 8px">Les employés ne peuvent pointer (et accéder à leur espace) que depuis la connexion Internet du club. Le serveur compare l’adresse IP publique de leur requête à la liste ci-dessous : une connexion 4G/5G ou un autre Wi-Fi est refusé.</p>' +
      (diag ? '<div class="ban ' + (diag.reseau_ok ? "ok" : "") + '">Votre connexion actuelle : <b>' + esc(diag.ip || "non détectée") + "</b> — " + (diag.reseau_ok ? "réseau <b>autorisé</b> ✔" : "réseau <b>non autorisé</b>") + "</div>" : "") +
      '<div class="ips">' + (p.ips.map((x) => "<span>" + esc(x) + '<button data-rip="' + esc(x) + '" title="Retirer">×</button></span>').join("") || '<span class="mu" style="background:none">Aucune adresse enregistrée</span>') + "</div>" +
      '<div class="bar"><button class="btn p" id="ipc">Autoriser la connexion actuelle</button><input id="ipn" placeholder="ou saisir une IP / préfixe (ex. 196.28.10.5)" style="min-width:260px;padding:9px;border:1px solid var(--line);border-radius:10px;background:var(--card);color:var(--ink);font:inherit"><button class="btn" id="ipa">Ajouter</button></div>' +
      '<p class="mu">⚠ Faites « Autoriser la connexion actuelle » <b>depuis un appareil connecté au Wi-Fi du club</b>. Si le club a une IP dynamique, revenez ici si les pointages sont refusés (ou demandez à votre opérateur une IP fixe). Si les téléphones utilisent l’IPv6, le préfixe /64 est enregistré automatiquement.</p>' +
      '<div class="fl jr"><label><input type="checkbox" id="rt"' + (p.restreindre_tout ? " checked" : "") + "> <span>Restreindre <b>tout l’espace employé</b> au Wi-Fi du club (sinon : seul le pointage l’est, et les employés peuvent consulter leur fiche de paie de n’importe où)</span></label></div></div>" +
      '<div class="card2"><h3>⏱ Horaires et paie — valeurs générales</h3><div id="gf"></div></div>' +
      '<div class="card2"><h3>🎭 Horaires de pointage par fonction</h3><p class="mu" style="margin:0 0 8px">Chaque fonction peut avoir ses propres heures d’arrivée/départ, sa tolérance et sa retenue. Un champ vide reprend la valeur générale.</p><div class="tw"><table class="g"><thead><tr><th>Fonction</th><th>Arrivée</th><th>Départ</th><th>Tolérance</th><th>Retenue/retard</th><th>Jours</th><th>Employés</th><th></th></tr></thead><tbody>' +
      S.fonctions.map((f) => "<tr><td><b>" + esc(f.nom) + "</b></td><td>" + (t5(f.heure_arrivee) || '<span class="mu">' + t5(p.heure_arrivee) + "</span>") + "</td><td>" + (t5(f.heure_depart) || '<span class="mu">' + t5(p.heure_depart) + "</span>") + "</td><td>" + (f.tolerance_min != null ? f.tolerance_min + " min" : '<span class="mu">' + p.tolerance_min + " min</span>") + '</td><td class="tr">' + (f.retenue_retard != null ? F(f.retenue_retard) : '<span class="mu">' + F(p.retenue_retard) + "</span>") + "</td><td>" + ((nz(f.jours) || p.jours).slice().sort((a, b) => JORDER.indexOf(a) - JORDER.indexOf(b)).map((d) => JN[d]).join(" ")) + "</td><td>" + S.emps.filter((e) => e.fonction_id === f.id).length + '</td><td class="right"><button class="btn" data-fe="' + f.id + '">Modifier</button> <button class="btn d" data-fd="' + f.id + '">Supprimer</button></td></tr>').join("") +
      '</tbody></table></div><div class="bar" style="margin-top:10px"><button class="btn p" id="fa">+ Ajouter une fonction</button></div></div>' +
      '<div class="card2"><h3>👤 Administrateurs (' + admins.length + ')</h3><p class="mu" style="margin:0 0 8px">Ajoutez un administrateur : créez d’abord son compte dans Supabase (Authentication › Users), puis saisissez son e-mail.</p><div class="bar"><input id="ae" type="email" placeholder="e-mail du nouvel administrateur" style="min-width:260px;padding:9px;border:1px solid var(--line);border-radius:10px;background:var(--card);color:var(--ink);font:inherit"><button class="btn" id="aa">Ajouter</button></div></div>';

    const gen = [
      { n: "etablissement", l: "Nom de l’établissement", req: 1 }, { n: "heure_arrivee", l: "Heure d’arrivée générale", t: "time", req: 1 }, { n: "heure_depart", l: "Heure de départ générale", t: "time", req: 1 },
      { n: "tolerance_min", l: "Tolérance de retard (minutes)", t: "number", min: 0, req: 1 }, { n: "retenue_retard", l: "Retenue par retard (F CFA)", t: "number", min: 0, req: 1 },
      { n: "avance_pointage_min", l: "Ouverture du pointage avant l’heure d’arrivée (minutes)", t: "number", min: 0, req: 1 },
      { n: "heure_bascule", l: "Heure de bascule du jour ouvré", t: "time", req: 1, hint: "Un service qui finit après minuit reste rattaché à la veille." },
    ];
    const g = $("#gf"); g.innerHTML = '<form id="gform">' + gen.map((f) => '<div class="fl"><span>' + f.l + '</span><input name="' + f.n + '" type="' + (f.t || "text") + '" value="' + esc(f.t === "time" ? t5(p[f.n]) : p[f.n]) + '"' + (f.req ? " required" : "") + (f.min != null ? ' min="0"' : "") + ">" + (f.hint ? '<small class="mu">' + f.hint + "</small>" : "") + "</div>").join("") +
      '<div class="fl"><span>Jours de travail généraux</span><div class="jr fl" style="flex-direction:row">' + JORDER.map((d) => '<label><input type="checkbox" data-d="' + d + '"' + (p.jours.includes(d) ? " checked" : "") + ">" + JN[d] + "</label>").join("") + '</div></div><button class="btn p" type="submit">Enregistrer</button></form>';
    $("#gform").onsubmit = async (e) => { e.preventDefault(); const o = {}; gen.forEach((f) => { const v = e.target[f.n].value; o[f.n] = f.t === "number" ? +v : v; });
      o.jours = [...g.querySelectorAll("[data-d]")].filter((x) => x.checked).map((x) => +x.dataset.d); if (!o.jours.length) return ask("Choisissez au moins un jour de travail.");
      await run(sb.from("rh_parametres").update(o).eq("id", 1)); ask("Réglages enregistrés."); };
    const setIps = async (l) => { await run(sb.from("rh_parametres").update({ ips: l }).eq("id", 1)); prm(); };
    $("#ipc").onclick = () => ask("Autoriser la connexion actuelle (" + (diag && diag.ip ? diag.ip : "?") + ") comme réseau du club ?\nÀ faire uniquement depuis le Wi-Fi du club.", async () => { await run(sb.rpc("rh_ip_ajouter_courante")); prm(); });
    $("#ipa").onclick = () => { const v = $("#ipn").value.trim(); if (v) setIps([...new Set(p.ips.concat(v))]); };
    $("#rt").onchange = async function () { await run(sb.from("rh_parametres").update({ restreindre_tout: this.checked }).eq("id", 1)); };
    $("#aa").onclick = async () => { const v = $("#ae").value.trim(); if (!v) return; const ok = await run(sb.rpc("rh_ajouter_admin", { p_email: v })); ask(ok ? "Administrateur ajouté." : "Aucun compte trouvé pour cet e-mail. Créez-le d’abord dans Supabase › Authentication › Users."); };
    $("#fa").onclick = () => formModal("Nouvelle fonction", fnFields(), {}, async (o) => { await run(sb.from("rh_fonctions").insert(o)); prm(); });
    $("#main").onclick = (ev) => { const t = ev.target;
      if (t.dataset.rip) setIps(p.ips.filter((x) => x !== t.dataset.rip));
      if (t.dataset.fe) { const f = S.fonctions.find((x) => x.id == t.dataset.fe); formModal("Modifier la fonction", fnFields(), { ...f, jours: nz(f.jours) }, async (o) => { await run(sb.from("rh_fonctions").update(o).eq("id", f.id)); prm(); }); }
      if (t.dataset.fd) { const f = S.fonctions.find((x) => x.id == t.dataset.fd); ask("Supprimer la fonction « " + f.nom + " » ? Les employés concernés passeront aux horaires généraux.", async () => { await run(sb.from("rh_fonctions").delete().eq("id", f.id)); prm(); }); } };
  }

  sb.auth.onAuthStateChange((ev) => { if (ev === "SIGNED_OUT") $("#lg").hidden = false; });
  start();
})();
