(function () {
  "use strict";

  const SUPABASE_URL =
    "https://apkvvspubolyxlqtlkto.supabase.co";
  const SUPABASE_PUBLISHABLE_KEY =
    "sb_publishable_0O4rNLfhuW18xYRZSPkLpw_xyXR9d3n";
  const STUDENT_ACCESS_CHECK_INTERVAL_MS = 15_000;
  const PRODUCT_KEY = "first-volo-morphology";
  const EDUCATOR_SELECTED_PROGRESS_PREFIX =
    "firstVoloMorphologyProgressV1:educator-selected:";
  const FIRST_VOLO_URL =
    "https://firstvololearning-ctrl.github.io/First-Volo-Account/";
  const EDUCATOR_SIGN_IN_URL =
    `${FIRST_VOLO_URL}?returnTo=morphology`;
  const STUDENT_SIGN_IN_URL =
    `${FIRST_VOLO_URL}student-login.html?returnTo=morphology`;
  const CANONICAL_UUID_PATTERN =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const EDUCATOR_ONLY_PAGES = new Set([
    "program-progress.html",
    "session-materials.html",
    "session-guide.html",
    "educator-resources.html",
    "morphology-target-builder.html",
    "progress-monitoring.html",
    "flight-a-assessment.html",
    "flight-b-assessment.html",
    "flight-c-assessment.html",
    "curriculum-map.html",
    "extend-learning.html",
    "printables.html",
    "quick-start.html",
    "research.html",
    "research-evidence-new.html"
  ]);

  const LOCKED_CONTEXT = Object.freeze({
    status: "locked",
    accessReason: null,
    mode: null,
    userId: null,
    studentId: null,
    classId: null,
    educatorId: null
  });

  if (!window.supabase?.createClient) {
    window.FirstVoloMorphologyAccess = {
      client: null,
      getContext: () => LOCKED_CONTEXT,
      whenReady: () => Promise.resolve(LOCKED_CONTEXT),
      subscribe(listener) {
        listener(LOCKED_CONTEXT);
        return () => {};
      }
    };
    return;
  }

  const client = window.supabase.createClient(
    SUPABASE_URL,
    SUPABASE_PUBLISHABLE_KEY,
    {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true
      }
    }
  );

  let generation = 0;
  let currentUser = null;
  let context = Object.freeze({
    ...LOCKED_CONTEXT,
    status: "loading"
  });
  let readyPromise = Promise.resolve(context);
  let selectedReadAbortController = null;
  let studentAccessCheck = null;
  const listeners = new Set();

  function installAccessShell() {
    const build = () => {
      if (document.getElementById("morphologyAccessGate")) return;
      const gate = document.createElement("main");
      gate.id = "morphologyAccessGate";
      gate.innerHTML = '<div><h1>Checking First Volo access…</h1><p>Please wait.</p></div>';
      document.body.prepend(gate);
    };
    document.readyState === "loading"
      ? document.addEventListener("DOMContentLoaded", build, { once: true })
      : build();
  }

  function currentPageName() {
    return window.location.pathname.split("/").pop() || "index.html";
  }

  function requestedStudentTarget() {
    const values = new URLSearchParams(
      window.location.search
    ).getAll("studentId");

    if (values.length === 0) {
      return { present: false, studentId: null, valid: true };
    }

    const studentId = values.length === 1
      ? values[0].trim()
      : "";

    return {
      present: true,
      studentId,
      valid:
        values.length === 1 &&
        CANONICAL_UUID_PATTERN.test(studentId)
    };
  }

  function preserveSelectedStudentNavigation(next) {
    if (
      next.status !== "authorized" ||
      next.mode !== "educator-selected" ||
      !next.studentId
    ) {
      return;
    }

    const pagePath = window.location.pathname;
    const appBasePath = pagePath.slice(
      0,
      pagePath.lastIndexOf("/") + 1
    );
    const links = document.querySelectorAll?.("a[href]") || [];

    links.forEach((link) => {
      if (link.hasAttribute?.("data-morphology-student-choice")) {
        return;
      }
      const href = link.getAttribute("href");

      if (!href || href.startsWith("#")) {
        return;
      }

      let url;
      try {
        url = new URL(href, window.location.href);
      } catch (_error) {
        return;
      }

      const isInternalPage =
        url.origin === window.location.origin &&
        url.pathname.startsWith(appBasePath) &&
        (url.pathname.endsWith("/") ||
          url.pathname.endsWith(".html"));

      if (!isInternalPage) {
        return;
      }

      url.searchParams.set("studentId", next.studentId);
      link.setAttribute("href", url.href);
    });
  }

  function createTestAuthorizationControls(student, ownerId) {
    const authorized = Boolean(student.test_authorized_until);
    const details = document.createElement("details");
    details.className = "morphology-test-authorization-controls";
    const summary = document.createElement("summary");
    summary.textContent = authorized
      ? "Revoke test authorization" : "Authorize fictional test learner";
    const form = document.createElement("form");
    const explanation = document.createElement("p");
    explanation.textContent = authorized
      ? `Revoke fictional testing authorization for ${student.display_name}?`
      : `Authorize ${student.display_name} for fictional testing for up to 30 days.`;
    form.append(explanation);
    const confirmation = document.createElement("input");
    if (!authorized) {
      const label = document.createElement("label");
      confirmation.type = "checkbox";
      confirmation.required = true;
      label.append(confirmation, document.createTextNode(
        " I confirm this learner contains only fictional test data and no real student information."
      ));
      form.append(label);
    }
    const save = document.createElement("button");
    save.type = "submit";
    save.className = "morphology-access-return";
    save.textContent = authorized ? "Revoke authorization" : "Authorize test learner";
    const message = document.createElement("p");
    message.setAttribute("role", "status");
    form.append(save, message);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!form.reportValidity() || context.userId !== ownerId) return;
      const expectedGeneration = generation;
      save.disabled = true;
      message.textContent = "Saving authorization…";
      try {
        const result = await client.rpc("set_morphology_test_authorization", {
          p_student_id: student.student_id,
          p_authorized: !authorized,
          p_fictional_only: !authorized && confirmation.checked
        });
        if (result.error) throw new Error("Authorization could not be saved");
        if (expectedGeneration !== generation) return;
        await resolveForSession({ user: currentUser });
      } catch (_error) {
        message.textContent = "Authorization could not be saved. Please try again.";
        save.disabled = false;
      }
    });
    details.append(summary, form);
    return details;
  }

  function renderEducatorStudents(next) {
    const roster = document.getElementById("morphologyAccountStudents");
    if (!roster) return;

    roster.hidden = next.status !== "authorized" ||
      !["educator", "educator-selected"].includes(next.mode);
    if (roster.hidden) {
      roster.replaceChildren();
      return;
    }

    const heading = document.createElement("h3");
    heading.textContent = "My First Volo students";
    const description = document.createElement("p");
    description.textContent = "Choose a student from your Morphology-enabled classes.";
    const choices = document.createElement("div");
    choices.className = "morphology-account-student-choices";

    for (const student of next.educatorStudents || []) {
      const choice = document.createElement("div");
      choice.className = "morphology-account-student-card";
      const link = document.createElement("a");
      const url = new URL(window.location.href);
      url.searchParams.set("studentId", student.student_id);
      link.href = url.href;
      link.className = "morphology-account-student-choice";
      link.setAttribute("data-morphology-student-choice", "");
      const name = document.createElement("span");
      name.textContent = student.display_name;
      link.append(name);
      if (student.student_id === next.studentId) {
        link.setAttribute("aria-current", "true");
      }
      if (student.test_authorized_until && student.progress_available === true) {
        const status = document.createElement("small");
        status.className = "morphology-test-authorized-status";
        status.textContent = "Test learner authorized";
        link.append(status);
        const expiry = document.createElement("p");
        expiry.className = "morphology-test-expiry";
        expiry.textContent = "Your fictional testing authorization expires " +
          new Date(student.test_authorized_until).toLocaleDateString() + ".";
        choice.append(expiry);
      } else if (student.progress_available === false) {
        const status = document.createElement("small");
        status.textContent = "Permission needed";
        link.append(status);
      }
      choice.prepend(link);
      if (next.canAuthorizeTestLearners &&
          (student.test_authorized_until || student.progress_available === false)) {
        choice.append(createTestAuthorizationControls(student, next.userId));
      }
      choices.append(choice);
    }

    const message = document.createElement("p");
    message.setAttribute("role", "status");
    message.textContent = next.rosterUnavailable
      ? "Your account students could not be loaded. Refresh this page to try again."
      : next.educatorStudents?.length
        ? ""
        : "No students are in your Morphology-enabled classes yet.";
    message.hidden = !message.textContent;
    const manage = document.createElement("a");
    manage.href = FIRST_VOLO_URL;
    manage.textContent = "Add or manage account students";
    roster.replaceChildren(heading, description, choices, message, manage);
  }

  function applyAccessUI(next) {
    const wrongRole = next.mode === "student" &&
      EDUCATOR_ONLY_PAGES.has(currentPageName());
    document.documentElement.dataset.morphologyPageAllowed =
      String(next.status === "authorized" && !wrongRole);
    const studentIdentity = document.getElementById(
      "morphologyStudentIdentity"
    );
    if (studentIdentity) {
      const showStudentIdentity =
        next.status === "authorized" && next.mode === "student";
      studentIdentity.textContent = showStudentIdentity
        ? `Student: ${next.studentName || "Student"}`
        : "";
      studentIdentity.hidden = !showStudentIdentity;
    }
    const educatorSelectedIdentity = document.getElementById(
      "morphologyEducatorSelectedIdentity"
    );
    if (educatorSelectedIdentity) {
      const showSelectedIdentity =
        next.status === "authorized" &&
        next.mode === "educator-selected";
      educatorSelectedIdentity.textContent = showSelectedIdentity
        ? `${/\/program-progress\.html$/.test(window.location.pathname) ? "Looking at" : "Working with"} ${next.studentName || "Student"}`
        : "";
      educatorSelectedIdentity.hidden = !showSelectedIdentity;
    }
    preserveSelectedStudentNavigation(next);
    renderEducatorStudents(next);
    const gate = document.getElementById("morphologyAccessGate");
    if (!gate) return;

    if (next.status === "authorized" && !wrongRole) {
      gate.hidden = true;
      return;
    }

    gate.hidden = false;
    if (next.status === "loading") {
      gate.innerHTML = '<div><h1>Checking First Volo access…</h1><p>Please wait.</p></div>';
    } else if (next.status === "selected-error") {
      if (next.accessReason === "permission-required") {
        gate.innerHTML = `<div><h1>Permission needed for this student</h1><p id="morphologyPermissionStudent"></p><p>Morphology is enabled for this student’s class, but the required permission has not been verified. Progress access is waiting for that approval.</p><p>Creating a student login or enabling class access does not complete the permission step.</p><div class="morphology-access-actions"><a class="morphology-access-return" href="program-progress.html" data-morphology-student-choice>Choose a learner in Morphology</a><a class="morphology-access-return" href="${FIRST_VOLO_URL}privacy-status.html">View permission availability</a><a class="morphology-access-return" href="${FIRST_VOLO_URL}">Return to My First Volo</a></div></div>`;
        const name = document.getElementById("morphologyPermissionStudent");
        if (name) name.textContent = next.studentName;
        if (next.canAuthorizeTestLearners) {
          gate.querySelector("div")?.append(createTestAuthorizationControls({
            student_id: next.studentId, display_name: next.studentName
          }, next.userId));
        }
      } else {
        gate.innerHTML = `<div><h1>Student access unavailable</h1><p>This student could not be opened in Morphology. Return to My First Volo and choose a student you can access.</p><a class="morphology-access-return" href="${FIRST_VOLO_URL}">Return to My First Volo</a></div>`;
      }
    } else if (next.accessReason === "no-entitlement") {
      gate.innerHTML = `<div><h1>Morphology access is not active</h1><p>Your account does not have active Morphology access.</p><a class="morphology-access-return" href="${FIRST_VOLO_URL}">View My First Volo</a></div>`;
    } else {
      gate.innerHTML = `<div><h1>Morphology is locked</h1><p>Sign in through My First Volo to continue.</p><div class="morphology-access-actions"><a class="morphology-access-sign-in morphology-access-sign-in-primary" href="${EDUCATOR_SIGN_IN_URL}">Educator sign in</a><a class="morphology-access-sign-in" href="${STUDENT_SIGN_IN_URL}">Student sign in</a></div></div>`;
    }
  }

  installAccessShell();

  function isAnonymous(user) {
    return user?.is_anonymous === true;
  }

  function sameEffectiveContext(left, right) {
    return [
      "status",
      "accessReason",
      "mode",
      "userId",
      "studentId",
      "classId",
      "educatorId"
    ].every((key) => (left?.[key] ?? null) === (right?.[key] ?? null)) &&
      left?.studentName === right?.studentName &&
      left?.rosterUnavailable === right?.rosterUnavailable &&
      left?.canAuthorizeTestLearners === right?.canAuthorizeTestLearners &&
      JSON.stringify(left?.educatorStudents) === JSON.stringify(right?.educatorStudents);
  }

  function publish(next, expectedGeneration) {
    if (expectedGeneration !== generation) {
      return context;
    }

    const pageRestricted =
      next.status === "authorized" &&
      next.mode === "student" &&
      EDUCATOR_ONLY_PAGES.has(currentPageName());

    const nextContext =
      pageRestricted
        ? { ...LOCKED_CONTEXT, userId: next.userId }
        : next;

    if (sameEffectiveContext(context, nextContext)) {
      return context;
    }

    context = Object.freeze(nextContext);
    document.documentElement.dataset.morphologyAccessStatus =
      context.status;
    document.documentElement.dataset.morphologyMode =
      context.mode || "locked";
    applyAccessUI(context);
    listeners.forEach((listener) => listener(context));
    window.dispatchEvent(new CustomEvent(
      "firstvolomorphologyaccesschange",
      { detail: context }
    ));
    return context;
  }

  async function loadEducatorStudents(user) {
    const [students, classes, memberships, productAccess, approved, testing] = await Promise.all([
      client.from("students").select("id,display_name")
        .eq("owner_user_id", user.id).is("archived_at", null).order("display_name"),
      client.from("classes").select("id")
        .eq("owner_user_id", user.id).is("archived_at", null),
      client.from("class_memberships").select("class_id,student_id")
        .eq("owner_user_id", user.id),
      client.from("class_product_access").select("class_id")
        .eq("owner_user_id", user.id).eq("product_key", PRODUCT_KEY),
      Promise.resolve().then(() => client.rpc("list_morphology_practice_plan_learners"))
        .catch(() => ({ error: true })),
      Promise.resolve().then(() => client.rpc("get_morphology_test_authorization_context"))
        .catch(() => ({ error: true }))
    ]);
    if ([students, classes, memberships, productAccess].some(
      (result) => result.error || !Array.isArray(result.data)
    )) {
      throw new Error("Account student roster unavailable");
    }

    const activeClasses = new Set(classes.data.map((item) => item.id));
    const morphologyClasses = new Set(productAccess.data
      .filter((item) => activeClasses.has(item.class_id))
      .map((item) => item.class_id));
    const morphologyStudents = new Set(memberships.data
      .filter((item) => morphologyClasses.has(item.class_id))
      .map((item) => item.student_id));
    const approvedRows = !approved.error && Array.isArray(approved.data)
      ? approved.data : null;
    const approvedStudents = new Set((approvedRows || []).map((item) => item.student_id));
    const testAuthorizations = new Map((!testing.error && Array.isArray(testing.data?.authorizations)
      ? testing.data.authorizations : []).map((item) => [item.student_id, item.expires_at]));

    const roster = students.data.filter((student) => morphologyStudents.has(student.id))
      .map((student) => {
        let progressAvailable = null;
        if (approvedStudents.has(student.id)) progressAvailable = true;
        // This existing RPC returns at most 500 rows. An incomplete or failed
        // list cannot establish that an unlisted student lacks permission.
        else if (approvedRows && approvedRows.length < 500) progressAvailable = false;
        const row = {
          student_id: student.id,
          display_name: student.display_name,
          progress_available: progressAvailable
        };
        if (testAuthorizations.has(student.id)) {
          row.test_authorized_until = testAuthorizations.get(student.id);
        }
        return row;
      });
    return { students: roster, canAuthorizeTestLearners: !testing.error && testing.data?.can_authorize === true };
  }

  async function authorizeUser(user, expectedGeneration) {
    const { data, error } = await client.rpc(
      "get_morphology_access_context"
    );
    const rows = Array.isArray(data) ? data : [];
    const accessRow = rows.length === 1 ? rows[0] : null;
    const expectedMode = isAnonymous(user) ? "student" : "educator";

    if (error || accessRow?.access_mode !== expectedMode) {
      return publish({
        ...LOCKED_CONTEXT,
        userId: user.id,
        accessReason: !error && expectedMode === "educator" ? "no-entitlement" : null
      }, expectedGeneration);
    }

    if (expectedMode === "educator") {
      const target = requestedStudentTarget();

      if (target.present && !target.valid) {
        return publish({
          ...LOCKED_CONTEXT,
          status: "selected-error",
          mode: "educator-selected",
          userId: user.id,
          educatorId: accessRow.educator_id || user.id
        }, expectedGeneration);
      }

      let educatorStudents = [];
      let rosterUnavailable = false;
      let canAuthorizeTestLearners = false;
      try {
        const roster = await loadEducatorStudents(user);
        educatorStudents = roster.students;
        canAuthorizeTestLearners = roster.canAuthorizeTestLearners;
      } catch (_error) {
        rosterUnavailable = true;
      }
      if (expectedGeneration !== generation) return context;

      if (target.present) {
        const rosterStudent = educatorStudents.find(
          (student) => student.student_id === target.studentId
        );
        if (rosterStudent?.progress_available === false) {
          return publish({
            ...LOCKED_CONTEXT,
            status: "selected-error",
            accessReason: "permission-required",
            mode: "educator-selected",
            userId: user.id,
            educatorId: accessRow.educator_id || user.id,
            studentId: rosterStudent.student_id,
            studentName: rosterStudent.display_name,
            canAuthorizeTestLearners
          }, expectedGeneration);
        }
        const controller = new AbortController();
        selectedReadAbortController = controller;
        const { data: selectedData, error: selectedError } = await client
          .rpc(
            "get_morphology_student_state_for_educator",
            { p_student_id: target.studentId }
          )
          .abortSignal(controller.signal);

        if (selectedReadAbortController === controller) {
          selectedReadAbortController = null;
        }

        if (expectedGeneration !== generation) {
          return context;
        }

        const selectedRows = Array.isArray(selectedData)
          ? selectedData
          : [];
        const selected = selectedRows.length === 1
          ? selectedRows[0]
          : null;

        if (selectedError || !selected?.student_id) {
          return publish({
            ...LOCKED_CONTEXT,
            status: "selected-error",
            mode: "educator-selected",
            userId: user.id,
            educatorId: accessRow.educator_id || user.id
          }, expectedGeneration);
        }

        return publish({
          status: "authorized",
          mode: "educator-selected",
          userId: user.id,
          studentId: selected.student_id,
          studentName: selected.student_display_name || "Student",
          learnerProfileId: selected.learner_profile_id || null,
          hasState: selected.has_state === true,
          stateData: selected.data,
          clientUpdatedAt: selected.client_updated_at || null,
          updatedAt: selected.updated_at || null,
          classId: null,
          educatorId: selected.educator_user_id || accessRow.educator_id || user.id,
          educatorStudents,
          canAuthorizeTestLearners,
          rosterUnavailable
        }, expectedGeneration);
      }

      return publish({
        status: "authorized",
        mode: "educator",
        userId: user.id,
        educatorStudents,
        canAuthorizeTestLearners,
        rosterUnavailable,
        studentId: null,
        classId: null,
        educatorId: accessRow.educator_id || user.id
      }, expectedGeneration);
    }

    if (!accessRow.student_id || !accessRow.class_id ||
        !accessRow.educator_id) {
      return publish({ ...LOCKED_CONTEXT, userId: user.id }, expectedGeneration);
    }

    return publish({
      status: "authorized",
      mode: "student",
      userId: user.id,
      studentId: accessRow.student_id,
      studentName: accessRow.display_name || "Student",
      classId: accessRow.class_id,
      className: accessRow.class_name || "",
      educatorId: accessRow.educator_id
    }, expectedGeneration);
  }

  function resolveForSession(session) {
    studentAccessCheck = null;
    const expectedGeneration = ++generation;
    selectedReadAbortController?.abort();
    selectedReadAbortController = null;
    const user = session?.user || null;
    const principalChanged =
      currentUser?.id !== user?.id ||
      isAnonymous(currentUser) !== isAnonymous(user);
    currentUser = user;

    if (principalChanged) {
      clearTimeout(window.FirstVoloMorphologyCloud?.pendingSyncTimer?.());
      publish({
        ...LOCKED_CONTEXT,
        status: "loading",
        userId: user?.id || null
      }, expectedGeneration);
    }

    readyPromise = (async () => {
      if (!user) {
        return publish(LOCKED_CONTEXT, expectedGeneration);
      }
      try {
        return await authorizeUser(user, expectedGeneration);
      } catch (error) {
        console.warn("Morphology access authorization failed.", error);
        return publish({ ...LOCKED_CONTEXT, userId: user.id }, expectedGeneration);
      }
    })();

    return readyPromise;
  }

  function refreshStudentAccess() {
    const user = currentUser;
    if (!isAnonymous(user) || EDUCATOR_ONLY_PAGES.has(currentPageName())) {
      return Promise.resolve(context);
    }
    if (studentAccessCheck) return studentAccessCheck;

    const expectedGeneration = generation;
    const check = authorizeUser(user, expectedGeneration)
      .catch(() => publish({ ...LOCKED_CONTEXT, userId: user.id }, expectedGeneration))
      .finally(() => {
        if (studentAccessCheck === check) studentAccessCheck = null;
      });
    studentAccessCheck = check;
    return check;
  }

  async function withVerifiedStudentAccess(action) {
    const before = context;
    if (before.status !== "authorized" || before.mode !== "student") return;
    const checked = await refreshStudentAccess();
    if (checked === context && sameEffectiveContext(before, checked)) action();
  }

  function checkVisibleStudentAccess() {
    if (!document.hidden && context.status === "authorized" &&
        context.mode === "student") void refreshStudentAccess();
  }

  window.setInterval(checkVisibleStudentAccess, STUDENT_ACCESS_CHECK_INTERVAL_MS);
  document.addEventListener("visibilitychange", checkVisibleStudentAccess);

  window.FirstVoloMorphologyAccess = {
    client,
    PRODUCT_KEY,
    getContext: () => context,
    getUser: () => currentUser,
    whenReady: () => readyPromise,
    resolveForSession,
    withVerifiedStudentAccess,
    subscribe(listener) {
      listeners.add(listener);
      listener(context);
      return () => listeners.delete(listener);
    },
    localProgressKey(accessContext = context) {
      if (accessContext.status !== "authorized") {
        return null;
      }
      if (accessContext.mode === "student") {
        return `firstVoloMorphologyProgressV1:student:${accessContext.studentId}`;
      }
      if (accessContext.mode === "educator-selected") {
        return `${EDUCATOR_SELECTED_PROGRESS_PREFIX}${accessContext.studentId}`;
      }
      return accessContext.userId
        ? `firstVoloMorphologyProgressV1:educator:${accessContext.userId}`
        : null;
    }
  };

  client.auth.onAuthStateChange((event, session) => {
    if (event === "INITIAL_SESSION" && generation > 0) {
      return;
    }
    resolveForSession(session);
  });

  client.auth.getSession().then(({ data, error }) => {
    if (error) {
      if (generation === 0) {
        resolveForSession(null);
      }
      return;
    }

    const session = data?.session || null;
    const sessionUser = session?.user || null;
    const unresolvedInitialSession = generation === 0;
    const restoredPrincipalMissed =
      sessionUser && currentUser?.id !== sessionUser.id;

    if (unresolvedInitialSession || restoredPrincipalMissed) {
      resolveForSession(session);
    }
  });

  document.addEventListener("DOMContentLoaded", () => applyAccessUI(context));
})();
