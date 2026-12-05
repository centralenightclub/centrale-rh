-- Fermeture de la soirée par le manager / propriétaire. À exécuter une seule fois (idempotent).
alter table public.rh_employes add column if not exists peut_fermer boolean not null default false;

create table if not exists public.rh_fermetures (
  id bigserial primary key,
  par text not null,
  le timestamptz not null default now(),
  nb int not null default 0
);
alter table public.rh_fermetures enable row level security;
drop policy if exists adm_all on public.rh_fermetures;
create policy adm_all on public.rh_fermetures for all to authenticated using (public.rh_est_admin()) with check (public.rh_est_admin());
grant select on public.rh_fermetures to authenticated;

insert into public.rh_fonctions (nom) select 'Propriétaire' where not exists (select 1 from public.rh_fonctions where nom = 'Propriétaire');

-- Droit donné d'office aux Managers et Propriétaires (modifiable ensuite dans la fiche employé)
update public.rh_employes set peut_fermer = true
 where fonction_id in (select id from public.rh_fonctions where nom in ('Manager','Propriétaire'));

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
  return jsonb_build_object('ok', true, 'matricule', m, 'nom', e.nom, 'fonction', f.nom, 'provisoire', c.provisoire, 'peut_fermer', coalesce(e.peut_fermer,false),
    'aujourdhui', j, 'mois', v_mois,
    'horaire', jsonb_build_object('debut', to_char((h->>'debut')::time,'HH24:MI'), 'fin', to_char((h->>'fin')::time,'HH24:MI'), 'tolerance', h->'tol', 'jours', h->'jours'),
    'pointage', case when pt.id is null then null else jsonb_build_object('arrivee', to_char(pt.arrivee at time zone p.fuseau,'HH24:MI'),
       'depart', to_char(pt.depart at time zone p.fuseau,'HH24:MI'), 'retard', pt.retard) end,
    'reseau_ok', public.rh_reseau_ok(),
    'paie', public.rh_bulletin_ou_calcul(m, v_mois), 'bulletins', bl);
end $$;

create or replace function public.rh_moi_fermer(p_jeton text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare m text := public.rh_valider_jeton(p_jeton); e public.rh_employes; p public.rh_parametres; r record; w record; n int := 0; t timestamptz := now();
begin
  if m is null then return jsonb_build_object('ok', false, 'code', 'session', 'msg', 'Session expirée, reconnectez-vous.'); end if;
  select * into e from public.rh_employes where matricule = m and actif;
  if not found or not e.peut_fermer then return jsonb_build_object('ok', false, 'msg', 'Vous n’avez pas l’autorisation de fermer la soirée.'); end if;
  if not public.rh_reseau_ok() then return jsonb_build_object('ok', false, 'code', 'reseau', 'msg', 'Connectez-vous au Wi-Fi du club pour fermer.'); end if;
  select * into p from public.rh_parametres where id = 1;
  for r in select * from public.rh_pointages where depart is null and arrivee > t - interval '24 hours' for update loop
    select * into w from public.rh_fenetre(r.matricule, r.jour);
    update public.rh_pointages set depart = t, depart_anticipe = (t < w.fin) where id = r.id;
    n := n + 1;
  end loop;
  insert into public.rh_fermetures (par, nb) values (m, n);
  return jsonb_build_object('ok', true, 'nb', n, 'msg', 'Soirée fermée à ' || to_char(t at time zone p.fuseau, 'HH24:MI') || ' : ' || n || ' départ(s) enregistré(s).');
end $$;
revoke all on function public.rh_moi_fermer(text) from public, anon, authenticated;
grant execute on function public.rh_moi_fermer(text) to anon, authenticated;
revoke all on function public.rh_moi(text,text) from public;
grant execute on function public.rh_moi(text,text) to anon, authenticated;

select nom, matricule, peut_fermer from public.rh_employes where peut_fermer;
