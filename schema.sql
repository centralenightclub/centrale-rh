-- =====================================================================
--  CENTRALE RH — Night Club · Schéma Supabase v2 (production)
--  À exécuter UNE fois : Supabase > SQL Editor > New query > Run
--  Remplace l'ancien schéma générique (v1) : à utiliser sur un projet neuf.
-- =====================================================================
create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------
-- 1. TABLES
-- ---------------------------------------------------------------------
create table public.rh_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  cree_le timestamptz not null default now()
);

create or replace function public.rh_ips_valides(a text[]) returns boolean
language plpgsql immutable as $$
declare x text;
begin
  foreach x in array coalesce(a, '{}') loop perform x::inet; end loop;
  return true;
exception when others then return false;
end $$;

create table public.rh_parametres (
  id int primary key default 1 check (id = 1),
  etablissement text not null default 'Centrale Night Club',
  fuseau text not null default 'Africa/Ouagadougou',
  heure_arrivee time not null default '21:00',
  heure_depart time not null default '04:00',
  tolerance_min int not null default 10 check (tolerance_min >= 0),
  retenue_retard numeric not null default 1000 check (retenue_retard >= 0),
  jours int[] not null default '{4,5,6,0}',            -- 0=dim … 6=sam
  heure_bascule time not null default '06:00',          -- avant cette heure, on est encore dans le « jour » précédent
  avance_pointage_min int not null default 120,         -- pointage ouvert X min avant l'heure d'arrivée
  ips text[] not null default '{}' check (public.rh_ips_valides(ips)),  -- IP ou CIDR du Wi-Fi du club
  restreindre_tout boolean not null default true        -- true : tout l'espace employé exige le Wi-Fi ; false : seulement le pointage
);

create table public.rh_fonctions (
  id serial primary key,
  nom text not null unique,
  heure_arrivee time,          -- NULL = hérite des paramètres généraux
  heure_depart time,
  tolerance_min int check (tolerance_min >= 0),
  retenue_retard numeric check (retenue_retard >= 0),
  jours int[],
  salaire_base numeric check (salaire_base >= 0)
);

create sequence public.rh_matricule_seq;
create table public.rh_employes (
  matricule text primary key default ('EMP' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.rh_matricule_seq')::text, 2, '0')),
  nom text not null,
  fonction_id int references public.rh_fonctions(id) on delete set null,
  salaire numeric not null default 0 check (salaire >= 0),   -- salaire mensuel de base
  heure_arrivee time, heure_depart time, jours int[],         -- dérogations individuelles (optionnel)
  date_embauche date,
  telephone text,
  actif boolean not null default true,
  cree_le timestamptz not null default now()
);

create table public.rh_comptes (
  matricule text primary key references public.rh_employes(matricule) on delete cascade,
  identifiant text not null unique check (identifiant ~ '^[a-z0-9._-]{3,40}$'),
  mdp_hash text not null,
  provisoire boolean not null default true,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now()
);

create table public.rh_jetons (
  hash text primary key,
  matricule text not null references public.rh_employes(matricule) on delete cascade,
  cree_le timestamptz not null default now(),
  expire_le timestamptz not null
);

create table public.rh_tentatives (
  id bigserial primary key,
  identifiant text, ip text, ok boolean not null, le timestamptz not null default now()
);
create index on public.rh_tentatives (identifiant, le);
create index on public.rh_tentatives (ip, le);

create table public.rh_pointages (
  id bigserial primary key,
  matricule text not null references public.rh_employes(matricule) on delete cascade,
  jour date not null,
  arrivee timestamptz not null,
  depart timestamptz,
  retard boolean not null default false,
  retard_min int not null default 0,
  depart_anticipe boolean not null default false,
  ip text, appareil text,
  source text not null default 'employe' check (source in ('employe','admin')),
  note text,
  unique (matricule, jour)
);
create index on public.rh_pointages (jour);

create table public.rh_conges (
  id bigserial primary key,
  matricule text not null references public.rh_employes(matricule) on delete cascade,
  du date not null, au date not null,
  type text not null check (type in ('Congé payé','Maladie','Permission','Sans solde')),
  check (au >= du)
);

create table public.rh_ajustements (
  id bigserial primary key,
  matricule text not null references public.rh_employes(matricule) on delete cascade,
  mois text not null check (mois ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  type text not null check (type in ('prime','avance','penalite')),
  montant numeric not null check (montant >= 0),
  motif text,
  date date not null default current_date
);
create index on public.rh_ajustements (matricule, mois);

create table public.rh_bulletins (
  matricule text not null references public.rh_employes(matricule) on delete cascade,
  mois text not null,
  donnees jsonb not null,
  net numeric not null,
  cree_le timestamptz not null default now(),
  primary key (matricule, mois)
);

insert into public.rh_parametres (id) values (1) on conflict do nothing;
insert into public.rh_fonctions (nom, heure_arrivee, heure_depart, jours) values
  ('Serveuse','21:00','04:00',null), ('Barman','21:00','04:00',null),
  ('Disc jockey','23:00','05:00',null), ('Manager','20:00','05:00',null),
  ('Portier / Sécurité','21:00','05:00',null), ('Caissière','21:00','04:00',null),
  ('Plongeur','20:00','03:00',null)
on conflict do nothing;

-- ---------------------------------------------------------------------
-- 2. FONCTIONS INTERNES
-- ---------------------------------------------------------------------
create or replace function public.rh_est_admin() returns boolean
language sql stable security definer set search_path = public as
$$ select exists (select 1 from public.rh_admins where user_id = auth.uid()) $$;

-- IP réelle du client. cf-connecting-ip est posé par Cloudflare (non falsifiable) ;
-- x-forwarded-for n'est qu'un dernier recours.
create or replace function public.rh_ip_client() returns text
language plpgsql stable as $$
declare h json; v text;
begin
  begin h := current_setting('request.headers', true)::json; exception when others then h := null; end;
  if h is null then return null; end if;
  v := coalesce(h->>'cf-connecting-ip', h->>'x-real-ip', split_part(coalesce(h->>'x-forwarded-for',''), ',', 1));
  return nullif(trim(v), '');
end $$;

create or replace function public.rh_reseau_ok() returns boolean
language plpgsql stable security definer set search_path = public as $$
declare v text; ok boolean;
begin
  v := public.rh_ip_client();
  if v is null then return false; end if;
  select exists (select 1 from public.rh_parametres p, unnest(p.ips) x where v::inet <<= x::inet) into ok;
  return coalesce(ok, false);
exception when others then return false;
end $$;

create or replace function public.rh_jour_ouvre() returns date
language sql stable security definer set search_path = public as
$$ select ((now() at time zone fuseau) - heure_bascule::interval)::date from public.rh_parametres where id = 1 $$;

create or replace function public.rh_horaire(p_mat text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare p public.rh_parametres; e public.rh_employes; f public.rh_fonctions;
begin
  select * into p from public.rh_parametres where id = 1;
  select * into e from public.rh_employes where matricule = p_mat;
  select * into f from public.rh_fonctions where id = e.fonction_id;
  return jsonb_build_object(
    'debut',  coalesce(e.heure_arrivee, f.heure_arrivee, p.heure_arrivee),
    'fin',    coalesce(e.heure_depart,  f.heure_depart,  p.heure_depart),
    'tol',    coalesce(f.tolerance_min, p.tolerance_min),
    'retenue',coalesce(f.retenue_retard, p.retenue_retard),
    'jours',  to_jsonb(coalesce(nullif(e.jours,'{}'), nullif(f.jours,'{}'), p.jours)));
end $$;

-- Fenêtre horaire théorique d'un employé pour un jour ouvré donné
create or replace function public.rh_fenetre(p_mat text, p_jour date, out debut timestamptz, out fin timestamptz, out tol int)
language plpgsql stable security definer set search_path = public as $$
declare p public.rh_parametres; h jsonb; d time; f time; base date;
begin
  select * into p from public.rh_parametres where id = 1;
  h := public.rh_horaire(p_mat);
  d := (h->>'debut')::time; f := (h->>'fin')::time; tol := (h->>'tol')::int;
  base := p_jour + case when d < p.heure_bascule then 1 else 0 end;
  debut := (base + d) at time zone p.fuseau;
  fin   := ((base + case when f <= d then 1 else 0 end) + f) at time zone p.fuseau;
end $$;

-- Calcul de paie d'un employé pour un mois (source unique de vérité)
create or replace function public.rh_calcul(p_mat text, p_mois text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  p public.rh_parametres; e public.rh_employes; f public.rh_fonctions; h jsonb;
  d0 date; d1 date; dd date; auj date; jours int[];
  prevus int := 0; trav int := 0; absn int := 0; ret int := 0; conges int := 0; restants int := 0;
  pt public.rh_pointages; cg text; st text; det jsonb := '[]'::jsonb;
  jour_val numeric; base numeric; base_proj numeric; retenue numeric;
  pen_ret numeric; pen_man numeric; prime numeric; avance numeric; net numeric; net_proj numeric;
begin
  if p_mois !~ '^\d{4}-(0[1-9]|1[0-2])$' then return null; end if;
  select * into p from public.rh_parametres where id = 1;
  select * into e from public.rh_employes where matricule = p_mat;
  if not found then return null; end if;
  select * into f from public.rh_fonctions where id = e.fonction_id;
  h := public.rh_horaire(p_mat);
  jours := array(select jsonb_array_elements_text(h->'jours')::int);
  retenue := (h->>'retenue')::numeric;
  d0 := (p_mois || '-01')::date; d1 := (d0 + interval '1 month')::date - 1;
  auj := public.rh_jour_ouvre();

  for dd in select g::date from generate_series(d0, d1, interval '1 day') g loop
    if not (extract(dow from dd)::int = any(jours)) then continue; end if;
    if e.date_embauche is not null and dd < e.date_embauche then continue; end if;
    prevus := prevus + 1;
    select * into pt from public.rh_pointages where matricule = p_mat and jour = dd;
    select c.type into cg from public.rh_conges c
      where c.matricule = p_mat and dd between c.du and c.au order by (c.type = 'Sans solde') desc limit 1;
    if pt.id is not null then
      trav := trav + 1;
      if pt.retard then st := 'R'; ret := ret + 1; else st := 'P'; end if;
    elsif cg is not null then
      if cg = 'Sans solde' then st := 'A'; absn := absn + 1; else st := 'C'; trav := trav + 1; conges := conges + 1; end if;
    elsif dd < auj then st := 'A'; absn := absn + 1;
    elsif dd = auj then st := '?'; restants := restants + 1;
    else st := 'F'; restants := restants + 1;
    end if;
    det := det || jsonb_build_object('jour', dd, 'st', st,
      'arrivee', to_char(pt.arrivee at time zone p.fuseau, 'HH24:MI'),
      'depart',  to_char(pt.depart  at time zone p.fuseau, 'HH24:MI'),
      'retard_min', pt.retard_min, 'conge', cg);
  end loop;

  jour_val := case when prevus > 0 then e.salaire / prevus else 0 end;
  base := round(jour_val * trav);
  base_proj := round(jour_val * (trav + restants));
  select coalesce(sum(montant) filter (where type = 'prime'), 0),
         coalesce(sum(montant) filter (where type = 'avance'), 0),
         coalesce(sum(montant) filter (where type = 'penalite'), 0)
    into prime, avance, pen_man from public.rh_ajustements where matricule = p_mat and mois = p_mois;
  pen_ret := ret * retenue;
  net := base - pen_ret - pen_man + prime - avance;
  net_proj := base_proj - pen_ret - pen_man + prime - avance;
  return jsonb_build_object(
    'matricule', e.matricule, 'nom', e.nom, 'fonction', f.nom, 'mois', p_mois, 'clos', false,
    'salaire', e.salaire, 'jours_prevus', prevus, 'jours_travailles', trav, 'absences', absn,
    'retards', ret, 'conges', conges, 'jours_restants', restants, 'salaire_jour', round(jour_val),
    'base', base, 'base_projetee', base_proj, 'retenue_unitaire', retenue, 'penalite_retards', pen_ret,
    'penalites_manuelles', pen_man, 'prime', prime, 'avance', avance, 'net', net, 'net_projete', net_proj,
    'jours', det);
end $$;

create or replace function public.rh_bulletin_ou_calcul(p_mat text, p_mois text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare b jsonb;
begin
  select donnees || '{"clos":true}'::jsonb into b from public.rh_bulletins where matricule = p_mat and mois = p_mois;
  return coalesce(b, public.rh_calcul(p_mat, p_mois));
end $$;

create or replace function public.rh_valider_jeton(p_jeton text) returns text
language sql stable security definer set search_path = public, extensions as $$
  select j.matricule from public.rh_jetons j
  join public.rh_comptes c on c.matricule = j.matricule
  join public.rh_employes e on e.matricule = j.matricule and e.actif
  where j.hash = encode(extensions.digest(coalesce(p_jeton,''), 'sha256'), 'hex') and j.expire_le > now()
$$;

-- ---------------------------------------------------------------------
-- 3. API EMPLOYÉ (appelable sans compte Supabase — protégée par jeton + réseau)
-- ---------------------------------------------------------------------
create or replace function public.rh_etat() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare p public.rh_parametres;
begin
  select * into p from public.rh_parametres where id = 1;
  return jsonb_build_object('configure', cardinality(p.ips) > 0, 'reseau_ok', public.rh_reseau_ok(),
    'restreindre_tout', p.restreindre_tout, 'heure', to_char(now() at time zone p.fuseau, 'HH24:MI'),
    'jour', public.rh_jour_ouvre(), 'etablissement', p.etablissement);
end $$;

create or replace function public.rh_login(p_identifiant text, p_mdp text) returns jsonb
language plpgsql volatile security definer set search_path = public, extensions as $$
declare p public.rh_parametres; c public.rh_comptes; v_id text := lower(trim(coalesce(p_identifiant,''))); v_ip text := public.rh_ip_client(); tok text; n int;
begin
  select * into p from public.rh_parametres where rh_parametres.id = 1;
  if p.restreindre_tout and not public.rh_reseau_ok() then
    return jsonb_build_object('ok', false, 'code', 'reseau', 'msg', 'Connectez-vous au Wi-Fi du club pour accéder à votre espace.');
  end if;
  select count(*) into n from public.rh_tentatives t where t.ok = false and t.le > now() - interval '15 minutes' and (t.identifiant = v_id or t.ip = v_ip);
  if n >= 8 then return jsonb_build_object('ok', false, 'msg', 'Trop de tentatives. Réessayez dans 15 minutes.'); end if;
  select c2.* into c from public.rh_comptes c2 join public.rh_employes e on e.matricule = c2.matricule and e.actif where c2.identifiant = v_id;
  if not found or c.mdp_hash <> extensions.crypt(coalesce(p_mdp,''), c.mdp_hash) then
    insert into public.rh_tentatives (identifiant, ip, ok) values (v_id, v_ip, false);
    return jsonb_build_object('ok', false, 'msg', 'Identifiant ou mot de passe incorrect.');
  end if;
  delete from public.rh_tentatives t where t.identifiant = v_id;
  delete from public.rh_jetons where expire_le < now();
  tok := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.rh_jetons (hash, matricule, expire_le)
    values (encode(extensions.digest(tok, 'sha256'), 'hex'), c.matricule, now() + interval '30 days');
  return jsonb_build_object('ok', true, 'token', tok, 'provisoire', c.provisoire);
end $$;

create or replace function public.rh_moi(p_jeton text, p_mois text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare p public.rh_parametres; m text; v_mois text; e public.rh_employes; f public.rh_fonctions; h jsonb; pt public.rh_pointages; c public.rh_comptes; j date; bl jsonb;
begin
  m := public.rh_valider_jeton(p_jeton);
  if m is null then return jsonb_build_object('ok', false, 'code', 'session', 'msg', 'Session expirée.'); end if;
  select * into p from public.rh_parametres where id = 1;
  if p.restreindre_tout and not public.rh_reseau_ok() then
    return jsonb_build_object('ok', false, 'code', 'reseau', 'msg', 'Connectez-vous au Wi-Fi du club pour accéder à votre espace.');
  end if;
  j := public.rh_jour_ouvre();
  v_mois := coalesce(p_mois, to_char(j, 'YYYY-MM'));
  select * into e from public.rh_employes where matricule = m;
  select * into f from public.rh_fonctions where id = e.fonction_id;
  select * into c from public.rh_comptes where matricule = m;
  select * into pt from public.rh_pointages where matricule = m and jour = j;
  h := public.rh_horaire(m);
  select coalesce(jsonb_agg(jsonb_build_object('mois', b.mois, 'net', b.net) order by b.mois desc), '[]') into bl
    from public.rh_bulletins b where b.matricule = m;
  return jsonb_build_object('ok', true, 'matricule', m, 'nom', e.nom, 'fonction', f.nom, 'provisoire', c.provisoire,
    'aujourdhui', j, 'mois', v_mois,
    'horaire', jsonb_build_object('debut', to_char((h->>'debut')::time,'HH24:MI'), 'fin', to_char((h->>'fin')::time,'HH24:MI'), 'tolerance', h->'tol', 'jours', h->'jours'),
    'pointage', case when pt.id is null then null else jsonb_build_object('arrivee', to_char(pt.arrivee at time zone p.fuseau,'HH24:MI'),
       'depart', to_char(pt.depart at time zone p.fuseau,'HH24:MI'), 'retard', pt.retard) end,
    'reseau_ok', public.rh_reseau_ok(),
    'paie', public.rh_bulletin_ou_calcul(m, v_mois), 'bulletins', bl);
end $$;

create or replace function public.rh_pointer_core(p_mat text, p_action text, p_appareil text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  p public.rh_parametres; e public.rh_employes; h jsonb; jours int[]; auj date := public.rh_jour_ouvre();
  w record; pt public.rh_pointages; maintenant timestamptz := now(); hl text; lmin int; tard boolean;
begin
  select * into p from public.rh_parametres where id = 1;
  select * into e from public.rh_employes where matricule = p_mat and actif;
  if not found then return jsonb_build_object('ok', false, 'msg', 'Compte inactif.'); end if;
  if not public.rh_reseau_ok() then
    return jsonb_build_object('ok', false, 'code', 'reseau', 'msg', 'Connectez-vous au Wi-Fi du club pour pointer.');
  end if;
  hl := to_char(maintenant at time zone p.fuseau, 'HH24:MI');

  if p_action = 'arrivee' then
    h := public.rh_horaire(p_mat);
    jours := array(select jsonb_array_elements_text(h->'jours')::int);
    if not (extract(dow from auj)::int = any(jours)) then
      return jsonb_build_object('ok', false, 'msg', 'Aujourd’hui n’est pas un jour de travail prévu pour vous.'); end if;
    if exists (select 1 from public.rh_conges where matricule = p_mat and auj between du and au) then
      return jsonb_build_object('ok', false, 'msg', 'Vous êtes en congé ou permission aujourd’hui.'); end if;
    if exists (select 1 from public.rh_pointages where matricule = p_mat and jour = auj) then
      return jsonb_build_object('ok', false, 'msg', 'Arrivée déjà enregistrée aujourd’hui.'); end if;
    select * into w from public.rh_fenetre(p_mat, auj);
    if maintenant < w.debut - make_interval(mins => p.avance_pointage_min) then
      return jsonb_build_object('ok', false, 'msg', 'Trop tôt : le pointage ouvre à ' ||
        to_char((w.debut - make_interval(mins => p.avance_pointage_min)) at time zone p.fuseau, 'HH24:MI') || '.'); end if;
    lmin := greatest(0, ceil(extract(epoch from (maintenant - w.debut)) / 60)::int);
    tard := lmin > w.tol;
    begin
      insert into public.rh_pointages (matricule, jour, arrivee, retard, retard_min, ip, appareil)
        values (p_mat, auj, maintenant, tard, lmin, public.rh_ip_client(), left(p_appareil, 64));
    exception when unique_violation then
      return jsonb_build_object('ok', false, 'msg', 'Arrivée déjà enregistrée aujourd’hui.');
    end;
    return jsonb_build_object('ok', true, 'retard', tard,
      'msg', case when tard then 'Arrivée enregistrée à ' || hl || ' — en retard (' || lmin || ' min).' else 'Arrivée enregistrée à ' || hl || '. Bon service !' end);
  end if;

  if p_action = 'depart' then
    select * into pt from public.rh_pointages where matricule = p_mat and depart is null
      and arrivee > maintenant - interval '24 hours' order by arrivee desc limit 1;
    if not found then return jsonb_build_object('ok', false, 'msg', 'Aucune arrivée à clôturer.'); end if;
    select * into w from public.rh_fenetre(p_mat, pt.jour);
    update public.rh_pointages set depart = maintenant, depart_anticipe = (maintenant < w.fin) where id = pt.id;
    return jsonb_build_object('ok', true, 'retard', false,
      'msg', 'Départ enregistré à ' || hl || '.' || case when maintenant < w.fin then ' (départ avant l’heure prévue)' else ' Bonne fin de service !' end);
  end if;
  return jsonb_build_object('ok', false, 'msg', 'Action inconnue.');
end $$;

create or replace function public.rh_moi_pointer(p_jeton text, p_action text, p_appareil text default null) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare m text := public.rh_valider_jeton(p_jeton);
begin
  if m is null then return jsonb_build_object('ok', false, 'code', 'session', 'msg', 'Session expirée, reconnectez-vous.'); end if;
  return public.rh_pointer_core(m, p_action, p_appareil);
end $$;

create or replace function public.rh_moi_mdp(p_jeton text, p_ancien text, p_nouveau text) returns jsonb
language plpgsql volatile security definer set search_path = public, extensions as $$
declare m text := public.rh_valider_jeton(p_jeton); c public.rh_comptes;
begin
  if m is null then return jsonb_build_object('ok', false, 'msg', 'Session expirée.'); end if;
  if length(coalesce(p_nouveau,'')) < 8 then return jsonb_build_object('ok', false, 'msg', 'Le nouveau mot de passe doit avoir au moins 8 caractères.'); end if;
  select * into c from public.rh_comptes where matricule = m;
  if c.mdp_hash <> extensions.crypt(coalesce(p_ancien,''), c.mdp_hash) then return jsonb_build_object('ok', false, 'msg', 'Ancien mot de passe incorrect.'); end if;
  update public.rh_comptes set mdp_hash = extensions.crypt(p_nouveau, extensions.gen_salt('bf', 10)), provisoire = false, maj_le = now() where matricule = m;
  return jsonb_build_object('ok', true, 'msg', 'Mot de passe modifié.');
end $$;

create or replace function public.rh_moi_logout(p_jeton text) returns void
language sql volatile security definer set search_path = public, extensions as
$$ delete from public.rh_jetons where hash = encode(extensions.digest(coalesce(p_jeton,''), 'sha256'), 'hex') $$;

-- ---------------------------------------------------------------------
-- 4. API ADMINISTRATEUR (compte Supabase Auth + présent dans rh_admins)
-- ---------------------------------------------------------------------
create or replace function public.rh_devenir_admin() returns boolean
language plpgsql volatile security definer set search_path = public as $$
begin
  if auth.uid() is null then return false; end if;
  if exists (select 1 from public.rh_admins where user_id = auth.uid()) then return true; end if;
  if not exists (select 1 from public.rh_admins) then
    insert into public.rh_admins (user_id) values (auth.uid()); return true;
  end if;
  return false;
end $$;

create or replace function public.rh_ajouter_admin(p_email text) returns boolean
language plpgsql volatile security definer set search_path = public, auth as $$
declare u uuid;
begin
  if not public.rh_est_admin() then raise exception 'Accès refusé'; end if;
  select id into u from auth.users where lower(email) = lower(trim(p_email));
  if u is null then return false; end if;
  insert into public.rh_admins (user_id) values (u) on conflict do nothing; return true;
end $$;

create or replace function public.rh_compte_creer(p_matricule text, p_identifiant text, p_mdp text) returns void
language plpgsql volatile security definer set search_path = public, extensions as $$
begin
  if not public.rh_est_admin() then raise exception 'Accès refusé'; end if;
  if length(coalesce(p_mdp,'')) < 8 then raise exception 'Mot de passe : 8 caractères minimum'; end if;
  insert into public.rh_comptes (matricule, identifiant, mdp_hash, provisoire)
    values (p_matricule, lower(trim(p_identifiant)), extensions.crypt(p_mdp, extensions.gen_salt('bf', 10)), true)
  on conflict (matricule) do update set mdp_hash = excluded.mdp_hash, provisoire = true, maj_le = now();
  delete from public.rh_jetons where matricule = p_matricule;
end $$;

create or replace function public.rh_diagnostic_reseau() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.rh_est_admin() then raise exception 'Accès refusé'; end if;
  return jsonb_build_object('ip', public.rh_ip_client(), 'reseau_ok', public.rh_reseau_ok(),
    'ips', (select to_jsonb(ips) from public.rh_parametres where id = 1));
end $$;

create or replace function public.rh_ip_ajouter_courante() returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare v text := public.rh_ip_client();
begin
  if not public.rh_est_admin() then raise exception 'Accès refusé'; end if;
  if v is null then raise exception 'IP non détectée'; end if;
  -- IPv6 : on autorise le préfixe /64 du réseau (les téléphones changent d'adresse privée) ; IPv4 : l'adresse exacte
  if position(':' in v) > 0 then v := network(set_masklen(v::inet, 64))::text; end if;
  update public.rh_parametres set ips = (select array(select distinct x from unnest(ips || v) x)) where id = 1;
  return public.rh_diagnostic_reseau();
end $$;

create or replace function public.rh_paie_mois(p_mois text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.rh_est_admin() then raise exception 'Accès refusé'; end if;
  return coalesce((select jsonb_agg(public.rh_bulletin_ou_calcul(e.matricule, p_mois) order by e.nom)
                   from public.rh_employes e where e.actif or exists (select 1 from public.rh_bulletins b where b.matricule = e.matricule and b.mois = p_mois)), '[]');
end $$;

create or replace function public.rh_cloturer_mois(p_mois text) returns int
language plpgsql volatile security definer set search_path = public as $$
declare n int; cur text := to_char(public.rh_jour_ouvre(), 'YYYY-MM');
begin
  if not public.rh_est_admin() then raise exception 'Accès refusé'; end if;
  if p_mois > cur then raise exception 'Impossible de clôturer un mois futur'; end if;
  insert into public.rh_bulletins (matricule, mois, donnees, net)
    select e.matricule, p_mois, c, (c->>'net')::numeric
    from public.rh_employes e, lateral (select public.rh_calcul(e.matricule, p_mois) c) x
    where e.actif and c is not null
  on conflict (matricule, mois) do nothing;
  get diagnostics n = row_count; return n;
end $$;

create or replace function public.rh_rouvrir_mois(p_mois text) returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  if not public.rh_est_admin() then raise exception 'Accès refusé'; end if;
  delete from public.rh_bulletins where mois = p_mois;
end $$;

-- Correction manuelle d'une présence : P (à l'heure), R (retard), A (absent = suppression)
create or replace function public.rh_marquer(p_mat text, p_jour date, p_etat text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare w record;
begin
  if not public.rh_est_admin() then raise exception 'Accès refusé'; end if;
  if p_etat = 'A' then delete from public.rh_pointages where matricule = p_mat and jour = p_jour; return; end if;
  select * into w from public.rh_fenetre(p_mat, p_jour);
  insert into public.rh_pointages (matricule, jour, arrivee, depart, retard, retard_min, source, note)
  values (p_mat, p_jour,
          case when p_etat = 'R' then w.debut + make_interval(mins => w.tol + 1) else w.debut end,
          w.fin, p_etat = 'R', case when p_etat = 'R' then w.tol + 1 else 0 end, 'admin', 'Saisie administrateur')
  on conflict (matricule, jour) do update set retard = excluded.retard, retard_min = excluded.retard_min,
    arrivee = excluded.arrivee, depart = coalesce(public.rh_pointages.depart, excluded.depart), source = 'admin';
end $$;

-- ---------------------------------------------------------------------
-- 5. SÉCURITÉ : RLS + droits
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['rh_admins','rh_parametres','rh_fonctions','rh_employes','rh_comptes','rh_jetons',
                           'rh_tentatives','rh_pointages','rh_conges','rh_ajustements','rh_bulletins'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, public', t);
    if t not in ('rh_jetons','rh_tentatives','rh_admins') then
      execute format('create policy admin_all on public.%I for all to authenticated using (public.rh_est_admin()) with check (public.rh_est_admin())', t);
    end if;
  end loop;
end $$;
create policy admin_lit on public.rh_admins for select to authenticated using (user_id = auth.uid() or public.rh_est_admin());
revoke all on public.rh_jetons, public.rh_tentatives from authenticated;
-- le hash du mot de passe n'est jamais lisible depuis l'API
revoke all on public.rh_comptes from authenticated;
grant select (matricule, identifiant, provisoire, cree_le, maj_le), delete on public.rh_comptes to authenticated;
grant select on public.rh_admins to authenticated;
grant select, insert, update, delete on public.rh_parametres, public.rh_fonctions, public.rh_employes,
  public.rh_pointages, public.rh_conges, public.rh_ajustements, public.rh_bulletins to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- Fonctions : tout est fermé, puis on ouvre ce qui doit l'être
do $$
declare r record;
begin
  for r in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname like 'rh\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', r.sig);
  end loop;
end $$;
grant execute on function public.rh_est_admin() to authenticated;
grant execute on function public.rh_etat(), public.rh_login(text,text), public.rh_moi(text,text),
  public.rh_moi_pointer(text,text,text), public.rh_moi_mdp(text,text,text), public.rh_moi_logout(text) to anon, authenticated;
grant execute on function public.rh_devenir_admin(), public.rh_ajouter_admin(text), public.rh_compte_creer(text,text,text),
  public.rh_diagnostic_reseau(), public.rh_ip_ajouter_courante(), public.rh_paie_mois(text),
  public.rh_cloturer_mois(text), public.rh_rouvrir_mois(text), public.rh_marquer(text,date,text) to authenticated;

-- Nécessaire : la contrainte CHECK sur rh_parametres.ips appelle cette fonction avec les droits de l utilisateur
grant execute on function public.rh_ips_valides(text[]) to authenticated;
