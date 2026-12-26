/**
 * Dashboard HTML served directly by an Express route, so it works on Vercel
 * without relying on static-file bundling of the /public folder.
 */
export const DASHBOARD_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Access Logger — Dashboard</title>
    <style>
      :root {
        --bg: #0f1115; --panel: #171a21; --border: #262b36;
        --text: #e6e8ee; --muted: #8b93a7; --accent: #4f8cff;
      }
      * { box-sizing: border-box; }
      body { margin: 0; font: 14px/1.5 system-ui, -apple-system, Segoe UI, Roboto, sans-serif; background: var(--bg); color: var(--text); }
      header { padding: 20px 24px; border-bottom: 1px solid var(--border); display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
      h1 { font-size: 18px; margin: 0; }
      .muted { color: var(--muted); }
      main { padding: 20px 24px; }
      .controls { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 16px; align-items: center; }
      input, button, select { background: var(--panel); color: var(--text); border: 1px solid var(--border); border-radius: 8px; padding: 8px 10px; font: inherit; }
      button { cursor: pointer; }
      button.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
      .stats { display: flex; gap: 20px; margin-bottom: 16px; flex-wrap: wrap; }
      .stat { background: var(--panel); border: 1px solid var(--border); border-radius: 10px; padding: 12px 16px; }
      .stat b { font-size: 20px; display: block; }
      table { width: 100%; border-collapse: collapse; }
      th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--border); vertical-align: top; }
      th { color: var(--muted); font-weight: 600; position: sticky; top: 0; background: var(--bg); }
      td.ua { max-width: 360px; color: var(--muted); font-size: 12px; word-break: break-all; }
      .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
      .empty { color: var(--muted); padding: 40px; text-align: center; }
      .note { margin-top: 24px; color: var(--muted); font-size: 12px; border-top: 1px solid var(--border); padding-top: 12px; }
    </style>
  </head>
  <body>
    <header>
      <h1>🛡️ Access Logger</h1>
      <span class="muted">access logs for your own site</span>
    </header>
    <main>
      <div class="controls">
        <input id="token" type="password" placeholder="Dashboard token" autocomplete="current-password" style="width: 170px" title="Value of DASHBOARD_TOKEN" />
        <input id="ip" placeholder="Filter by IP (e.g. 203.0)" />
        <input id="limit" type="number" value="200" style="width: 90px" title="Max rows" />
        <button class="primary" id="refresh">Reload</button>
        <label class="muted"><input type="checkbox" id="auto" /> Auto 5s</label>
      </div>
      <div class="stats">
        <div class="stat"><span class="muted">Showing</span><b id="s-count">0</b></div>
        <div class="stat"><span class="muted">Unique IPs</span><b id="s-ips">0</b></div>
        <div class="stat"><span class="muted">Latest</span><b id="s-last">—</b></div>
      </div>
      <table>
        <thead>
          <tr><th>Time (VN, UTC+7)</th><th>IP</th><th>Region (approx.)</th><th>Map</th><th>Browser</th><th>OS</th><th>Path</th><th>User-Agent</th></tr>
        </thead>
        <tbody id="rows"></tbody>
      </table>
      <div id="empty" class="empty" style="display: none">No logs yet. Try hitting <span class="mono">/track</span> a few times.</div>
      <div id="error" class="empty" style="display: none"></div>
      <p class="note">Times are shown in Vietnam time (UTC+7). Location is an <b>approximate area</b> at the city / ISP level (it can be off by a few to tens of kilometres, especially for mobile / VPN) — it is <b>not a precise address</b> and does not identify an individual. The map link only points to the estimated area, for analytics / security on your own site.</p>
    </main>
    <script>
      const $ = (id) => document.getElementById(id);
      let timer = null;
      function esc(s){return String(s==null?"":s).replace(/[&<>]/g,(c)=>({"&":"&amp;","<":"&lt;",">":"&gt;"}[c]));}
      // Format an ISO timestamp in Vietnam time (Asia/Ho_Chi_Minh, UTC+7).
      function fmtVN(iso){
        try {
          return new Intl.DateTimeFormat("en-GB",{ timeZone:"Asia/Ho_Chi_Minh", year:"numeric", month:"2-digit", day:"2-digit", hour:"2-digit", minute:"2-digit", second:"2-digit", hour12:false }).format(new Date(iso));
        } catch(e){ return iso; }
      }
      function fmtVNTime(iso){
        try {
          return new Intl.DateTimeFormat("en-GB",{ timeZone:"Asia/Ho_Chi_Minh", hour:"2-digit", minute:"2-digit", second:"2-digit", hour12:false }).format(new Date(iso));
        } catch(e){ return ""; }
      }
      function geoText(g){
        if(!g) return "—";
        const parts = [g.city, g.region, g.country].filter(Boolean);
        return parts.length ? parts.join(", ") : "—";
      }
      function mapLink(g){
        if(!g) return "—";
        if(typeof g.lat==="number" && typeof g.lon==="number"){
          return '<a href="https://www.google.com/maps?q=' + g.lat + ',' + g.lon + '" target="_blank" rel="noopener">View area</a>';
        }
        const parts = [g.city, g.region, g.country].filter(Boolean).join(", ");
        if(parts){
          return '<a href="https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(parts) + '" target="_blank" rel="noopener">View area</a>';
        }
        return "—";
      }
      async function load(){
        const ip = $("ip").value.trim();
        const limit = $("limit").value || 200;
        const params = new URLSearchParams({ limit });
        if (ip) params.set("ip", ip);
        const token = $("token").value.trim();
        if (!token) { showError("Enter the dashboard token to view logs."); return; }
        try {
          const res = await fetch("/api/logs?" + params.toString(), {
            headers: { Authorization: "Bearer " + token },
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            if (res.status === 401) sessionStorage.removeItem("al_token");
            showError(res.status === 401 ? "Wrong token." : (data.error || "Request failed (" + res.status + ")."));
            return;
          }
          sessionStorage.setItem("al_token", token);
          showError("");
          render(data.entries || []);
        } catch (e) { console.error(e); showError("Could not reach the server."); }
      }
      function showError(msg){
        $("error").textContent = msg;
        $("error").style.display = msg ? "block" : "none";
        if (msg) { $("rows").innerHTML = ""; $("empty").style.display = "none"; }
      }
      function render(entries){
        const rows = $("rows"); rows.innerHTML = "";
        $("empty").style.display = entries.length ? "none" : "block";
        const ips = new Set();
        for (const e of entries){
          ips.add(e.ip);
          const g = e.geo;
          const ispLine = g && g.isp ? '<div class="muted" style="font-size:11px">' + esc(g.isp) + "</div>" : "";
          const tr = document.createElement("tr");
          tr.innerHTML =
            '<td class="mono">' + esc(fmtVN(e.timestamp)) + "</td>" +
            '<td class="mono">' + esc(e.ip) + "</td>" +
            "<td>" + esc(geoText(g)) + ispLine + "</td>" +
            "<td>" + mapLink(g) + "</td>" +
            "<td>" + esc(e.browser) + "</td>" +
            "<td>" + esc(e.os) + "</td>" +
            '<td class="mono">' + esc(e.path) + "</td>" +
            '<td class="ua">' + esc(e.userAgent) + "</td>";
          rows.appendChild(tr);
        }
        $("s-count").textContent = entries.length;
        $("s-ips").textContent = ips.size;
        $("s-last").textContent = entries.length ? fmtVNTime(entries[0].timestamp) : "—";
      }
      $("refresh").addEventListener("click", load);
      $("token").value = sessionStorage.getItem("al_token") || "";
      $("token").addEventListener("keydown", (e)=>{ if(e.key==="Enter") load(); });
      $("ip").addEventListener("keydown", (e)=>{ if(e.key==="Enter") load(); });
      $("auto").addEventListener("change", (e)=>{ if(e.target.checked) timer=setInterval(load,5000); else clearInterval(timer); });
      load();
    </script>
  </body>
</html>`;
