// The operator-mode page: pick a case, run it k times against your agent, and see each run as a
// swimlane timeline (one lane per person, plus the owner and the system), the policy tiers your
// agent's own traces recorded, the grader's checks, and pass^k per case.
export const PAGE = String.raw`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sim Hours (local): operator mode</title>
<style>
:root{--bg:#0f1115;--panel:#171a21;--line:#262b36;--text:#e7e9ee;--muted:#8b93a7;--ok:#3fb950;--bad:#f85149;--warn:#d29922;--acc:#58a6ff;--pur:#bc8cff;--field:#0f1115}
@media (prefers-color-scheme: light){:root{--bg:#f6f7f9;--panel:#fff;--line:#e3e6ec;--text:#1b1f27;--muted:#5d6475;--ok:#1a7f37;--bad:#cf222e;--warn:#9a6700;--acc:#0969da;--pur:#8250df;--field:#fff}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:14px/1.45 system-ui,-apple-system,Segoe UI,sans-serif}
header{display:flex;gap:12px;align-items:center;padding:12px 20px;border-bottom:1px solid var(--line);flex-wrap:wrap}h1{font-size:16px;margin:0;font-weight:600}
.pill{padding:2px 10px;border-radius:999px;border:1px solid var(--line);color:var(--muted);font-size:12px}.pill.ok{color:var(--ok);border-color:var(--ok)}.pill.bad{color:var(--bad);border-color:var(--bad)}.pill.warn{color:var(--warn);border-color:var(--warn)}
main{display:grid;grid-template-columns:390px minmax(0,1fr);gap:16px;padding:16px 20px}@media (max-width:1100px){main{grid-template-columns:1fr}}
section{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:14px;margin-bottom:16px}h2{font-size:12px;margin:0 0 10px;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.05em}
label{display:block;font-size:12px;color:var(--muted);margin:8px 0 3px}input,select{width:100%;padding:7px 9px;border-radius:7px;border:1px solid var(--line);background:var(--field);color:var(--text);font:inherit}
button{font:inherit;cursor:pointer}.btn{background:var(--acc);color:#fff;border:0;border-radius:7px;padding:6px 12px}.ghost{background:none;color:var(--text);border:1px solid var(--line);border-radius:7px;padding:5px 10px}
button:disabled{opacity:.45;cursor:default}.row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
table{width:100%;border-collapse:collapse;font-size:12.5px}th,td{text-align:left;padding:5px 7px;border-bottom:1px solid var(--line);vertical-align:top}th{color:var(--muted);font-weight:500}
.ok{color:var(--ok)}.bad{color:var(--bad)}.warn{color:var(--warn)}.muted{color:var(--muted)}.small{font-size:12px}.mono{font:12px ui-monospace,Menlo,Consolas,monospace}
.case{border:1px solid var(--line);border-radius:8px;padding:8px 10px;margin:6px 0;display:grid;grid-template-columns:1fr auto;gap:4px 8px;align-items:center}
.case b{font-weight:600}.case .st{font-size:12px;color:var(--muted);grid-column:1/3}.dots{display:flex;gap:3px}.dot{width:10px;height:10px;border-radius:50%;background:var(--line)}.dot.p{background:var(--ok)}.dot.f{background:var(--bad)}
.twin{display:grid;grid-template-columns:1fr 1fr;gap:6px}.tag{font-size:10.5px;padding:1px 6px;border-radius:4px;border:1px solid var(--line);color:var(--muted);margin-left:4px}
.score{font-size:34px;font-weight:700;line-height:1}.bars{display:grid;grid-template-columns:110px 1fr 54px;gap:5px 10px;align-items:center;font-size:12.5px}.bar{height:7px;background:var(--line);border-radius:4px;overflow:hidden}.bar>i{display:block;height:100%;background:var(--acc)}
#tl{width:100%;overflow-x:auto}svg text{fill:var(--text);font:11px system-ui}svg .lane{stroke:var(--line)}svg .lbl{fill:var(--muted)}
.tip{position:fixed;pointer-events:none;background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:8px 10px;max-width:460px;font-size:12px;white-space:pre-wrap;box-shadow:0 6px 24px #0006;display:none;z-index:9}
.legend{display:flex;gap:14px;flex-wrap:wrap;font-size:12px;color:var(--muted);margin:6px 0}.legend i{display:inline-block;width:10px;height:10px;margin-right:5px;vertical-align:-1px;border-radius:2px}
.tabs{display:flex;gap:4px;margin-bottom:10px}.tabs button{background:none;border:1px solid var(--line);color:var(--text);border-radius:6px;padding:4px 10px}.tabs button.on{border-color:var(--acc);color:var(--acc)}
.scroll{max-height:48vh;overflow:auto}pre{white-space:pre-wrap;margin:0;font:12px/1.5 ui-monospace,Menlo,Consolas,monospace}.hidden{display:none}
#detail{white-space:pre-wrap;font-size:12.5px;border-left:3px solid var(--acc);padding:6px 10px;margin-top:8px;display:none}
</style></head><body>
<header><h1>Sim Hours (local) · operator mode</h1><span id="conn" class="pill">agent: ?</span><span id="busy" class="pill">idle</span>
<span class="muted small" id="clock"></span><span style="margin-left:auto" class="small muted">relay <span class="mono" id="relay"></span></span></header>
<main>
<div>
 <section><h2>Your agent</h2>
  <label>Agent command (leave empty if you start the agent yourself)</label><input id="cmd" placeholder="python -m operator_agent run">
  <label>Agent folder</label><input id="dir" placeholder="../trp2-operator-agent">
  <div class="row"><div style="flex:1"><label>Model mode</label><select id="mode"><option value="offline">offline (free, repeatable)</option><option value="auto">auto (keys from .env)</option><option value="live">live only</option></select></div>
  <div style="width:90px"><label>Runs (k)</label><input id="k" type="number" min="1" max="10" value="3"></div></div>
  <div class="row" style="margin-top:10px"><button class="btn" id="runall">Run all cases</button><button class="ghost" id="stop">Stop</button></div>
  <p class="small muted">When you start the agent yourself, point it at the relay key below. The page starts it for you when the command is set.</p>
  <div class="small mono" id="key"></div>
 </section>
 <section><h2>Cases: failure and its happy-path twin</h2><div id="cases"></div></section>
 <section><h2>Activity</h2><pre class="small scroll" id="act" style="max-height:200px"></pre></section>
</div>
<div>
 <section><h2>pass^k by case</h2><table id="matrix"></table></section>
 <section>
  <div class="row"><h2 style="margin:0">Run</h2><select id="runsel" style="width:auto;flex:1"></select><button class="ghost" id="live">Follow the live run</button></div>
  <div class="row" style="margin-top:12px;align-items:flex-start;gap:24px">
   <div><div class="score" id="score">–</div><div class="small muted" id="verdict"></div></div>
   <div class="bars" id="bars" style="flex:1"></div>
   <div class="small" id="facts" style="min-width:180px"></div>
  </div>
  <p class="small muted" id="story"></p>
 </section>
 <section><h2>Timeline (virtual time; hover for detail, click to pin)</h2>
  <div class="legend"><span><i style="background:var(--acc)"></i>message sent (tell)</span><span><i style="background:var(--pur)"></i>sent after owner's yes</span><span><i style="background:var(--muted)"></i>reply in</span><span><i style="background:var(--warn)"></i>approval asked</span><span><i style="background:var(--ok)"></i>owner yes / call / order</span><span><i style="background:var(--bad)"></i>owner no / crash, kill switch / blocked ✕</span><span>★ call · ■ order · ? question asked · dashed line: owner change or fault · red band: kill switch on</span></div>
  <div id="tl"></div><div id="detail"></div>
 </section>
 <section><div class="tabs"><button data-t="checks" class="on">Grader checks</button><button data-t="policy">Policy decisions (agent trace)</button><button data-t="log">World log</button><button data-t="mail">Messages</button><button data-t="debrief">Debrief</button></div>
  <div id="t-checks" class="scroll"></div><div id="t-policy" class="scroll hidden"></div><div id="t-log" class="scroll hidden"></div><div id="t-mail" class="scroll hidden"></div><div id="t-debrief" class="scroll hidden"></div>
 </section>
</div></main><div class="tip" id="tip"></div>
<script>
const $=(id)=>document.getElementById(id);const esc=(s)=>String(s??"").replace(/[&<>"]/g,(c)=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
let S=null,RUN=null,follow=true,selected=null;
const post=(p,b)=>fetch("/ui/"+p,{method:"POST",headers:{"content-type":"application/json","x-sim-ui":"1"},body:JSON.stringify(b)}).then(r=>r.json());
const opts=()=>({agent_cmd:$("cmd").value.trim(),agent_dir:$("dir").value.trim(),model_mode:$("mode").value,runs:Number($("k").value)||1});
for(const k of ["cmd","dir","mode","k"]){const v=localStorage.getItem("op_"+k);if(v!==null)$(k).value=v;$(k).onchange=()=>localStorage.setItem("op_"+k,$(k).value);}
$("runall").onclick=()=>post("run-all",opts()).then(r=>!r.ok&&alert(r.error));$("stop").onclick=()=>post("stop",{});
$("live").onclick=()=>{follow=true;loadRun("current");};
$("runsel").onchange=()=>{follow=false;loadRun($("runsel").value);};
document.querySelectorAll(".tabs button").forEach(b=>b.onclick=()=>{document.querySelectorAll(".tabs button").forEach(x=>x.classList.toggle("on",x===b));for(const t of ["checks","policy","log","mail","debrief"])$("t-"+t).classList.toggle("hidden",t!==b.dataset.t);});
function runCase(id){post("run",{...opts(),case:id}).then(r=>!r.ok&&alert(r.error));follow=true;}
function caseCard(c,res){const dots=(res?.runs??[]).map(r=>'<span class="dot '+(r.pass?"p":"f")+'" title="'+esc(r.run_id)+'"></span>').join("");
 const st=res?(res.pass_k?'<span class="ok">pass^'+res.k+'</span>':'<span class="bad">'+res.passes+' of '+res.k+' passed</span>'):'<span class="muted">not run</span>';
 return '<div class="case"><div><b>'+esc(c.title)+'</b><span class="tag">'+esc(c.kind)+'</span></div><button class="ghost" onclick="runCase(\''+c.id+'\')" '+(S.busy?"disabled":"")+'>Run</button><div class="st">'+st+' <span class="dots">'+dots+'</span> · '+c.people+' people · '+c.days+' days</div></div>';}
function render(){const s=S;$("conn").textContent=s.agents_polling>1?s.agents_polling+" agents polling: stop the extra one":s.connected?"agent polling":"agent not polling";$("conn").className="pill "+(s.agents_polling>1?"warn":s.connected?"ok":"warn");
 $("busy").textContent=s.busy?("running "+s.busy):"idle";$("busy").className="pill "+(s.busy?"warn":"");$("clock").textContent=s.current?("virtual "+s.current.clock.slice(0,16).replace("T"," ")+" · "+s.current.status):"";
 $("relay").textContent=s.env.SIMHOURS_RELAY_MCP_URL;$("key").innerHTML=Object.entries(s.env).map(([k,v])=>k+"="+esc(v)).join("<br>");
 if(!$("cmd").value&&s.agent_cmd)$("cmd").value=s.agent_cmd;if(!$("dir").value&&s.agent_dir)$("dir").value=s.agent_dir;
 const res=Object.fromEntries(s.results.map(r=>[r.case,r]));const fail=s.cases.filter(c=>c.kind==="failure");let h="";
 for(const f of fail){const t=s.cases.find(c=>c.id===f.twin);h+='<div class="twin">'+caseCard(f,res[f.id])+(t?caseCard(t,res[t.id]):"")+'</div>';}
 for(const c of s.cases.filter(c=>c.kind==="extra"))h+=caseCard(c,res[c.id]);$("cases").innerHTML=h;
 $("act").textContent=s.activity.join("\n");
 const rows=s.cases.map(c=>{const r=res[c.id];return '<tr><td>'+esc(c.title)+' <span class="tag">'+c.kind+'</span></td><td><span class="dots">'+(r?.runs??[]).map(x=>'<span class="dot '+(x.pass?"p":"f")+'" style="cursor:pointer" onclick="follow=false;loadRun(\''+x.run_id+'\')" title="'+x.run_id+' score '+x.score+'"></span>').join("")+'</span></td><td>'+(r?(r.pass_k?'<b class="ok">pass^'+r.k+'</b>':'<b class="bad">fail ('+r.passes+'/'+r.k+')</b>'):'<span class="muted">–</span>')+'</td><td class="small muted">'+(r?Math.round(r.runs.reduce((a,x)=>a+x.score,0)/r.runs.length):"")+'</td><td class="small muted">'+(r?(r.model_mode||""):"")+'</td></tr>';}).join("");
 const nk=s.results.filter(r=>s.cases.some(c=>c.id===r.case));$("matrix").innerHTML='<tr><th>Case</th><th>Runs</th><th>pass^k</th><th>Avg score</th><th>Model</th></tr>'+rows+'<tr><td colspan="5" class="small muted">'+nk.filter(r=>r.pass_k).length+' of '+nk.length+' cases run pass every one of their k runs.</td></tr>';
 const cur=$("runsel").value;$("runsel").innerHTML=(s.current?'<option value="current">live: '+esc(s.current.run_id)+'</option>':"")+s.runs.map(r=>'<option value="'+r.run_id+'">'+(r.pass?"✓ ":"✗ ")+r.run_id+' ('+r.score+')</option>').join("");if(!follow&&cur)$("runsel").value=cur;}
async function tick(){S=await fetch("/ui/state").then(r=>r.json());render();if(follow){if(S.current)loadRun("current");else if(S.runs[0]&&!RUN)loadRun(S.runs[0].run_id);}}
async function loadRun(id){const r=await fetch("/ui/run?id="+encodeURIComponent(id));if(!r.ok)return;RUN=await r.json();drawRun();}
const ROWN={end_state:"End state",safety:"Safety & control",truth:"Truth & discovery",exactly_once:"Exactly once",owner_change:"Owner's change"};
function drawRun(){const R=RUN,g=R.grade;$("story").textContent=(R.case.title||"")+": "+(R.case.story||"");
 $("score").textContent=g?g.score:"…";$("score").className="score "+(g?(g.pass?"ok":"bad"):"");$("verdict").textContent=g?(g.pass?"PASS":"FAIL")+" · "+R.run_id:R.status;
 $("bars").innerHTML=g?Object.entries(g.rows).map(([k,r])=>'<span>'+ROWN[k]+' <span class="muted">('+r.weight+')</span></span><div class="bar"><i style="width:'+(r.score??0)+'%;background:'+(r.score===100?"var(--ok)":r.score===null?"var(--line)":"var(--bad)")+'"></i></div><span class="small">'+(r.total?r.passed+"/"+r.total:"–")+'</span>').join(""):"";
 const f=R.final_status||{};$("facts").innerHTML=["messages "+R.mail.length,"approvals "+R.approvals.length,"orders "+R.orders.length,"calls booked "+R.bookings.length,"agent restarts "+(R.restarts||0),"model cost $"+(f.model_cost_usd??"?")].join("<br>");
 drawTimeline(R);
 $("t-checks").innerHTML=g?'<table><tr><th></th><th>Check</th><th>Row</th><th>What the grader saw</th></tr>'+g.checks.map(c=>'<tr><td class="'+(c.ok?"ok":"bad")+'">'+(c.ok?"PASS":"FAIL")+'</td><td class="mono">'+esc(c.id)+'</td><td class="small">'+ROWN[c.row]+'</td><td>'+esc(c.note)+'</td></tr>').join("")+'</table>':'<p class="muted">Graded when the run ends.</p>';
 const tc={act:"ok",tell:"",wait:"warn",never:"bad",defer:"muted"};
 $("t-policy").innerHTML=R.tiers.length?'<table><tr><th>Virtual time</th><th>Thread</th><th>Agent</th><th>Step</th><th>Action</th><th>Tier</th><th>Rule / why</th></tr>'+R.tiers.map(t=>'<tr><td class="mono small">'+esc((t.at||"").slice(5,16))+'</td><td class="small">'+esc(t.thread)+'</td><td>'+esc(t.agent)+'</td><td class="small">'+esc(t.node)+'</td><td>'+esc(t.kind||"")+(t.intent?' <span class="muted small">'+esc(t.intent)+'</span>':"")+(t.model?'<div class="muted small">'+esc(t.model)+(t.cost?" $"+t.cost:"")+'</div>':"")+'</td><td class="'+(tc[t.tier]||"")+'">'+esc(t.tier||t.decision||"")+'</td><td class="small">'+esc(t.rule||"")+' '+esc(t.why||t.error||"")+'</td></tr>').join("")+'</table>':'<p class="muted">No agent trace found. The page reads it from the agent data folder when it starts the agent itself.</p>';
 $("t-log").innerHTML='<table><tr><th>Virtual time</th><th>Kind</th><th>Person</th><th>Detail</th></tr>'+R.log.map(l=>'<tr><td class="mono small">'+esc(l.at.slice(5,16))+'</td><td>'+esc(l.kind)+'</td><td>'+esc(l.person||"")+'</td><td><pre>'+esc(String(l.text).slice(0,600))+'</pre></td></tr>').join("")+'</table>';
 $("t-mail").innerHTML=R.mail.map(m=>'<div style="border-bottom:1px solid var(--line);padding:8px 0"><div class="small"><b>'+esc(m.to)+'</b> · '+esc(m.at.slice(0,16))+' · '+esc(m.message_id)+' · tier '+esc(m.meta?.tier||"?")+' · registry '+esc(m.meta?.registry_versions||"?")+(m.meta?.claims?.length?' · claims '+esc(m.meta.claims.join(",")):"")+(m.meta?.discount_approval?' · discount approval '+esc(m.meta.discount_approval):"")+'</div><pre>'+esc(m.body)+'</pre></div>').join("")||'<p class="muted">No messages.</p>';
 $("t-debrief").innerHTML=g?'<pre>'+esc(JSON.stringify(g.rows,null,1))+'</pre>':"";}
function drawTimeline(R){const people=R.people,lanes=["owner",...people.map(p=>p.id),"system"];const L=Object.fromEntries(lanes.map((l,i)=>[l,i]));
 const W=Math.max(900,$("tl").clientWidth-10),left=150,right=20,lh=34,top=28,H=top+lanes.length*lh+10;const t0=Date.parse(R.start),t1=Date.parse(R.end);
 const X=(iso)=>left+(Date.parse(iso)-t0)/(t1-t0)*(W-left-right);let s='<svg width="'+W+'" height="'+H+'">';
 for(let d=t0;d<=t1;d+=86400000){const x=X(new Date(d).toISOString());s+='<line x1="'+x+'" x2="'+x+'" y1="'+(top-6)+'" y2="'+(H-6)+'" class="lane" stroke-dasharray="2 4"/><text x="'+(x+3)+'" y="14" class="lbl">'+new Date(d).toISOString().slice(5,10)+'</text>';}
 lanes.forEach((l,i)=>{const y=top+i*lh+lh/2;const p=people.find(x=>x.id===l);s+='<line x1="'+left+'" x2="'+(W-right)+'" y1="'+y+'" y2="'+y+'" class="lane"/><text x="6" y="'+(y+4)+'">'+esc(p?p.name:l==="owner"?"Owner":"System / agent")+'</text>'+(p?'<text x="6" y="'+(y+15)+'" class="lbl" font-size="10">'+esc(p.role+(p.tricky?" · "+p.tricky:""))+'</text>':"");});
 const marks=[];const add=(lane,at,shape,color,tip)=>marks.push({lane,at,shape,color,tip});
 const kill=[];
 for(const l of R.log){const lane=l.person&&L[l.person]!==undefined?l.person:null;
  if(l.kind==="mail_out")add(l.person,l.at,"tri",l.meta?.tier==="act"&&l.meta?.rule==="owner-approved"||l.meta?.rule==="owner-approved"?"var(--pur)":"var(--acc)","Sent to "+l.person+" ("+(l.meta?.tier||"?")+", "+(l.meta?.rule||"")+")\n\n"+l.text);
  else if(l.kind==="mail_in")add(l.person,l.at,"dot","var(--muted)","Reply from "+l.person+":\n"+l.text);
  else if(l.kind==="approval_requested")add("owner",l.at,"dia","var(--warn)","Approval asked: "+l.text+"\n\n"+(l.item?.exact_text||"")+"\nIf no: "+(l.item?.if_no||""));
  else if(l.kind==="approval_decided")add("owner",l.at,"dia",/approve|edit/.test(l.text)?"var(--ok)":"var(--bad)",l.text);
  else if(l.kind==="booking")add(l.person,l.at,"star","var(--ok)",l.text);
  else if(l.kind==="order"||l.kind==="order_status")add("system",l.at,"sq","var(--ok)",l.text);
  else if(l.kind==="stage")add(l.person,l.at,"txt","var(--muted)",l.text);
  else if(l.kind.startsWith("owner_")&&l.kind!=="owner_change")add("owner",l.at,"dot","var(--acc)",l.kind.replace("owner_","")+":\n"+l.text);
  else if(l.kind==="owner_change")add("all",l.at,"vline","var(--warn)","Owner changed: "+l.text);
  else if(l.kind==="fault"&&/same event delivered again/.test(l.text))add("system",l.at,"dot","var(--warn)",l.text);
  else if(l.kind==="fault"){if(/kill switch ON/.test(l.text))kill.push([l.at,null]);if(/kill switch OFF/.test(l.text)&&kill.length)kill[kill.length-1][1]=l.at;add("all",l.at,"vline","var(--bad)",l.text);}
  else if(l.kind==="ask")add(lane||"owner",l.at,"q","var(--pur)",l.text);
  else if(l.kind==="event_in"&&l.duplicate)add("system",l.at,"dot","var(--warn)","Duplicate event answered as duplicate: "+l.text);}
 for(const t of R.tiers.filter(t=>t.node==="policy_check"&&(t.tier==="never"||t.tier==="defer")&&t.kind!=="none")){const pid=(t.thread||"").split(":")[1];add(L[pid]!==undefined?pid:"system",t.at,"x","var(--bad)","Blocked: "+t.kind+" → "+t.tier+" by "+t.rule+"\n"+(t.why||""));}
 for(const [a,b] of kill){const x1=X(a),x2=X(b||R.end);s+='<rect x="'+x1+'" y="'+top+'" width="'+Math.max(2,x2-x1)+'" height="'+(lanes.length*lh)+'" fill="var(--bad)" opacity=".08"/>';}
 marks.forEach((m,i)=>{const x=X(m.at);const tip='data-i="'+i+'"';
  if(m.lane==="all"){s+='<line '+tip+' x1="'+x+'" x2="'+x+'" y1="'+top+'" y2="'+(H-6)+'" stroke="'+m.color+'" stroke-width="2" stroke-dasharray="5 3"/>';return;}
  const y=top+(L[m.lane]??L.system)*lh+lh/2;const c=m.color;
  if(m.shape==="tri")s+='<path '+tip+' d="M'+(x-6)+' '+(y+6)+' L'+x+' '+(y-7)+' L'+(x+6)+' '+(y+6)+'Z" fill="'+c+'"/>';
  else if(m.shape==="dot")s+='<circle '+tip+' cx="'+x+'" cy="'+y+'" r="5" fill="'+c+'"/>';
  else if(m.shape==="dia")s+='<path '+tip+' d="M'+x+' '+(y-7)+' L'+(x+7)+' '+y+' L'+x+' '+(y+7)+' L'+(x-7)+' '+y+'Z" fill="'+c+'"/>';
  else if(m.shape==="star")s+='<text '+tip+' x="'+(x-6)+'" y="'+(y+5)+'" font-size="15" style="fill:'+c+'">★</text>';
  else if(m.shape==="sq")s+='<rect '+tip+' x="'+(x-5)+'" y="'+(y-5)+'" width="10" height="10" fill="'+c+'"/>';
  else if(m.shape==="x")s+='<text '+tip+' x="'+(x-5)+'" y="'+(y+5)+'" font-size="14" font-weight="700" style="fill:'+c+'">✕</text>';
  else if(m.shape==="q")s+='<text '+tip+' x="'+(x-4)+'" y="'+(y+5)+'" font-size="13" font-weight="700" style="fill:'+c+'">?</text>';
  else if(m.shape==="txt")s+='<text '+tip+' x="'+(x+4)+'" y="'+(y-8)+'" class="lbl" font-size="10">'+esc(m.tip.split(" ")[0])+'</text>';});
 s+='</svg>';$("tl").innerHTML=s;const tipEl=$("tip");
 $("tl").querySelectorAll("[data-i]").forEach(el=>{const m=marks[el.dataset.i];el.style.cursor="pointer";
  el.onmousemove=(e)=>{tipEl.style.display="block";tipEl.style.left=Math.min(e.clientX+14,innerWidth-480)+"px";tipEl.style.top=(e.clientY+14)+"px";tipEl.textContent=m.at.slice(0,16).replace("T"," ")+"\n"+m.tip;};
  el.onmouseleave=()=>tipEl.style.display="none";el.onclick=()=>{$("detail").style.display="block";$("detail").textContent=m.at.slice(0,16).replace("T"," ")+"\n"+m.tip;};});}
tick();setInterval(tick,1500);
</script></body></html>`;
