// ---- Supabase setup -------------------------------------------------------
// Paste your own values from Supabase: Project Settings > API
const SUPABASE_URL = "https://vduraqneqbxqgpvtohch.supabase.co";
const SUPABASE_KEY = "sb_publishable_W6umwODzkF47aX3lhATRTQ_Uo2yeVuC";

const configured = !SUPABASE_URL.startsWith("PASTE") && !SUPABASE_KEY.startsWith("PASTE");
const db = configured ? supabase.createClient(SUPABASE_URL, SUPABASE_KEY) : null;
// ---------------------------------------------------------------------------

let groups = [];

// Stop typed text from being read as HTML
function escapeHTML(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Only allow https links, so nothing unsafe can be saved or opened
function safeLink(text) {
  try {
    const url = new URL(String(text || "").trim());
    return (url.protocol === "https:" || url.protocol === "http:") ? url.href : null;
  } catch (e) {
    return null;
  }
}

// Find the invite link in whatever the student pasted:
// the link, the whole WhatsApp message, or just the code after the last slash
function extractLink(text) {
  const raw = String(text || "").trim();
  if (!raw) return null;

  const trim = t => t.replace(/[.,;:!?)]+$/, "");

  // 1. A full link starting with http:// or https://
  const found = raw.match(/https?:\/\/[^\s]+/i);
  if (found) return safeLink(trim(found[0]));

  // 2. Just the WhatsApp code after the last slash
  if (/^[A-Za-z0-9]{15,30}$/.test(raw)) return "https://chat.whatsapp.com/" + raw;

  // 3. A link missing https://, like t.me/mygroup or discord.gg/abc123
  const token = raw.split(/\s+/).find(t =>
    /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(trim(t)) && !t.includes("@")
  );
  if (token) return safeLink("https://" + trim(token));

  return null;
}

// Treat "business management" and "Business Management " as the same module
function cleanModule(text) {
  return text.trim().replace(/\s+/g, " ");
}
function sameModule(a, b) {
  return a.toLowerCase() === b.toLowerCase();
}
// Module codes: no spaces, capital letters (so "matm 1644" becomes "MATM1644")
function cleanCode(text) {
  return text.replace(/\s+/g, "").toUpperCase();
}

// What to show for a module: "MATM1644 – Mathematics"
function moduleLabel(g) {
  return g.module_code ? `${g.module_code} – ${g.module}` : g.module;
}

// Search matches the group name, module code, module name, place or day
function matchesSearch(g, text) {
  if (text === "") return true;
  const hay = `${g.name || ""} ${g.module_code || ""} ${g.module} ${g.place} ${g.day}`.toLowerCase();
  return hay.includes(text) || hay.replace(/\s+/g, "").includes(text.replace(/\s+/g, ""));
}
// Turn the secret code into a scrambled version for the database
async function sha256Hex(text) {
  const bytes = new TextEncoder().encode(text);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, "0")).join("");
}

// Remember, on this device only, which groups this person created
function getMyTokens() {
  try {
    return JSON.parse(localStorage.getItem("myGroupTokens") || "{}");
  } catch (e) {
    return {};
  }
}
function saveMyToken(id, token) {
  try {
    const tokens = getMyTokens();
    tokens[id] = token;
    localStorage.setItem("myGroupTokens", JSON.stringify(tokens));
  } catch (e) {}
}
function forgetMyToken(id) {
  try {
    const tokens = getMyTokens();
    delete tokens[id];
    localStorage.setItem("myGroupTokens", JSON.stringify(tokens));
  } catch (e) {}
}

const searchInput  = document.getElementById("search");
const moduleFilter = document.getElementById("moduleFilter");
const modeFilter   = document.getElementById("modeFilter");
const list         = document.getElementById("groups");
const count        = document.getElementById("count");
const form         = document.getElementById("groupForm");
const suggestions  = document.getElementById("moduleSuggestions");
const createBox    = document.getElementById("createBox");

function showMessage(text) {
  count.textContent = "";
  list.innerHTML = `<p class="empty">${escapeHTML(text)}</p>`;
}

// Load everyone's groups from the database
async function loadGroups() {
  if (!configured) {
    showMessage("Database not connected yet. Add your Supabase URL and key at the top of script.js.");
    return;
  }
  showMessage("Loading groups...");
  const { data, error } = await db
    .from("study_groups")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    console.error(error);
    showMessage("Could not load groups. Error: " + (error.message || "unknown"));
    return;
  }
  groups = data;
  refreshModules();
  render();
}

// Build the module dropdown and form suggestions from what students have entered
function refreshModules() {
  const labels = new Map();
  const names = new Map();
  groups.forEach(g => {
    const label = moduleLabel(g);
    if (!labels.has(label.toLowerCase())) labels.set(label.toLowerCase(), label);
    if (!names.has(g.module.toLowerCase())) names.set(g.module.toLowerCase(), g.module);
  });
  const modules = [...labels.values()].sort((a, b) => a.localeCompare(b));
  const nameList = [...names.values()].sort((a, b) => a.localeCompare(b));

  const current = moduleFilter.value;
  moduleFilter.innerHTML =
    `<option value="all">All modules</option>` +
    modules.map(m => `<option value="${escapeHTML(m)}">${escapeHTML(m)}</option>`).join("");
  moduleFilter.value = modules.some(m => sameModule(m, current)) ? current : "all";

  suggestions.innerHTML = nameList.map(m => `<option value="${escapeHTML(m)}"></option>`).join("");
}

function joinMarkup(g) {
  const link = safeLink(g.contact_link);
  if (getMyTokens()[g.id]) return "";
  if (g.spots === 0) return "";
  if (!link) return `<p class="no-link">No invite link added for this group.</p>`;
  return `<a class="join" href="${escapeHTML(link)}" target="_blank" rel="noopener noreferrer">Join group</a>`;
}
function deleteMarkup(g) {
  if (!getMyTokens()[g.id]) return "";
  const id = escapeHTML(g.id);
  return `
    <div class="owner-tools">
      <p class="owner-title">Your group</p>
      <div class="owner-row">
        <input type="number" min="0" max="100" value="${g.spots}" aria-label="Spots left">
        <button type="button" class="save-spots" data-id="${id}">Update spots</button>
        <button type="button" class="mark-full" data-id="${id}">Mark as full</button>
      </div>
      <div class="owner-row link-row">
        <input type="text" class="link-input" value="${escapeHTML(g.contact_link || "")}" placeholder="Paste new invite link" aria-label="Invite link">
        <button type="button" class="save-link" data-id="${id}">Update link</button>
      </div>
      <button type="button" class="delete" data-id="${id}">Delete my group</button>
    </div>`;
}
function render() {
  const text = searchInput.value.trim().toLowerCase();
  const moduleChoice = moduleFilter.value;
  const modeChoice = modeFilter.value;

  const results = groups.filter(g =>
  (moduleChoice === "all" || sameModule(moduleLabel(g), moduleChoice)) &&
  (modeChoice === "all" || g.mode === modeChoice) &&
  matchesSearch(g, text)
 );

  count.textContent = `${results.length} group${results.length === 1 ? "" : "s"} found`;

  if (results.length === 0) {
    list.innerHTML = `<p class="empty">No groups match. Try a different module, or start the first group for it.</p>`;
    return;
  }

   list.innerHTML = results.map(g => `
    <article class="group">
      <h2>${escapeHTML(g.name || g.module)}</h2>
      <dl>
        <dt>Module</dt><dd>${escapeHTML(moduleLabel(g))}</dd>
        <dt>When</dt><dd>${escapeHTML(g.day)}, ${escapeHTML(g.time)}</dd>
        <dt>Where</dt><dd>${escapeHTML(g.place)}</dd>
        <dt>How</dt><dd>${escapeHTML(g.mode)}</dd>
      </dl>
      <p class="spots ${g.spots === 0 ? "full" : ""}">
        ${g.spots === 0 ? "Group full" : g.spots + " spot" + (g.spots === 1 ? "" : "s") + " left"}
      </p>
      ${joinMarkup(g)}
      ${deleteMarkup(g)}
    </article>
  `).join("");
}

// Save a new group to the database
form.addEventListener("submit", async event => {
  event.preventDefault();
  if (!configured) {
    alert("The database isn't connected yet. Add your Supabase URL and key in script.js.");
    return;
  }

  const moduleName = cleanModule(document.getElementById("moduleInput").value);
  const moduleCode = cleanCode(document.getElementById("codeInput").value);
  const isOnline = document.getElementById("modeInput").value.toLowerCase() === "online";
  const place = isOnline ? "Online" : document.getElementById("placeInput").value.trim();
  if (!moduleName || !moduleCode || !place) return;

  const link = extractLink(document.getElementById("linkInput").value);
  if (!link) {
    alert("That doesn't look like a link. Paste the full link, for example from WhatsApp, Telegram, Discord, Zoom or Google Meet.");
    return;
  }

  // Reuse the spelling already in the list, so modules don't split in two
  const existing = groups.find(g => g.module_code && g.module_code.toLowerCase() === moduleCode.toLowerCase())
  || groups.find(g => sameModule(g.module, moduleName));
  const token = crypto.randomUUID();
  const ownerHash = await sha256Hex(token);

  const newGroup = {
    module: existing ? existing.module : moduleName,
    module: existing ? existing.module : moduleName,
    module_code: moduleCode,
    day: document.getElementById("dayInput").value,
    time: document.getElementById("timeInput").value,
    place: place,
    mode: document.getElementById("modeInput").value,
    spots: Math.max(0, parseInt(document.getElementById("spotsInput").value, 10) || 0),
        contact_link: link,
        owner_hash: ownerHash 
  };

  const button = form.querySelector("button");
  button.disabled = true;
  button.textContent = "Saving...";

  const { data: inserted, error } = await db
  .from("study_groups")
  .insert(newGroup)
  .select("id")
  .single();

  button.disabled = false;
  button.textContent = "Create group";

  if (error) {
    console.error(error);
    alert("Could not save the group. Error: " + (error.message || "unknown"));
    return;
  }
  saveMyToken(inserted.id, token);

  form.reset();
  document.getElementById("timeInput").value = "16:00";
  document.getElementById("spotsInput").value = 5;
  createBox.open = false;
  searchInput.value = "";
  modeFilter.value = "all";
  moduleFilter.value = "all";

  await loadGroups();
});

// One-tap paste from the clipboard (some browsers block this; pasting by hand still works)
document.getElementById("pasteBtn").addEventListener("click", async () => {
  const box = document.getElementById("linkInput");
  try {
    box.value = await navigator.clipboard.readText();
  } catch (e) {
    box.focus();
    alert("Your browser blocked the Paste button. Press and hold in the box, then choose Paste.");
  }
});

// Delete a group (only works for the device that created it)
list.addEventListener("click", async event => {
  const button = event.target.closest(".delete");
  if (!button) return;

  const id = button.dataset.id;
  const token = getMyTokens()[id];
  if (!token) return;

  if (!confirm("Delete this group for everyone? This can't be undone.")) return;

  button.disabled = true;
  button.textContent = "Deleting...";

  const { data, error } = await db.rpc("delete_group", { p_id: String(id), p_token: token });

  if (error || data !== true) {
    console.error(error);
    alert("Could not delete the group. Error: " + ((error && error.message) || "not allowed"));
    button.disabled = false;
    button.textContent = "Delete my group";
    return;
  }

  forgetMyToken(id);
  await loadGroups();

  if (!confirm("Delete this group for everyone? This can't be undone.")) return;
});
// Let the creator change how many spots are left
list.addEventListener("click", async event => {
  const saveBtn = event.target.closest(".save-spots");
  const fullBtn = event.target.closest(".mark-full");
  const button = saveBtn || fullBtn;
  if (!button) return;

  const id = button.dataset.id;
  const token = getMyTokens()[id];
  if (!token) return;

  let spots = 0;
  if (saveBtn) {
    const box = button.closest(".owner-tools").querySelector('input[type=number"]');
    spots = parseInt(box.value, 10);
    if (isNaN(spots) || spots < 0) {
      alert("Please enter a number that is 0 or more.");
      return;
    }
  }

  button.disabled = true;

  const { data, error } = await db.rpc("update_spots", {
    p_id: String(id),
    p_token: token,
    p_spots: spots
  });

  if (error || data !== true) {
    console.error(error);
    alert("Could not update the group. Error: " + ((error && error.message) || "not allowed"));
    button.disabled = false;
    return;
  }

  await loadGroups();
});
// Let the creator change the invite link
list.addEventListener("click", async event => {
  const button = event.target.closest(".save-link");
  if (!button) return;

  const id = button.dataset.id;
  const token = getMyTokens()[id];
  if (!token) return;

  const box = button.closest(".owner-tools").querySelector(".link-input");
  const link = extractLink(box.value);
  if (!link) {
    alert("That doesn't look like a link. Paste the full link, for example from WhatsApp, Telegram, Discord, Zoom or Google Meet.");
    return;
  }

  button.disabled = true;

  const { data, error } = await db.rpc("update_link", {
    p_id: String(id),
    p_token: token,
    p_link: link
  });

  if (error || data !== true) {
    console.error(error);
    alert("Could not update the link. Error: " + ((error && error.message) || "not allowed"));
    button.disabled = false;
    return;
  }

  await loadGroups();
});
// Hide the "Where" box when the group is online
const modeInput  = document.getElementById("modeInput");
const placeField = document.getElementById("placeField");
const placeInput = document.getElementById("placeInput");

function updatePlaceField() {
  const online = modeInput.value.toLowerCase() === "online";
  placeField.hidden = online;
  placeInput.required = !online;
  if (online) placeInput.value = "";
}

modeInput.addEventListener("change", updatePlaceField);
form.addEventListener("reset", () => setTimeout(updatePlaceField, 0));
updatePlaceField();


[searchInput, moduleFilter, modeFilter].forEach(el => el.addEventListener("input", render));
loadGroups();
