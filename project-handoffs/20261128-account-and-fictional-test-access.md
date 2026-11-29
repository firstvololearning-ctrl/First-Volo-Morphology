# Morphology account and fictional test access handoff

November 28, 2026

## Current state

The account learner picker and fictional testing controls are live. Account student cards include a direct Open Morphology action and a separate View Morphology Progress action. Approved testing accounts can authorize their own fictional learners and revoke that authorization through the Morphology interface.

The About panel, Educator Guide, and shared privacy/status page document these entry points and the testing workflow. The Educator Guide is the existing manual at quick-start.html.

## Published implementation

| Repository | Commit | Change |
| --- | --- | --- |
| First-Volo-Morphology | db2db1a | Show account learners on the home and Program Progress pages. Explain permission blocks. |
| First-Volo-Morphology | d862551 | Add expiring fictional testing capability, per-learner authorization, and self-service controls. |
| First-Volo-Morphology | 1cac747 | Refresh the access script and stylesheet references on both entry pages. |
| First-Volo-Account | cb1498d | Add Open Morphology to each eligible student card and preserve the selected student ID. |

The documentation update containing this handoff follows those implementation commits. Check the repository history and deployment result for its final revision.

## User workflow

1. Sign into My First Volo with the account that owns the class. Browser sessions can belong to different educator accounts.
2. Enable Morphology for the class and add the learner under My Students.
3. Select Open Morphology on the learner card for activities, or View Morphology Progress for records.
4. Inside Morphology, account learners appear under My First Volo students. Browser learners created through Add Learner with Label remain in their separate list.
5. For an account enabled for fictional testing, expand Authorize fictional test learner, confirm fictional data only, and submit Authorize test learner.
6. Read the status and expiration on the card. Revoke test authorization opens the matching revoke action.

Two owner-approved testing accounts were enabled during this work. Their testing windows end on December 28, 2026 in America/New_York. The account emails, internal IDs, activation statements, and per-learner grants are held in private database records.

## Authorization model

- private.morphology_test_authorizers records the accounts enabled for fictional testing, their approval statement, dates, and revocation status.
- private.morphology_test_authorizations records each learner grant, the owning educator, confirmation, dates, and revocation status.
- The tables have RLS enabled and deny direct browser access. Backend preflight can read the testing status.
- get_morphology_test_authorization_context returns the signed-in educator’s testing capability and eligible learner grants.
- set_morphology_test_authorization requires a current permanent educator session. Grants require an enabled testing account, explicit fictional-data confirmation, an owned active learner in an active Morphology-enabled class, and an active educator entitlement.
- A learner grant lasts at most 30 days and ends by the testing account’s expiration. An active-grant retry retains its dates. Revocation is scoped to the owner.
- morphology_learner_use_allowed accepts the existing parent-permission path or an active fictional Morphology test grant. The testing branch is limited to the Morphology product. Existing class, ownership, entitlement, and archive checks continue to apply at the calling entry points.
- Fictional testing is recorded independently of parent-consent verification. Real-student deployment and school adoption still require the applicable authorization and data arrangements.

The production migration is morphology_fictional_test_authorization. Its repository file is supabase/migrations/20261128194437_morphology_fictional_test_authorization.sql. It was applied successfully. Do not reapply it or recreate its tables to enable another tester. Enabling a testing account is a separate operator-approved data action. Once enabled, the educator can manage their own fictional learner grants through the interface.

## Verification completed

- 71 JavaScript checks passed across the account picker, fictional grant/revoke controls, educator-selected context, central sign-in, student revocation, and cloud reconciliation suites.
- Disposable local PostgreSQL tests passed for testing-account restrictions, fictional-data confirmation, ownership isolation, grant retries, educator progress save/reopen, fictional student sign-in and save/reopen, expiry, revoke, class archiving, and product isolation.
- The account-card change passed seven checks, including separate learner destinations, entitlement and class-access gating, student return routing, and the existing account contract.
- Production read checks confirmed the approved fictional learner grants. Browser checks confirmed the original learner opened in Chrome and the other approved testing account opened Test Student in Safari. Both Safari test learners appeared with Test learner authorized status.
- Documentation checks passed for the new anchors, links, workflow labels, current-status wording, and public handoff privacy. Live rendering and published file checks are part of the release verification.

The JavaScript tests use jsdom. The validation session supplied it from a separate local test-dependency directory. The disposable PostgreSQL service used for the authorization tests was shut down after testing.

## Relevant files

| Repository | File | Purpose |
| --- | --- | --- |
| Morphology | js/auth/morphology-access.js | Account roster, testing controls, access gate, selected learner navigation |
| Morphology | morphology-access.css | Learner cards and testing controls |
| Morphology | index.html | Home, account picker, About panel, versioned access assets |
| Morphology | program-progress.html | Account picker and versioned access assets |
| Morphology | quick-start.html | Educator Guide and fictional testing instructions |
| Morphology | scripts/morphology-account-student-picker-test.js | Picker and self-service grant/revoke tests |
| Morphology | scripts/morphology-educator-selected-test.js | Selected learner and cloud isolation tests |
| Morphology | supabase/tests/morphology-fictional-test-authorization.sql | Fictional local database acceptance tests |
| Account | js/account-ui.js | Student-specific product links |
| Account | index.html | Versioned account UI script |
| Account | privacy-status.html | Public availability and authorization status |
| Account | tests/student-morphology-entry.test.cjs | Student-specific direct-open and progress link checks |

## Open work and boundaries

- The school/district authorization route remains to be implemented against verified adoption and agreement records. No district approval was established in this work.
- Real-parent invitations, consent method decisions, final policy work, and the other readiness items on privacy-status.html remain open.
- Testing capability currently expires. The displayed learner expiration can be earlier than 30 days when the account’s testing window ends sooner. Renewal of that window remains an operator action.
- Account email differences between Chrome and Safari caused the reported second access failure. Confirm the current educator account before diagnosing a missing learner or testing control.
- The unrelated inference-test and staging walkthrough work described in earlier chats was consulted for context. This documentation update does not claim to apply or complete that separate patch or broader walkthrough.
- GitHub and Supabase plugins were disconnected at the user’s request. The user subsequently authorized pushing this documentation through the repositories’ existing Git login. This documentation release uses the existing access records.

## Next-session checklist

1. Fetch the latest main branches in both repositories and inspect their working trees before editing.
2. Read this handoff and the linked guide/status sections. Verify the current deployed revision before relying on a cached page.
3. For future access work, identify the educator account, learner, class, product, authorization source, and expiration first.
4. Keep tester enablement separate from per-learner self-service grants. Keep fictional testing separate from verified school or parent authorization.
5. Run checks appropriate to the change and verify the intended browser entry point before reporting completion.

## Live pages

- [Morphology](https://firstvololearning-ctrl.github.io/First-Volo-Morphology/)
- [Account learner instructions](https://firstvololearning-ctrl.github.io/First-Volo-Morphology/quick-start.html#guideAccountLearners)
- [Fictional test learner instructions](https://firstvololearning-ctrl.github.io/First-Volo-Morphology/quick-start.html#guideTestLearners)
- [Current authorization status](https://firstvololearning-ctrl.github.io/First-Volo-Account/privacy-status.html#authorization)
