-- Run only against a disposable local database. Every identity is fictional.
begin;
insert into auth.users(id, is_anonymous) values
  ('81111111-1111-4111-8111-111111111111', false),
  ('89999999-9999-4999-8999-999999999999', false),
  ('85555555-5555-4555-8555-555555555555', true);
insert into auth.sessions(id, user_id) values
  ('86666666-6666-4666-8666-666666666666', '81111111-1111-4111-8111-111111111111'),
  ('88888888-8888-4888-8888-888888888888', '89999999-9999-4999-8999-999999999999'),
  ('87777777-7777-4777-8777-777777777777', '85555555-5555-4555-8555-555555555555');
insert into public.students(id, owner_user_id, display_name, student_code_hash) values
  ('82222222-2222-4222-8222-222222222222', '81111111-1111-4111-8111-111111111111', 'FICTIONAL TEST OWL', encode(extensions.digest('TESTCODE1234', 'sha256'), 'hex')),
  ('82222222-2222-4222-8222-222222222223', '81111111-1111-4111-8111-111111111111', 'UNAUTHORIZED FIXTURE', null),
  ('82222222-2222-4222-8222-222222222224', '89999999-9999-4999-8999-999999999999', 'OTHER OWNER FIXTURE', null);
insert into public.classes(id, owner_user_id, name, class_code) values
  ('83333333-3333-4333-8333-333333333333', '81111111-1111-4111-8111-111111111111', 'FICTIONAL QA', 'TESTCLASSA'),
  ('83333333-3333-4333-8333-333333333334', '89999999-9999-4999-8999-999999999999', 'OTHER OWNER QA', 'TESTCLASSB');
insert into public.class_memberships(class_id, student_id, owner_user_id) values
  ('83333333-3333-4333-8333-333333333333', '82222222-2222-4222-8222-222222222222', '81111111-1111-4111-8111-111111111111'),
  ('83333333-3333-4333-8333-333333333333', '82222222-2222-4222-8222-222222222223', '81111111-1111-4111-8111-111111111111'),
  ('83333333-3333-4333-8333-333333333334', '82222222-2222-4222-8222-222222222224', '89999999-9999-4999-8999-999999999999');
insert into public.class_product_access(class_id, owner_user_id, product_key) values
  ('83333333-3333-4333-8333-333333333333', '81111111-1111-4111-8111-111111111111', 'first-volo-morphology'),
  ('83333333-3333-4333-8333-333333333334', '89999999-9999-4999-8999-999999999999', 'first-volo-morphology');
insert into public.product_entitlements(owner_user_id, product_key, expires_at) values
  ('81111111-1111-4111-8111-111111111111', 'first-volo-morphology', now() + interval '1 day'),
  ('89999999-9999-4999-8999-999999999999', 'first-volo-morphology', now() + interval '1 day');

select set_config('request.jwt.claim.sub', '81111111-1111-4111-8111-111111111111', true),
  set_config('request.jwt.claims', '{"sub":"81111111-1111-4111-8111-111111111111","session_id":"86666666-6666-4666-8666-666666666666","is_anonymous":false}', true);
set local role authenticated;
do $$ begin
  begin
    perform public.set_morphology_test_authorization('82222222-2222-4222-8222-222222222222', true, true);
    raise exception 'Unapproved educator gained testing capability';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin
  if has_table_privilege('authenticated', 'private.morphology_test_authorizers', 'INSERT') or
    has_table_privilege('authenticated', 'private.morphology_test_authorizations', 'INSERT') then
    raise exception 'Browser can directly enable fictional testing';
  end if;
  if has_function_privilege('anon', 'public.set_morphology_test_authorization(uuid,boolean,boolean)', 'EXECUTE') then
    raise exception 'Unsigned role can authorize testing';
  end if;
end $$;
insert into private.morphology_test_authorizers(owner_user_id, authority_statement) values
  ('81111111-1111-4111-8111-111111111111', 'Fictional local acceptance test only');
set local role authenticated;
do $$ begin
  begin
    perform public.set_morphology_test_authorization('82222222-2222-4222-8222-222222222222', true, false);
    raise exception 'Fictional-data confirmation was not required';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.set_morphology_test_authorization('82222222-2222-4222-8222-222222222224', true, true);
    raise exception 'Another owner learner could be authorized';
  exception when insufficient_privilege then null; end;
  perform public.set_morphology_test_authorization('82222222-2222-4222-8222-222222222222', true, true);
  perform public.set_morphology_test_authorization('82222222-2222-4222-8222-222222222222', true, true);
  if (select count(*) from public.list_morphology_practice_plan_learners()) <> 1 then
    raise exception 'Test learner missing or unapproved learner included';
  end if;
  if jsonb_array_length(public.get_morphology_test_authorization_context()->'authorizations') <> 1 then
    raise exception 'Authorization metadata incorrect';
  end if;
  if not exists(select 1 from public.get_morphology_student_state_for_educator('82222222-2222-4222-8222-222222222222')) then
    raise exception 'Test learner could not open';
  end if;
  begin
    perform public.get_morphology_student_state_for_educator('82222222-2222-4222-8222-222222222223');
    raise exception 'Unapproved learner progress became accessible';
  exception when raise_exception then
    if sqlerrm <> 'Morphology educator student access denied' then raise; end if;
  end;
  perform public.save_morphology_student_state_for_educator(
    '82222222-2222-4222-8222-222222222222', '{"sessions":[{"id":"fictional-session"}]}', now()
  );
  if not exists(select 1 from public.get_morphology_student_state_for_educator('82222222-2222-4222-8222-222222222222')
    where data->'sessions'->0->>'id' = 'fictional-session') then
    raise exception 'Educator test progress did not reopen';
  end if;
  perform public.get_morphology_practice_plan('82222222-2222-4222-8222-222222222222');
end $$;
reset role;
do $$ begin
  if private.parent_permission_allows('81111111-1111-4111-8111-111111111111', '82222222-2222-4222-8222-222222222222', 'first-volo-morphology') then
    raise exception 'Test authorization created parent consent';
  end if;
  if private.morphology_learner_use_allowed('81111111-1111-4111-8111-111111111111', '82222222-2222-4222-8222-222222222222', 'primo-volo') then
    raise exception 'Morphology testing enabled another product';
  end if;
  if (select count(*) from private.morphology_test_authorizations) <> 1 then
    raise exception 'Authorization retry created duplicate records';
  end if;
end $$;
set local role service_role;
do $$ begin
  if not public.parent_student_login_preflight('TESTCLASSA', 'TESTCODE1234') then
    raise exception 'Backend test-login preflight failed';
  end if;
end $$;
reset role;

select set_config('request.jwt.claim.sub', '85555555-5555-4555-8555-555555555555', true),
  set_config('request.jwt.claims', '{"sub":"85555555-5555-4555-8555-555555555555","session_id":"87777777-7777-4777-8777-777777777777","is_anonymous":true}', true);
set local role authenticated;
do $$ begin
  perform public.claim_student_login('TESTCLASSA', 'TESTCODE1234');
  if not exists(select 1 from public.get_morphology_access_context() where access_mode='student') then
    raise exception 'Fictional student did not get Morphology access';
  end if;
  if jsonb_array_length(public.get_morphology_test_authorization_context()->'authorizations') <> 0 then
    raise exception 'Student could inspect educator testing authority';
  end if;
  perform public.save_morphology_student_state('{"sessions":[{"id":"fictional-student-session"}]}', now() + interval '1 second');
  if not exists(select 1 from public.get_morphology_student_state() where data->'sessions'->0->>'id'='fictional-student-session') then
    raise exception 'Fictional student progress did not reopen';
  end if;
end $$;
reset role;

-- Fictional authorization still requires the existing class and session checks.
update public.classes set archived_at = now() where id='83333333-3333-4333-8333-333333333333';
set local role authenticated;
do $$ begin
  if exists(select 1 from public.get_morphology_access_context() where access_mode='student') then
    raise exception 'Test authorization overrode archived class access';
  end if;
  begin
    perform public.save_morphology_student_state('{}', now() + interval '2 seconds');
    raise exception 'Archived class student could save';
  exception when raise_exception then
    if sqlerrm <> 'Morphology student access denied' then raise; end if;
  end;
end $$;
reset role;
update public.classes set archived_at = null where id='83333333-3333-4333-8333-333333333333';

select set_config('request.jwt.claim.sub', '89999999-9999-4999-8999-999999999999', true),
  set_config('request.jwt.claims', '{"sub":"89999999-9999-4999-8999-999999999999","session_id":"88888888-8888-4888-8888-888888888888","is_anonymous":false}', true);
set local role authenticated;
do $$ begin
  if jsonb_array_length(public.get_morphology_test_authorization_context()->'authorizations') <> 0 then
    raise exception 'Another educator saw testing approvals';
  end if;
  perform public.set_morphology_test_authorization('82222222-2222-4222-8222-222222222222', false);
end $$;
reset role;
do $$ begin
  if not private.morphology_learner_use_allowed('81111111-1111-4111-8111-111111111111', '82222222-2222-4222-8222-222222222222', 'first-volo-morphology') then
    raise exception 'Another educator revoked the owner authorization';
  end if;
end $$;

select set_config('request.jwt.claim.sub', '81111111-1111-4111-8111-111111111111', true),
  set_config('request.jwt.claims', '{"sub":"81111111-1111-4111-8111-111111111111","session_id":"86666666-6666-4666-8666-666666666666","is_anonymous":false}', true);
set local role authenticated;
do $$ begin
  perform public.set_morphology_test_authorization('82222222-2222-4222-8222-222222222222', false);
  if exists(select 1 from public.list_morphology_practice_plan_learners()) then
    raise exception 'Revoked testing authorization remained eligible';
  end if;
  begin
    perform public.save_morphology_student_state_for_educator('82222222-2222-4222-8222-222222222222', '{}', now());
    raise exception 'Revoked educator could save';
  exception when raise_exception then
    if sqlerrm <> 'Morphology educator student access denied' then raise; end if;
  end;
  perform public.set_morphology_test_authorization('82222222-2222-4222-8222-222222222222', true, true);
end $$;
reset role;
update private.morphology_test_authorizations set authorized_at=now()-interval '2 days', expires_at=now()-interval '1 day';
do $$ begin
  if private.morphology_learner_use_allowed('81111111-1111-4111-8111-111111111111', '82222222-2222-4222-8222-222222222222', 'first-volo-morphology') then
    raise exception 'Expired test authorization remained usable';
  end if;
end $$;
update private.morphology_test_authorizations set authorized_at=now(), expires_at=now()+interval '1 day';
update private.morphology_test_authorizers set revoked_at=now();
do $$ begin
  if private.morphology_learner_use_allowed('81111111-1111-4111-8111-111111111111', '82222222-2222-4222-8222-222222222222', 'first-volo-morphology') then
    raise exception 'Revoked tester capability remained usable';
  end if;
end $$;
rollback;
