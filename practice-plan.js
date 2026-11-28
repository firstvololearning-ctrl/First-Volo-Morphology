(function () {
  "use strict";
  const access = window.FirstVoloMorphologyAccess;
  if (!access?.client) return;
  const flights = {"2-3":"Migration Route 1", "4-5":"Migration Route 2", "6-8":"Migration Route 3"};
  const studies = {prefixes:"Prefixes",roots:"Roots",suffixes:"Suffixes","prefix-root":"Prefixes + Bases or Roots","root-suffix":"Bases or Roots + Suffixes","prefix-root-suffix":"Prefixes + Roots + Suffixes"};
  const activities = {learn:"Learn — explore word parts",find:"Find — identify a word part",hunt:"Word Hunt — find matching words",meaning:"Meaning — recall word-part meanings",morpheme:"Word Part — match meaning to a part",break:"Break It Apart — analyze parts",infer:"Figure It Out — infer a word’s meaning",build:"Build Words — combine parts",use:"Use It — fit a word to a sentence",change:"Change It — choose a word form"};
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const lessonChoices = window.FirstVoloLessonChoices;
  const reviewSets = window.FIRST_VOLO_TOKEN_SETS || [];
  const routeKeys = Object.keys(flights);
  const availableReviews = route => reviewSets.filter(set => routeKeys.indexOf(set.introBand) <= routeKeys.indexOf(route));
  const first = data => Array.isArray(data) ? data[0] : data;
  const identity = c => [c?.status,c?.mode,c?.userId,c?.studentId].join(":");
  let report = {}, editor, request = 0, revision = null, saving = false;
  function options(values,placeholder) { return '<option value="">'+placeholder+'</option>'+Object.entries(values).map(([value,label])=>`<option value="${value}">${label}</option>`).join(''); }
  function makeEditor() {
    if (editor) return editor;
    editor=document.createElement('section');editor.className='practice-plan-panel no-print';editor.hidden=true;
    editor.setAttribute('data-morphology-educator-only','');
    editor.innerHTML='<h2>Set up independent learning</h2><p class="plan-intro" hidden>Choose a learner and a Migration Route. For a learner new to that Route, start with its first Learn lesson. You can also assign a review or choose a different activity.</p><form class="practice-plan-form" hidden><label>Learner<select id="planLearner" required></select></label><label>Migration Route<select id="planFlight" required>'+options(flights,'Choose a Route')+'</select></label><label id="planLessonLabel" hidden>Learn lesson<select id="planLesson"></select></label><label>Set review (optional)<select id="planReviewSet"></select></label><details class="plan-other-activities"><summary>Other practice choices</summary><p>To assign only a set review, select a review above and leave the lesson and activity blank.</p><div class="practice-plan-form"><label>Word parts<select id="planStudy">'+options(studies,'Choose word parts')+'</select></label><label>Practice focus<select id="planActivity">'+options(activities,'Choose a focus')+'</select></label><label>Word challenge<select id="planChallenge"><option value="standard">Standard Words</option><option value="all">Standard + Stretch Words</option></select></label></div><details class="plan-choice-helper"><summary>Find an activity for a specific skill</summary><p>Choose a skill for a practice suggestion.</p><label for="planTeachingNeed">What does the learner need to work on?</label><select id="planTeachingNeed"><option value="">Choose a teaching need</option><option value="learn">Learn new word-part meanings</option><option value="break">Find meaningful parts in a word</option><option value="infer">Use parts to explain whole-word meaning</option><option value="use">Use a word form in a sentence</option><option value="change">Choose the right grammatical word form</option><option value="transfer">Apply known parts to a new word</option></select><p id="planTeachingAdvice" role="status">Choose a need to see suggested practice.</p><button type="button" id="useTeachingFocus" disabled>Use this focus</button><p><b>Need a quick starting check?</b> Use two familiar words: ask the learner to locate a meaningful part and explain its contribution. Then try one unpracticed word with the same part. Note the explanation before help, then try context or a minimal prompt and record the supported response separately. This informal check does not establish mastery or provide a standardized assessment score.</p><p><b>Choosing a Route:</b> Route 1 emphasizes familiar prefixes and suffixes. Route 2 adds root families and related academic words. Route 3 increases layering, complexity, and independence. Use the level that fits the word-analysis demand, not age alone. Begin with Standard Words.</p></details></details><div class="practice-plan-actions"><button class="plan-primary" id="savePracticePlan" type="submit" disabled>Save learner’s practice plan</button><button id="clearPracticePlan" type="button" disabled>Clear plan</button></div></form><p role="status" id="planStatus"></p><a id="openPlannedPractice" hidden>Open practice with this learner</a>';
    const reportScreen = document.getElementById('reportScreen');
    const workspace = document.querySelector('.educator-entry');
    const actions = workspace?.querySelector('.educator-main-actions');
    if (reportScreen) reportScreen.append(editor);
    else if (actions) actions.after(editor);
    else workspace?.append(editor);
    const advice={learn:'Start with Learn: introduce a meaning, model a related word, and ask for an explanation.',break:'Try Break It Apart with transparent words. Check whether the learner can explain the parts as well as locate them.',infer:'Try Figure It Out. Ask for a meaning explanation and how the morpheme and context support it.',use:'Try Use It with a combined word-part set. Add a learner-generated sentence to check productive use.',change:'Try Change It with a suffix-containing combined set. Ask why the selected form fits the sentence.',transfer:'Try Figure It Out with a fresh word containing familiar parts, then check a new short text without answer choices. This is a suggested transfer check, not an app mastery score.'};
    editor.querySelector('#planTeachingNeed').addEventListener('change',()=>{const need=editor.querySelector('#planTeachingNeed').value;editor.querySelector('#planTeachingAdvice').textContent=advice[need]||'Choose a need to see suggested practice.';editor.querySelector('#useTeachingFocus').disabled=!need;});
    editor.querySelector('#useTeachingFocus').addEventListener('click',()=>{const need=editor.querySelector('#planTeachingNeed').value,mode=need==='transfer'?'infer':need;availability();const option=[...field('planActivity').options].find(o=>o.value===mode);if(!option||option.disabled){editor.querySelector('#planTeachingAdvice').textContent='Choose a compatible Route and word-part set first, then use this focus. Sentence and word-form activities require a combined set.';return;}field('planActivity').value=mode;field('planLesson').value='';editor.querySelector('.plan-other-activities').open=true;editor.querySelector('#planTeachingAdvice').textContent=advice[need]+' Focus selected. Review the learner, Route, word parts, and vocabulary before saving. Nothing has been saved yet.';});
    const rosterLinks = document.createElement('div');
    rosterLinks.className = 'practice-plan-actions';
    editor.append(rosterLinks);
    const accessLink=document.createElement('a');accessLink.href='https://firstvololearning-ctrl.github.io/First-Volo-Account/';accessLink.textContent='Manage Student Mode access in My First Volo →';rosterLinks.append(accessLink);
    const sharedLink = document.createElement('a');
    sharedLink.href = 'program-progress.html';
    sharedLink.textContent = 'Manage learners for teacher-led practice';
    sharedLink.hidden = true;
    sharedLink.className = 'plan-shared-roster';
    rosterLinks.append(sharedLink);
    editor.querySelector('form').addEventListener('submit',e=>{e.preventDefault();write(false);});
    editor.querySelector('#clearPracticePlan').addEventListener('click',()=>write(true));
    editor.querySelector('#planLearner').addEventListener('change',loadSelected);
    field('planLessonLabel').hidden = !lessonChoices;
    populateReviews();
    field('planFlight').addEventListener('change', () => {
      if (field('planLesson').value) {
        field('planStudy').value = "";
        field('planActivity').value = "";
      }
      populateLessons();
      populateReviews(field("planReviewSet").value);
      availability();
    });
    field('planLesson').addEventListener('change', selectLesson);
    ['planStudy','planActivity','planChallenge'].forEach(id=>field(id).addEventListener('change', () => {
      field('planLesson').value='';
      availability();
    }));
    return editor;
  }
  const field = id => editor.querySelector('#'+id);
  function populateLessons(selected = "") {
    lessonChoices?.populate(field('planLesson'), field('planFlight').value, selected);
  }
  function populateReviews(selected = "") {
    const select = field("planReviewSet");
    const sets = availableReviews(field("planFlight").value);
    select.replaceChildren(new Option("No set review", ""));
    for (const set of sets) select.add(new Option(`${set.label} (${set.morphemeIds.length} parts)`, set.id));
    select.value = sets.some(set => set.id === selected) ? selected : "";
  }
  function selectLesson() {
    const plan = lessonChoices?.plan(field('planFlight').value, field('planLesson').value);
    if (!plan) {
      field('planStudy').value = "";
      field('planActivity').value = "";
      availability();
      return;
    }
    field('planStudy').value = plan.study;
    field('planActivity').value = plan.activity;
    field('planChallenge').value = "standard";
    availability();
  }
  function availability() {
    const routeOne = field('planFlight').value === '2-3';
    const applicationActivities = ['build', 'use', 'change'];
    for (const option of field('planStudy').options) {
      option.disabled = routeOne && ['roots', 'prefix-root-suffix'].includes(option.value);
    }
    if (field('planStudy').selectedOptions[0]?.disabled) field('planStudy').value = '';
    const study = field('planStudy').value;
    const isCombination = ['prefix-root', 'root-suffix', 'prefix-root-suffix'].includes(study);
    for (const option of field('planActivity').options) {
      const isApplication = applicationActivities.includes(option.value);
      option.disabled = Boolean(option.value) && (
        (isApplication && !isCombination) ||
        (option.value === 'change' && study === 'prefix-root') ||
        (routeOne && isCombination && !isApplication)
      );
    }
    if (field('planActivity').selectedOptions[0]?.disabled) field('planActivity').value='';
  }
  async function showEditor() {
    const c=access.getContext();if(c.status!=='authorized'||c.mode==='student')return;
    makeEditor();
    editor.hidden = false;
    const form = editor.querySelector('form');
    const intro = editor.querySelector('.plan-intro');
    const sharedLink = editor.querySelector('.plan-shared-roster');
    form.hidden = true;
    intro.hidden = true;
    sharedLink.hidden = true;
    field('openPlannedPractice').hidden = true;
    editor.querySelectorAll('select').forEach(select => { select.disabled = false; });
    editor.scrollIntoView({behavior:'smooth',block:'start'});
    const ticket=++request,expected=identity(c);revision=null;field('savePracticePlan').disabled=true;field('clearPracticePlan').disabled=true;field('planStatus').textContent='Loading learners with current Morphology access…';
    let result;try{result=await access.client.rpc('list_morphology_practice_plan_learners');}catch{result={error:true};}
    if(ticket!==request||identity(access.getContext())!==expected)return;
    field('planLearner').replaceChildren(new Option('Choose a learner',''));
    if(result.error){field('planStatus').textContent='Learners could not be checked. Try opening the plan again. Nothing was saved.';return;}
    const learners = (result.data || []).filter(learner => uuid.test(learner?.student_id));
    if (!learners.length) {
      field('planStatus').textContent = 'No learners currently have Student Mode access for Morphology. Independent plans require approved permission and class access. You can still lead practice together.';
      sharedLink.hidden = false;
      return;
    }
    learners.forEach(learner => field('planLearner').add(new Option(learner.display_name, learner.student_id)));
    intro.hidden = false;
    form.hidden = false;
    const linked=c.studentId || report.studentId;if(uuid.test(linked||'') && [...field('planLearner').options].some(o=>o.value===linked))field('planLearner').value=linked;
    field('planStatus').textContent='';
    if(field('planLearner').value)await loadSelected();
  }
  async function loadSelected() {
    const selected=field('planLearner').value,c=access.getContext(),expected=identity(c),ticket=++request;
    revision=null;field('savePracticePlan').disabled=true;field('clearPracticePlan').disabled=true;field('openPlannedPractice').hidden=true;
    field('planFlight').value=report.flight||'2-3';field('planStudy').value='';field('planActivity').value='';field('planChallenge').value='standard';populateLessons();populateReviews();availability();
    if(!uuid.test(selected))return;
    field('planStatus').textContent='Checking the current plan…';
    let r;try{r=await access.client.rpc('get_morphology_practice_plan',{p_student_id:selected});}catch{r={error:true};}
    if(ticket!==request||identity(access.getContext())!==expected||field('planLearner').value!==selected)return;
    const row=first(r.data);if(r.error||!row){field('planStatus').textContent='The plan could not be checked. Reopen it before saving.';return;}
    revision=row.revision;
    if(row.plan){field('planFlight').value=row.plan.flight;field('planStudy').value=row.plan.study||'';field('planActivity').value=row.plan.activity||'';field('planChallenge').value=row.plan.challenge?'all':'standard';}
    populateReviews(row.plan?.reviewSet);
    const starter = !row.plan && !report.flight ? lessonChoices?.starter(field('planFlight').value) : "";
    populateLessons(row.plan?.lesson || starter);
    if (starter) selectLesson();
    editor.querySelector('.plan-other-activities').open = Boolean(row.plan?.activity && !row.plan.lesson) || !lessonChoices;
    availability();field('savePracticePlan').disabled=false;field('clearPracticePlan').disabled=!row.plan;field('planStatus').textContent=row.plan?'Current plan loaded. Review and adjust it.':'No practice plan saved yet.';
  }
  async function write(clear) {
    if(saving||revision===null)return;
    const c=access.getContext(),expected=identity(c),selected=field('planLearner').value;
    if(c.status!=='authorized'||c.mode==='student'||!uuid.test(selected))return;
    let plan=clear?null:{flight:field('planFlight').value,study:field('planStudy').value,activity:field('planActivity').value,challenge:field('planChallenge').value==='all'};
    if (plan && field('planLesson').value) {
      const selectedLesson = lessonChoices?.plan(plan.flight, field('planLesson').value);
      if (selectedLesson?.study === plan.study && plan.activity === 'learn') plan.lesson = selectedLesson.lesson;
    }
    if (plan) {
      const reviewSet = availableReviews(plan.flight).find(set => set.id === field("planReviewSet").value);
      if (reviewSet) plan.reviewSet = reviewSet.id;
      if (!studies[plan.study] && !activities[plan.activity] && plan.reviewSet) {
        plan = { flight: plan.flight, reviewSet: plan.reviewSet };
      }
      if (!flights[plan.flight] || (!plan.reviewSet && !plan.activity) ||
        (plan.activity && (!studies[plan.study] || !activities[plan.activity])) ||
        (!plan.activity && plan.study)) {
        field('planStatus').textContent = 'Choose a lesson, a set review, or a complete activity under Other practice choices.';
        return;
      }
    }
    saving=true;editor.querySelectorAll('select,button').forEach(n=>{n.disabled=true;});field('planStatus').textContent='Saving…';
    let r;try{r=await access.client.rpc('save_morphology_practice_plan',{p_student_id:selected,p_plan:plan,p_expected_revision:revision});}catch{r={error:true};}
    saving=false;
    if(identity(access.getContext())!==expected)return;
    editor.querySelectorAll('select').forEach(n=>{n.disabled=false;});availability();
    const row=first(r.data);
    if(r.error||!row){revision=null;field('planStatus').textContent='The save was not confirmed. Reopen the plan to check access and the latest version before trying again.';return;}
    revision=row.revision;field('savePracticePlan').disabled=false;field('clearPracticePlan').disabled=!row.plan;field('planStatus').textContent=row.plan?'Practice plan saved for this learner. It will appear when they next open or return to Morphology.':'Plan cleared. The learner can choose practice with your guidance.';
    const link=field('openPlannedPractice');link.href='index.html?studentId='+encodeURIComponent(selected)+'&practicePlan=1';link.hidden=!row.plan?.activity;
    if(document.getElementById('studentEntryTitle'))window.dispatchEvent(new CustomEvent('firstvolopracticeplanupdated'));
  }
  window.addEventListener('firstvoloassessmentreport',e=>{
    report={studentId:e.detail?.studentId,flight:e.detail?.flight};
    const toolbar=document.querySelector('#reportScreen .toolbar-actions');
    if(toolbar&&!document.getElementById('openAssessmentPracticePlan')){const b=document.createElement('button');b.id='openAssessmentPracticePlan';b.type='button';b.className='primary-button';b.textContent='Choose practice from these results';b.addEventListener('click',showEditor);toolbar.append(b);}
    if(editor)editor.hidden=true;
  });
  document.getElementById('openPracticePlan')?.addEventListener('click',showEditor);
  let studentRequest=0,studentPanel,studentPlanKey=null;
  const choices = () => [document.getElementById('practiceSetup'),document.querySelector('.activity-selector-section')].filter(Boolean);
  function revealChoices() { choices().forEach(n=>n.removeAttribute('data-plan-choices-hidden'));document.querySelector('.workspace')?.removeAttribute('data-plan-workspace-hidden');document.getElementById('currentPracticeSummary')?.removeAttribute('data-plan-workspace-hidden'); }
  async function loadStudentPlan(c) {
    const ticket=++studentRequest;
    if(c?.status!=='authorized'||c.mode!=='student'){studentPanel?.remove();studentPanel=null;studentPlanKey=null;revealChoices();return;}
    const host=document.querySelector('.student-entry');if(!host)return;
    const expected=identity(c);
    let r;try{r=await access.client.rpc('get_morphology_practice_plan',{p_student_id:null});}catch{r={error:true};}
    if(ticket!==studentRequest||identity(access.getContext())!==expected)return;
    const responseKey=expected+':'+String(first(r.data)?.revision)+':'+Boolean(first(r.data)?.plan);
    if(!r.error&&studentPanel&&studentPlanKey===responseKey)return;
    studentPlanKey=r.error?null:responseKey;
    studentPanel?.remove();studentPanel=null;
    const original=document.getElementById('studentPracticeStart'),note=document.getElementById('studentPracticeResume');
    original.hidden=false;note.hidden=false;revealChoices();
    const plan=first(r.data)?.plan;
    if(r.error)note.textContent='Your teacher’s plan could not be checked. Ask your teacher or reload to try again.';
    if(r.error||!plan){
      window.dispatchEvent(new Event('firstvolopracticeplanroutechange'));
      return;
    }
    original.hidden=true;note.hidden=true;
    studentPanel=document.createElement('div');studentPanel.className='practice-plan-panel';
    studentPanel.dataset.planRoute = plan.flight;
    const lesson = lessonChoices?.choices(plan.flight).find(item => item.id === plan.lesson);
    const review = availableReviews(plan.flight).find(set => set.id === plan.reviewSet);
    const summary=document.createElement('p');
    summary.textContent=lesson
      ? `Your lesson: ${lesson.label} · ${lesson.meaning} · ${flights[plan.flight]}`
      : 'Your teacher chose: '+flights[plan.flight]+' · '+studies[plan.study]+' · '+(activities[plan.activity]||'Practice')+' · '+(plan.challenge?'Standard + Stretch Words':'Standard Words');
    const start=document.createElement('button');start.type='button';start.className='plan-primary';start.textContent=lesson?'Start today’s lesson':'Start today’s practice';
    if (lesson) start.id = 'studentAssignedPracticeStart';
    const reviewStart = document.createElement('button');
    reviewStart.type = 'button';
    reviewStart.id = 'studentAssignedReviewStart';
    reviewStart.textContent = 'Check assigned set';
    if (!plan.activity) reviewStart.className = 'plan-primary';
    const reviewSummary = document.createElement('p');
    if (review) reviewSummary.textContent = `Your review: ${review.label} · ${review.morphemeIds.length} parts`;
    const change=document.createElement('button');change.type='button';change.textContent=lesson?'Adjust practice':'Change practice';
    const status=document.createElement('p');status.setAttribute('role','status');
    const actions = document.createElement('div');
    actions.className = 'practice-plan-actions';
    if (plan.activity) {
      actions.append(start, change);
      studentPanel.append(summary, actions);
    }
    if (review) {
      const reviewActions = document.createElement('div');
      reviewActions.className = 'practice-plan-actions';
      reviewActions.append(reviewStart);
      if (!plan.activity) reviewActions.append(change);
      studentPanel.append(reviewSummary, reviewActions);
    }
    studentPanel.append(status);
    host.append(studentPanel);
    choices().forEach(n=>n.setAttribute('data-plan-choices-hidden',''));document.querySelector('.workspace')?.setAttribute('data-plan-workspace-hidden','');document.getElementById('currentPracticeSummary')?.setAttribute('data-plan-workspace-hidden','');
    window.dispatchEvent(new Event('firstvolopracticeplanroutechange'));
    let warmedUp = false;
    function openPlan() {
      if (!start.isConnected || identity(access.getContext()) !== expected) return;
      warmedUp = true;
      if(!window.FirstVoloPracticeChoices?.apply(plan)){status.textContent='These practice choices are not available. Ask your teacher to choose another activity.';return;}
      document.querySelector('.workspace')?.removeAttribute('data-plan-workspace-hidden');document.getElementById('currentPracticeSummary')?.removeAttribute('data-plan-workspace-hidden');
      const title=document.getElementById(lesson?'learnDetailPanel':'workspaceTitle');title?.scrollIntoView({behavior:'smooth',block:'start'});title?.setAttribute('tabindex','-1');title?.focus({preventScroll:true});
    }
    const verifyStudent = action => () => {
      if (access.withVerifiedStudentAccess) {
        return access.withVerifiedStudentAccess(action);
      }
      return action();
    };
    start.addEventListener('click', verifyStudent(() => {
      if (lesson && !review && !warmedUp &&
          window.FirstVoloEarlierWordParts?.warmUp(plan, verifyStudent(openPlan))) {
        warmedUp = true;
        return;
      }
      openPlan();
    }));
    start.addEventListener('firstvoloopenreviewedlesson', verifyStudent(openPlan));
    reviewStart.addEventListener('click', verifyStudent(() => {
      if (identity(access.getContext()) !== expected) return;
      if (!window.FirstVoloEarlierWordParts?.openAssigned(plan)) {
        status.textContent = 'The assigned review could not open. Reload to try again.';
      }
    }));
    change.addEventListener('click',()=>{revealChoices();document.getElementById('practiceSetup')?.scrollIntoView({behavior:'smooth',block:'start'});document.getElementById('gradeBandSelect')?.focus({preventScroll:true});});
  }
  let educatorPlanContext=null;
  async function loadEducatorPlan(c) {
    if(c.status!=='authorized'||c.mode!=='educator-selected'||new URLSearchParams(location.search).get('practicePlan')!=='1')return;
    const expected=identity(c);if(educatorPlanContext===expected)return;educatorPlanContext=expected;
    let r;try{r=await access.client.rpc('get_morphology_practice_plan',{p_student_id:c.studentId});}catch{r={error:true};}
    if(identity(access.getContext())!==expected)return;
    const box=document.createElement('p');box.className='practice-plan-panel';box.setAttribute('role','status');
    box.textContent=!r.error&&first(r.data)?.plan&&window.FirstVoloPracticeChoices?.apply(first(r.data).plan)?'The learner’s saved practice plan is open. You can adjust the practice choices for this session without changing the saved plan.':'The saved plan could not be opened. Choose practice below or reopen the plan to check it.';
    document.querySelector('.educator-entry')?.append(box);
  }
  access.subscribe(c=>{loadEducatorPlan(c);++request;if(c.status!=='authorized'||c.mode==='student'){if(editor)editor.hidden=true;}loadStudentPlan(c);});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)loadStudentPlan(access.getContext());});
  window.addEventListener('firstvolopracticeplanupdated',()=>loadStudentPlan(access.getContext()));
}());
