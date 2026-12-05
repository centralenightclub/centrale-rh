-- =====================================================================
--  CENTRALE RH — MISE À JOUR (à exécuter UNE fois dans Supabase > SQL Editor)
--  1) Modification des pointages par l'administrateur
--  2) Mot de passe : minimum 6 caractères (l'employé remplace le 1234)
--  3) Import des 19 employés + création de leurs comptes (mot de passe provisoire 1234)
--  Sans danger si exécuté deux fois (aucun doublon).
-- =====================================================================

-- ---------- 1. Modifier / créer un pointage (l'admin saisit les heures réelles) ----------
create or replace function public.rh_pointage_modifier(p_mat text, p_jour date, p_arrivee time, p_depart time, p_note text default null)
returns void language plpgsql volatile security definer set search_path = public as $$
declare p public.rh_parametres; w record; a timestamptz; d timestamptz; lmin int; base date;
begin
  if not public.rh_est_admin() then raise exception 'Accès refusé'; end if;
  if p_arrivee is null then raise exception 'L’heure d’arrivée est obligatoire'; end if;
  if not exists (select 1 from public.rh_employes where matricule = p_mat) then raise exception 'Employé inconnu'; end if;
  select * into p from public.rh_parametres where id = 1;
  select * into w from public.rh_fenetre(p_mat, p_jour);
  -- une arrivée avant l'heure de bascule (ex. 01:30) appartient au service commencé la veille
  base := p_jour + case when p_arrivee < p.heure_bascule then 1 else 0 end;
  a := (base + p_arrivee) at time zone p.fuseau;
  if p_depart is not null then
    d := ((base + case when p_depart <= p_arrivee then 1 else 0 end) + p_depart) at time zone p.fuseau;
  end if;
  lmin := greatest(0, ceil(extract(epoch from (a - w.debut)) / 60)::int);
  insert into public.rh_pointages (matricule, jour, arrivee, depart, retard, retard_min, depart_anticipe, source, note)
  values (p_mat, p_jour, a, d, lmin > w.tol, lmin, d is not null and d < w.fin, 'admin', coalesce(p_note, 'Saisi par l’administrateur'))
  on conflict (matricule, jour) do update set arrivee = excluded.arrivee, depart = excluded.depart,
    retard = excluded.retard, retard_min = excluded.retard_min, depart_anticipe = excluded.depart_anticipe,
    source = 'admin', note = excluded.note;
end $$;
revoke all on function public.rh_pointage_modifier(text, date, time, time, text) from public, anon, authenticated;
grant execute on function public.rh_pointage_modifier(text, date, time, time, text) to authenticated;

-- ---------- 2. Règles de mot de passe ----------
create or replace function public.rh_moi_mdp(p_jeton text, p_ancien text, p_nouveau text) returns jsonb
language plpgsql volatile security definer set search_path = public, extensions as $$
declare m text := public.rh_valider_jeton(p_jeton); c public.rh_comptes;
begin
  if m is null then return jsonb_build_object('ok', false, 'msg', 'Session expirée.'); end if;
  if length(coalesce(p_nouveau, '')) < 6 then return jsonb_build_object('ok', false, 'msg', 'Le nouveau mot de passe doit avoir au moins 6 caractères.'); end if;
  if p_nouveau = coalesce(p_ancien, '') then return jsonb_build_object('ok', false, 'msg', 'Choisissez un mot de passe différent de l’ancien.'); end if;
  select * into c from public.rh_comptes where matricule = m;
  if c.mdp_hash <> extensions.crypt(coalesce(p_ancien, ''), c.mdp_hash) then return jsonb_build_object('ok', false, 'msg', 'Ancien mot de passe incorrect.'); end if;
  update public.rh_comptes set mdp_hash = extensions.crypt(p_nouveau, extensions.gen_salt('bf', 10)), provisoire = false, maj_le = now() where matricule = m;
  return jsonb_build_object('ok', true, 'msg', 'Mot de passe modifié.');
end $$;

create or replace function public.rh_compte_creer(p_matricule text, p_identifiant text, p_mdp text) returns void
language plpgsql volatile security definer set search_path = public, extensions as $$
begin
  if not public.rh_est_admin() then raise exception 'Accès refusé'; end if;
  if length(coalesce(p_mdp, '')) < 4 then raise exception 'Mot de passe : 4 caractères minimum'; end if;
  insert into public.rh_comptes (matricule, identifiant, mdp_hash, provisoire)
    values (p_matricule, lower(trim(p_identifiant)), extensions.crypt(p_mdp, extensions.gen_salt('bf', 10)), true)
  on conflict (matricule) do update set mdp_hash = excluded.mdp_hash, provisoire = true, maj_le = now();
  delete from public.rh_jetons where matricule = p_matricule;
end $$;

-- ---------- 3. Fonctions (noms du PDF) ----------
update public.rh_fonctions set nom = 'Disc jokey' where nom = 'Disc jockey' and not exists (select 1 from public.rh_fonctions where nom = 'Disc jokey');
update public.rh_fonctions set nom = 'Portier'    where nom = 'Portier / Sécurité' and not exists (select 1 from public.rh_fonctions where nom = 'Portier');
insert into public.rh_fonctions (nom) select x from unnest(array['Serveuse','Barman','Disc jokey','Manager','Portier','Caissière','Plongeur']) x
  where not exists (select 1 from public.rh_fonctions f where lower(f.nom) = lower(x));

-- ---------- 4. Employés + comptes (mot de passe provisoire 1234) ----------
do $$
declare r record; m text; fid int; ident text; hash text := extensions.crypt('1234', extensions.gen_salt('bf', 10));
begin
  for r in select * from (values
    (1,  'André',            'Plongeur',   30000),
    (2,  'BARRO Yazid',      'Barman',     60000),
    (3,  'BASSINGA Gildas',  'Disc jokey', 120000),
    (4,  'BOUAZO Dorcas',    'Manager',    80000),
    (5,  'CHARITY',          'Serveuse',   50000),
    (6,  'CHIDIMA',          'Serveuse',   50000),
    (7,  'BINTOU',           'Serveuse',   50000),
    (8,  'FARIDA',           'Serveuse',   50000),
    (9,  'KONE FARIDA',      'Serveuse',   50000),
    (10, 'GNAGNE Melissa',   'Serveuse',   50000),
    (11, 'KIENOU Denis',     'Barman',     70000),
    (12, 'LA PUISSANCE',     'Portier',    100000),
    (13, 'CONSEIGA Rosine',  'Caissière',  80000),
    (14, 'RAOUDA',           'Serveuse',   50000),
    (15, 'ANGE',             'Serveuse',   50000),
    (16, 'VICTOIRE',         'Serveuse',   50000),
    (17, 'ZEBA Adama',       'Disc jokey', 150000),
    (18, 'ANDRE 2',          'Plongeur',   35000),
    (19, 'FATIM',            'Serveuse',   50000)
  ) as t(n, nom, fonction, salaire) order by n loop
    select id into fid from public.rh_fonctions where lower(nom) = lower(r.fonction) limit 1;
    select matricule into m from public.rh_employes where lower(nom) = lower(r.nom) limit 1;
    if m is null then
      insert into public.rh_employes (nom, fonction_id, salaire) values (r.nom, fid, r.salaire) returning matricule into m;
    end if;
    if not exists (select 1 from public.rh_comptes where matricule = m) then
      ident := regexp_replace(translate(lower(r.nom), 'àâäéèêëîïôöùûüç', 'aaaeeeeiioouuuc'), '[^a-z0-9]+', '.', 'g');
      ident := trim(both '.' from ident);
      if exists (select 1 from public.rh_comptes where identifiant = ident) then ident := ident || '.' || lower(right(m, 2)); end if;
      insert into public.rh_comptes (matricule, identifiant, mdp_hash, provisoire) values (m, ident, hash, true);
    end if;
  end loop;
end $$;

-- Récapitulatif : identifiants créés (mot de passe provisoire : 1234)
select e.matricule, e.nom, f.nom as fonction, e.salaire, c.identifiant, '1234' as mot_de_passe_provisoire
from public.rh_employes e
left join public.rh_fonctions f on f.id = e.fonction_id
left join public.rh_comptes c on c.matricule = e.matricule
order by e.matricule;
