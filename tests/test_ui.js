/* Check UI model behavior without a browser or third-party packages. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8').replace(/boot\(\);\s*$/, '');
function model(globals = {}) {
  const nodes = new Map();
  const listeners = new Map();
  const document = {
    querySelector(selector) {
      if (!nodes.has(selector)) {
        const classes = new Set(), attributes = new Map();
        nodes.set(selector, { innerHTML: '',
          classList: { toggle(name, enabled) { const next=enabled??!classes.has(name);next?classes.add(name):classes.delete(name);return next; }, contains(name) { return classes.has(name); } },
          setAttribute(name,value) { attributes.set(name,String(value)); }, getAttribute(name) { return attributes.get(name)??null; },
          addEventListener(event, callback) { listeners.set(`${selector}:${event}`, callback); }
        });
      }
      return nodes.get(selector);
    },
    querySelectorAll() { return []; },
    addEventListener() {},
  };
  const context = vm.createContext({ document, console, ...globals });
  vm.runInContext(source, context);
  vm.runInContext(`data={teams:[{id:1},{id:2}],settings:{},issues:[],projects:[],views:[],statuses:[],actors:[]};`, context);
  return { event: (selector, type, event) => listeners.get(`${selector}:${type}`)(event), dispatch: (selector, event) => listeners.get(`${selector}:click`)(event), runAsync: code => vm.runInContext(code, context), run: code => {
    const value = vm.runInContext(code, context);
    return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  } };
}
function issue(id, status, category) {
  return {id, identifier:`PRO-${id}`, title:`Issue ${id}`, team_id:1, status, status_category:category,
    priority:4, assignee_id:1, labels:[], subscribers:[], relations:[], activity:[], comments:[],
    created_at:'2026-01-01', updated_at:'2026-01-01', number:id};
}

test('Active and completed visibility use custom workflow categories', () => {
  const m = model();
  m.run(`data.issues=${JSON.stringify([issue(1,'Released','Completed'),issue(2,'Building','Started'),issue(3,'Stopped','Canceled')])}; currentView='Active';`);
  assert.deepEqual(m.run('filterIssues().map(i=>i.id)'), [2]);
  m.run(`currentView='All issues'; display.showCompleted=false;`);
  assert.deepEqual(m.run('filterIssues().map(i=>i.id)'), [2]);
});

test('Saved-view tab saves reconcile revisions before a later explicit save', async () => {
  let revision = 1;
  const sent = [];
  const m = model({ fetch: async (_path, options) => {
    const body = JSON.parse(options.body);
    sent.push(body.ifRevision);
    assert.equal(body.ifRevision, revision);
    revision++;
    return { ok:true, json:async () => ({viewId:1}) };
  }});
  m.run('data.views=[{id:1,revision:1}];viewId=1;refresh=async()=>{};toast=()=>{};void 0;');
  const click = {target:{closest:()=>true}};
  m.dispatch('#view-tabs', click);
  await m.runAsync('Promise.all([...viewSaves.values()])');
  m.dispatch('#view-tabs', click);
  await m.runAsync('Promise.all([...viewSaves.values()])');
  await m.runAsync('action("update-view",{dataset:{}})');
  assert.deepEqual(sent,[1,2,3]);
  assert.equal(m.run('data.views[0].revision'),4);
});

test('Rapid saved-view clicks serialize writes and preserve each selected payload', async () => {
  let revision = 1;
  let active = 0;
  const sent = [];
  const m = model({ fetch: async (_path, options) => {
    const body = JSON.parse(options.body);
    assert.equal(++active,1);
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(body.ifRevision,revision++);
    sent.push(body.filters.status);
    active--;
    return {ok:true,json:async()=>({viewId:1})};
  }});
  m.run('data.views=[{id:1,revision:1}];viewId=1;filters.status="Todo";');
  const click = {target:{closest:()=>true}};
  m.dispatch('#view-tabs',click);
  m.run('filters.status="Done"');
  m.dispatch('#view-tabs',click);
  await m.runAsync('Promise.all([...viewSaves.values()])');
  assert.deepEqual(sent,['Todo','Done']);
  assert.equal(m.run('data.views[0].revision'),3);
});

test('A remote saved-view conflict remains visible without automatic retry', async () => {
  let calls = 0;
  const m = model({fetch:async()=>{
    calls++;
    return {ok:false,json:async()=>({error:'Record revision conflict'})};
  }});
  m.run('data.views=[{id:1,revision:1}];viewId=1;');
  await assert.rejects(m.runAsync('saveView(viewId,{filters,display},true)'),/Record revision conflict/);
  assert.equal(calls,1);
  assert.equal(m.run('data.views[0].revision'),1);
});

test('Backlog supports a custom workflow name', () => {
  const m = model();
  m.run(`data.issues=${JSON.stringify([issue(1,'Ideas','Backlog'),issue(2,'Building','Started')])}; currentView='Backlog';`);
  assert.deepEqual(m.run('filterIssues().map(i=>i.id)'), [1]);
});

test('Empty status groups remain available with populated issues', () => {
  const m = model();
  m.run(`data.issues=${JSON.stringify([issue(1,'Building','Started')])}; data.statuses=[{team_id:1,name:'Ideas',position:0},{team_id:1,name:'Building',position:1},{team_id:1,name:'Released',position:2}]; display.showEmptyGroups=true;`);
  assert.deepEqual(m.run('issueGroups(data.issues).map(g=>({name:g.name,count:g.issues.length}))'),
    [{name:'Ideas',count:0},{name:'Building',count:1},{name:'Released',count:0}]);
});

test('Team views exclude views from another team', () => {
  const m = model();
  m.run(`currentPage='Team views';currentView='Issues';data.views=[
    {id:1,team_id:1,scope:'Team',entity:'issues',name:'Current view'},
    {id:2,team_id:2,scope:'Team',entity:'issues',name:'Other team'},
    {id:3,team_id:1,scope:'Personal',entity:'issues',name:'Personal view'}];renderViews();`);
  const html = m.run('content.innerHTML');
  assert.match(html, /Current view/);
  assert.doesNotMatch(html, /Other team|Personal view/);
});

test('A workspace without teams has usable preference defaults', () => {
  const m = model();
  m.run('data.teams=[];normalizeData();');
  assert.equal(m.run('activeTeamId'), null);
  assert.equal(m.run('data.settings.preferences.fontSize'), 'Default');
  assert.deepEqual(m.run('data.settings.integrations'), []);
  assert.equal(m.run('team().name'), 'Workspace');
});

test('Settings navigation renders one selected panel', () => {
  const m = model();
  m.run(`data.workspace={name:'Workspace'};data.settings={preferences:{sidebar:{}},workspace:{},integrations:[]};data.recurring=[];data.automations=[];data.statuses=[];settingsSection='workspace';renderSettings();`);
  const html = m.run('content.innerHTML');
  assert.match(html, /data-settings-panel="workspace"/);
  assert.match(html, /class="selected" data-action="settings-workspace"/);
  assert.match(html, /<h2>Workspace<\/h2>/);
  assert.doesNotMatch(html, /<h2>Preferences<\/h2>/);
});

test('Completed issues sort after open issues with custom names', () => {
  const m = model();
  m.run(`data.issues=${JSON.stringify([issue(1,'Released','Completed'),issue(2,'Building','Started')])};display.completedAtBottom=true;display.orderBy='Title';display.direction='Ascending';`);
  assert.deepEqual(m.run('filterIssues().map(i=>i.id)'), [2,1]);
});

test('Display visibility menu toggles the current value', () => {
  const m = model();
  m.run(`let pick;popover=(_anchor,_values,onPick)=>{pick=onPick;};renderPage=()=>{};openPopoverForDisplay({});pick('Show completed · On');`);
  assert.equal(m.run('display.showCompleted'), false);
  m.run(`openPopoverForDisplay({});pick('Show empty groups · Off');`);
  assert.equal(m.run('display.showEmptyGroups'), true);
  m.run(`openPopoverForDisplay({});pick('Show sub-issues · On');`);
  assert.equal(m.run('display.showSubissues'), false);
});

test('Project filters support unassigned leads and no labels', () => {
  const m = model();
  m.run(`currentPage='Projects'; data.projects=[
    {id:1,name:'First',status:'Planned',lead_id:null,lead:null,labels:[],updated_at:'2026-01-01'},
    {id:2,name:'Second',status:'Planned',lead_id:1,lead:{name:'Local'},labels:[{name:'Bug'}],updated_at:'2026-01-02'}
  ];filters.assignee='Unassigned';filters.label='No label';`);
  assert.deepEqual(m.run('filterProjects().map(p=>p.id)'),[1]);
});

test('Project update ordering follows timestamps and direction', () => {
  const m = model();
  m.run(`currentPage='Projects'; data.projects=[
    {id:1,name:'First',updated_at:'2026-01-02'},
    {id:2,name:'Second',updated_at:'2026-01-01'}
  ];display.orderBy='Updated';display.direction='Descending';`);
  assert.deepEqual(m.run('filterProjects().map(p=>p.id)'),[1,2]);
  m.run("display.direction='Ascending';");
  assert.deepEqual(m.run('filterProjects().map(p=>p.id)'),[2,1]);
});


test('Board and list choices leave issue detail without discarding view settings', () => {
  const m = model();
  for (const layout of ['Board','List']) {
    m.run(`selectedIssue='PRO-1';currentPage='Issues';viewId=9;filters.priority='High';display.groupBy='Assignee';setCollectionLayout('${layout}');`);
    assert.deepEqual(m.run('[selectedIssue,display.layout,viewId,filters.priority,display.groupBy]'), [null,layout,9,'High','Assignee']);
  }
  m.run(`selectedProject=3;currentPage='Projects';setCollectionLayout('Board');`);
  assert.equal(m.run('selectedProject'),null);
});

test('Issue properties toggle without replacing an unfinished form', () => {
  const m=model();
  m.run(`selectedIssue='PRO-1';$('#content-area').innerHTML='unsaved text';`);
  m.run('toggleIssueProperties()');
  assert.equal(m.run(`$('#issue-properties').classList.contains('hidden')`),true);
  assert.equal(m.run(`$('#details-toggle').getAttribute('aria-expanded')`),'false');
  assert.equal(m.run(`$('#content-area').innerHTML`),'unsaved text');
  m.run('toggleIssueProperties()');
  assert.equal(m.run(`$('#issue-properties').classList.contains('hidden')`),false);
  assert.equal(m.run(`$('#details-toggle').getAttribute('aria-expanded')`),'true');
});

test('Board cards obey every visible property setting and escape text', () => {
  const m=model();
  const record={...issue(1,'Todo','Unstarted'),project:'Project <one>',assignee:'Alex',due_date:'2026-11-10',labels:[{name:'Bug <one>'}]};
  m.run(`data.issues=${JSON.stringify([record])};display.groupBy='Status';display.properties={Status:false,Priority:false,Assignee:false,Project:false,Label:false,'Due date':false,Updated:false};`);
  let html=m.run('issueCard(data.issues[0])');
  assert.ok(!html.includes('card-foot'));
  assert.ok(html.includes('draggable="true"'));
  const names={Status:'card-status',Priority:'card-priority',Assignee:'card-assignee',Project:'card-project',Label:'card-labels','Due date':'card-due-date',Updated:'card-updated'};
  for(const [property, css] of Object.entries(names)) {
    m.run(`display.properties[${JSON.stringify(property)}]=true;`);
    html=m.run('issueCard(data.issues[0])');
    assert.ok(html.includes(`class="${css}"`),property);
    m.run(`display.properties[${JSON.stringify(property)}]=false;`);
  }
  m.run(`display.properties.Project=true;display.properties.Label=true;`);
  html=m.run('issueCard(data.issues[0])');
  assert.ok(html.includes('Project &lt;one&gt;'));
  assert.ok(html.includes('Bug &lt;one&gt;'));
});

test('Board secondary groups preserve every card and show counts', () => {
  const m=model();
  m.run(`data.issues=${JSON.stringify([{...issue(1,'Todo','Unstarted'),assignee:'Alex'},{...issue(2,'Todo','Unstarted'),assignee:'Maya'},{...issue(3,'Todo','Unstarted'),assignee:'Alex'}])};display.groupBy='Status';display.groupBy2='Assignee';`);
  const html=m.run('boardGroupContents(data.issues)');
  assert.equal((html.match(/class="board-subgroup"/g)||[]).length,2);
  assert.ok(html.includes('Alex<span>2</span>'));
  assert.ok(html.includes('Maya<span>1</span>'));
  assert.equal((html.match(/data-issue=/g)||[]).length,3);
  m.run(`display.groupBy2='Status';`);
  assert.ok(!m.run('boardGroupContents(data.issues)').includes('board-subgroup'));
});

test('Board accepts drops only when grouped by status and sends the read revision', async () => {
  const calls=[];
  const m=model({fetch:async(url,options)=>{calls.push({url,body:JSON.parse(options.body)});return {ok:true,json:async()=>({issueId:1})};}});
  m.run(`data.issues=${JSON.stringify([{...issue(1,'Backlog','Backlog'),revision:7}])};refresh=async()=>{};report=e=>{throw e};void 0;`);
  const event={target:{closest:()=>({dataset:{dropGroup:'Todo'}})},preventDefault(){},dataTransfer:{getData:()=>'PRO-1'}};
  await m.event('#content-area','drop',event);
  assert.deepEqual(calls,[{url:'/api/issues/PRO-1',body:{status:'Todo',ifRevision:7}}]);
  m.run(`display.groupBy='Priority';`);
  await m.event('#content-area','drop',event);
  assert.equal(calls.length,1);
  assert.ok(m.run('issueCard(data.issues[0])').includes('draggable="false"'));
});

test('Issue summaries show the workflow status and assignee from the detail response', () => {
  const m = model();
  const child = m.run('issueSummaryRow({id:3,identifier:"PRO-3",title:"<Test>",status:"QA & review",assignee:null})');
  assert.match(child, /&lt;Test&gt;.*QA &amp; review.*Unassigned/);
  const archived = m.run('relationRow({related_id:4,related_archived:1,relation_type:"blocked by",related_identifier:"DEV-4",related_title:"Build",related_status:"Released",related_assignee:"A & B (Agent)"})');
  assert.match(archived, /blocked by · DEV-4 · Build.*Archived · Released.*A &amp; B \(Agent\)/);
  assert.doesNotMatch(archived, /button/);
  const url = m.run('relationRow({related_id:null,relation_type:"reference",url:"https://example.org/?a&b"})');
  assert.match(url, /example.org.*a&amp;b/);
  assert.doesNotMatch(url, /Unassigned|button/);
});

test('Active relations open the related issue across teams by issue ID', () => {
  const m = model();
  const row = m.run('relationRow({id:7,related_id:42,related_identifier:"DEV-42",related_archived:0,relation_type:"blocks",related_title:"Build",related_status:"Todo",related_assignee:"Jordan"})');
  assert.match(row, /<button .*data-issue-id="42"/);
  m.run('data.issues=[{id:42,identifier:"DEV-42",team_id:2}]; renderPage=()=>{}; void 0;');
  const target = row.match(/data-issue-id="(\d+)"/)[1];
  m.run(`selectIssue("${target}")`);
  assert.equal(m.run('selectedIssue'), 'DEV-42');
});

test('Sub-issue progress counts only completed children and hides empty progress', () => {
  const m = model();
  assert.equal(m.run('subIssueProgress([])'), '');
  const children = ['Completed','Canceled','Duplicate','Started'].map((category, n) => issue(n, 'Custom', category));
  assert.equal(m.run(`subIssueProgress(${JSON.stringify(children)})`), '1 of 4 completed');
  assert.equal(m.run('subIssueProgress([{status_category:"Started"}])'), '0 of 1 completed');
});

test('Blocking relations work in both directions across teams and count each blocker once', () => {
  const m = model();
  const items = [1,2,3,4,5,6].map(id => issue(id,'Open','Started'));
  items[0].team_id = 2;
  items[0].relations = [{relation_type:'blocks',related_id:2}];
  items[1].relations = [1,3,4,5,null].map(related_id => ({relation_type:'blocked by',related_id}));
  items[1].relations.push({relation_type:'relates to',related_id:6});
  items[2].archived = 1;
  items[3].status_category = 'Duplicate';
  items[4].status_category = 'Canceled';
  m.run(`data.issues=${JSON.stringify(items)}; normalizeData();`);
  assert.equal(m.run('blockedBadge(data.issues[0])'), '');
  for (const render of ['issueRow','issueCard']) {
    assert.match(m.run(render+'(data.issues[1])'), /title="Blocked by PRO-1">Blocked</);
  }
  assert.match(m.run('blockedBadge(data.issues[1],true)'), />Blocked by PRO-1</);
  assert.equal(m.run('data.issues[0].status_category="Completed"; normalizeData(); blockedBadge(data.issues[1])'), '');
});

test('Availability uses blockers across teams and keeps other filters when cleared', () => {
  const m = model();
  const items = ['Started','Backlog','Unstarted','Completed','Canceled','Duplicate','Started'].map((category,n) => issue(n+1,'Custom',category));
  items[0].team_id = 2;
  items[0].relations = [{relation_type:'blocks',related_id:2}];
  items[2].assignee_id = null;
  m.run(`data.issues=${JSON.stringify(items)}; data.labels=[]; normalizeData();
    let pick, filterChoices; popover=(_,values,onPick)=>{filterChoices=values;pick=onPick;};
    renderPage=()=>{}; openPopoverForFilters({});`);
  assert.deepEqual(m.run('filterChoices.filter(x=>x.startsWith("Availability"))'), ['Availability · All','Availability · Blocked','Availability · Available']);
  const ids = choice => m.run(`pick("Availability · ${choice}");filterIssues().map(i=>i.id).sort()`);
  assert.deepEqual(ids('Blocked'), [2]);
  assert.deepEqual(ids('Available'), [3,7]);
  m.run('pick("Assignee · Unassigned")');
  assert.deepEqual(ids('Available'), [3]);
  assert.deepEqual(ids('Blocked'), []);
  assert.deepEqual(ids('All'), [3]);
  assert.equal(m.run('currentPage="Projects"; openPopoverForFilters({}); filterChoices.some(x=>x.startsWith("Availability"))'), false);
});

test('Saved issue views restore availability and older views default to All', () => {
  const m = model({history:{replaceState(){}}});
  m.run('setPage=()=>{};updateShell=()=>{};renderPage=()=>{};void 0;');
  assert.equal(m.run('applyView({id:1,filters:{availability:"Blocked"}});filters.availability'), 'Blocked');
  assert.equal(m.run('applyView({id:2,filters:{priority:"High"}});filters.availability'), 'All');
});

test('Work evidence shows the latest entry first and escapes user text', () => {
  const m = model();
  assert.match(m.run('workEvidence([])'), /No evidence recorded/);
  const entries = [
    {kind:'commit',reference:'abc123',actor:'Alex',created_at:'2026-01-01T00:00:00Z'},
    {kind:'artifact',reference:'<img>',actor:'A & B',created_at:'2026-01-02T00:00:00Z'},
    {kind:'test',reference:'npm test',result:'fail',summary:'<script>',actor:'Codex (Agent)',created_at:'2026-01-03T00:00:00Z'}
  ];
  const html = m.run(`workEvidence(${JSON.stringify(entries)})`);
  assert.match(html, /Test.*Fail.*Codex \(Agent\).*2026-01-03.*npm test.*&lt;script&gt;.*Artifact.*A &amp; B.*&lt;img&gt;.*Commit.*abc123/);
  assert.doesNotMatch(html, /<script>|<img>|undefined|null/);
});

test('Evidence uses the issue from the dialog and sends one append request', async () => {
  const sent = [];
  const m = model({fetch:async (url, options) => {
    sent.push([url,options.method,JSON.parse(options.body)]);
    return {ok:true,json:async()=>({})};
  }});
  m.run('refresh=async()=>{}; selectedIssue="PRO-2"; const submit={disabled:false}; const form={dataset:{identifier:"PRO-1"},querySelector:()=>submit};');
  const save = 'FORM_HANDLERS["evidence-form"]({kind:"test",reference:" npm test ",result:"pass",summary:" Checked "},form)';
  await Promise.all([m.runAsync(save),m.runAsync(save)]);
  assert.deepEqual(sent,[['/api/issues/PRO-1/evidence','POST',{kind:'test',reference:'npm test',result:'pass',summary:'Checked'}]]);
});

test('Evidence rejects blank references and allows retry after a rejected request', async () => {
  let attempts = 0;
  const m = model({fetch:async (_,options) => {
    attempts++;
    assert.deepEqual(JSON.parse(options.body),{kind:'artifact',reference:'report.txt',summary:''});
    return {ok:false,json:async()=>({error:'Rejected'})};
  }});
  m.run('const submit={disabled:false}; const form={dataset:{identifier:"PRO-1"},querySelector:()=>submit};');
  await assert.rejects(m.runAsync('recordEvidence({reference:"  "},form)'),/Enter a reference/);
  await assert.rejects(m.runAsync('recordEvidence({kind:"artifact",reference:"report.txt",summary:"",result:""},form)'),/Rejected/);
  assert.equal(attempts,1);
  assert.equal(m.run('submit.disabled'),false);
});

test('A failed refresh after a successful write does not submit evidence again', async () => {
  let writes = 0;
  const m = model({fetch:async () => {
    writes++;
    return {ok:true,json:async()=>({})};
  }});
  m.runAsync('refresh=async()=>{throw new Error("Offline")};const submit={disabled:false};const form={dataset:{identifier:"PRO-1"},querySelector:()=>submit};');
  const save = 'recordEvidence({kind:"commit",reference:"0483521",summary:""},form)';
  await assert.rejects(m.runAsync(save), /Evidence saved/);
  await m.runAsync(save);
  assert.equal(writes,1);
});

test('Issue details separate blockers, dependent issues and external references', () => {
  const m = model();
  const relations = [
    {relation_type:'blocks',related_id:8,related_identifier:'DEV-8',related_title:'Deploy',related_status:'Todo'},
    {relation_type:'blocked by',related_id:3,related_identifier:'OPS-3',related_title:'Build',related_status:'Done',related_archived:1},
    {relation_type:'blocks',related_id:null,url:'https://example.org'}
  ];
  const html = m.run(`issueRelations(${JSON.stringify(relations)})`);
  assert.match(html, /Blocked by \(1\).*OPS-3 · Build.*Archived · Done.*Blocks \(1\).*data-issue-id="8".*DEV-8 · Deploy.*Other relations \(1\).*blocks · https:\/\/example.org/);
  assert.doesNotMatch(html, /data-issue-id="3"/);
  assert.equal(m.run('issueRelations([])'), '');
  assert.doesNotMatch(m.run('issueRelations([{relation_type:"reference",url:"https://example.org"}])'), /<h4>/);
});

function activityWorkspace() {
  const event = (id,actor_id,action) => ({id,actor_id,action,created_at:'2026-01-01T00:00:00Z'});
  const evidence = {...event(5,2),created_at:'2026-01-02T00:00:00Z',kind:'test',reference:'test <layout>',result:'fail',summary:'A & B'};
  return {
    actors:[{id:1,kind:'member'},{id:2,kind:'agent',name:'A <bot>',active:0,key:'a'},{id:3,kind:'agent',name:'B',active:1,key:'b'}],
    issues:[{...issue(8,'Done','Completed'),assignee_id:3,activity:[event(4,2,'evidence_recorded'),event(2,1,'created')],evidence:[evidence]}],
    projects:[{id:1,name:'Build',activity:[event(3,3,'created')]}],
    archives:{issues:[{...issue(9,'Done','Completed'),activity:[event(1,2,'archived')]}],
      projects:[{id:2,name:'Old project',activity:[event(6,3,'archived')]}]}
  };
}

test('Agent activity uses the actor, includes archived work and counts evidence once', () => {
  const m = model();
  m.run(`Object.assign(data,${JSON.stringify(activityWorkspace())})`);
  assert.deepEqual(m.run('agentActivity(data).map(e=>e.item.id)'), [5,6,3,1]);
  assert.deepEqual(m.run('agentActivity(data,"2").map(e=>e.item.id)'), [5,1]);
  assert.deepEqual(m.run('agentActivity(data,"3","failed")'), []);
  const html = m.run('agentActivity(data).map(activityRow).join("")');
  assert.match(html,/A &lt;bot&gt;.*Recorded test.*Fail.*data-issue="PRO-8".*test &lt;layout&gt;.*A &amp; B/);
  assert.match(html,/Archived · Old project.*data-project="1".*Archived · PRO-9/);
  assert.doesNotMatch(html,/data-project="2"|data-issue="PRO-9"/);
});

test('Failed tests exclude passing tests, other evidence and human actors', () => {
  const m = model();
  const workspace = activityWorkspace();
  const evidence = workspace.issues[0].evidence;
  evidence.push({...evidence[0],id:10,kind:'artifact'}, {...evidence[0],id:11,result:'pass'}, {...evidence[0],id:12,actor_id:1});
  m.run(`Object.assign(data,${JSON.stringify(workspace)})`);
  assert.deepEqual(m.run('agentActivity(data,"","evidence").map(e=>e.item.id)'), [11,10,5]);
  assert.deepEqual(m.run('agentActivity(data,"","failed").map(e=>e.item.id)'), [5]);
  assert.match(m.run('data.actors=[]; renderAgentActivity();content.innerHTML'), /No agents registered/);
});

test('Agent activity shows more entries without losing the selected agent', () => {
  const m = model();
  const workspace = activityWorkspace();
  workspace.projects[0].activity = Array.from({length:50},(_,id)=>({...workspace.projects[0].activity[0],id}));
  m.run(`Object.assign(data,${JSON.stringify(workspace)}); activityAgent="3"; renderAgentActivity();`);
  assert.equal(m.run('content.innerHTML.match(/<li>/g).length'), 50);
  const html = m.run('ACTION_HANDLERS["more-activity"](); content.innerHTML');
  assert.equal(html.match(/<li>/g).length,51);
  assert.doesNotMatch(html,/Show more|PRO-8/);
});

test('Pending reviews include other teams and exclude inactive or verified work', () => {
  const {run} = model();
  assert.deepEqual(run(`(() => {
    const pending = {criteria:[{problem:"Verify with evidence"}]};
    return pendingReviews([
      {...pending,id:1,team_id:1}, {...pending,id:2,team_id:2},
      {...pending,id:3,archived:1}, {...pending,id:4,status_category:"Completed"},
      {...pending,id:5,status_category:"Canceled"}, {...pending,id:6,status_category:"Duplicate"},
      {id:7,criteria:[]}, {id:8,criteria:[{problem:null}]}
    ]).map(i => i.id);
  })()`), [1,2]);
});

test('Inactive assignments use the inclusive threshold and the current agent only', () => {
  const {run} = model();
  const result = run(`(() => {
    const base = {assignee_id:7, agentAssignment:{assignedAt:"2026-01-01T00:00:00Z",lastActivity:null}};
    const items = [{...base,id:1},{...base,id:2,archived:1},{...base,id:3,status_category:"Completed"},
      {...base,id:4,status_category:"Canceled"},{...base,id:5,status_category:"Duplicate"},
      {...base,id:6,assignee_id:8},{id:7,agentAssignment:null},
      {...base,id:8,agentAssignment:{...base.agentAssignment,lastActivity:{created_at:"2026-01-01T01:00:00Z"}}},
      {...base,id:9,agentAssignment:{assignedAt:"2025-12-31T12:00:00Z"}}];
    const ids = agent => inactiveAssignments(items,agent,24,Date.parse("2026-01-02T00:00:00Z")).map(e=>e.issue.id);
    return [ids("7"),ids("")];
  })()`);
  assert.deepEqual(result, [[9,1],[9,1,6]]);
});

test('Work metrics use the last closure, preserve completed status changes and count missing dates', () => {
  const {run} = model();
  const statuses = [{id:1,team_id:1,name:'Done',category:'Completed'}, {id:2,team_id:1,name:'Released',category:'Completed'}, {id:3,team_id:1,name:'Todo',category:'Unstarted'}];
  const update = (day,status) => ({action:'updated',created_at:'2026-01-'+day,payload:{status}});
  const done = (id,activity) => ({...issue(id,'Done','Completed'),activity});
  const items = [
    done(1,[update('09','Released'),update('08','Done'),update('06','Todo'),update('03','Done')]),
    done(2,[{action:'automation_applied',created_at:'2026-01-04',payload:{changes:[{field:'status_id',value:1}]}}]),
    done(3,[update('03','Done')]), done(4,[]), {...done(5,[update('09','Done')]),archived:1},
    {...done(6,[update('06','Done')]),status_category:'Started'},
    done(7,[update('11','Done')]),done(8,[update('12','Done')])
  ];
  const metrics = run(`workMetrics({issues:${JSON.stringify(items)},statuses:${JSON.stringify(statuses)},blockers:new Map()},7,"","",Date.parse("2026-01-11"))`);
  assert.deepEqual(metrics.resolved.map(r=>r.issue.id),[2,1,7]);
  assert.equal(metrics.median,7*86400000);
  assert.equal(metrics.unknown,2);
  const even = run(`workMetrics({issues:${JSON.stringify(items.slice(0,2))},statuses:${JSON.stringify(statuses)},blockers:new Map()},7,"","",Date.parse("2026-01-11"))`);
  assert.equal(even.median,5*86400000);
});

test('Work metrics count each blocked issue once across filters and keep empty medians distinct', () => {
  const items = [issue(1,'Todo','Unstarted'),issue(2,'Todo','Unstarted'),issue(3,'Todo','Unstarted')];
  items[0].relations = [2,3].map(id=>({relation_type:'blocked by',related_id:id}));
  items[1].team_id = items[2].team_id = 2;
  const {run} = model();
  run(`data.issues=${JSON.stringify(items)}; data.blockers=activeBlockers(data.issues);`);
  const metrics = run('workMetrics(data,7,"1","1")');
  assert.deepEqual(metrics.blocked.map(i=>i.id),[1]);
  assert.equal(metrics.median,null);
  assert.deepEqual(run('workMetrics(data,90,"","2").blocked'),[]);
});
