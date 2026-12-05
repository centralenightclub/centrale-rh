/* Centrale RH — Espace employé (mobile). Pointage et paie calculés côté serveur ; accès limité au Wi-Fi du club. */
(function () {
  const CFG = window.CENTRALE_CONFIG || {};
  const root = document.getElementById("root");
  if (!window.supabase || !CFG.SUPABASE_URL || CFG.SUPABASE_URL.includes("VOTRE")) {
    root.innerHTML = '<div class="esp"><div class="lg"><h1>Configuration manquante</h1><p>Contactez votre responsable.</p></div></div>'; return;
  }
  const sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const TK = "esp_tok", DV = "esp_dev";
  let tok = null, D = null, tab = "home", msg = "", tm = null, busy = false;
  const store = { get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} }, del: (k) => { try { localStorage.removeItem(k); } catch (e) {} } };
  tok = store.get(TK);
  let dev = store.get(DV); if (!dev) { dev = (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now()); store.set(DV, dev); }
  const $ = (s) => root.querySelector(s);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const F = (n) => Math.round(+n || 0).toLocaleString("fr-FR");
  const MN = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"], JN = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."];
  const moisLabel = (m) => MN[+m.slice(5, 7) - 1] + " " + m.slice(0, 4);
  const put = (h) => { root.innerHTML = '<div class="esp">' + h + "</div>"; if (window.RHTheme) window.RHTheme.paint(); };
  const rpc = async (n, a) => { try { const r = await sb.rpc(n, a); return r.error ? { ok: false, msg: "Erreur de connexion, réessayez." } : r.data || {}; } catch (e) { return { ok: false, msg: "Pas de connexion Internet." }; } };

  const brand = '<div class="brand"><img src="logo.png" alt=""><b>Centrale RH</b></div>';

  function wifiView(m) {
    put('<div class="wifi">' + brand + '<div class="big">📶</div><h2>Wi-Fi du club requis</h2><p>' + esc(m || "Connectez-vous au Wi-Fi du Centrale Night Club (et non à la 4G/5G), puis réessayez.") + '</p><button class="pr" id="rt">Réessayer</button>' + (tok ? '<button class="sc" id="lo" style="margin-top:10px">Se déconnecter</button>' : "") + "</div>");
    $("#rt").onclick = () => (tok ? load() : loginView());
    if ($("#fm")) $("#fm").onclick = async () => { if (busy || !confirm("Fermer la soirée ? Tous les employés encore présents seront pointés en départ maintenant.")) return; busy = true;
      const x = await rpc("rh_moi_fermer", { p_jeton: tok }); busy = false;
      if (x.code === "session") return logout(true); msg = x.msg || "Erreur, réessayez."; await load(); };
    if ($("#lo")) $("#lo").onclick = () => logout();
  }
  function loginView(m) {
    put('<div class="lg"><img src="logo.png" alt=""><h1>Mon espace</h1><p>Connectez-vous avec l’identifiant remis par votre responsable.<br><small>Disponible uniquement sur le Wi-Fi du club.</small></p><input id="u" placeholder="Identifiant" autocomplete="username" autocapitalize="none" autocorrect="off"><input id="p" type="password" placeholder="Mot de passe" autocomplete="current-password"><div class="er" id="er">' + esc(m || "") + '</div><button class="pr" id="go">Se connecter</button><p style="margin-top:22px">🔒 Données sécurisées et confidentielles</p><button class="th" data-theme-btn type="button" style="margin:0 auto"></button></div>');
    const go = async () => { const b = $("#go"); b.disabled = true; const x = await rpc("rh_login", { p_identifiant: $("#u").value, p_mdp: $("#p").value }); b.disabled = false;
      if (x.code === "reseau") return wifiView(x.msg);
      if (!x.ok) { $("#er").textContent = x.msg || "Erreur, réessayez."; return; }
      tok = x.token; store.set(TK, tok); tab = x.provisoire ? "prof" : "home"; load(null, x.provisoire); };
    $("#go").onclick = go; $("#p").onkeydown = (e) => { if (e.key === "Enter") go(); };
  }
  async function logout(exp) { if (tok) rpc("rh_moi_logout", { p_jeton: tok }); tok = null; D = null; clearInterval(tm); store.del(TK); loginView(exp === true ? "Session expirée, reconnectez-vous." : ""); }

  async function load(mois, prov) {
    const x = await rpc("rh_moi", { p_jeton: tok, p_mois: mois || (D && D.mois) || null });
    if (x.code === "reseau") { D = null; return wifiView(x.msg); }
    if (x.code === "session") return logout(true);
    if (!x.ok) { if (D) { msg = x.msg || ""; return render(); } return wifiView(x.msg || "Impossible de contacter le serveur."); }
    D = x; if (prov) D.provisoire = true; if (D.provisoire) tab = "prof";
    render();
    clearInterval(tm); tm = setInterval(() => { if (tok && !document.hidden && (tab === "home")) load(); }, 60000);
  }

  /* Courbe du gain cumulé, calculée à partir des jours renvoyés par le serveur */
  function chart(P) {
    const W = 300, H = 96, pts = [0]; let cum = 0, last = 0; const n = P.jours.length;
    P.jours.forEach((j, i) => { if (j.st === "P" || j.st === "R" || j.st === "C") cum += P.salaire_jour; if (j.st === "R") cum -= P.retenue_unitaire; if (j.st !== "F" && j.st !== "?") last = i + 1; pts.push(cum); });
    const proj = Math.max(P.base_projetee, cum, 1), X = (i) => (n ? (i / n) * W : 0), Y = (v) => H - 6 - (Math.max(v, 0) / proj) * (H - 14);
    let a = "M0," + Y(0); for (let i = 1; i <= last; i++) a += " L" + X(i).toFixed(1) + "," + Y(pts[i]).toFixed(1);
    const cx = X(last), cy = Y(last ? pts[last] : 0);
    return '<svg viewBox="0 0 ' + W + " " + H + '" preserveAspectRatio="none"><defs><linearGradient id="eg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".45"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs><path d="' + a + " L" + cx.toFixed(1) + "," + H + ' L0,' + H + ' Z" fill="url(#eg)"/><path d="' + a + '" fill="none" stroke="#fff" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/>' + (last < n ? '<path d="M' + cx.toFixed(1) + "," + cy.toFixed(1) + " L" + W + "," + Y(proj).toFixed(1) + '" stroke="#fff" stroke-opacity=".7" stroke-width="2" stroke-dasharray="5 5" fill="none"/>' : "") + '<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="4.5" fill="#fff"/></svg>';
  }
  const LB = { P: ["Présent", "ok"], R: ["En retard", "wr"], A: ["Absent", "ko"], C: ["Congé", "in"], "?": ["Aujourd’hui", "in"], F: ["À venir", "gr"] };
  const prenom = (n) => { const w = String(n).trim().split(/\s+/); return w.length > 1 ? w[w.length - 1] : w[0]; };

  function payLines(P) {
    return '<div class="row"><span>Salaire de base <small class="mu">(' + P.jours_travailles + " j × " + F(P.salaire_jour) + ")</small></span><b>" + F(P.base) + " F</b></div>" +
      '<div class="row"><span>Prime</span><b>+ ' + F(P.prime) + " F</b></div>" +
      '<div class="row"><span>Retards <small class="mu">(' + P.retards + " × " + F(P.retenue_unitaire) + ')</small></span><b class="neg">− ' + F(P.penalite_retards) + " F</b></div>" +
      (P.penalites_manuelles > 0 ? '<div class="row"><span>Pénalités</span><b class="neg">− ' + F(P.penalites_manuelles) + " F</b></div>" : "") +
      '<div class="row"><span>Avance sur salaire</span><b class="neg">− ' + F(P.avance) + " F</b></div>" +
      '<div class="tot"><b>' + (P.clos ? "Net à payer" : "Net à ce jour") + '</b><span class="big-net">' + F(P.net) + " F</span></div>";
  }

  function render() {
    if (!D) return;
    const P = D.paie, cur = D.mois === D.aujourdhui.slice(0, 7), y = +D.mois.slice(0, 4), m = +D.mois.slice(5, 7);
    const top = '<div class="top"><div><h1>Bonjour, ' + esc(prenom(D.nom)) + ' 👋</h1><div class="mu">' + esc(D.fonction || "") + " · service " + D.horaire.debut + " → " + D.horaire.fin + '</div></div><button class="th" data-theme-btn type="button"></button><div class="av">' + esc(D.nom.trim().charAt(0).toUpperCase()) + "</div></div>";
    const mn = '<div class="mn"><button class="sc" id="mp">‹</button><b>' + moisLabel(D.mois) + '</b><button class="sc" id="mx"' + (cur ? " disabled" : "") + ">›</button></div>";
    let h = "";
    if (tab === "home") {
      const pt = D.pointage, net = D.reseau_ok;
      const canIn = !pt, canOut = pt && !pt.depart;
      h = top + '<div class="hero"><small>' + (P.clos ? "Net à payer" : "Gagné à ce jour (net)") + "</small><b>" + F(P.net) + " F</b>" + (P.clos ? "" : "<small>Estimation fin de mois : <b style=\"display:inline;font-size:inherit\">" + F(P.net_projete) + " F</b></small>") + chart(P) + "</div>" +
        '<div class="st"><div><b>' + P.jours_travailles + "/" + P.jours_prevus + "</b><span>Jours travaillés</span></div><div><b>" + P.retards + "</b><span>Retards</span></div><div><b>" + P.absences + "</b><span>Absences</span></div></div>" +
        '<div class="cd"><h2>Pointage</h2><div style="margin-bottom:10px"><span class="chip pill ' + (net ? "ok" : "ko") + '" id="net">' + (net ? "● Wi-Fi du club reconnu" : "✕ Hors du Wi-Fi du club") + '</span> <span class="mu">' + (pt ? "Arrivée " + pt.arrivee + (pt.depart ? " · départ " + pt.depart : "") + (pt.retard ? " (retard)" : "") : "Pas encore pointé aujourd’hui") + "</span></div>" +
        '<button class="pr" id="pa"' + (canIn && net ? "" : " disabled") + '>Je suis arrivé(e)</button><button class="sc" id="pd" style="margin-top:8px"' + (canOut && net ? "" : " disabled") + '>Je pars</button><div class="ms" id="ms">' + esc(msg) + "</div></div>" +
        (D.peut_fermer ? '<div class="cd"><h2>Fermeture de la soirée</h2><p class="mu" style="margin:0 0 10px">Enregistre le départ de tous les employés encore présents, à l’heure actuelle.</p><button class="sc" id="fm" style="color:#c0262d;border-color:#c0262d"' + (net ? "" : " disabled") + '>🔒 Fermer la soirée</button></div>' : "") +
        '<div class="cd"><h2>Détail de mon salaire</h2>' + payLines(P) + "</div>";
    } else if (tab === "mois") {
      h = top + mn + '<div class="cd"><h2>Mes jours de travail</h2>' + (P.jours.map((x) => { const l = LB[x.st], w = new Date(x.jour + "T12:00:00").getDay();
        return '<div class="row"><span>' + JN[w] + " " + +x.jour.slice(8) + '<br><span class="mu">' + (x.arrivee ? x.arrivee + " → " + (x.depart || "…") : x.conge || "") + '</span></span><span class="chip ' + l[1] + '">' + l[0] + "</span></div>"; }).join("") || '<p class="mu">Aucun jour prévu.</p>') + "</div>";
    } else if (tab === "paie") {
      h = top + mn + '<div class="cd"><span class="chip stamp ' + (P.clos ? "ok" : "wr") + '">' + (P.clos ? "Clôturée" : "En cours") + "</span><h2>Fiche de paie — " + moisLabel(D.mois) + '</h2><div class="mu" style="margin-bottom:8px">' + esc(D.nom) + " · " + esc(D.matricule) + " · " + esc(D.fonction || "") + '</div>' +
        '<div class="row"><span>Salaire mensuel de base</span><b>' + F(P.salaire) + " F</b></div>" +
        '<div class="row"><span>Jours prévus / travaillés</span><b>' + P.jours_prevus + " / " + P.jours_travailles + "</b></div>" +
        '<div class="row"><span>Absences · Congés</span><b>' + P.absences + " · " + P.conges + "</b></div>" + payLines(P) +
        (P.clos ? "" : '<p class="mu" style="margin-top:10px">Montants provisoires : ils seront figés à la clôture du mois par votre responsable.</p>') +
        '<button class="sc noprint" id="prt" style="margin-top:12px">Imprimer / enregistrer en PDF</button></div>' +
        (D.bulletins.length ? '<div class="cd noprint"><h2>Mes fiches clôturées</h2>' + D.bulletins.map((b) => '<div class="bl" data-m="' + b.mois + '"><span>' + moisLabel(b.mois) + "</span><b>" + F(b.net) + " F</b></div>").join("") + "</div>" : "");
    } else {
      h = top + '<div class="cd"><h2>Mon profil</h2><div class="row"><span>Nom</span><b>' + esc(D.nom) + '</b></div><div class="row"><span>Matricule</span><b>' + esc(D.matricule) + '</b></div><div class="row"><span>Fonction</span><b>' + esc(D.fonction || "—") + '</b></div><div class="row"><span>Horaire de pointage</span><b>' + D.horaire.debut + " → " + D.horaire.fin + '</b></div><div class="row"><span>Tolérance</span><b>' + D.horaire.tolerance + " min</b></div></div>" +
        '<div class="cd"><h2>Changer mon mot de passe</h2>' + (D.provisoire ? '<p class="mu" style="color:#a16207">Votre mot de passe est provisoire : choisissez-en un nouveau.</p>' : "") + '<input id="o" type="password" placeholder="Mot de passe actuel" autocomplete="current-password"><input id="n" type="password" placeholder="Nouveau mot de passe (6 caractères min.)" autocomplete="new-password"><button class="pr" id="cp">Enregistrer</button><div class="ms" id="ms2"></div></div>' +
        '<div class="cd"><h2>Installer sur mon téléphone</h2><p class="mu" style="margin:0">Ouvrez le menu de votre navigateur puis « Ajouter à l’écran d’accueil » pour retrouver l’application comme une icône.</p></div><button class="sc" id="lo">Se déconnecter</button><div style="height:12px"></div>';
    }
    h += '<div class="tabs"><button data-t="home" class="' + (tab === "home" ? "on" : "") + '">🏠<br>Accueil</button><button data-t="mois" class="' + (tab === "mois" ? "on" : "") + '">📅<br>Mon mois</button><button data-t="paie" class="' + (tab === "paie" ? "on" : "") + '">🧾<br>Fiche de paie</button><button data-t="prof" class="' + (tab === "prof" ? "on" : "") + '">👤<br>Profil</button></div>';
    put(h);
    root.querySelectorAll(".tabs button").forEach((b) => (b.onclick = () => { if (D.provisoire && b.dataset.t !== "prof") return; tab = b.dataset.t; msg = ""; render(); }));
    const shift = (d) => { const t = new Date(y, m - 1 + d, 1); load(t.getFullYear() + "-" + String(t.getMonth() + 1).padStart(2, "0")); };
    if ($("#mp")) $("#mp").onclick = () => shift(-1); if ($("#mx")) $("#mx").onclick = () => shift(1);
    root.querySelectorAll("[data-m]").forEach((x) => (x.onclick = () => load(x.dataset.m)));
    if ($("#prt")) $("#prt").onclick = () => window.print();
    const go = async (a) => { if (busy) return; busy = true; $("#pa").disabled = $("#pd").disabled = true; $("#ms").textContent = "Enregistrement…";
      const x = await rpc("rh_moi_pointer", { p_jeton: tok, p_action: a, p_appareil: dev }); busy = false;
      if (x.code === "session") return logout(true); msg = x.msg || "Erreur, réessayez."; if (navigator.vibrate && x.ok) navigator.vibrate(60); await load(); };
    if ($("#pa")) { $("#pa").onclick = () => go("arrivee"); $("#pd").onclick = () => go("depart"); }
    if ($("#lo")) $("#lo").onclick = () => logout();
    if ($("#net")) $("#net").onclick = () => load();
    if ($("#cp")) $("#cp").onclick = async () => { const x = await rpc("rh_moi_mdp", { p_jeton: tok, p_ancien: $("#o").value, p_nouveau: $("#n").value });
      $("#ms2").style.color = x.ok ? "#15803d" : "#c0262d"; $("#ms2").textContent = x.msg || "Erreur.";
      if (x.ok) { D.provisoire = false; $("#o").value = $("#n").value = ""; setTimeout(() => { tab = "home"; load(); }, 900); } };
  }

  document.addEventListener("visibilitychange", () => { if (!document.hidden && tok && D) load(); });
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  if (tok) load(); else loginView();
})();
