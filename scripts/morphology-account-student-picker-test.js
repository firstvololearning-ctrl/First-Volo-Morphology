"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const { JSDOM } = require("jsdom");

const source = fs.readFileSync("js/auth/morphology-access.js", "utf8");
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const roster = [
  { student_id: A, display_name: "Owl 7", progress_available: true },
  { student_id: B, display_name: "<img src=x onerror=alert(1)>", progress_available: false }
];

async function setup(page, search = "", rosterError = false, testing = {}) {
  const dom = new JSDOM('<body><main><section id="morphologyAccountStudents" hidden></section></main></body>', {
    url: `https://example.test/Morphology/${page}${search}`,
    runScripts: "outside-only"
  });
  const { window } = dom;
  const calls = [];
  let authListener;
  let testAuthorized = testing.authorized === true;
  window.setInterval = () => 1;
  window.supabase = { createClient: () => ({
    rpc(name, args) {
      calls.push({ name, args });
      if (name === "get_morphology_access_context") {
        return Promise.resolve({ data: [{ access_mode: "educator", educator_id: "educator" }] });
      }
      if (name === "list_morphology_practice_plan_learners") {
        return Promise.resolve({ data: roster.filter(student => student.progress_available ||
          (student.student_id === B && testAuthorized)) });
      }
      if (name === "get_morphology_test_authorization_context") {
        return Promise.resolve({ data: {
          can_authorize: testing.enabled === true,
          authorizations: testAuthorized ? [{ student_id: B, expires_at: "2026-12-28T19:00:00Z" }] : []
        } });
      }
      if (name === "set_morphology_test_authorization") {
        if (testing.saveError) return Promise.resolve({ error: { message: "denied" } });
        testAuthorized = args.p_authorized;
        return Promise.resolve({ data: [{ student_id: args.p_student_id }] });
      }
      assert.equal(name, "get_morphology_student_state_for_educator");
      return { abortSignal: async () => ({ data: [{
        student_id: args.p_student_id, student_display_name: "Owl 7", has_state: false
      }] }) };
    },
    from(table) {
      const rows = {
        students: roster.map(student => ({ id: student.student_id, display_name: student.display_name })),
        classes: [{ id: "class-1" }],
        class_memberships: roster.map(student => ({ class_id: "class-1", student_id: student.student_id })),
        class_product_access: [{ class_id: "class-1" }]
      };
      return {
        select() { return this; },
        eq(key, value) {
          if (key === "owner_user_id") assert.equal(value, "educator");
          return this;
        },
        is(key, value) { assert.equal(key, "archived_at"); assert.equal(value, null); return this; },
        order() { return this; },
        then(resolve, reject) {
          return Promise.resolve(rosterError ? { error: { message: "offline" } } : { data: rows[table] }).then(resolve, reject);
        }
      };
    },
    auth: {
      onAuthStateChange(listener) { authListener = listener; },
      getSession: async () => ({ data: { session: { user: { id: "educator", is_anonymous: false } } } })
    }
  }) };
  window.eval(source);
  await new Promise(setImmediate);
  await window.FirstVoloMorphologyAccess.whenReady();
  return { window, calls, authListener, close: () => window.close() };
}

for (const page of ["index.html", "program-progress.html"]) {
  test(`${page} shows account students with matching destinations and permission status`, async () => {
    const boot = await setup(page);
    try {
      const section = boot.window.document.getElementById("morphologyAccountStudents");
      assert.equal(section.hidden, false);
      const links = [...section.querySelectorAll("[data-morphology-student-choice]")];
      assert.equal(links.length, 2);
      assert.equal(new URL(links[0].href).searchParams.get("studentId"), A);
      assert.equal(new URL(links[1].href).searchParams.get("studentId"), B);
      assert.equal(new URL(links[1].href).pathname, `/Morphology/${page}`);
      assert.match(links[1].textContent, /Permission needed/);
      assert.equal(section.querySelectorAll("img").length, 0);
      assert.equal(boot.calls.some(call => call.name.includes("save")), false);
    } finally { boot.close(); }
  });
}

test("selected navigation preserves each other student's target", async () => {
  const boot = await setup("program-progress.html", `?studentId=${A}`);
  try {
    const access = boot.window.FirstVoloMorphologyAccess;
    await access.resolveForSession({ user: { id: "educator", is_anonymous: false } });
    const links = boot.window.document.querySelectorAll("[data-morphology-student-choice]");
    assert.equal(new URL(links[1].href).searchParams.get("studentId"), B);
    assert.equal(links[0].getAttribute("aria-current"), "true");
  } finally { boot.close(); }
});

test("permission gate names the student safely and keeps progress locked", async () => {
  const boot = await setup("program-progress.html", `?studentId=${B}`);
  try {
    const doc = boot.window.document;
    assert.equal(doc.getElementById("morphologyAccessGate").hidden, false);
    assert.equal(doc.getElementById("morphologyPermissionStudent").textContent, roster[1].display_name);
    assert.equal(doc.querySelectorAll("img").length, 0);
    assert.equal(doc.documentElement.dataset.morphologyPageAllowed, "false");
    assert.equal(boot.calls.some(call => call.name === "get_morphology_student_state_for_educator"), false);
  } finally { boot.close(); }
});

test("roster failure explains the loading problem without locking the educator", async () => {
  const boot = await setup("index.html", "", true);
  try {
    assert.equal(boot.window.FirstVoloMorphologyAccess.getContext().status, "authorized");
    assert.match(boot.window.document.getElementById("morphologyAccountStudents").textContent, /could not be loaded/);
  } finally { boot.close(); }
});

test("sign-out removes all account student labels", async () => {
  const boot = await setup("program-progress.html");
  try {
    await boot.window.FirstVoloMorphologyAccess.resolveForSession(null);
    const section = boot.window.document.getElementById("morphologyAccountStudents");
    assert.equal(section.hidden, true);
    assert.equal(section.childElementCount, 0);
  } finally { boot.close(); }
});

test("only enabled testing accounts see the fictional authorization action", async () => {
  const enabled = await setup("program-progress.html", "", false, { enabled: true });
  const ordinary = await setup("program-progress.html");
  try {
    assert.equal(enabled.window.document.querySelectorAll(".morphology-test-authorization-controls").length, 1);
    assert.equal(ordinary.window.document.querySelectorAll(".morphology-test-authorization-controls").length, 0);
  } finally { enabled.close(); ordinary.close(); }
});

test("authorizing requires fictional-data confirmation and updates the status", async () => {
  const boot = await setup("program-progress.html", "", false, { enabled: true });
  try {
    const form = boot.window.document.querySelector(".morphology-test-authorization-controls form");
    const submit = () => form.dispatchEvent(new boot.window.Event("submit", { bubbles: true, cancelable: true }));
    submit();
    await new Promise(setImmediate);
    assert.equal(boot.calls.some(call => call.name === "set_morphology_test_authorization"), false);
    form.querySelector("input").checked = true;
    submit();
    await new Promise(setImmediate);
    const args = boot.calls.find(call => call.name === "set_morphology_test_authorization").args;
    assert.equal(args.p_student_id, B);
    assert.equal(args.p_authorized, true);
    assert.equal(args.p_fictional_only, true);
    const doc = boot.window.document;
    assert.match(doc.getElementById("morphologyAccountStudents").textContent, /Test learner authorized/);
    assert.match(doc.getElementById("morphologyAccountStudents").textContent, /authorization expires/);
  } finally { boot.close(); }
});

test("the permission gate offers authorization to an enabled testing account", async () => {
  const boot = await setup("program-progress.html", `?studentId=${B}`, false, { enabled: true });
  try {
    const form = boot.window.document.querySelector("#morphologyAccessGate form");
    assert.ok(form);
    form.querySelector("input").checked = true;
    form.dispatchEvent(new boot.window.Event("submit", { bubbles: true, cancelable: true }));
    await new Promise(setImmediate);
    assert.equal(boot.window.FirstVoloMorphologyAccess.getContext().status, "authorized");
    assert.equal(boot.window.FirstVoloMorphologyAccess.getContext().studentId, B);
  } finally { boot.close(); }
});

test("test authorization can be revoked from the same learner card", async () => {
  const boot = await setup("program-progress.html", "", false, { enabled: true, authorized: true });
  try {
    const form = boot.window.document.querySelector(".morphology-test-authorization-controls form");
    form.dispatchEvent(new boot.window.Event("submit", { bubbles: true, cancelable: true }));
    await new Promise(setImmediate);
    assert.equal(boot.calls.find(call => call.name === "set_morphology_test_authorization").args.p_authorized, false);
    assert.doesNotMatch(boot.window.document.getElementById("morphologyAccountStudents").textContent, /Test learner authorized/);
  } finally { boot.close(); }
});

test("failed authorization keeps the learner blocked and lets the user retry", async () => {
  const boot = await setup("program-progress.html", "", false, { enabled: true, saveError: true });
  try {
    const form = boot.window.document.querySelector(".morphology-test-authorization-controls form");
    form.querySelector("input").checked = true;
    form.dispatchEvent(new boot.window.Event("submit", { bubbles: true, cancelable: true }));
    await new Promise(setImmediate);
    assert.match(form.textContent, /could not be saved/);
    assert.equal(form.querySelector("button").disabled, false);
    assert.doesNotMatch(boot.window.document.getElementById("morphologyAccountStudents").textContent, /Test learner authorized/);
  } finally { boot.close(); }
});
