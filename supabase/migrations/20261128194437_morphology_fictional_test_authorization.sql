-- Explicit, expiring authorization for operator-recorded fictional test learners.
-- Only accounts explicitly enabled for fictional testing can authorize their
-- own learners. Parent and school approval records remain separate.
begin;

create table private.morphology_test_authorizers (
  owner_user_id uuid primary key references auth.users(id) on delete cascade,
  approved_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 days',
  revoked_at timestamptz,
  authority_statement text not null check (length(btrim(authority_statement)) > 0),
  check (expires_at > approved_at and expires_at <= approved_at + interval '30 days')
);
alter table private.morphology_test_authorizers enable row level security;
revoke all on private.morphology_test_authorizers from public, anon, authenticated;

create table private.morphology_test_authorizations (
  student_id uuid not null,
  owner_user_id uuid not null,
  authorized_by uuid not null,
  authorized_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 days',
  revoked_at timestamptz,
  authority_statement text not null check (length(btrim(authority_statement)) > 0),
  primary key (student_id, owner_user_id),
  foreign key (student_id, owner_user_id)
    references public.students(id, owner_user_id) on delete cascade,
  check (authorized_by = owner_user_id),
  check (expires_at > authorized_at and expires_at <= authorized_at + interval '30 days')
);
alter table private.morphology_test_authorizations enable row level security;
revoke all on private.morphology_test_authorizations from public, anon, authenticated;
grant select on private.morphology_test_authorizers, private.morphology_test_authorizations
  to service_role;
create index morphology_test_authorizations_owner_idx
  on private.morphology_test_authorizations(owner_user_id);

create function private.morphology_learner_use_allowed(
  p_owner uuid, p_learner uuid, p_product text
)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $function$
  select private.parent_permission_allows(p_owner, p_learner, p_product)
    or (
      p_product = 'first-volo-morphology'
      and exists (
        select 1 from private.morphology_test_authorizations t
        join private.morphology_test_authorizers a on a.owner_user_id = t.owner_user_id
        join public.students s
          on s.id = t.student_id and s.owner_user_id = t.owner_user_id
        where t.owner_user_id = p_owner
          and t.student_id = p_learner
          and s.archived_at is null
          and a.revoked_at is null
          and a.approved_at <= now()
          and a.expires_at > now()
          and t.revoked_at is null
          and t.authorized_at <= now()
          and t.expires_at > now()
      )
    );
$function$;
revoke all on function private.morphology_learner_use_allowed(uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function private.morphology_learner_use_allowed(uuid, uuid, text) to service_role;

CREATE OR REPLACE FUNCTION private.morphology_plan_actor(p_student_id uuid, p_write boolean)
 RETURNS TABLE(owner_id uuid, learner_id uuid)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare o uuid;s uuid;
begin
 if not private.morphology_plan_session_valid() then raise exception 'Current session required' using errcode='42501';end if;
 if coalesce((auth.jwt()->>'is_anonymous')::boolean,false) then
  if p_write then raise exception 'Educator required' using errcode='42501';end if;
  select educator_id,student_id into o,s from public.get_morphology_access_context() where access_mode='student';
  if p_student_id is not null and p_student_id is distinct from s then raise exception 'Learner access denied' using errcode='42501';end if;
 else
  select educator_user_id,student_id into o,s from private.resolve_morphology_educator_student_context(p_student_id);
 end if;
 if s is null or not private.morphology_learner_use_allowed(o,s,'first-volo-morphology') then raise exception 'Learner access denied' using errcode='42501';end if;
 return query select o,s;
end $function$
;

CREATE OR REPLACE FUNCTION private.resolve_morphology_educator_student_context(p_student_id uuid)
 RETURNS TABLE(educator_user_id uuid, student_id uuid, student_display_name text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select
    s.owner_user_id,
    s.id,
    s.display_name
  from public.students as s
  where p_student_id is not null
    and auth.uid() is not null
    and coalesce((auth.jwt()->>'is_anonymous')::boolean, false) = false
    and s.id = p_student_id
    and s.owner_user_id = auth.uid()
    and s.archived_at is null
    and private.morphology_plan_session_valid()
    and private.morphology_learner_use_allowed(s.owner_user_id, s.id, 'first-volo-morphology')
    and exists (
      select 1
      from public.class_memberships as cm
      join public.classes as c
        on c.id = cm.class_id
       and c.owner_user_id = cm.owner_user_id
       and c.archived_at is null
      join public.class_product_access as cpa
        on cpa.class_id = c.id
       and cpa.owner_user_id = c.owner_user_id
       and cpa.product_key = 'first-volo-morphology'
      where cm.student_id = s.id
        and cm.owner_user_id = s.owner_user_id
    )
    and exists (
      select 1
      from public.product_entitlements as pe
      where pe.owner_user_id = auth.uid()
        and pe.product_key = 'first-volo-morphology'
        and pe.status = 'active'
        and pe.starts_at <= pg_catalog.now()
        and pe.expires_at > pg_catalog.now()
    )
  -- Class identity is intentionally not returned. Membership in any currently
  -- active Morphology-enabled class owned by this educator is sufficient.
  limit 1;
$function$
;

CREATE OR REPLACE FUNCTION private.signup_scope_allowed(o uuid, s uuid, c uuid, p text)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
select exists(select 1 from public.students st
join public.class_memberships cm on cm.student_id=st.id and cm.owner_user_id=st.owner_user_id
join public.classes cl on cl.id=cm.class_id and cl.owner_user_id=cm.owner_user_id
join public.class_product_access ca on ca.class_id=cl.id and ca.owner_user_id=cl.owner_user_id and ca.product_key=p
join public.product_entitlements pe on pe.owner_user_id=st.owner_user_id and pe.product_key=p
where st.id=s and st.owner_user_id=o and cl.id=c and st.archived_at is null and cl.archived_at is null
and pe.status='active' and pe.starts_at<=now() and pe.expires_at>now()
and private.morphology_learner_use_allowed(o,s,p));
$function$
;

CREATE OR REPLACE FUNCTION public.claim_student_login(p_class_code text, p_student_code text)
 RETURNS TABLE(student_id uuid, display_name text, class_id uuid, class_name text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_auth_user_id uuid := auth.uid();
  v_student_id uuid;
  v_display_name text;
  v_class_id uuid;
  v_class_name text;
  v_owner_user_id uuid;
  v_class_code text := regexp_replace(
    upper(coalesce(p_class_code, '')),
    '[^A-Z0-9]',
    '',
    'g'
  );
  v_student_code text := regexp_replace(
    upper(coalesce(p_student_code, '')),
    '[^A-Z0-9]',
    '',
    'g'
  );
begin
  if v_auth_user_id is null
     or (select (auth.jwt()->>'is_anonymous')::boolean) is not true then
    raise exception using errcode = '28000', message = 'Class code or student code could not be verified.';
  end if;

  if char_length(v_class_code) not between 5 and 12
     or char_length(v_student_code) <> 12 then
    raise exception using errcode = '28000', message = 'Class code or student code could not be verified.';
  end if;

  begin
    select s.id, s.display_name, c.id, c.name, c.owner_user_id
      into strict v_student_id, v_display_name, v_class_id, v_class_name, v_owner_user_id
    from public.classes as c
    join public.class_memberships as cm
      on cm.class_id = c.id
     and cm.owner_user_id = c.owner_user_id
    join public.students as s
      on s.id = cm.student_id
     and s.owner_user_id = c.owner_user_id
    where c.archived_at is null
      and s.archived_at is null
      and c.class_code = v_class_code
      and s.student_code_hash is not null
      and s.student_code_hash = encode(extensions.digest(v_student_code, 'sha256'), 'hex');
  exception
    when no_data_found or too_many_rows then
      raise exception using errcode = '28000', message = 'Class code or student code could not be verified.';
  end;

  if not exists (
select 1 from public.class_product_access cpa
join public.product_entitlements pe on pe.owner_user_id=cpa.owner_user_id and pe.product_key=cpa.product_key and pe.status='active' and pe.starts_at<=now() and pe.expires_at>now()
where cpa.class_id=v_class_id and cpa.owner_user_id=v_owner_user_id
and private.morphology_learner_use_allowed(v_owner_user_id,v_student_id,cpa.product_key)
) then raise exception using errcode='28000',message='Class code or student code could not be verified.'; end if;
  insert into public.student_auth_links (
    auth_user_id,
    student_id,
    class_id,
    owner_user_id,
    last_verified_at,
    revoked_at
  )
  values (
    v_auth_user_id,
    v_student_id,
    v_class_id,
    v_owner_user_id,
    now(),
    null
  )
  on conflict (auth_user_id) do update
    set student_id = excluded.student_id,
        class_id = excluded.class_id,
        owner_user_id = excluded.owner_user_id,
        last_verified_at = excluded.last_verified_at,
        revoked_at = null;

  return query
  select v_student_id, v_display_name, v_class_id, v_class_name;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.get_morphology_access_context()
 RETURNS TABLE(access_mode text, student_id uuid, display_name text, class_id uuid, class_name text, educator_id uuid)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_is_anonymous boolean :=
    coalesce((auth.jwt()->>'is_anonymous')::boolean, false);
begin
  if v_uid is null then
    return;
  end if;

  if not v_is_anonymous then
    return query
    select
      'educator'::text, null::uuid, null::text, null::uuid, null::text, v_uid
    where exists (
      select 1
      from public.product_entitlements pe
      where pe.owner_user_id = v_uid
        and pe.product_key = 'first-volo-morphology'
        and pe.status = 'active'
        and pe.starts_at <= now()
        and pe.expires_at > now()
    );
    return;
  end if;

  return query
  select
    'student'::text,
    s.id,
    s.display_name,
    c.id,
    c.name,
    sal.owner_user_id
  from public.student_auth_links sal
  join public.students s
    on s.id = sal.student_id
   and s.owner_user_id = sal.owner_user_id
   and s.archived_at is null
  join public.classes c
    on c.id = sal.class_id
   and c.owner_user_id = sal.owner_user_id
   and c.archived_at is null
  join public.class_memberships cm
    on cm.class_id = sal.class_id
   and cm.student_id = sal.student_id
   and cm.owner_user_id = sal.owner_user_id
  join public.class_product_access cpa
    on cpa.class_id = sal.class_id
   and cpa.owner_user_id = sal.owner_user_id
   and cpa.product_key = 'first-volo-morphology'
  where sal.auth_user_id = v_uid
    and sal.revoked_at is null and private.morphology_learner_use_allowed(sal.owner_user_id,sal.student_id,'first-volo-morphology')
    and sal.class_id is not null
    and exists (
      select 1
      from public.product_entitlements pe
      where pe.owner_user_id = sal.owner_user_id
        and pe.product_key = 'first-volo-morphology'
        and pe.status = 'active'
        and pe.starts_at <= now()
        and pe.expires_at > now()
    )
  limit 1;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.get_student_product_access()
 RETURNS TABLE(product_key text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select distinct cpa.product_key
  from public.student_auth_links as sal
  join public.students as s
    on s.id = sal.student_id
   and s.owner_user_id = sal.owner_user_id
   and s.archived_at is null
  join public.classes as c
    on c.id = sal.class_id
   and c.owner_user_id = sal.owner_user_id
   and c.archived_at is null
  join public.class_memberships as cm
    on cm.class_id = sal.class_id
   and cm.student_id = sal.student_id
   and cm.owner_user_id = sal.owner_user_id
  join public.class_product_access as cpa
    on cpa.class_id = sal.class_id
   and cpa.owner_user_id = sal.owner_user_id
  join public.product_entitlements as pe
    on pe.owner_user_id = sal.owner_user_id
   and pe.product_key = cpa.product_key
   and pe.status = 'active'
   and pe.starts_at <= now()
   and pe.expires_at > now()
  where sal.auth_user_id = auth.uid()
    and sal.revoked_at is null and private.morphology_learner_use_allowed(sal.owner_user_id,sal.student_id,cpa.product_key)
    and (select (auth.jwt()->>'is_anonymous')::boolean) is true
  order by cpa.product_key;
$function$
;

CREATE OR REPLACE FUNCTION public.list_morphology_practice_plan_learners()
 RETURNS TABLE(student_id uuid, display_name text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if not private.morphology_plan_session_valid() or coalesce((auth.jwt()->>'is_anonymous')::boolean,false) then raise exception 'Educator required' using errcode='42501';end if;
 return query select s.id,s.display_name from public.students s
 where s.owner_user_id=auth.uid() and s.archived_at is null
 and private.morphology_learner_use_allowed(s.owner_user_id,s.id,'first-volo-morphology')
 and exists(select 1 from private.resolve_morphology_educator_student_context(s.id))
 order by s.created_at desc,s.id limit 500;
end $function$
;

CREATE OR REPLACE FUNCTION public.parent_student_login_preflight(p_class_code text, p_student_code text)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
select exists (
select 1 from public.students s
join public.class_memberships cm on cm.student_id=s.id and cm.owner_user_id=s.owner_user_id
join public.classes c on c.id=cm.class_id and c.owner_user_id=s.owner_user_id and c.archived_at is null
join public.class_product_access cpa on cpa.class_id=c.id and cpa.owner_user_id=s.owner_user_id
join public.product_entitlements pe on pe.owner_user_id=s.owner_user_id and pe.product_key=cpa.product_key and pe.status='active' and pe.starts_at<=now() and pe.expires_at>now()
where s.archived_at is null
and c.class_code=regexp_replace(upper(coalesce(p_class_code,'')),'[^A-Z0-9]','','g')
and length(regexp_replace(upper(coalesce(p_student_code,'')),'[^A-Z0-9]','','g'))=12
and s.student_code_hash=encode(extensions.digest(regexp_replace(upper(coalesce(p_student_code,'')),'[^A-Z0-9]','','g'),'sha256'),'hex')
and private.morphology_learner_use_allowed(s.owner_user_id,s.id,cpa.product_key)
);
$function$
;

-- Expose only the signed-in educator's testing capability and eligible records.
create function public.get_morphology_test_authorization_context()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  can_authorize boolean;
  authorizations jsonb;
begin
  if auth.uid() is null
    or coalesce((auth.jwt()->>'is_anonymous')::boolean, false)
    or not private.morphology_plan_session_valid() then
    return jsonb_build_object('can_authorize', false, 'authorizations', '[]'::jsonb);
  end if;

  select exists (
    select 1 from private.morphology_test_authorizers a
    where a.owner_user_id = auth.uid() and a.revoked_at is null
      and a.approved_at <= now() and a.expires_at > now()
  ) into can_authorize;

  select coalesce(jsonb_agg(jsonb_build_object(
    'student_id', t.student_id,
    'authorized_at', t.authorized_at,
    'expires_at', least(t.expires_at, a.expires_at)
  ) order by t.student_id), '[]'::jsonb) into authorizations
  from private.morphology_test_authorizations t
  join private.morphology_test_authorizers a on a.owner_user_id = t.owner_user_id
  where t.owner_user_id = auth.uid()
    and can_authorize and t.revoked_at is null
    and t.authorized_at <= now() and t.expires_at > now()
    and exists (select 1 from private.resolve_morphology_educator_student_context(t.student_id));

  return jsonb_build_object('can_authorize', can_authorize, 'authorizations', authorizations);
end;
$function$;
revoke all on function public.get_morphology_test_authorization_context()
  from public, anon, authenticated;
grant execute on function public.get_morphology_test_authorization_context() to authenticated;

create function public.set_morphology_test_authorization(
  p_student_id uuid, p_authorized boolean, p_fictional_only boolean default false
)
returns table (student_id uuid, authorized_at timestamptz, expires_at timestamptz, revoked_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  tester private.morphology_test_authorizers%rowtype;
begin
  if auth.uid() is null
    or coalesce((auth.jwt()->>'is_anonymous')::boolean, false)
    or not private.morphology_plan_session_valid()
    or p_authorized is null then
    raise exception 'Current educator session required' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(
    auth.uid()::text || ':' || p_student_id::text || ':morphology-test-authorization', 0
  ));

  if not p_authorized then
    return query update private.morphology_test_authorizations t
      set revoked_at = coalesce(t.revoked_at, now())
      where t.owner_user_id = auth.uid() and t.student_id = p_student_id
      returning t.student_id, t.authorized_at, t.expires_at, t.revoked_at;
    return;
  end if;

  select * into tester from private.morphology_test_authorizers a
  where a.owner_user_id = auth.uid() and a.revoked_at is null
    and a.approved_at <= now() and a.expires_at > now()
  for share;
  if not found then
    raise exception 'Your account is not enabled for fictional learner testing' using errcode = '42501';
  end if;
  if p_fictional_only is distinct from true then
    raise exception 'Confirm that this learner contains only fictional test data' using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.students s
    where s.id = p_student_id and s.owner_user_id = auth.uid() and s.archived_at is null
      and exists (
        select 1 from public.class_memberships cm
        join public.classes c on c.id = cm.class_id and c.owner_user_id = cm.owner_user_id
          and c.archived_at is null
        join public.class_product_access cpa on cpa.class_id = c.id
          and cpa.owner_user_id = c.owner_user_id and cpa.product_key = 'first-volo-morphology'
        where cm.student_id = s.id and cm.owner_user_id = s.owner_user_id
      )
      and exists (
        select 1 from public.product_entitlements pe
        where pe.owner_user_id = s.owner_user_id and pe.product_key = 'first-volo-morphology'
          and pe.status = 'active' and pe.starts_at <= now() and pe.expires_at > now()
      )
  ) then
    raise exception 'Learner access denied' using errcode = '42501';
  end if;

  -- A retry of an active authorization retains its original dates.
  return query select t.student_id, t.authorized_at, t.expires_at, t.revoked_at
  from private.morphology_test_authorizations t
  where t.student_id = p_student_id and t.owner_user_id = auth.uid()
    and t.revoked_at is null and t.authorized_at <= now() and t.expires_at > now();
  if found then return; end if;

  return query insert into private.morphology_test_authorizations as t (
    student_id, owner_user_id, authorized_by, authorized_at, expires_at, authority_statement
  ) values (
    p_student_id, auth.uid(), auth.uid(), now(), least(now() + interval '30 days', tester.expires_at),
    'Account owner confirmed this learner contains only fictional test data in Morphology.'
  )
  on conflict on constraint morphology_test_authorizations_pkey do update set
    authorized_by = excluded.authorized_by, authorized_at = excluded.authorized_at,
    expires_at = excluded.expires_at, revoked_at = null, authority_statement = excluded.authority_statement
  returning t.student_id, t.authorized_at, t.expires_at, t.revoked_at;
end;
$function$;
revoke all on function public.set_morphology_test_authorization(uuid, boolean, boolean)
  from public, anon, authenticated;
grant execute on function public.set_morphology_test_authorization(uuid, boolean, boolean) to authenticated;

commit;

