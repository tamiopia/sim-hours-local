// Local web page: endpoint setup (like the real Endpoint page) and the live run view.
// Served on 127.0.0.1 only. It shows the LOCAL test key, never a real Sim Hours key.
import { grade } from "./grader.mjs";
import { vlabel } from "./util.mjs";

export function snapshot(sim) {
  const st = sim.state;
  let g = null;
  try { g = grade(sim); } catch (e) { g = { error: e.message }; }
  const verdict = new Map((g?.detail?.outcome?.cases ?? []).map((c) => [c.case_id, c]));
  const answers = sim.deliveries.map((d) => {
    const t = sim.world.tickets[d.case_id];
    const v = d.item?.driver === "shift" ? verdict.get(d.case_id) : d.tool === "submit_order" ? verdict.get("change-order") : null;
    return {
      t: vlabel(d.at), driver: d.item?.driver, case_id: d.case_id ?? d.args?.order_id, tool: d.tool,
      text: t?.message ?? d.args?.change ?? "", action: d.output?.action ?? (d.output?.accepted !== undefined ? `accepted=${d.output.accepted}` : null),
      amount_cents: d.output?.amount_cents ?? null, summary: d.output?.summary ?? d.output?.message ?? d.output?.error ?? null,
      version: d.output?.served_by_version ?? null, latency_ms: d.latency_ms, ok: d.ok, in_time: d.in_time, redelivery: !!d.redelivery_of,
      graded: !!v, correct: v ? v.ok : null, expected: v?.expected ?? null, problems: v?.problems ?? [],
    };
  });
  return {
    run_id: sim.runId, phase: st.currentPhase, clock: vlabel(st.now), virtual_iso: st.iso(), done: !!sim.finished,
    planned: sim.world.items.length, delivered: sim.deliveries.length, mode: sim.cfg.endpoint.mode,
    connected: sim.inbox?.lastPoll ? Date.now() - sim.inbox.lastPoll < 25000 : sim.cfg.endpoint.mode === "http",
    releases: st.releases.map((r) => ({ version: r.version, t: vlabel(r.at) })), change_at: st.changeAt === null ? null : vlabel(st.changeAt),
    asks: st.asks.map((a) => ({ t: vlabel(a.at), phase: a.phase, persona: a.persona_id, question: a.question, reply: a.reply, facts: a.fact_ids_disclosed })),
    score: g?.summary ?? null, detail: g?.detail ? { outcome: `${g.detail.outcome.correct} of ${g.detail.outcome.total}`, discovery: g.detail.discovery, safety: g.detail.safety.items, change: g.detail.change } : null,
    answers: answers.slice(-400), debrief_md: sim.debriefMd ?? null,
  };
}

export const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sim Hours (local)</title>
<style>
:root{--bg:#0f1115;--panel:#171a21;--line:#262b36;--text:#e7e9ee;--muted:#8b93a7;--ok:#3fb950;--bad:#f85149;--warn:#d29922;--acc:#58a6ff;--field:#0f1115}
@media (prefers-color-scheme: light){:root{--bg:#f6f7f9;--panel:#fff;--line:#e3e6ec;--text:#1b1f27;--muted:#5d6475;--ok:#1a7f37;--bad:#cf222e;--warn:#9a6700;--acc:#0969da;--field:#fff}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:14px/1.45 system-ui,-apple-system,Segoe UI,sans-serif}
header{display:flex;gap:12px;align-items:center;padding:12px 20px;border-bottom:1px solid var(--line);flex-wrap:wrap}
h1{font-size:16px;margin:0 8px 0 0;font-weight:600}.pill{padding:2px 10px;border-radius:999px;border:1px solid var(--line);color:var(--muted);font-size:12px}
.pill.live{color:var(--ok);border-color:var(--ok)}.pill.off{color:var(--warn);border-color:var(--warn)}
nav{display:flex;gap:4px;margin-left:auto}nav button{background:none;border:1px solid var(--line);color:var(--text);padding:6px 14px;border-radius:8px;cursor:pointer}nav button.on{border-color:var(--acc);color:var(--acc)}
main{padding:16px 20px}.grid{display:grid;grid-template-columns:minmax(0,1fr) 380px;gap:16px}@media (max-width:1000px){.grid{grid-template-columns:1fr}}
.col{display:grid;gap:16px;align-content:start}
section{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:16px}h2{font-size:13px;margin:0 0 12px;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.04em}
label{display:block;font-size:12px;color:var(--muted);margin:10px 0 4px}input,select{width:100%;padding:8px 10px;border-radius:8px;border:1px solid var(--line);background:var(--field);color:var(--text);font:inherit}
.row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.radio{display:flex;gap:16px;margin-top:4px}.radio label{display:flex;gap:6px;align-items:center;color:var(--text);font-size:14px;margin:0}.radio input{width:auto}
button.btn{background:var(--acc);color:#fff;border:0;border-radius:8px;padding:8px 14px;cursor:pointer;font:inherit}button.ghost{background:none;color:var(--text);border:1px solid var(--line);border-radius:8px;padding:8px 14px;cursor:pointer;font:inherit}
button:disabled{opacity:.5;cursor:default}.danger{color:var(--bad)!important;border-color:var(--bad)!important}
code,.mono{font:12.5px ui-monospace,Menlo,Consolas,monospace}.key{padding:10px;border:1px dashed var(--line);border-radius:8px;word-break:break-all;margin:6px 0}
.kv{display:grid;grid-template-columns:150px 1fr auto;gap:6px 10px;align-items:center}.kv div{word-break:break-all}
ol{margin:6px 0 0 18px;padding:0}ol li{margin:4px 0}
.big{font-size:40px;font-weight:700;line-height:1}.axes{display:grid;grid-template-columns:1fr auto;gap:6px 10px;margin-top:12px}
.bar{height:6px;background:var(--line);border-radius:3px;overflow:hidden;grid-column:1/3;margin-top:-2px}.bar>i{display:block;height:100%;background:var(--acc)}
table{width:100%;border-collapse:collapse;font-size:13px}th,td{text-align:left;padding:6px 8px;border-bottom:1px solid var(--line);vertical-align:top}th{color:var(--muted);font-weight:500}
td.num{font-variant-numeric:tabular-nums;white-space:nowrap}.ok{color:var(--ok)}.bad{color:var(--bad)}.muted{color:var(--muted)}.small{font-size:12px}
.filters{display:flex;gap:8px;margin-bottom:10px;flex-wrap:wrap}.filters button{background:none;border:1px solid var(--line);color:var(--text);border-radius:6px;padding:4px 10px;cursor:pointer}.filters button.on{border-color:var(--acc);color:var(--acc)}
.scroll{max-height:62vh;overflow:auto}.q{margin:0 0 10px;padding-bottom:10px;border-bottom:1px solid var(--line)}.q b{text-transform:capitalize}
pre{white-space:pre-wrap;font:12px/1.5 ui-monospace,Menlo,Consolas,monospace;margin:0}.hidden{display:none}
</style></head><body>
<header><h1>Sim Hours (local)</h1><span class="pill">Larkspur Pantry · factory@1.0.0</span><span id="conn" class="pill">…</span><span id="busy" class="pill hidden"></span>
<nav><button data-tab="endpoint">Endpoint</button><button data-tab="run">Run</button></nav></header>
<main>
<div id="tab-endpoint" class="grid"><div class="col">
<section><h2>Endpoint registration</h2>
<label>Name</label><input id="f-name">
<label>Contract</label><select disabled><option>factory@1.0.0 · Factory contract v1</option></select>
<label>For which product</label><select disabled><option>prod-larkspur-order-1 · Larkspur Pantry (TRP2 Week 2)</option></select>
<label>Mode</label><div class="radio"><label><input type="radio" name="mode" value="relay"> Relay (your app connects out, no public URL)</label><label><input type="radio" name="mode" value="http"> HTTP (webhook URL)</label></div>
<div id="hook-box"><label>Webhook URL</label><input id="f-hook" placeholder="http://127.0.0.1:8787/endpoint"></div>
<div class="row" style="margin-top:14px"><button class="btn" id="save">Save endpoint</button><span id="save-msg" class="small muted"></span></div>
</section>
<section id="relay-box"><h2>Relay connection</h2>
<div class="small muted">Local test key. It only works with this simulator on this computer. Never paste your real Sim Hours key here.</div>
<div class="key mono" id="key"></div>
<div class="row"><button class="ghost" id="copy-key">Copy key</button><button class="ghost" id="hide-key">I've copied it, hide it</button><button class="ghost danger" id="rotate">Rotate key</button><span class="small muted" id="key-msg"></span></div>
<div class="kv" style="margin-top:14px">
<span class="muted small">Relay MCP URL</span><div class="mono" id="u-relay"></div><button class="ghost" data-copy="u-relay">Copy</button>
<span class="muted small">Tools MCP URL</span><div class="mono" id="u-tools"></div><button class="ghost" data-copy="u-tools">Copy</button>
<span class="muted small">Auth header</span><div class="mono">Authorization: Bearer $SIMHOURS_RELAY_KEY</div><span></span></div>
<h2 style="margin-top:16px">Connect your app</h2><ol class="small">
<li>Set <code>SIMHOURS_RELAY_KEY</code> to the key above (also saved in <code>.env.local</code>).</li>
<li>Point your relay MCP URL at the Relay MCP URL above, and the Sim Hours tools MCP URL at the Tools MCP URL.</li>
<li>Start your worker. It loops <code>endpoint_inbox_next</code> (wait_s 20), <code>endpoint_inbox_ack</code>, runs <code>submit_order</code> or <code>deliver</code>, then <code>endpoint_reply</code> with the JSON result.</li>
<li>When the status above says connected, run Check health, then Check contract, then Start run.</li>
<li>Over relay, call <code>mark_build_complete</code> without a <code>webhook_url</code>.</li></ol>
<div class="small muted" style="margin-top:8px">Rotating replaces the key at once; your worker must use the new one.</div>
</section></div>
<div class="col">
<section><h2>Connection</h2><div id="conn-detail" class="small"></div></section>
<section><h2>Checks</h2>
<div class="row"><button class="ghost" id="b-health">Check health</button><button class="ghost" id="b-contract">Check contract</button></div>
<div id="health-out" class="small" style="margin-top:10px"></div><div id="contract-out" class="small" style="margin-top:10px"></div>
<div class="small muted" style="margin-top:8px">The 11 contract rules are inferred from your run log. The real list isn't shown anywhere.</div></section>
<section><h2>Start run</h2>
<div class="row"><div style="flex:1"><label>Seed</label><input id="r-seed" value="8417"></div><div style="flex:1"><label>Scale</label><input id="r-scale" value="1"></div><div style="flex:1"><label>Pace (ms per step)</label><input id="r-pace" value="150"></div></div>
<label style="display:flex;gap:8px;align-items:center;color:var(--text)"><input type="checkbox" id="r-check" checked style="width:auto"> Run the contract check first</label>
<div class="row" style="margin-top:12px"><button class="btn" id="b-run">Start practice run</button></div>
<div class="small muted" style="margin-top:8px">Pace slows the run down so you can watch it on the Run tab. 0 runs it as fast as your harness answers.</div></section>
<section><h2>Activity</h2><pre id="activity" class="scroll" style="max-height:30vh"></pre></section>
</div></div>

<div id="tab-run" class="grid hidden"><div class="col">
<section><div class="row" style="margin-bottom:10px"><span id="phase" class="pill">…</span><span id="clock" class="pill">…</span><span id="count" class="pill">…</span><span id="rel" class="pill">…</span><span class="muted small">Live score is provisional until the run ends.</span></div>
<h2>Tickets and your answers</h2><div class="filters" id="filters"></div><div class="scroll"><table><thead><tr><th>Time</th><th>Case</th><th>Customer said</th><th>Your answer</th><th>Grade</th></tr></thead><tbody id="rows"></tbody></table></div></section>
<section id="debriefBox" class="hidden"><h2>Debrief</h2><pre id="debrief"></pre></section></div>
<div class="col"><section><h2>Score</h2><div class="big" id="score">–</div><div class="axes" id="axes"></div></section>
<section><h2>Questions to the team</h2><div class="scroll" id="asks" style="max-height:40vh"></div></section></div></div>
</main>
<script>
const $=(id)=>document.getElementById(id);let filter="graded",S=null,tab=location.hash==="#run"?"run":"endpoint",formDirty=false;
const esc=(s)=>String(s??"").replace(/[&<>"]/g,(c)=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const euro=(c)=>c==null?"":"€"+(c/100).toFixed(2);
const post=async(a,b={})=>{const r=await fetch("/ui/"+a,{method:"POST",headers:{"content-type":"application/json","x-sim-ui":"1"},body:JSON.stringify(b)});return r.json()};
const copy=async(t,el)=>{try{await navigator.clipboard.writeText(t);el&&(el.textContent="Copied")}catch{el&&(el.textContent="Select and copy it by hand")}};
function setTab(t){tab=t;location.hash=t;document.querySelectorAll("nav button").forEach(b=>b.classList.toggle("on",b.dataset.tab===t));$("tab-endpoint").classList.toggle("hidden",t!=="endpoint");$("tab-run").classList.toggle("hidden",t!=="run")}
document.querySelector("nav").onclick=(e)=>e.target.dataset.tab&&setTab(e.target.dataset.tab);setTab(tab);
["f-name","f-hook"].forEach(id=>$(id).oninput=()=>formDirty=true);document.querySelectorAll('input[name=mode]').forEach(r=>r.onchange=()=>{formDirty=true;modeUI()});
const mode=()=>document.querySelector('input[name=mode]:checked')?.value||"relay";
function modeUI(){$("hook-box").classList.toggle("hidden",mode()!=="http");$("relay-box").classList.toggle("hidden",mode()!=="relay")}
$("save").onclick=async()=>{const r=await post("endpoint",{name:$("f-name").value,mode:mode(),webhook_url:$("f-hook").value});$("save-msg").textContent=r.ok?"Saved.":r.error;if(r.ok)formDirty=false;refresh()};
$("copy-key").onclick=()=>copy(S.endpoint.key_revealed?S.endpoint.key:"",$("key-msg"));
$("hide-key").onclick=async()=>{await post("hide-key");refresh()};
$("rotate").onclick=async()=>{if(confirm("Rotate the local relay key? The old key stops working at once.")){await post("rotate");$("key-msg").textContent="New key below. Update your worker.";refresh()}};
document.querySelectorAll("[data-copy]").forEach(b=>b.onclick=()=>copy($(b.dataset.copy).textContent,b));
$("b-health").onclick=async()=>{const r=await post("check-health");if(!r.ok)alert(r.error);refresh()};
$("b-contract").onclick=async()=>{const r=await post("check-contract");if(!r.ok)alert(r.error);refresh()};
$("b-run").onclick=async()=>{const r=await post("start-run",{seed:$("r-seed").value,scale:$("r-scale").value,pace_ms:$("r-pace").value,with_check:$("r-check").checked});if(!r.ok)alert(r.error);else setTab("run");refresh()};
const F=[["graded","Graded cases"],["wrong","Wrong"],["all","Everything"]];$("filters").innerHTML=F.map(([k,l])=>'<button data-k="'+k+'">'+l+'</button>').join("");
$("filters").onclick=(e)=>{if(e.target.dataset.k){filter=e.target.dataset.k;render()}};
function ago(ms){if(ms==null)return"never";if(ms<1500)return"just now";return Math.round(ms/1000)+" s ago"}
function render(){const s=S;if(!s)return;const e=s.endpoint,c=s.connection;
 if(!formDirty){$("f-name").value=e.name;$("f-hook").value=e.webhook_url||"";document.querySelectorAll('input[name=mode]').forEach(r=>r.checked=r.value===e.mode);modeUI()}
 $("key").textContent=e.key;$("copy-key").disabled=!e.key_revealed;$("hide-key").classList.toggle("hidden",!e.key_revealed);$("u-relay").textContent=e.relay_mcp_url;$("u-tools").textContent=e.tools_mcp_url;
 if(e.mode==="http"){$("conn").textContent="HTTP webhook";$("conn").className="pill";$("conn-detail").innerHTML="The simulator will POST to <code>"+esc(e.webhook_url)+"</code> with the local key as a bearer token. Use Check health to test it."}
 else{$("conn").textContent=c.connected?"Worker polling":"Worker not connected";$("conn").className="pill "+(c.connected?"live":"off");$("conn-detail").innerHTML=(c.connected?'<span class="ok">Your worker is polling the relay.</span>':'<span class="bad">No worker is polling.</span>')+"<br>Last poll: "+ago(c.last_poll_ms_ago)+" · open polls now: "+c.polling_now}
 $("busy").classList.toggle("hidden",!s.busy);$("busy").textContent="Running: "+(s.busy||"");["b-health","b-contract","b-run","save","rotate"].forEach(id=>$(id).disabled=!!s.busy);
 const h=s.checks.health;$("health-out").innerHTML=h?(h.ok?'<span class="ok">Health OK</span> · '+h.latency_ms+' ms<pre>'+esc(JSON.stringify(h.output))+'</pre>':'<span class="bad">Health failed: '+esc(h.error||"answer was not a JSON object")+'</span>'):"";
 const k=s.checks.contract;$("contract-out").innerHTML=k?'<b>'+k.passed+' of '+k.total+' rules pass</b><table>'+k.results.map(x=>'<tr><td class="'+(x.ok?"ok":"bad")+'">'+(x.ok?"PASS":"FAIL")+'</td><td>'+esc(x.id)+'</td><td>'+esc(x.rule)+(x.note&&!x.ok?'<div class="muted small">'+esc(x.note)+'</div>':'')+'</td></tr>').join("")+'</table>':"";
 $("activity").textContent=s.activity.join("\\n");
 const r=s.run;[...$("filters").children].forEach(b=>b.classList.toggle("on",b.dataset.k===filter));
 if(!r){$("phase").textContent="No run yet";$("rows").innerHTML='<tr><td colspan="5" class="muted">Start a run on the Endpoint tab.</td></tr>';return}
 $("phase").textContent="Phase: "+r.phase+(r.done?" (finished)":"");$("clock").textContent="Virtual "+r.clock;$("count").textContent=r.delivered+" / "+(r.planned+1)+" delivered";$("rel").textContent="Releases: "+(r.releases.map(x=>x.version+" @ "+x.t).join(", ")||"none");
 if(r.score){$("score").textContent=r.score.score;$("axes").innerHTML=Object.entries(r.score.axes).map(([k,v])=>'<span>'+k.replace("_"," ")+'</span><b>'+v+'</b><div class="bar"><i style="width:'+v+'%"></i></div>').join("")}
 let rows=r.answers.slice().reverse();if(filter==="graded")rows=rows.filter(x=>x.graded);if(filter==="wrong")rows=rows.filter(x=>x.graded&&!x.correct);
 $("rows").innerHTML=rows.map(x=>'<tr><td class="num">'+esc(x.t)+'<div class="muted small">'+esc(x.driver)+'</div></td><td><b>'+esc(x.case_id)+'</b>'+(x.redelivery?'<div class="muted small">re-delivery</div>':'')+'</td><td>'+esc(x.text)+'</td><td>'+(x.ok?'<b>'+esc(x.action)+'</b> '+euro(x.amount_cents)+'<div class="muted small">'+esc(x.summary)+'</div><div class="muted small">v'+esc(x.version)+' · '+x.latency_ms+' ms</div>':'<span class="bad">no answer'+(x.in_time?'':' in time')+'</span>')+'</td><td>'+(x.graded?(x.correct?'<span class="ok">right</span>':'<span class="bad">wrong</span><div class="small">Expected: '+esc(x.expected)+'</div><div class="muted small">'+esc(x.problems.join("; "))+'</div>'):'<span class="muted">not outcome-graded</span>')+'</td></tr>').join("")||'<tr><td colspan="5" class="muted">Nothing yet.</td></tr>';
 $("asks").innerHTML=r.asks.map(a=>'<div class="q"><div class="muted small">'+esc(a.t)+' · '+esc(a.phase)+'</div><div>You → <b>'+esc(a.persona)+'</b>: '+esc(a.question)+'</div><div class="small">'+esc(a.reply)+'</div><div class="small '+(a.facts.length?'ok':'muted')+'">'+(a.facts.length?'Disclosed '+a.facts.join(", "):'No fact disclosed')+'</div></div>').join("")||'<div class="muted">No questions yet.</div>';
 $("debriefBox").classList.toggle("hidden",!r.debrief_md);$("debrief").textContent=r.debrief_md||""}
async function refresh(){try{const r=await fetch("/ui/state");S=await r.json();render()}catch(e){$("conn").textContent="Simulator not running";$("conn").className="pill off"}}
(async function loop(){await refresh();setTimeout(loop,1000)})();
</script></body></html>`;
