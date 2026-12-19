const $ = s => document.querySelector(s);
let restaurants = [], cart = new Map(), favourites = new Set(), token = localStorage.getItem('pw_token') || '', phone = localStorage.getItem('pw_phone') || '';
let currentRest = null, coupon = '', payment = 'cod', activeCat = 'All', searchQ = '';
let coupons = [], offerIdx = 0, offerTimer = null;
let autoCoupon = localStorage.getItem('pw_auto_coupon') !== '0'; // default ON: best coupon khud lagega
let account = null, useWallet = false;
let vegOnly = localStorage.getItem('pw_veg_only')==='1', sortMode='near', rating4=false, offersOnly=false, fastOnly=false;
let riderTip=0, recentOrders=[];
let checkoutDraft=null; // address/note/no-contact/coupon — payment/tip/coupon badalne par reset nahi hoga
function captureCheckoutDraft(){const a=$('#addr'),i=$('#instr'),n=$('#nocontact'),c=$('#couponIn');if(a||i||n||c)checkoutDraft={address:a?a.value:'',instructions:i?i.value:'',noContact:!!(n&&n.checked),couponInput:c?c.value:''};return checkoutDraft}
const addrCityOf=a=>(a&&a.city)||null;
const savedAddresses=()=>{try{return JSON.parse(localStorage.getItem('pw_addresses')||'[]')}catch{return[]}}; // wallet balance/referral + checkout wallet toggle
let pendingCheckout = null, placingOrder = false; // login ke baad wahi order auto-place karne ke liye
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
// ---- Light / Dark mode (choice localStorage 'pw_theme' me yaad rehti hai) ----
function pwSyncThemeBtn(){var light=document.documentElement.dataset.theme==='light';document.querySelectorAll('.themebtn').forEach(function(b){b.textContent=light?'🌙':'☀️';var label=light?'Dark mode karo':'Light mode karo';b.setAttribute('aria-label',label);b.title=label});var m=document.querySelector('meta[name="theme-color"]');if(m)m.content=light?'#fffdf5':'#121212'}
window.pwToggleTheme=function(){var next=document.documentElement.dataset.theme==='light'?'dark':'light';document.documentElement.dataset.theme=next;try{localStorage.setItem('pw_theme',next)}catch(e){}pwSyncThemeBtn()};
pwSyncThemeBtn();

// ---- Location (customer ki GPS location, localStorage me yaad rehti hai) ----
let userLoc = null; try { userLoc = JSON.parse(localStorage.getItem('pw_loc') || 'null'); } catch {}
if (!userLoc || !Number.isFinite(Number(userLoc.lat)) || !Number.isFinite(Number(userLoc.lng))) userLoc = null;
else userLoc = { lat: Number(userLoc.lat), lng: Number(userLoc.lng), label: userLoc.label || 'Meri Location', ts: userLoc.ts || null };
// Auto-location state: app khulte hi GPS fetch hota hai (bina tap kiye).
// Pehli baar browser apna permission popup dikhayega — woh bypass nahi ho sakta.
// Denied ho to is session me dobara auto-nahi maangte (banner se retry ho sakta hai).
let locState = 'idle'; // idle | loading | granted | denied | unavailable
let locRequesting = false, locWatchId = null, lastWatchApply = 0;
let appReady = false, pendingAutoPos = null, pendingAutoOpts = null; // data load se pehle GPS aa jaye to yaha rakho
let locSheetOpen = false; // location maangne wali sheet khuli hai ya nahi
try { if (sessionStorage.getItem('pw_loc_denied')) locState = 'denied'; } catch {}
// Default location Rau, Indore hai — GPS mile to asli location isse override kar degi,
// cached GPS bhi default se upar hai. Doosra city select ho to Rau default nahi lagta.
const RAU = { lat: 22.630, lng: 75.805, label: 'Rau, Indore' };
const effectiveLoc = () => userLoc || (selectedCityId === 'indore' ? RAU : null);
const distFromLabel = () => userLoc ? ' tumse' : (selectedCityId === 'indore' ? ' Rau se' : '');
function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371, rad = x => x * Math.PI / 180;
  const dLat = rad(lat2 - lat1), dLng = rad(lng2 - lng1);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function distKm(r) {
  const loc = effectiveLoc();
  if (loc && r.lat && r.lng) return haversineKm(loc.lat, loc.lng, r.lat, r.lng);
  return r.distance_km;
}
const fmtDist = r => { const d = distKm(r); return d == null ? '' : (d < 1 ? Math.round(d * 1000) + ' m' : d.toFixed(1) + ' km'); };
const byNearest = list => [...list].sort((x, y) => (distKm(x) ?? 99) - (distKm(y) ?? 99));
// ---- City selector ----
// pw_city me sirf last LIVE ordering city save hota hai (default 'indore').
// Coming-soon city sirf viewingCityId (memory) me rehta hai — persist nahi hota,
// taaki app dobara khulne par user seedha apne live city se order kar sake.
const FALLBACK_CITIES = [
  { id: 'indore', name: 'Indore', status: 'live', lat: 22.7196, lng: 75.8577, franchise_available: true },
  { id: 'bhopal', name: 'Bhopal', status: 'live', lat: 23.2599, lng: 77.4126, franchise_available: true },
  { id: 'gwalior', name: 'Gwalior', status: 'coming_soon', lat: 26.2183, lng: 78.1828, franchise_available: true },
  { id: 'jabalpur', name: 'Jabalpur', status: 'coming_soon', lat: 23.1815, lng: 79.9864, franchise_available: true },
  { id: 'ujjain', name: 'Ujjain', status: 'coming_soon', lat: 23.1765, lng: 75.7885, franchise_available: true },
  { id: 'dewas', name: 'Dewas', status: 'coming_soon', lat: 22.9623, lng: 76.0534, franchise_available: true },
];
let cities = FALLBACK_CITIES.map(c => ({ ...c }));
let selectedCityId = 'indore';
try { const s = localStorage.getItem('pw_city'); if (s) selectedCityId = s; } catch {}
if (!cities.some(c => c.id === selectedCityId && c.status === 'live')) selectedCityId = 'indore';
let viewingCityId = null; // coming-soon preview (persist nahi hota)
let cartCityId = null;    // cart ke items kis city ke hain
const escHtml = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const cityById = id => cities.find(c => c.id === id) || null;
const selectedCity = () => cityById(selectedCityId) || FALLBACK_CITIES[0];
const viewingCity = () => viewingCityId ? cityById(viewingCityId) : null;
const displayCity = () => viewingCity() || selectedCity();
const cityCenter = () => { if (selectedCityId === 'indore') return RAU; const c = selectedCity(); return (c.lat && c.lng) ? { lat: c.lat, lng: c.lng, label: c.name } : RAU; };
async function loadCities() {
  try {
    const j = await api('/api/cities');
    if (j && Array.isArray(j.cities) && j.cities.length) {
      cities = j.cities;
      if (!cities.some(c => c.id === selectedCityId && c.status === 'live')) {
        selectedCityId = (cities.find(c => c.status === 'live') || cities[0]).id;
        try { localStorage.setItem('pw_city', selectedCityId); } catch {}
        updateLocHeader();
        return true; // city badla — restaurants dobara load karne padenge
      }
    }
  } catch {} // API na mile to fallback list hi chalegi
  return false;
}
async function loadRestaurants() {
  let list = [];
  try { list = (await api('/api/restaurants?city=' + encodeURIComponent(selectedCityId))).restaurants || []; }
  catch { try { list = (await api('/api/restaurants')).restaurants || []; } catch { list = []; } }
  // Server filter kare ya na kare, client par bhi city scope pakka rakho
  restaurants = list.filter(r => !r.city || r.city === selectedCityId);
  return restaurants;
}
function clearCartForCity(newCity) {
  if (cartCount() && cartCityId && cartCityId !== newCity.id) {
    cart.clear(); cartCityId = null; pendingCheckout = null; coupon = ''; useWallet = false; renderCartBar();
    return true;
  }
  return false;
}
window.selectCity = async (id, opts = {}) => {
  const c = cityById(id); if (!c) return;
  if (c.status !== 'live') { // coming-soon: sirf preview, ordering city wahi purana live
    viewingCityId = id; currentRest = null;
    closeSheet(); updateLocHeader(); showHome(); scrollTo(0, 0);
    if (!opts.silent) toast(c.name + ' me Parcelwalaa jald aa raha hai 🚀');
    return;
  }
  const changed = id !== selectedCityId || !!viewingCityId;
  viewingCityId = null;
  const cleared = clearCartForCity(c); if(cleared){riderTip=0;checkoutDraft=null;}
  selectedCityId = id;
  try { localStorage.setItem('pw_city', id); } catch {}
  activeCat = 'All'; searchQ = ''; currentRest = null;
  updateLocHeader(); closeSheet();
  await loadRestaurants(); showHome(); scrollTo(0, 0);
  let msg = opts.toastMsg || '';
  if (cleared) msg = (msg ? msg + ' ' : '') + 'Purana cart clear kar diya 🛒 — ' + c.name + ' se fresh order karo';
  else if (!msg && changed && !opts.silent) msg = c.name + ' select ho gaya 🏙️ Ab ' + c.name + ' ke restaurants dikhenge';
  if (msg) toast(msg);
};
window.backToLiveCity = () => selectCity(selectedCityId, { silent: true });
// ---- Franchise cities (picker ke "franchise lo" section ke liye) ----
// Ye cities ordering ke liye NAHI hain — inpar click sirf /franchise page kholta hai,
// selectedCityId/viewingCityId kabhi nahi badalta. Order sirf LIVE cities se hota hai.
const POPULAR_FRANCHISE_IDS = ['sagar', 'satna', 'rewa', 'ratlam', 'singrauli', 'katni', 'burhanpur', 'khandwa', 'morena', 'bhind', 'chhindwara', 'guna', 'shivpuri', 'vidisha', 'chhatarpur', 'damoh', 'mandsaur', 'khargone', 'neemuch', 'pithampur', 'narmadapuram', 'betul', 'seoni', 'datia', 'dhar', 'sidhi', 'balaghat', 'ashoknagar', 'tikamgarh', 'shahdol']; // sirf MP cities
const TIER_LABELS = { metro: 'Metro / Badi City', medium: 'Medium City', small: 'Chhoti City' };
const TIER_INVESTMENT = { metro: '₹2 – ₹5 Lakh', medium: '₹1 – ₹2 Lakh', small: '₹50,000 – ₹1 Lakh' };
// API na mile to bhi picker me ye popular MP cities dikhengi (fallback).
const FALLBACK_FRANCHISE_CITIES = [
  ['sagar', 'Sagar', 'Madhya Pradesh', 'medium'], ['satna', 'Satna', 'Madhya Pradesh', 'medium'],
  ['rewa', 'Rewa', 'Madhya Pradesh', 'medium'], ['ratlam', 'Ratlam', 'Madhya Pradesh', 'medium'],
  ['singrauli', 'Singrauli', 'Madhya Pradesh', 'medium'], ['katni', 'Katni', 'Madhya Pradesh', 'medium'],
  ['burhanpur', 'Burhanpur', 'Madhya Pradesh', 'medium'], ['khandwa', 'Khandwa', 'Madhya Pradesh', 'medium'],
  ['morena', 'Morena', 'Madhya Pradesh', 'medium'], ['bhind', 'Bhind', 'Madhya Pradesh', 'medium'],
  ['chhindwara', 'Chhindwara', 'Madhya Pradesh', 'medium'], ['guna', 'Guna', 'Madhya Pradesh', 'medium'],
  ['shivpuri', 'Shivpuri', 'Madhya Pradesh', 'small'], ['vidisha', 'Vidisha', 'Madhya Pradesh', 'small'],
  ['chhatarpur', 'Chhatarpur', 'Madhya Pradesh', 'small'], ['damoh', 'Damoh', 'Madhya Pradesh', 'small'],
  ['mandsaur', 'Mandsaur', 'Madhya Pradesh', 'small'], ['khargone', 'Khargone', 'Madhya Pradesh', 'small'],
  ['neemuch', 'Neemuch', 'Madhya Pradesh', 'small'], ['pithampur', 'Pithampur', 'Madhya Pradesh', 'small'],
  ['narmadapuram', 'Narmadapuram', 'Madhya Pradesh', 'small'], ['betul', 'Betul', 'Madhya Pradesh', 'small'],
  ['seoni', 'Seoni', 'Madhya Pradesh', 'small'], ['datia', 'Datia', 'Madhya Pradesh', 'small'],
  ['dhar', 'Dhar', 'Madhya Pradesh', 'small'], ['sidhi', 'Sidhi', 'Madhya Pradesh', 'small'],
  ['balaghat', 'Balaghat', 'Madhya Pradesh', 'small'], ['ashoknagar', 'Ashoknagar', 'Madhya Pradesh', 'small'],
  ['tikamgarh', 'Tikamgarh', 'Madhya Pradesh', 'small'], ['shahdol', 'Shahdol', 'Madhya Pradesh', 'small'],
].map(([id, name, state, tier]) => ({ id, name, state, tier, tier_label: TIER_LABELS[tier],
  status: 'franchise_available', franchise_available: true,
  investment: { label: TIER_INVESTMENT[tier] } }));
let franchiseCitiesCache = null;   // /api/franchise-cities se aayi poori list (cache)
let franchiseCitiesPromise = null; // ek hi fetch chal raha ho to wahi reuse karo
async function loadFranchiseCities() {
  if (franchiseCitiesCache) return franchiseCitiesCache;
  if (!franchiseCitiesPromise) {
    franchiseCitiesPromise = api('/api/franchise-cities')
      .then(j => {
        const flat = (j.states || []).flatMap(g => (g.cities || []).map(c => ({ ...c, state: c.state || g.state })));
        if (!flat.length) throw new Error('empty catalog');
        franchiseCitiesCache = flat;
        return flat;
      })
      .catch(() => { franchiseCitiesPromise = null; return FALLBACK_FRANCHISE_CITIES; });
  }
  return franchiseCitiesPromise;
}
const franchiseCatalog = () => franchiseCitiesCache || FALLBACK_FRANCHISE_CITIES;
function popularFranchiseCities() {
  const catalog = franchiseCatalog();
  const byId = new Map(catalog.map(c => [c.id, c]));
  const picked = POPULAR_FRANCHISE_IDS.map(id => byId.get(id)).filter(c => c && c.franchise_available && c.status === 'franchise_available');
  if (picked.length >= 10) return picked.slice(0, 30);
  return catalog.filter(c => c.franchise_available && c.status === 'franchise_available').slice(0, 30);
}
function cityPickerRow(c) {
  const isSel = (c.id === selectedCityId && !viewingCityId) || c.id === viewingCityId;
  if (c.status === 'live') return `<button class="cityrow ${isSel ? 'sel' : ''}" onclick="selectCity('${escHtml(c.id)}')">
    <span class="cityinfo"><b>🏙️ ${escHtml(c.name)}</b><small>🟢 Live hai · abhi order kar sakte ho${c.state ? ' · ' + escHtml(c.state) : ''}</small></span>
    <span class="citycheck">${isSel ? '✓' : ''}</span></button>`;
  if (c.status === 'coming_soon') return `<div class="cityrow soon ${isSel ? 'sel' : ''}">
    <button class="citymain" onclick="selectCity('${escHtml(c.id)}')">
      <span class="cityinfo"><b>🏙️ ${escHtml(c.name)}</b><small>🚀 Jald aa raha hai · Franchise lo${c.state ? ' · ' + escHtml(c.state) : ''}</small></span>
    </button>
    ${c.franchise_available === false ? '' : `<a class="cityfran" href="/franchise?city=${encodeURIComponent(c.id)}">Franchise →</a>`}
  </div>`;
  // Franchise city: sirf franchise page ka link — ordering city kabhi nahi banti.
  const inv = (c.investment && c.investment.label) || TIER_INVESTMENT[c.tier] || '';
  const tierLabel = c.tier_label || TIER_LABELS[c.tier] || '';
  return `<a class="cityrow franchiserow" href="/franchise?city=${encodeURIComponent(c.id)}">
    <span class="cityinfo"><b>🏙️ ${escHtml(c.name)}</b><small>${escHtml(c.state || '')}${tierLabel ? ' · ' + escHtml(tierLabel) : ''}${inv ? ' · ' + escHtml(inv) : ''}</small></span>
    <span class="franbadge">Franchise available</span></a>`;
}
function renderCityPickerList() {
  const box = document.querySelector('#cityPickerList');
  if (!box) return;
  const inp = document.querySelector('#citySearch');
  const q = (inp ? inp.value : '').trim().toLowerCase();
  if (q) { // search: poore catalog me dhoondho (live + jald aa rahe + franchise)
    const catalog = franchiseCatalog();
    const seen = new Set(catalog.map(c => c.id));
    const all = [...catalog, ...cities.filter(c => !seen.has(c.id))];
    const hits = all.filter(c => (c.name + ' ' + (c.state || '') + ' ' + c.id).toLowerCase().includes(q));
    if (!hits.length) {
      box.innerHTML = `<div class="citynoresult">😅 “${escHtml(q)}” naam ki koi city nahi mili.<br>
        Abhi franchise sirf Madhya Pradesh ki cities me hai — spelling check karo, ya franchise page par apni MP city likh kar enquiry bhej do! 🏙️
        <a class="ghost franchisebtn" href="/franchise">Franchise page kholo →</a></div>`;
      return;
    }
    box.innerHTML = `<p class="citycount">${hits.length} city mili${hits.length > 50 ? ' — pehli 50 dikha rahe hain, naam thoda aur specific likho' : ''}</p>`
      + hits.slice(0, 50).map(cityPickerRow).join('');
    return;
  }
  const live = cities.filter(c => c.status === 'live'), soon = cities.filter(c => c.status !== 'live');
  box.innerHTML = `<h3 class="citysec">Live cities</h3>
    ${live.map(cityPickerRow).join('') || '<p class="meta">Abhi koi live city nahi hai</p>'}
    ${soon.length ? `<h3 class="citysec">Jald aa rahe hain 🚀</h3>` + soon.map(cityPickerRow).join('') : ''}
    <h3 class="citysec">🤝 Apni MP city me franchise lo</h3>
    <p class="meta" style="margin-bottom:10px">Popular MP cities neeche hain — apni city upar search karo, MP ki 128 launch-worthy cities milengi (Tier-3 bhi). Franchise city se order nahi hota, waha Parcelwalaa tum la sakte ho!</p>
    ${popularFranchiseCities().map(cityPickerRow).join('')}
    <a class="ghost franchisebtn" href="/franchise">🏙️ Apni MP city me Parcelwalaa franchise lo</a>`;
}
window.openCityPicker = () => {
  sheet(`<h2>🏙️ Apna City Chuno</h2>
    <p class="meta" style="margin-bottom:12px">Abhi tum <b>${escHtml(displayCity().name)}</b> dekh rahe ho${viewingCity() ? ' (jald aa raha hai) — order ' + escHtml(selectedCity().name) + ' se hoga' : ''}.</p>
    <button class="cta" style="margin-top:0" onclick="detectLocation(true)">📍 Meri GPS location use karo</button>
    <div class="citysearch"><span>⌕</span><input id="citySearch" type="search" autocomplete="off"
      placeholder="Apni MP city search karo — jaise Gwalior, Sagar, Ratlam…" oninput="renderCityPickerList()"></div>
    <div id="cityPickerList"></div>`);
  renderCityPickerList(); // fallback/popular turant dikhao, API ka wait nahi
  // Poora catalog lazily lao + cache karo; aa jaye to sirf list refresh karo
  // (search input sheet me waisa hi rehta hai — focus/value nahi udta).
  loadFranchiseCities().then(() => renderCityPickerList());
};
function updateLocHeader() {
  const t = document.querySelector('#locTitle'), el = document.querySelector('#locSmall');
  const d = displayCity();
  if (t) t.innerHTML = 'Deliver to ' + escHtml(d.name) + ' <span class="chev">⌄</span>';
  if (!el) return;
  if (viewingCity()) el.textContent = d.name + ' · jald aa raha hai 🚀';
  else if (userLoc) el.textContent = (userLoc.label || 'Meri Location') + ' · paas wale pehle';
  else if (selectedCityId === 'indore') el.textContent = 'Rau, Indore · paas wale pehle';
  else if (locState === 'loading') el.textContent = '📍 Tumhari location dhoondh rahe hain…';
  else el.textContent = d.name + ' · 10-35 min';
}
// ---- Auto location: app khulte hi GPS, manual button bhi wahi flow ----
function locBannerHtml() {
  let dismissed = false;
  try { dismissed = !!sessionStorage.getItem('pw_loc_banner_dismissed'); } catch {}
  if (locState === 'loading')
    return `<div class="locbanner loading" role="status"><span class="locspin" aria-hidden="true">📍</span>
      <span><b>Tumhari location dhoondh rahe hain…</b><small>${userLoc ? 'Purani location (' + escHtml(userLoc.label || 'Meri Location') + ') se paas wale pehle dikha rahe hain' : 'Tab tak Rau, Indore ke paas wale restaurant pehle dikha rahe hain'}</small></span></div>`;
  if ((locState === 'denied' || locState === 'unavailable') && !dismissed)
    return `<div class="locbanner"><span aria-hidden="true">📍</span>
      <span><b>Location on karo</b><small>${locState === 'denied' ? 'Permission nahi mili — ' : 'Location nahi mil payi — '}${userLoc ? 'purani location se dikha rahe hain' : (selectedCityId === 'indore' ? 'Rau, Indore' : escHtml(selectedCity().name)) + ' se dikha rahe hain'}. On karne se paas ke restaurant pehle aayenge.</small></span>
      <button class="locbannerbtn" onclick="detectLocation()">Location on karo</button>
      <button class="locbannerx" aria-label="Banner band karo" onclick="dismissLocBanner()">✕</button></div>`;
  return '';
}
window.dismissLocBanner = () => {
  try { sessionStorage.setItem('pw_loc_banner_dismissed', '1'); } catch {}
  if (!currentRest && !viewingCityId) showHome();
};
function refreshLocUi() {
  updateLocHeader();
  const b = document.querySelector('#locBanner');
  if (b) b.innerHTML = locBannerHtml();
}
async function reverseLocLabel(lat, lng, fallback) {
  try { // OpenStreetMap se area ka naam (free, bina API key) — fail ho to fallback label
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=14`);
    const j = await r.json(); const ad = j.address || {};
    const area = ad.suburb || ad.neighbourhood || ad.village || ad.town || ad.city_district || ad.city;
    if (area) return area + (ad.city && area !== ad.city ? ', ' + ad.city : '');
  } catch {}
  return fallback || 'Meri Location';
}
async function applyPosition(pos, opts = {}) {
  const lat = pos.coords.latitude, lng = pos.coords.longitude;
  const movedKm = userLoc ? haversineKm(userLoc.lat, userLoc.lng, lat, lng) : Infinity;
  // Watch update me chhoti movement par label dobara mat maango (Nominatim par bojh kam)
  const label = (opts.watch && userLoc && movedKm < 0.5 && userLoc.label)
    ? userLoc.label
    : await reverseLocLabel(lat, lng, userLoc && userLoc.label);
  userLoc = { lat, lng, label, ts: Date.now() };
  try { localStorage.setItem('pw_loc', JSON.stringify(userLoc)); } catch {}
  locState = 'granted';
  if (opts.fromLocSheet) { locSheetOpen = false; closeSheet(); }
  try { sessionStorage.removeItem('pw_loc_denied'); sessionStorage.removeItem('pw_loc_banner_dismissed'); } catch {}
  startLocWatch();
  // Sabse paas wala LIVE city 60 km ke andar ho aur alag ho to wahi select kar do
  // (watch update par city nahi badalte — user jaha dekh raha hai wahi rahe)
  if (!opts.watch) {
    let nearest = null, nd = Infinity;
    cities.filter(c => c.status === 'live' && c.lat && c.lng).forEach(c => {
      const d = haversineKm(lat, lng, c.lat, c.lng);
      if (d < nd) { nd = d; nearest = c; }
    });
    if (nearest && nd <= 60 && (nearest.id !== selectedCityId || viewingCityId)) {
      await selectCity(nearest.id, { toastMsg: opts.silent ? '' : 'Location mil gayi 📍 ' + label + ' — ' + nearest.name + ' select ho gaya 🏙️', silent: !!opts.silent });
      refreshLocUi();
      return;
    }
    if (opts.fromPicker) closeSheet();
    refreshLocUi();
    if (!opts.silent) toast('Location mil gayi 📍 ' + label + (nearest && nd > 60
      ? ' — abhi ' + selectedCity().name + ' se dikha rahe hain'
      : ' — paas wale restaurant pehle dikhenge'));
    if (!currentRest && !viewingCityId) showHome();
    return;
  }
  refreshLocUi();
  // Kaafi movement ho aur home khula ho (koi sheet nahi) tabhi list re-sort karo
  const sheetOpen = $('#sheet') && !$('#sheet').classList.contains('hidden');
  if (movedKm >= 0.25 && !currentRest && !viewingCityId && !sheetOpen && document.querySelector('#search')) showHome();
}
function handleLocError(err, opts = {}) {
  locState = (err && err.code === 1) ? 'denied' : 'unavailable';
  if (locState === 'denied') { try { sessionStorage.setItem('pw_loc_denied', '1'); } catch {} }
  refreshLocUi();
  if (opts.fromLocSheet) { showLocationSheet(true); return; } // sheet me hi denied samjhao, toast duplicate nahi
  if (!opts.auto) toast(locState === 'denied'
    ? 'Location permission nahi mili 🙏 Browser settings me location allow karo — abhi ' + selectedCity().name + ' se dikha rahe hain'
    : 'Location nahi mil payi 📍 ' + selectedCity().name + ' se dikha rahe hain, dobara try karo');
  else if (!currentRest && !viewingCityId && document.querySelector('#search')) showHome(); // banner dikhane ke liye
}
function requestLocation(opts = {}) {
  if (!navigator.geolocation) {
    locState = 'unavailable'; refreshLocUi();
    if (!opts.auto) toast('Is browser me location support nahi hai 📍 ' + selectedCity().name + ' se dikha rahe hain');
    return;
  }
  if (locRequesting) return; // ek hi request ek time par
  locRequesting = true;
  locState = 'loading';
  refreshLocUi();
  if (opts.fromLocSheet) { const b = document.querySelector('#locAllowBtn'); if (b) { b.disabled = true; b.textContent = '📍 Location dhoondh rahe hain…'; } }
  if (!opts.auto && !opts.silent) toast('📍 Tumhari location dhoondh rahe hain…');
  navigator.geolocation.getCurrentPosition(pos => {
    locRequesting = false;
    if (!appReady && (opts.auto || opts.fromLocSheet)) { pendingAutoPos = pos; pendingAutoOpts = opts; return; } // cities load hone ke baad apply
    applyPosition(pos, opts);
  }, err => {
    locRequesting = false;
    handleLocError(err, opts);
  }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
}
function startLocWatch() {
  if (locWatchId != null || !navigator.geolocation || !navigator.geolocation.watchPosition) return;
  try {
    locWatchId = navigator.geolocation.watchPosition(pos => {
      const now = Date.now();
      const movedKm = userLoc ? haversineKm(userLoc.lat, userLoc.lng, pos.coords.latitude, pos.coords.longitude) : Infinity;
      if (now - lastWatchApply < 30000 && movedKm < 0.5) return; // throttle: 30s ya 500m
      lastWatchApply = now;
      if (appReady) applyPosition(pos, { watch: true, silent: true });
    }, () => {}, { enableHighAccuracy: false, timeout: 20000, maximumAge: 30000 });
  } catch {}
}
// ---- Location sheet: web/app par aate hi location maango ----
// Permission granted ho to sheet nahi, chup-chaap fetch. Prompt/denied ho to
// friendly sheet ek baar per session; skip kare to Rau default, agli visit par phir.
function locSheetShownThisSession() {
  try { return !!sessionStorage.getItem('pw_loc_sheet_shown'); } catch { return false; }
}
function markLocSheetShown() {
  try { sessionStorage.setItem('pw_loc_sheet_shown', '1'); } catch {}
}
window.showLocationSheet = (force) => {
  if (!force && locSheetShownThisSession()) return;
  if (locState === 'granted') return;
  markLocSheetShown();
  locSheetOpen = true;
  const denied = locState === 'denied';
  sheet(`<div class="locsheet">
    <div class="locsheet-ico" aria-hidden="true">📍</div>
    <h2>Apni location do, paas ke restaurant dikhayenge</h2>
    <p class="meta">${denied
      ? 'Location permission band hai 🙏 Browser ke address bar me <b>lock / tune icon</b> dabao → <b>Site settings → Location → Allow</b> karo, phir neeche wala button dabao. Tab tak hum <b>Rau, Indore</b> se dikha rahe hain.'
      : 'Location allow karte hi tumhare sabse paas wale restaurant pehle dikhenge, delivery time sahi aayega aur rider ko ghar dhoondhna asaan hoga. 🛵'}</p>
    <button id="locAllowBtn" class="cta locallow" onclick="allowLocationFromSheet()">📍 Location Allow Karo</button>
    <button class="ghost" onclick="skipLocationSheet()">Baad me · Rau se dekho</button>
    <small class="locsheet-note">Location sirf paas ke restaurant aur delivery ke liye use hoti hai.</small>
  </div>`);
};
window.allowLocationFromSheet = () => requestLocation({ fromLocSheet: true });
window.skipLocationSheet = () => {
  locSheetOpen = false;
  markLocSheetShown();
  closeSheet();
  toast('Theek hai 👍 Rau, Indore se dikha rahe hain — location kabhi bhi on kar sakte ho 📍');
};
// App khulte hi: granted = silent fetch, prompt/denied = location sheet.
window.autoDetectLocation = () => {
  const go = () => requestLocation({ auto: true, silent: true });
  if (navigator.permissions && navigator.permissions.query) {
    navigator.permissions.query({ name: 'geolocation' }).then(st => {
      if (st.addEventListener) st.addEventListener('change', () => {
        if (st.state === 'granted' && locState !== 'granted') requestLocation({ auto: true, silent: true });
      });
      if (st.state === 'granted') { go(); return; }
      if (st.state === 'denied') {
        locState = 'denied';
        try { sessionStorage.setItem('pw_loc_denied', '1'); } catch {}
        refreshLocUi(); showLocationSheet(); return;
      }
      showLocationSheet(); // prompt: pehle humari sheet, Allow dabane par browser popup
    }).catch(() => { if (userLoc) go(); else showLocationSheet(); });
  } else if (userLoc) go(); // permission API nahi + purani location hai: silent try
  else showLocationSheet();
};
window.detectLocation = (fromPicker) => requestLocation({ fromPicker: !!fromPicker });
window.showMap = () => {
  if (viewingCityId) return openCityPicker();
  const list = byNearest(restaurants);
  sheet(`<h2>🗺️ ${escHtml(selectedCity().name)} ke Restaurants</h2>
    <p class="meta" style="margin-bottom:10px">${userLoc ? '📍 Tumhari location: <b>' + escHtml(userLoc.label || 'Meri Location') + '</b> (neela dot)' : '📍 Location on karo to tumhara dot bhi dikhega — abhi ' + escHtml(effectiveLoc() ? effectiveLoc().label : selectedCity().name) + ' center hai'}</p>
    <div id="pwMap"></div>
    ${userLoc ? '' : '<button class="cta" onclick="detectLocation()">📍 Meri Location On Karo</button>'}
    <h3 style="margin:14px 0 8px;color:var(--text)">Paas se door tak</h3>
    ${list.map(r => `<div class="row"><span>${r.emoji} ${r.name} <span class="meta">· ${r.area || ''}</span></span><b>${fmtDist(r)}</b></div>`).join('')}`);
  setTimeout(() => {
    const el = document.querySelector('#pwMap'); if (!el) return;
    if (!window.L) { el.innerHTML = '<div class="mapfallback">Map load nahi ho paya (internet/CDN issue) 😅<br>Neeche list me paas wale restaurant distance ke saath diye hain — wahi se chun lo.</div>'; return; }
    const center = effectiveLoc() || cityCenter();
    const map = L.map(el, { attributionControl: true }).setView([center.lat, center.lng], 13);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
    const bounds = [];
    if (userLoc) {
      L.marker([userLoc.lat, userLoc.lng], { icon: L.divIcon({ className: '', html: '<div class="custmarker"></div>', iconSize: [20, 20], iconAnchor: [10, 10] }) })
        .addTo(map).bindPopup('<div class="mappop"><b>📍 Tum yaha ho</b></div>');
      bounds.push([userLoc.lat, userLoc.lng]);
    }
    list.forEach(r => {
      if (!r.lat || !r.lng) return;
      L.marker([r.lat, r.lng], { icon: L.divIcon({ className: '', html: `<div class="pinmarker"><span>${r.emoji}</span></div>`, iconSize: [34, 34], iconAnchor: [17, 32] }) })
        .addTo(map)
        .bindPopup(`<div class="mappop"><b>${r.emoji} ${r.name}</b><br>★ ${r.rating} · ${fmtDist(r)} door · ${r.delivery_mins + (r.is_busy ? 10 : 0)} mins${r.is_busy ? ' 🔥 Busy' : ''}<br>${r.area || ''} · ${r.is_open === false ? '🔴 Band hai' : '🟢 Open hai'}<br><button onclick="closeSheet();showRestaurant(${r.id})">Menu Dekho →</button></div>`);
      bounds.push([r.lat, r.lng]);
    });
    if (bounds.length > 1) map.fitBounds(bounds, { padding: [34, 34] });
    setTimeout(() => map.invalidateSize(), 250);
  }, 60);
};
const directionsUrl = r => { const loc = effectiveLoc(); return 'https://www.google.com/maps/dir/?api=1' +
  (loc ? `&origin=${loc.lat},${loc.lng}` : '') + `&destination=${r.lat},${r.lng}`; };

// ---- Food photography (verified Unsplash URLs, onerror = gradient+emoji fallback) ----
const U = id => `https://images.unsplash.com/${id}?w=800&q=80&auto=format&fit=crop`;
const IMG = {
  hero: U('photo-1567337710282-00832b415979'),          // Indian thali
  offer: U('photo-1563379091339-03b21ab4a4f8'),         // biryani
  biryani: U('photo-1589302168068-964664d93dc0'),
  pizza: U('photo-1513104890138-7c749659a591'),
  burger: U('photo-1568901346375-23c9450c58cd'),
  chinese: U('photo-1585032226651-759b368d7246'),
  south: U('photo-1630383249896-424e482df921'),
  north: U('photo-1585937421612-70a008356fbe'),
  rolls: U('photo-1626700051175-6818013e1d4f'),
  desserts: U('photo-1565958011703-44f9829ba187'),
  healthy: U('photo-1512621776951-a57141f2eefd'),
  chai: U('photo-1541167760496-1628856ab772'),
  snacks: U('photo-1601050690597-df0568f70950'),
  thali: U('photo-1546833999-b9f581a1996d'),
  cake: U('photo-1578985545062-69928b1d9587'),
  salad: U('photo-1546069901-ba9599a7e63c'),
  momos: U('photo-1496116218417-1a781b1c416c'),
};
const REST_IMG = { 1: IMG.pizza, 2: IMG.offer, 3: IMG.burger, 4: IMG.chinese, 5: IMG.south,
  6: IMG.thali, 7: IMG.rolls, 8: IMG.cake, 9: IMG.salad, 10: IMG.chai };
const CAT_IMG = { Pizza: IMG.pizza, Biryani: IMG.offer, Burger: IMG.burger, Chinese: IMG.chinese,
  'South Indian': IMG.south, 'North Indian': IMG.north, Rolls: IMG.rolls, Desserts: IMG.desserts,
  Healthy: IMG.healthy, Chai: IMG.chai, Snacks: IMG.snacks };
const CATS = [
  ['Biryani','🍛'],['Pizza','🍕'],['Burger','🍔'],['Chinese','🥡'],['South Indian','🫓'],
  ['North Indian','🍱'],['Rolls','🌯'],['Desserts','🍰'],['Healthy','🥗'],['Chai','☕']
];
const imgTag = (src, alt) => `<img src="${src}" alt="${alt || ''}" loading="lazy" onerror="this.remove()">`;
const dishImg = d => CAT_IMG[d.category] || IMG.north;

async function api(path, opts = {}) {
  const r = await fetch(path, { headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, ...opts });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Kuch gadbad hui');
  return j;
}
let toastTimer = null;
function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('hidden'); void t.offsetWidth; t.classList.remove('hidden'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add('hidden'), 2600); }
function animateView() { const v = $('#view'); v.classList.remove('view-in'); void v.offsetWidth; v.classList.add('view-in'); }
window.toast = toast;
let pwBackGuard=false;
function pwPushState(kind){try{if(!pwBackGuard){history.pushState({pw:kind},'');pwBackGuard=true;}}catch{}}
function sheet(html) { $('#sheetCard').innerHTML = html; $('#sheet').classList.remove('hidden'); pwPushState('sheet'); const c=$('#sheetCard'); if(c)c.scrollTop=0; }
function closeSheet() { if (locSheetOpen) { locSheetOpen = false; markLocSheetShown(); } $('#sheet').classList.add('hidden'); pwBackGuard=false; }
window.closeSheet = closeSheet;
$('#sheet').addEventListener('click', e => { if (e.target.id === 'sheet') closeSheet(); });
window.addEventListener('popstate',()=>{pwBackGuard=false; if(!$('#sheet').classList.contains('hidden')){closeSheet();return;} if(currentRest){showHome();scrollTo(0,0);}});

function cartCount() { return [...cart.values()].reduce((a, b) => a + b.qty, 0); }
const addonPrice=x=>(x.addons||[]).reduce((a,b)=>a+(b.price||0),0);
function cartTotal() { return [...cart.values()].reduce((a, b) => a + b.qty * (b.dish.price+addonPrice(b)), 0); }
const cartItemsPayload=()=>[...cart.values()].map(x=>({dishId:x.dish.id,quantity:x.qty,addons:(x.addons||[]).map(a=>a.id)}));
function renderCartBar() {
  const bar = $('#cartBar');
  if (!cartCount()) { bar.classList.add('hidden'); return; }
  bar.classList.remove('hidden');
  bar.innerHTML = `<span>🛒 ${cartCount()} item · ₹${cartTotal()}</span><span class="cartbar-cta">Cart Dekho →</span>`; bar.setAttribute('tabindex','0'); bar.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();showCart();}};
  bar.classList.remove('pop'); void bar.offsetWidth; bar.classList.add('pop');
}
$('#cartBar').onclick = () => showCart();

function stepper(d) {
  if (d.available === false) return '<span class="meta">Unavailable</span>';
  const q = [...cart.values()].filter(x=>x.dish.id===d.id).reduce((a,x)=>a+x.qty,0);
  if (!q) return `<button class="addbtn" aria-label="${escHtml(d.name)} cart me add karo, ₹${d.price}" onclick="addDish(${d.id},1)">ADD +</button>`;
  return `<div class="stepper"><button aria-label="Ek kam karo" onclick="addDish(${d.id},-1)">−</button><b class="qty">${q}</b><button aria-label="Ek aur add karo" onclick="addDish(${d.id},1)">+</button></div>`;
}
window._dishes = {};
window.addDish = (id, delta, addonIds) => {
  const dish = window._dishes[id]; if (!dish) return;
  if (dish.available === false) return toast(dish.name + ' abhi available nahi hai');
  const dishCity = dish.city || dish.restaurant_city ||
    (currentRest ? (restaurants.find(r => r.id === currentRest) || {}).city : null) || selectedCityId;
  if (delta > 0 && !cartCount()) { riderTip = 0; checkoutDraft = null; } // naya cart = purana tip saaf
  if (delta > 0 && cartCount() && cartCityId && dishCity !== cartCityId) {
    cart.clear(); pendingCheckout = null; riderTip = 0; checkoutDraft = null;
    toast('Cart clear kar diya 🛒 Doosre city ka khana ek saath order nahi hota — fresh add karo');
  }
  if (delta > 0) cartCityId = dishCity;
  const catalog=dish.addons||[];
  const addons=(addonIds||[]).map(aid=>catalog.find(a=>a.id===aid)).filter(Boolean);
  let key=id+'|'+addons.map(a=>a.id).sort().join(',');
  if(delta<0 && !cart.has(key)){ const alt=[...cart.entries()].find(([k,x])=>x.dish.id===id); if(alt) key=alt[0]; }
  const curEntry=cart.get(key); const cur=curEntry?.qty||0, next=cur+delta;
  if(next<=0) cart.delete(key); else cart.set(key,{dish,qty:next,addons:curEntry?curEntry.addons:addons});
  if (!cartCount()) { cartCityId = null; riderTip = 0; checkoutDraft = null; }
  renderCartBar();
  if (currentRest) showRestaurant(currentRest, true);
};
window.changeCartLine=(key,delta)=>{captureCheckoutDraft();const e=cart.get(key); if(!e)return; const n=e.qty+delta; if(n<=0)cart.delete(key);else e.qty=n; if(!cartCount()){cartCityId=null;riderTip=0;checkoutDraft=null;} renderCartBar(); if(cartCount())showCart(); else {closeSheet();showHome();}};
window.customizeDish=id=>{const d=window._dishes[id]; if(!d)return;
 sheet(`<h2>${escHtml(d.name)} customize karo</h2><p class="meta">Base ₹${d.price} · ${d.is_veg?'🟢 Veg':'🔴 Non-veg'}</p>
 ${(d.addons||[]).map(a=>`<label class="walletrow"><input type="checkbox" class="addonchk" value="${a.id}" onchange="addonExclusive(this)"><span><b>${escHtml(a.name)}</b><small>${a.price?'+₹'+a.price:'FREE'}</small></span></label>`).join('')||'<p class="meta">Is dish me add-on nahi hai</p>'}
 <p class="meta">Jain ke saath Extra Pyaaz nahi, aur Kam/Zyada Teekha me se ek hi chuna jayega.</p>
 <button class="cta" onclick="addCustomized(${id})">Cart me Add Karo</button>`);};
window.addonExclusive=el=>{const pairs={jain:'extra_onion',extra_onion:'jain',less_spicy:'more_spicy',more_spicy:'less_spicy'};
 const other=pairs[el.value]; if(el.checked&&other){const o=document.querySelector('.addonchk[value="'+other+'"]'); if(o&&o.checked){o.checked=false; toast('Dono ek saath nahi ho sakte — pehle wala hata diya');}}};
window.addCustomized=id=>{const ids=[...document.querySelectorAll('.addonchk:checked')].map(x=>x.value);
 if(ids.includes('jain')&&ids.includes('extra_onion'))return toast('Jain ke saath Extra Pyaaz nahi ho sakta');
 if(ids.includes('less_spicy')&&ids.includes('more_spicy'))return toast('Kam aur Zyada Teekha dono nahi ho sakte');
 closeSheet(); addDish(id,1,ids); toast('Customized dish cart me add ho gayi ✅');};

function restCard(r) {
  return `<article class="card" role="button" tabindex="0" aria-label="${escHtml(r.name)}, rating ${r.rating}, ${r.delivery_mins+(r.is_busy?10:0)} minute, ₹${r.cost_for_two} do logo ke liye" onclick="showRestaurant(${r.id})" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();showRestaurant(${r.id})}">
    <div class="cover">${r.emoji}${imgTag(REST_IMG[r.id] || IMG.north, r.name)}<div class="shade"></div>
      <div class="ribbon">${r.offer_text}</div>
      ${r.is_busy && r.is_open !== false ? '<div class="busytag">🔥 Busy — delivery thoda late</div>' : ''}
${r.pure_veg?'<div class="pureveg">🟢 Pure Veg</div>':''}
      <div class="timepill">⏱ ${r.delivery_mins + (r.is_busy ? 10 : 0)} mins</div>
      ${r.is_open === false ? '<div class="closedtag">🔴 Abhi band hai</div>' : ''}
      <button class="heart" aria-label="${escHtml(r.name)} favourite ${favourites.has(r.id)?'se hatao':'me add karo'}" onclick="event.stopPropagation();toggleFav(${r.id})">${favourites.has(r.id) ? '❤️' : '🤍'}</button>
    </div>
    <div class="cardbody"><h3>${r.name}</h3>
    <div class="meta"><span class="rating">★ ${r.rating}</span> &nbsp;📍 ${fmtDist(r)}${distFromLabel()} · ₹${r.cost_for_two} for two</div>
    <div class="meta">${r.cuisines}${r.area ? ' · ' + r.area : ''}</div><div class="meta cardmeta2">🛵 Delivery ${r.delivery_fee?('₹'+r.delivery_fee):'FREE'}${r.min_order?' · Kam se kam ₹'+r.min_order:''} · ⏱ ${r.delivery_mins+(r.is_busy?10:0)} min</div></div></article>`;
}
function restMini(r){return `<article class="minicard" role="button" tabindex="0" aria-label="${escHtml(r.name)} kholo" onclick="showRestaurant(${r.id})" onkeydown="if(event.key==='Enter'){showRestaurant(${r.id})}">
 <div class="minicover">${r.emoji||'🍽️'}${imgTag(REST_IMG[r.id]||IMG.north,r.name)}<span class="minitime">⏱ ${r.delivery_mins+(r.is_busy?10:0)} min</span></div>
 <b>${escHtml(r.name)}</b><small><span class="rating">★ ${r.rating}</span> · ₹${r.cost_for_two} for two</small><small>${escHtml(r.cuisines||'')}</small></article>`;}
function homeSection(title,list){return list&&list.length?`<h2 class="sec">${title}</h2><div class="minirow">${list.map(restMini).join('')}</div>`:'';}
function homeTop() {
  return `<div class="greet"><b>Namaste 👋 Aaj kya khaoge?</b><span>Best coupon cart me automatic lagega 🎟️</span></div>
  <div class="searchwrap"><label class="search"><span aria-hidden="true">⌕</span><input id="search" type="search" enterkeyhint="search" autocomplete="off" aria-label="Restaurant ya dish search karo" placeholder='Kya khana hai? "momos", "pizza"…' value="${searchQ.replace(/"/g, '&quot;')}">${searchQ?'<button class="searchclear" aria-label="Search saaf karo" onclick="clearSearch()">✕</button>':''}</label></div>
  ${offerCarousel()}
  <div class="trendrow"><span>🔥 Trending:</span>${['Biryani','Pizza','Momos','Dosa','Burger','Thali'].map(q=>`<button onclick="trendSearch('${q}')">${q}</button>`).join('')}</div>
  <div id="locBanner">${locBannerHtml()}</div>
  <h2 class="sec">🍽️ Kya khane ka mann hai?</h2>
  <nav class="cats">${CATS.map(([c, e]) => `<button class="cat ${activeCat === c ? 'active' : ''}" onclick="pickCat('${c}')">
    <span class="cimg">${e}${imgTag(CAT_IMG[c], c)}</span><span>${c}</span></button>`).join('')}</nav>`;
}
function offerSlides() {
  const live = code => coupons.find(c => c.code === code) || {};
  return [
    { code:'PARCEL50', tag:'🎟️ SABSE BADI BACHAT', title:'50% OFF', sub:live('PARCEL50').description || '50% OFF up to ₹120', min:live('PARCEL50').min || 149, img:IMG.offer, cls:'b1', cta:'Lagao →', act:"useOffer('PARCEL50')" },
    { code:'FREEDEL', tag:'🛵 DELIVERY FREE', title:'Free Delivery', sub:live('FREEDEL').description || 'Delivery charge bilkul free', min:live('FREEDEL').min || 199, img:IMG.burger, cls:'b2', cta:'Lagao →', act:"useOffer('FREEDEL')" },
    { code:'WELCOME60', tag:'🎉 NAYE DOST KE LIYE', title:'60% OFF', sub:live('WELCOME60').description || '60% OFF up to ₹150', min:live('WELCOME60').min || 199, img:IMG.pizza, cls:'b3', cta:'Lagao →', act:"useOffer('WELCOME60')" },
    { code:'REFER ₹50', tag:'👛 DOST KO BHEJO', title:'₹50 Wallet Bonus', sub:'Dost order kare, dono ko ₹50 milega', min:0, img:IMG.desserts, cls:'b4', cta:'₹50 Pao →', act:'showProfile()' },
  ];
}
function offerCarousel() {
  const slides = offerSlides();
  if (offerIdx >= slides.length) offerIdx = 0;
  return `<div class="offer-wrap"><div class="offer-viewport" id="offerVp"><div class="offer-track" id="offerTrack" style="transform:translateX(-${offerIdx * 100}%)">
    ${slides.map(c => `<div class="offer-card ${c.cls}" role="button" tabindex="0" aria-label="${c.title} — ${c.code}" onclick="${c.act}" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();${c.act}}">${imgTag(c.img, c.title)}<div class="shade"></div>
      <div class="otext"><div class="tag">${c.tag}</div><h3>${c.title}</h3>
      <p>${escHtml(c.sub)}${c.min ? ' · Min ₹' + c.min : ''}</p>
      <span class="code">${c.code}</span><span class="bcta">${c.cta}</span></div></div>`).join('')}
    </div></div>
    <div class="dots" id="offerDots">${slides.map((_, i) => `<button aria-label="Banner ${i + 1}" class="${i === offerIdx ? 'on' : ''}" onclick="goOffer(${i})"></button>`).join('')}</div>
  </div>`;
}
window.goOffer = i => { offerIdx = i; paintOffer(); restartOfferTimer(); };
function paintOffer() {
  const track = $('#offerTrack'); if (!track) return;
  track.style.transform = `translateX(-${offerIdx * 100}%)`;
  document.querySelectorAll('#offerDots button').forEach((d, i) => d.classList.toggle('on', i === offerIdx));
}
function restartOfferTimer() {
  clearInterval(offerTimer); offerTimer = null;
  if (reducedMotion() || offerSlides().length < 2 || !$('#offerTrack')) return;
  offerTimer = setInterval(() => {
    if (!$('#offerTrack')) { clearInterval(offerTimer); offerTimer = null; return; }
    offerIdx = (offerIdx + 1) % offerSlides().length; paintOffer();
  }, 3600);
}
function bindOfferCarousel() {
  const vp = $('#offerVp'); if (!vp) { clearInterval(offerTimer); offerTimer = null; return; }
  restartOfferTimer();
  let startX = null;
  vp.addEventListener('touchstart', e => { startX = e.touches[0].clientX; clearInterval(offerTimer); }, { passive: true });
  vp.addEventListener('touchend', e => {
    if (startX == null) return;
    const dx = e.changedTouches[0].clientX - startX; startX = null;
    const n = offerSlides().length;
    if (Math.abs(dx) > 42) offerIdx = (offerIdx + (dx < 0 ? 1 : -1) + n) % n;
    paintOffer(); restartOfferTimer();
  }, { passive: true });
  vp.addEventListener('mouseenter', () => clearInterval(offerTimer));
  vp.addEventListener('mouseleave', restartOfferTimer);
  let dragX = null, dragged = false;
  vp.addEventListener('pointerdown', e => { if (e.pointerType === 'touch') return; dragX = e.clientX; dragged = false; clearInterval(offerTimer); });
  vp.addEventListener('pointerup', e => {
    if (dragX == null) return;
    const dx = e.clientX - dragX; dragX = null;
    const n = offerSlides().length;
    if (Math.abs(dx) > 42) { dragged = true; offerIdx = (offerIdx + (dx < 0 ? 1 : -1) + n) % n; paintOffer(); }
    restartOfferTimer();
  });
  vp.addEventListener('click', e => { if (dragged) { e.preventDefault(); e.stopPropagation(); dragged = false; } }, true);
}
function bindSearch() {
  const inp = $('#search'); if (!inp) return;
  let t;
  inp.addEventListener('input', e => {
    clearTimeout(t);
    t = setTimeout(async () => {
      searchQ = e.target.value.trim();
      if (!searchQ) return showHome();
      const j = await api('/api/search?q=' + encodeURIComponent(searchQ) + '&city=' + encodeURIComponent(selectedCityId));
      // Search sirf selected city tak scoped rahe (server filter kare ya na kare)
      const rests = (j.restaurants || []).filter(r => !r.city || r.city === selectedCityId);
      const dishes = (j.dishes || []).filter(d => { const dc = d.city || d.restaurant_city; return !dc || dc === selectedCityId; });
      dishes.forEach(d => window._dishes[d.id] = d);
      const html = homeTop() + `<h2 class="sec">"${escHtml(searchQ)}" ke results · ${escHtml(selectedCity().name)}</h2>` +
        (rests.length || dishes.length
          ? rests.map(restCard).join('') + dishes.map(dishRow).join('')
          : '<div class="empty"><span class="empty-ico">🔍</span><b>' + escHtml(selectedCity().name) + ' me kuch nahi mila</b><br>Doosra naam try karo — pizza, momos, dosa…</div>');
      $('#view').innerHTML = html; bindSearch(); bindOfferCarousel(); animateView();
      const s2 = $('#search'); s2.focus(); s2.setSelectionRange(s2.value.length, s2.value.length);
    }, 300);
  });
}
function dishRow(d) {
  return `<div class="dish"><div class="dinfo">
    <span class="${d.is_veg ? 'veg' : 'nonveg'}">${d.is_veg ? '🟢 VEG' : '🔴 NON-VEG'}</span>
    ${d.is_bestseller ? '<span class="best"> ⭐ BESTSELLER</span>' : ''}
    <h3>${d.name}</h3><p>${d.description || ((d.restaurant_name || '') + ' · ' + d.category)}</p>
    ${d.rating ? `<div class="dishrating">★ ${Number(d.rating).toFixed(1)} <span>(${d.rating_count || 0})</span></div>` : ''}
    <span class="price">₹${d.price}</span> <button class="custombtn" onclick="customizeDish(${d.id})">Customize +</button></div>
    <div class="dside"><div class="dthumb">🍽️${imgTag(dishImg(d), d.name)}</div>${stepper(d)}</div></div>`;
}
const franchiseFooter = () => `<div class="homefoot">
  <img class="brandlogo footlogo" src="/logo.png" alt="Parcelwalaa logo">
  <a href="/franchise">🏙️ Apni MP city me Parcelwalaa franchise lo →</a>
  <a href="/website" style="margin-top:10px">🌐 Parcelwalaa Website dekho →</a>
  <small>Smart Food. Fast Delivery. · ${escHtml(selectedCity().name)} se order kar rahe ho</small></div>`;
function applyFilters(list){
 let out=[...(list||restaurants)];
 if(vegOnly) out=out.filter(r=>r.pure_veg);
 if(rating4) out=out.filter(r=>Number(r.rating)>=4);
 if(offersOnly) out=out.filter(r=>r.offer_text);
 if(fastOnly) out=out.filter(r=>(r.delivery_mins+(r.is_busy?10:0))<=30);
 const by={near:byNearest,rating:l=>[...l].sort((a,b)=>b.rating-a.rating),fast:l=>[...l].sort((a,b)=>(a.delivery_mins+(a.is_busy?10:0))-(b.delivery_mins+(b.is_busy?10:0))),cost:l=>[...l].sort((a,b)=>a.cost_for_two-b.cost_for_two),offers:l=>[...l].sort((a,b)=>String(b.offer_text||'').localeCompare(String(a.offer_text||'')))};
 return (by[sortMode]||byNearest)(out);
}
function filterBar(){return `<div class="filterbar">
 <button class="fchip ${vegOnly?'on':''}" onclick="toggleFilter('veg')">🟢 Veg Only</button>
 ${[['near','📍 Paas wale'],['rating','⭐ Rating'],['fast','⚡ Jaldi'],['cost','₹ Sasta pehle'],['offers','🎟️ Offers']].map(([v,l])=>`<button class="fchip ${sortMode===v?'on':''}" onclick="setSort('${v}')">${l}</button>`).join('')}
 <button class="fchip ${rating4?'on':''}" onclick="toggleFilter('rating4')">Rating 4+</button>
 <button class="fchip ${fastOnly?'on':''}" onclick="toggleFilter('fast')">30 min ke andar</button></div>`;}
window.setSort=v=>{sortMode=v;showHome();};
window.toggleFilter=k=>{if(k==='veg'){vegOnly=!vegOnly;try{localStorage.setItem('pw_veg_only',vegOnly?'1':'0')}catch{}} if(k==='rating4')rating4=!rating4; if(k==='fast')fastOnly=!fastOnly; showHome();};
window.clearSearch=()=>{searchQ='';showHome();setTimeout(()=>{const i=$('#search');if(i)i.focus();},30);};
window.trendSearch=q=>{searchQ=q;showHome();setTimeout(()=>{const i=$('#search');if(i){i.value=q;i.dispatchEvent(new Event('input',{bubbles:true}));}},50);};
function orderAgainStrip(){
 const list=recentOrders.filter(o=>o.restaurant_id&&['delivered','placed','accepted','preparing','ready','picked_up'].includes(o.status)).slice(0,5);
 if(!list.length)return '';
 return `<h2 class="sec">🔁 Order Again</h2><div class="againrow">${list.map(o=>`<div class="againcard"><b>${escHtml(o.restaurant_name)}</b><small>${escHtml((o.items||[]).map(i=>i.name).join(', '))}</small><button onclick="reorder(${o.id})">Dobara Order Karo</button></div>`).join('')}</div>`;
}
window.reorder=async id=>{if(!token)return showLogin();try{const j=await api('/api/orders/'+id+'/reorder',{method:'POST',body:JSON.stringify({city:viewingCityId||selectedCityId})});
 if(!j.items.length)return toast('Purani dishes abhi available nahi hain');
 const orderCityId=j.city||j.items[0].dish.city||selectedCityId;
 if(j.can_order===false)return toast((j.city_name||orderCityId)+' me abhi order live nahi hai');
 if(viewingCityId||orderCityId!==selectedCityId){
   const ok=confirm('Ye purana order '+(j.city_name||orderCityId)+' ka hai. '+(j.city_name||orderCityId)+' city par switch karke order karein?');
   if(!ok)return toast('Order nahi khola — pehle sahi city chuno 🏙️');
   await selectCity(orderCityId,{silent:true});
 }
 cart.clear(); riderTip=0; checkoutDraft=null;
 j.items.forEach(x=>{window._dishes[x.dish.id]=x.dish; const addons=(x.dish.addons||[]).filter(a=>x.addons.includes(a.id)); cart.set(x.dish.id+'|'+x.addons.sort().join(','),{dish:x.dish,qty:x.quantity,addons});});
 cartCityId=orderCityId; renderCartBar(); toast('Purana order cart me aa gaya 🔁'+(j.unavailable.length?' Kuch items available nahi the':'')); showCart();}catch(e){toast(e.message)}};
function showHome(list) {
  currentRest = null;
  const vc = viewingCity();
  if (vc && !list) { // coming-soon city ka home: restaurants ki jagah launch + franchise CTA
    $('#view').innerHTML = `<section class="hero">🍛${imgTag(IMG.hero, 'Indian thali')}<div class="shade"></div>
      <div class="htext"><div class="namaste">${escHtml(vc.name)}</div>
      <h1><span class="org">Parcelwalaa</span> jald aa raha hai.</h1></div></section>
    <div class="comingsoon"><div class="cs-ico">🚀</div>
      <h2>${escHtml(vc.name)} me Parcelwalaa jald aa raha hai 🚀</h2>
      <p>Hum ${escHtml(vc.name)} me launch ki taiyaari kar rahe hain. Tab tak ${escHtml(selectedCity().name)} se order kar sakte ho — ya franchise lekar Parcelwalaa ko khud ${escHtml(vc.name)} laao! 🏙️</p>
      <a class="cta franchisebtn" href="/franchise?city=${encodeURIComponent(vc.id)}">🏙️ ${escHtml(vc.name)} me Franchise Lo</a>
      <button class="ghost" onclick="backToLiveCity()">← ${escHtml(selectedCity().name)} se order karo</button>
      <button class="ghost" onclick="openCityPicker()">Doosra city chuno</button>
    </div>` + franchiseFooter();
    animateView();
    return;
  }
  const cityName = selectedCity().name;
  const filtered=applyFilters(list||restaurants);
  const openList=filtered.filter(r=>r.is_open!==false);
  const topRated=[...openList].filter(r=>Number(r.rating)>=4.3).sort((a,b)=>b.rating-a.rating).slice(0,8);
  const fastDelivery=[...openList].filter(r=>(r.delivery_mins+(r.is_busy?10:0))<=30).sort((a,b)=>(a.delivery_mins+(a.is_busy?10:0))-(b.delivery_mins+(b.is_busy?10:0))).slice(0,8);
  const main = filtered;
  $('#view').innerHTML = homeTop() + filterBar() + (list?'':orderAgainStrip()) +
    (list ? '' : homeSection('⭐ Top Rated — logo ke favourite',topRated)+homeSection('⚡ Jaldi Delivery — 30 min ke andar',fastDelivery)) +
    `<h2 class="sec">${list ? escHtml(activeCat) + ' ke restaurants · ' + escHtml(cityName) : escHtml(cityName) + ' ke saare restaurants 🍽️'}</h2>` +
    (main.length ? main.map(restCard).join('')
      : list
        ? '<div class="empty"><span class="empty-ico">🍽️</span><b>Is category me kuch nahi mila</b><br>Doosri category try karo ya saare restaurant dekho<button class="cta emptycta" onclick="pickCat(\'All\')">Saare Restaurant Dekho</button></div>'
        : `<div class="empty"><span class="empty-ico">🏙️</span><b>${escHtml(cityName)} me restaurants add ho rahe hain</b><br>Jald hi yaha se order kar paoge — tab tak doosra live city chuno</div>
           <button class="ghost" onclick="openCityPicker()">🏙️ City badlo</button>`) +
    franchiseFooter();
  bindSearch(); bindOfferCarousel(); animateView();
}
window.showHome = showHome;
let menuVegOnly=false;
window.toggleMenuVeg=()=>{menuVegOnly=!menuVegOnly;if(currentRest)showRestaurant(currentRest,true);};
window.scrollMenuCat=i=>{const el=document.getElementById('menucat-'+i);if(el)el.scrollIntoView({behavior:'smooth',block:'start'});document.querySelectorAll('.menunav button').forEach((b,j)=>b.classList.toggle('on',j===i));};
window.showRestaurant = async (id, keepScroll) => {
  const y = scrollY;
  if (!keepScroll) { pwPushState('restaurant'); $('#view').innerHTML = '<div class="skel-wrap" aria-label="Menu load ho raha hai"><div class="skel skel-hero"></div><div class="skel skel-search"></div><div class="skel skel-card"></div><div class="skel skel-card"></div></div>'; }
  let r,dishes;
  try{ ({ restaurant: r, dishes } = await api('/api/restaurants/' + id)); }
  catch(e){ $('#view').innerHTML=`<div class="empty"><span class="empty-ico">📶</span><b>Menu load nahi hua</b><br>${escHtml(e.message||'Internet check karke dobara try karo')}<button class="cta emptycta" onclick="showRestaurant(${id})">↻ Dobara Try Karo</button><button class="ghost" onclick="showHome()">← Home par jao</button></div>`; return; }
  currentRest = id;
  dishes.forEach(d => window._dishes[d.id] = d);
  const shown=menuVegOnly?dishes.filter(d=>d.is_veg):dishes;
  const cats=[...new Set(shown.map(d=>d.category||'Menu'))];
  const grouped=cats.map((c,i)=>`<h3 class="menucat" id="menucat-${i}">${escHtml(c)} <small>(${shown.filter(d=>(d.category||'Menu')===c).length})</small></h3>`+shown.filter(d=>(d.category||'Menu')===c).map(dishRow).join('')).join('');
  $('#view').innerHTML = `<div class="resthead">${r.emoji}${imgTag(REST_IMG[r.id] || IMG.north, r.name)}<div class="shade"></div>
      <button class="backbtn" aria-label="Peeche jao" onclick="history.back()">←</button></div>
    <h2 class="sec resttitle">${escHtml(r.name)} ${r.is_open === false ? '<span class="openbadge closed">🔴 Band hai</span>' : '<span class="openbadge">🟢 Open hai</span>'}</h2>
    <div class="restfacts"><span class="rating">★ ${r.rating}</span><span>⏱ ${r.delivery_mins + (r.is_busy ? 10 : 0)} min</span><span>📍 ${fmtDist(r)}${distFromLabel()}</span><span>₹${r.cost_for_two} do logo ke liye</span><span>🛵 ${r.delivery_fee?'₹'+r.delivery_fee:'FREE delivery'}</span></div>
    <div class="meta">${escHtml(r.cuisines)}${r.area ? ' · ' + escHtml(r.area) : ''}</div><div class="offer">🏷️ ${escHtml(r.offer_text||'')}</div>
    ${r.is_busy && r.is_open !== false ? '<div class="busybar">🔥 Busy hai — delivery me thoda zyada time lagega (+10 min jod diya hai)</div>' : ''}
    ${r.is_open===false?'<div class="busybar">🔴 Ye restaurant abhi band hai — menu dekh sakte ho, order open hone par hoga.</div>':''}
    <div class="menuhead"><h2 class="sec">📋 Menu</h2><button class="fchip ${menuVegOnly?'on':''}" onclick="toggleMenuVeg()" aria-pressed="${menuVegOnly}">🟢 Sirf Veg</button></div>
    ${cats.length>1?`<nav class="menunav" aria-label="Menu categories">${cats.map((c,i)=>`<button class="${i===0?'on':''}" onclick="scrollMenuCat(${i})">${escHtml(c)}</button>`).join('')}</nav>`:''}
    ${shown.length?grouped:'<div class="empty"><span class="empty-ico">🥗</span><b>Veg dish nahi mili</b><br>Sirf Veg band karke poora menu dekho<button class="cta emptycta" onclick="toggleMenuVeg()">Poora Menu Dekho</button></div>'}`;
  if (keepScroll) scrollTo(0, y); else { scrollTo(0, 0); animateView(); }
};
window.toggleFav = async id => {
  if (!token) return showLogin();
  const j = await api('/api/favourites/toggle', { method: 'POST', body: JSON.stringify({ restaurantId: id }) });
  favourites = new Set(j.favourites); toast(favourites.has(id) ? 'Favourite me add ho gaya ❤️' : 'Favourite se hataya');
  if (!currentRest) showHome();
};
window.pickCat = async c => {
  activeCat = activeCat === c ? 'All' : c;
  if (activeCat === 'All') return showHome();
  const j = await api('/api/search?q=' + encodeURIComponent(c) + '&city=' + encodeURIComponent(selectedCityId));
  const rests = (j.restaurants || []).filter(r => !r.city || r.city === selectedCityId);
  showHome(rests.length ? rests : restaurants.filter(r => r.cuisines.includes(c)));
  scrollTo(0, 420);
};

window.toggleWallet = v => { captureCheckoutDraft(); useWallet = !!v; showCart(); };
async function showCart() {
  captureCheckoutDraft();
  if (!cartCount()) { toast('Cart khali hai — pehle kuch tasty add karo 😋'); return showHome(); }
  if (viewingCityId) { toast(displayCity().name + ' me abhi checkout band hai — pehle live city chuno 🏙️'); return openCityPicker(); }
  if (cartCityId && cartCityId !== selectedCityId) {
    const ok = confirm('Cart ' + ((cityById(cartCityId)||{}).name || cartCityId) + ' ka hai, tum ' + selectedCity().name + ' me ho. ' + ((cityById(cartCityId)||{}).name || cartCityId) + ' par switch karein?');
    if (!ok) return toast('Checkout nahi khula — sahi city chuno 🏙️');
    await selectCity(cartCityId, { silent: true });
  }
  const items = cartItemsPayload();
  if (token) { try { const a = await api('/api/account'); account = a.user || a; } catch {} }
  const walletBal = account ? Number(account.wallet || 0) : 0;
  if (!token || walletBal <= 0) useWallet = useWallet && !!token && walletBal > 0;
  let bill;
  try { bill = (await api('/api/coupons/apply', { method: 'POST', body: JSON.stringify({ items, couponCode: coupon || undefined, autoCoupon: autoCoupon && !coupon, useWallet, tip:riderTip, city:selectedCityId }) })).bill; }
  catch (e) { coupon = ''; bill = (await api('/api/coupons/apply', { method: 'POST', body: JSON.stringify({ items, autoCoupon, useWallet, tip:riderTip, city:selectedCityId }) })).bill; toast(e.message); }
  const payable = bill.payable_total !== undefined ? bill.payable_total : bill.total;
  const cartKeys=[...cart.keys()];
  sheet(`<h2>🛒 Cart aur Checkout</h2><p class="secsub">Ek hi screen par sab — address, payment, phir Order Karo dabao.</p><h3 class="stephead"><span>1</span> Tumhara khana</h3>
    ${bill.amount_to_free_delivery>0?`<div class="freedel"><b>₹${bill.amount_to_free_delivery} aur add karo, delivery FREE 🎉</b><div class="fdbar"><i style="width:${bill.free_delivery_progress}%"></i></div><small>₹${bill.free_delivery_above} par free delivery</small></div>`:'<div class="freedel done"><b>🎉 Delivery FREE ho gayi!</b><div class="fdbar"><i style="width:100%"></i></div></div>'}
    ${bill.lines.map((l,i) => `<div class="row cartline"><span>${l.name}${l.addons&&l.addons.length?`<small class="addontext">+ ${l.addons.map(a=>escHtml(a.name)).join(', ')}</small>`:''}</span><span class="linestep"><button onclick="changeCartLine('${cartKeys[i]}',-1)">−</button><b>${l.quantity}</b><button onclick="changeCartLine('${cartKeys[i]}',1)">+</button></span><b>₹${l.price * l.quantity}</b></div>`).join('')}
    ${bill.savings?`<div class="savings">🎉 Tumhari kul bachat ₹${bill.savings}</div>`:''}
    <label class="walletrow"><input type="checkbox" ${autoCoupon ? 'checked' : ''} onchange="toggleAutoCoupon(this.checked)">
      <span>🎟️ <b>Best coupon automatic lagao</b><small>${autoCoupon ? 'Sabse zyada bachat wala coupon khud lag jayega' : 'Band hai — coupon khud lagana padega'}</small></span></label>
    ${bill.coupon ? `<div class="demo" style="color:#22c55e">🎟️ <b>${bill.coupon}</b> lag gaya${bill.coupon_auto ? ' (automatic)' : ''} — ₹${bill.coupon_saving || bill.discount} ki bachat 🎉 <button class="ghost" style="margin-left:8px" onclick="removeCoupon(${bill.coupon_auto ? 'true' : 'false'})">Hatao</button></div>` : (autoCoupon ? '<div class="demo">🎟️ Is cart par koi automatic coupon nahi lag raha — thoda aur add karo, min order pura hote hi best coupon khud lagega.</div>' : '')}
    ${bill.best_coupon && bill.coupon && bill.best_coupon.code !== bill.coupon && bill.best_coupon.saving > (bill.coupon_saving || 0) ? `<div class="demo">💡 <b>${bill.best_coupon.code}</b> se ₹${bill.best_coupon.saving} bachat hogi — tumhare coupon se ₹${bill.best_coupon.saving - (bill.coupon_saving || 0)} zyada. <button class="ghost" style="margin-left:8px" onclick="useBestCoupon('${bill.best_coupon.code}')">Wahi lagao</button></div>` : ''}
    <input id="couponIn" placeholder="Apna coupon code likho (chaaho to)" value="${escHtml((checkoutDraft&&checkoutDraft.couponInput)||coupon)}">
    <button class="ghost" onclick="applyCoupon()">Coupon Lagao</button>
    <div class="billcard"><div class="row"><span>Subtotal</span><span>₹${bill.subtotal}</span></div>
    <div class="row"><span>Delivery</span><span>${bill.delivery_fee ? '₹' + bill.delivery_fee : 'FREE 🎉'}</span></div>
    <div class="row"><span>Taxes (5%)</span><span>₹${bill.taxes}</span></div>
    ${bill.discount ? `<div class="row" style="color:#22c55e"><span>Discount (${bill.coupon})</span><span>−₹${bill.discount}</span></div>` : ''}
    ${bill.tip?`<div class="row"><span>🛵 Rider tip</span><span>₹${bill.tip}</span></div>`:''}
    ${bill.wallet_used ? `<div class="row" style="color:#22c55e"><span>👛 Wallet se kata</span><span>−₹${bill.wallet_used}</span></div>` : ''}
    <div class="row total"><span>${bill.wallet_used ? 'Dena hai' : 'Total'}</span><span>₹${payable}</span></div></div>
    ${token
      ? `<label class="walletrow"><input type="checkbox" ${useWallet ? 'checked' : ''} ${walletBal > 0 ? '' : 'disabled'} onchange="toggleWallet(this.checked)">
         <span>👛 <b>Wallet use karo</b><small>Balance ₹${walletBal}${walletBal > 0 ? ' — bill se kat jayega' : ' — dost ko referral bhejo, ₹50 milega'}</small></span></label>`
      : '<div class="demo">👛 Login karne par wallet balance bill me use kar sakte ho + referral se ₹50 bonus milega.</div>'}
    <h3 class="stephead"><span>2</span> Rider ko tip <small>(optional)</small></h3>
    <div class="pay">${[0,20,30,50].map(v=>`<button class="${riderTip===v?'active':''}" onclick="setTip(${v})">${v?'₹'+v:'No tip'}</button>`).join('')}</div>
    <input id="instr" placeholder="Restaurant ke liye note — kam teekha, extra chutney…" value="${escHtml(checkoutDraft?checkoutDraft.instructions:'')}">
    <label class="walletrow"><input type="checkbox" id="nocontact" ${checkoutDraft&&checkoutDraft.noContact?'checked':''}><span><b>No-contact delivery</b><small>Rider darwaze par rakh dega</small></span></label>
    <h3 class="stephead"><span>3</span> Delivery address</h3>
    ${(()=>{const mine=savedAddresses().map((a,i)=>({a,i})).filter(({a})=>!addrCityOf(a)||addrCityOf(a)===selectedCityId);
      return mine.length?`<div class="trendrow">${mine.map(({a,i})=>`<button onclick="useSavedAddress(${i})">🏠 ${escHtml(a.label)}${a.city?' · '+escHtml((cityById(a.city)||{}).name||a.city):''}</button>`).join('')}</div>`:''})()}
    <textarea id="addr" rows="2" placeholder="Ghar ka address, ${escHtml(effectiveLoc() ? effectiveLoc().label : selectedCity().name)}">${escHtml(checkoutDraft&&checkoutDraft.address?checkoutDraft.address:(userLoc && userLoc.label ? userLoc.label : (selectedCityId === 'indore' ? 'Rau, Indore' : '')))}</textarea>
    ${locState === 'loading' ? '<div class="demo">📍 Tumhari location dhoondh rahe hain… milte hi order ke saath apne aap jud jayegi.</div>' : userLoc ? '<div class="demo">📍 Tumhari GPS location (' + escHtml(userLoc.label || 'Meri Location') + ') order ke saath jayegi — rider ko ghar dhoondhne me asani hogi.</div>' : (selectedCityId === 'indore' ? '<div class="demo">📍 Default location Rau, Indore rakhi hai — upar apna poora address likh do.</div>' : '') + '<button class="ghost" onclick="detectLocation()">📍 Location on karo (rider ke liye asaan)</button>'}
    <h3 class="stephead"><span>4</span> Payment kaise karoge?</h3>
    <div class="pay">${[['cod','💵 Cash (COD)'],['upi','📱 UPI'],['card','💳 Card']].map(([v, l]) =>
      `<button class="${payment === v ? 'active' : ''}" onclick="setPay('${v}')">${l}</button>`).join('')}</div>
    <div class="demo">Demo payment: UPI/Card abhi app ke andar hi complete hota hai. Real launch par Razorpay lagega.</div>
    <div class="stickycta"><div><small>Total dena hai</small><b>₹${payable}</b></div><button class="cta" id="placeBtn" onclick="placeOrder()">✅ Order Karo</button></div>`);
}
window.showCart = showCart;
window.setPay = v => { captureCheckoutDraft(); payment = v; showCart(); };
window.setTip=v=>{captureCheckoutDraft();riderTip=v;showCart();};
window.useSavedAddress=i=>{const a=savedAddresses()[i]; if(!a)return; if(a.city&&a.city!==selectedCityId)return toast('Ye address '+((cityById(a.city)||{}).name||a.city)+' ka hai — '+selectedCity().name+' me nahi chalega'); if($('#addr'))$('#addr').value=a.address; captureCheckoutDraft();};
window.applyCoupon = () => { captureCheckoutDraft(); coupon = $('#couponIn').value.trim().toUpperCase(); showCart(); };
window.toggleAutoCoupon = v => { captureCheckoutDraft(); autoCoupon = !!v; try { localStorage.setItem('pw_auto_coupon', autoCoupon ? '1' : '0'); } catch {}
  if (autoCoupon) { coupon = ''; toast('🎟️ Best coupon automatic lagega'); } else toast('Automatic coupon band — khud lagana padega'); showCart(); };
window.removeCoupon = wasAuto => { captureCheckoutDraft(); coupon = ''; if(checkoutDraft)checkoutDraft.couponInput=''; if (wasAuto) { autoCoupon = false; try { localStorage.setItem('pw_auto_coupon', '0'); } catch {} toast('Coupon hataya, automatic bhi band kar diya'); } else toast('Coupon hataya' + (autoCoupon ? ' — best automatic lag jayega' : '')); showCart(); };
window.useBestCoupon = code => { captureCheckoutDraft(); coupon = ''; autoCoupon = true; try { localStorage.setItem('pw_auto_coupon', '1'); } catch {} toast('🎟️ ' + code + ' automatic lag jayega'); showCart(); };
window.useOffer = code => { coupon = code; toast(code + ' cart me lag jayega' + (autoCoupon ? ' — best se kam bachat ho to cart me bata dunga 💡' : '')); if (cartCount()) showCart(); };
window.placeOrder = async (fromPending) => {
  if (placingOrder) return; // double tap / double submit rokne ke liye
  const addrEl = $('#addr');
  // Login ke baad auto-place: wahi purana intent (useWallet samet) jaisa tha waisa bhejo
  const intent = (fromPending && pendingCheckout) ? { ...pendingCheckout } : {
    items: cartItemsPayload(), tip:riderTip, instructions:($('#instr')?$('#instr').value:''),
    noContact: !!($('#nocontact')&&$('#nocontact').checked), city:selectedCityId, addressCity:cartCityId||selectedCityId,
    couponCode: coupon || undefined, autoCoupon: autoCoupon && !coupon, paymentMethod: payment, useWallet,
    address: addrEl ? addrEl.value : (pendingCheckout ? pendingCheckout.address : ''),
    customerLat: userLoc ? userLoc.lat : undefined, customerLng: userLoc ? userLoc.lng : undefined
  };
  if (fromPending) pendingCheckout = null;
  if (!intent.items.length) return toast('Cart khali hai — pehle kuch tasty add karo 😋');
  if (!token) { // order yaad rakho, login hote hi wahi order auto-place hoga
    pendingCheckout = intent;
    toast('Login kar lo — login hote hi tumhara order apne aap place ho jayega ✅');
    return showLogin();
  }
  placingOrder = true;
  const btn = $('#placeBtn');
  if (btn) { btn.disabled = true; btn.textContent = 'Order place ho raha hai… ⏳'; }
  try {
    const { order } = await api('/api/orders', { method: 'POST', body: JSON.stringify(intent) });
    pendingCheckout = null;
    cart.clear(); cartCityId = null; coupon = ''; useWallet = false; riderTip=0; checkoutDraft=null; renderCartBar(); loadAccount();
    try{if(intent.address){const arr=savedAddresses(); if(!arr.some(a=>a.address===intent.address)){arr.unshift({label:'Ghar',address:intent.address,city:intent.city||selectedCityId}); localStorage.setItem('pw_addresses',JSON.stringify(arr.slice(0,5)));}}}catch{}
    toast(order.wallet_used ? `Order place ho gaya 🎉 Wallet se ₹${order.wallet_used} kat gaya 👛` : 'Order place ho gaya 🎉');
    showTracking(order);
  } catch (e) {
    toast(e.message);
    // Fail ho to cart/checkout wapas kholo taaki dobara try kar sako (cart safe hai)
    if (cartCount()) showCart();
  } finally { placingOrder = false; }
};
const STATUS_LABEL = { placed:'Order placed ✅', accepted:'Restaurant ne accept kiya 👨‍🍳', preparing:'Khana ban raha hai 🍳',
  ready:'Ready hai, rider aa raha hai 📦', picked_up:'Rider nikal gaya 🛵', delivered:'Delivered 🎉',
  rejected:'Restaurant ne reject kar diya ❌', cancelled:'Order cancelled 🚫' };
const STAGE = { placed:0, accepted:1, preparing:2, ready:3, picked_up:4, delivered:5 };
// Customer ko hamesha Parcelwalaa rider hi dikhega — bahar ka courier internal hai.
function orderStatusLabel(o) {
  if (o && o.status === 'picked_up') return 'Parcelwalaa rider aa raha hai 🛵';
  return STATUS_LABEL[o.status] || o.status;
}
function showTracking(o) {
  const steps = ['Order placed ✅','Restaurant ne accept kiya 👨‍🍳','Khana ban raha hai 🍳','Ready — rider pickup karega 📦','Rider nikal gaya 🛵','Delivered 🎉'];
  // Sheet ek baar banao, phir sirf text + map markers update karo (map flicker nahi hoga)
  sheet(`<h2>🛵 Tumhara order kaha hai?</h2><p class="secsub">Status apne aap update hota rahega, page band mat karo.</p>
    <p id="trkHead"></p><p class="eta" id="trkEta"></p><p class="meta" id="trkStatus"></p>
    <div id="trackMap"></div>
    <p class="meta" id="trkRider" style="margin-top:8px"></p>
    <div id="trkBody"></div>
    <div class="helpbtns"><button class="ghost" onclick="orderHelp(${o.id},'restaurant')">👨‍🍳 Restaurant se help</button><button class="ghost" onclick="orderHelp(${o.id},'rider')">🛵 Rider se help</button><button class="ghost" onclick="orderHelp(${o.id},'parcelwalaa')">💬 Parcel AI Support</button></div>
    <button class="cta" onclick="closeSheet();showOrders()">Orders Dekho</button>`);
  let map = null, markers = {}, line = null, fitted = false;
  const pinIcon = emoji => window.L && L.divIcon({ className: '', html: `<div class="pinmarker"><span>${emoji}</span></div>`, iconSize: [34, 34], iconAnchor: [17, 32] });
  function drawMap(cur) {
    const el = document.querySelector('#trackMap'); if (!el) return;
    const rest = (cur.restaurant_lat && cur.restaurant_lng) ? [cur.restaurant_lat, cur.restaurant_lng] : null;
    const cust = (cur.customer_lat && cur.customer_lng) ? [cur.customer_lat, cur.customer_lng]
      : (userLoc ? [userLoc.lat, userLoc.lng] : null);
    const rider = (cur.rider_lat && cur.rider_lng) ? [cur.rider_lat, cur.rider_lng] : null;
    if (!window.L) { el.innerHTML = '<div class="mapfallback">Map load nahi ho paya 😅 Status neeche live dikh raha hai.</div>'; return; }
    if (!map) {
      const center = rider || rest || cust || [RAU.lat, RAU.lng];
      map = L.map(el).setView(center, 14);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
      setTimeout(() => map && map.invalidateSize(), 250);
    }
    const put = (key, pos, icon, label) => {
      if (!pos) { if (markers[key]) { map.removeLayer(markers[key]); delete markers[key]; } return; }
      if (markers[key]) markers[key].setLatLng(pos);
      else markers[key] = L.marker(pos, icon ? { icon } : {}).addTo(map).bindPopup(`<div class="mappop"><b>${label}</b></div>`);
    };
    put('rest', rest, pinIcon(cur.restaurant_emoji || '🍽️'), (cur.restaurant_emoji || '🍽️') + ' ' + cur.restaurant_name);
    put('cust', cust, L.divIcon({ className: '', html: '<div class="custmarker"></div>', iconSize: [20, 20], iconAnchor: [10, 10] }), '🏠 Tumhara ghar');
    put('rider', rider, L.divIcon({ className: '', html: '<div class="ridermarker">🛵</div>', iconSize: [38, 38], iconAnchor: [19, 19] }), '🛵 Rider yaha hai' + (cur.rider_name ? ' — ' + cur.rider_name : ''));
    const pts = [rest, cust, rider].filter(Boolean);
    if (line) { map.removeLayer(line); line = null; }
    if (pts.length > 1) line = L.polyline(pts, { color: '#f5a800', weight: 3, dashArray: '6 6', opacity: .8 }).addTo(map);
    if (!fitted && pts.length > 1) { map.fitBounds(pts, { padding: [36, 36] }); fitted = true; }
    else if (rider && cur.status === 'picked_up') map.panTo(rider);
    // Rider wali line: distance + status text
    const rt = document.querySelector('#trkRider'); if (!rt) return;
    if (rider && cust) {
      const d = haversineKm(rider[0], rider[1], cust[0], cust[1]);
      rt.innerHTML = `🛵 <b>Rider yaha hai</b> — tumse <b>${d < 1 ? Math.round(d * 1000) + ' m' : d.toFixed(1) + ' km'}</b> door hai`;
    } else if (rider && rest) {
      const d = haversineKm(rider[0], rider[1], rest[0], rest[1]);
      rt.innerHTML = `🛵 <b>Rider yaha hai</b> — restaurant se <b>${d < 1 ? Math.round(d * 1000) + ' m' : d.toFixed(1) + ' km'}</b> door hai`;
    } else if (cur.status === 'picked_up') {
      rt.innerHTML = '🛵 <b>Parcelwalaa rider aa raha hai</b> — order nikal gaya hai, khana jald pahunch jayega.';
    } else if (cur.rider_name && !['delivered','rejected','cancelled'].includes(cur.status)) {
      rt.innerHTML = '🛵 Rider location jald dikhegi — rider ke phone par location ON hote hi map par dot aa jayega.';
    } else if (!cur.rider_name && !['delivered','rejected','cancelled'].includes(cur.status)) {
      rt.innerHTML = '🛵 Rider assign hote hi uski live location map par dikhegi.';
    } else rt.innerHTML = '';
  }
  const draw = cur => {
    const head = document.querySelector('#trkHead'); if (!head) return;
    const stage = STAGE[cur.status] ?? -1;
    head.innerHTML = `<b>Order #${cur.id}</b> · ${cur.restaurant_name} · ₹${cur.total} · ${cur.payment.toUpperCase()}`
      + (cur.delivery_otp && ['ready','picked_up'].includes(cur.status)
        ? `<div class="demo" style="margin-top:10px">🔐 <b>Delivery OTP: <span style="font-size:22px;letter-spacing:3px">${cur.delivery_otp}</span></b><br>Khana milne par rider ko ye OTP batao — bina OTP delivery complete nahi hogi.${String(cur.payment).toLowerCase()==='cod' ? ' COD ₹' + cur.total + ' bhi rider ko dena hai.' : ''}</div>` : '')
      + (cur.no_contact ? '<div class="demo" style="margin-top:8px">🚪 No-contact delivery — rider darwaze par rakhega, OTP wahi se bata dena.</div>' : '');
    const etaEl=document.querySelector('#trkEta');
    if(etaEl) etaEl.innerHTML=['delivered'].includes(cur.status)?'🎉 Delivered':['cancelled','rejected'].includes(cur.status)?'':`⏱️ <b>${cur.eta_remaining_mins??cur.eta_mins??30} min</b> me pahunchne ka andaza${cur.eta_at?' · '+new Date(cur.eta_at).toLocaleTimeString('en-IN',{hour:'numeric',minute:'2-digit'})+' tak':''}`;
    document.querySelector('#trkStatus').innerHTML =
      orderStatusLabel(cur) + (cur.rider_name ? ' · Rider: <b>' + cur.rider_name + '</b> 🛵' : '');
    document.querySelector('#trkBody').innerHTML = ['rejected','cancelled'].includes(cur.status)
      ? '<div class="demo">Ye order aage nahi badhega. Doosra restaurant try karo.</div>'
      : `<div class="timeline">${steps.map((x, i) => `<div class="${i <= stage ? 'done' : ''}${i === stage && cur.status !== 'delivered' ? ' current' : ''}">${x}</div>`).join('')}</div>
         <p class="meta">Status aur rider location live update hoti hai (har 4 second).</p>`;
    drawMap(cur);
  };
  draw(o);
  let lastStatus = o.status;
  const iv = setInterval(async () => {
    if ($('#sheet').classList.contains('hidden')) { clearInterval(iv); if (map) { map.remove(); map = null; } return; }
    try { const { order } = await api('/api/orders/' + o.id);
      if (order.status !== lastStatus) { lastStatus = order.status; toast(orderStatusLabel(order)); }
      draw(order);
      if (['delivered','rejected','cancelled'].includes(order.status)) clearInterval(iv);
    } catch { clearInterval(iv); }
  }, 4000);
}
window.trackOrder = async id => { const { order } = await api('/api/orders/' + id); showTracking(order); };
window.orderHelp=(id,target)=>{sheet(`<h2>💬 Help · Order #${id}</h2><p class="meta">Number privacy ke liye baat Parcelwalaa chat se hogi — ${target==='rider'?'rider':target==='restaurant'?'restaurant':'support team'} ko message bhej dete hain.</p>
 ${['Order late ho raha hai','Address samjhana hai','Item missing / galat hai','Payment me dikkat hai'].map(x=>`<button class="ghost" onclick="sendOrderHelp(${id},'${target}','${x}')">${x}</button>`).join('')}
 <input id="helpIn" placeholder="Apni baat likho…"><button class="cta" onclick="sendOrderHelp(${id},'${target}',document.querySelector('#helpIn').value)">Bhejo</button>`);};
window.sendOrderHelp=async(id,target,issue)=>{if(!String(issue||'').trim())return toast('Pehle apni baat likho');try{const j=await api('/api/orders/'+id+'/support',{method:'POST',body:JSON.stringify({target,issue})});sheet(`<h2>✅ Bhej diya</h2><p class="meta">${escHtml(j.message)}</p><button class="cta" onclick="trackOrder(${id})">Tracking par wapas</button>`);}catch(e){toast(e.message)}};
const lastOrderStatus = {};
window.rateOrder = async (id, rating) => {
  try {
    await api(`/api/orders/${id}/rate`, { method: 'POST', body: JSON.stringify({ rating }) });
    toast(`Dhanyavaad! ${rating} star rating mil gayi ⭐`);
    showOrders();
  } catch (e) { toast(e.message); }
};
function ratingRow(o) {
  if (o.status !== 'delivered') return '';
  const cur = Number(o.rating || 0);
  return `<div class="raterow"><span>${cur ? 'Tumhari rating:' : 'Khana kaisa tha? Rating do:'}</span>
    <span class="stars">${[1,2,3,4,5].map(n => `<button aria-label="${n} star" class="${n <= cur ? 'on' : ''}" onclick="rateOrder(${o.id},${n})">★</button>`).join('')}</span>
    ${o.review ? `<span class="meta">“${String(o.review).replace(/</g, '&lt;')}”</span>` : ''}</div>`;
}
window.showOrders = async () => {
  if (!token) return showLogin();
  const { orders } = await api('/api/orders'); recentOrders=orders;
  for (const o of orders) {
    if (lastOrderStatus[o.id] && lastOrderStatus[o.id] !== o.status) toast(`Order #${o.id}: ${orderStatusLabel(o)}`);
    lastOrderStatus[o.id] = o.status;
  }
  $('#view').innerHTML = '<h2 class="sec">🧾 Mere Orders</h2><button class="ghost" style="margin-bottom:12px" onclick="showOrders()">↻ Status Refresh Karo</button>' + (orders.length ? orders.map(o => `
    <div class="card"><div class="cardbody"><h3>${o.restaurant_name}</h3>
    <div class="meta">Order #${o.id} · ${new Date(o.created_at).toLocaleString('en-IN')} · <b>${orderStatusLabel(o)}</b>${o.rider_name ? ' · Rider: ' + o.rider_name : ''}</div>
    <div class="meta">${o.items.map(i => `${i.name} × ${i.quantity}`).join(', ')}</div>
    <div class="row total"><span>Total (${o.payment.toUpperCase()})</span><span>₹${o.total}</span></div>
    ${o.wallet_used ? `<div class="meta">👛 Wallet se ₹${o.wallet_used} kata tha${o.wallet_refunded ? ' · refund ho gaya' : ''}</div>` : ''}
    ${ratingRow(o)}
    <button class="ghost" onclick="trackOrder(${o.id})">🛵 Live Track Karo</button><button class="ghost" onclick="reorder(${o.id})">🔁 Dobara Order</button>
    ${['placed','accepted'].includes(o.status) ? `<button class="ghost" onclick="cancelOrder(${o.id})">Cancel Order</button>` : ''}</div></div>`).join('')
    : '<div class="empty"><span class="empty-ico">🧾</span><b>Abhi koi order nahi hai</b><br>Home se kuch tasty order karo 😋<button class="cta emptycta" onclick="showHome();scrollTo(0,0)">🍽️ Khana Dekho</button></div>');
  scrollTo(0, 0); animateView();
};
window.cancelOrder = async id => { await api(`/api/orders/${id}/cancel`, { method: 'POST' }); toast('Order cancel ho gaya'); showOrders(); };

window.showOffers = async () => {
  const { coupons } = await api('/api/coupons');
  $('#view').innerHTML = '<h2 class="sec">🎁 Offers & Coupons</h2>'
    + `<label class="walletrow"><input type="checkbox" ${autoCoupon ? 'checked' : ''} onchange="autoCoupon=this.checked;try{localStorage.setItem('pw_auto_coupon',autoCoupon?'1':'0')}catch(e){}toast(autoCoupon?'🎟️ Best coupon automatic lagega':'Automatic coupon band')">
       <span>🎟️ <b>Best coupon automatic lagao</b><small>Cart me sabse zyada bachat wala coupon khud lag jayega</small></span></label>`
    + coupons.map(c => `
    <div class="coupon"><h3>${c.code}${c.auto !== false ? ' <small>🎟️ automatic</small>' : ''}</h3><p>${c.description} · Min order ₹${c.min}</p>
    <button class="addbtn" style="margin-top:10px" onclick="useOffer('${c.code}')">Use Karo</button></div>`).join('');
  scrollTo(0, 0); animateView();
};
window.showFav = () => {
  const list = restaurants.filter(r => favourites.has(r.id));
  $('#view').innerHTML = '<h2 class="sec">❤️ Favourites · ' + escHtml(selectedCity().name) + '</h2>' + (list.length ? list.map(restCard).join('') : '<div class="empty"><span class="empty-ico">🤍</span><b>' + escHtml(selectedCity().name) + ' me koi favourite nahi</b><br>Restaurant par 🤍 dabakar yaha save karo</div>');
  scrollTo(0, 0); animateView();
};
window.copyReferral = async () => {
  const code = account && account.referral_code; if (!code) return;
  const text = `Parcelwalaa par mera referral code ${code} lagao — hum dono ko ₹50 wallet bonus milega! 🍔 https://parcelwalaa.onrender.com`;
  try { await navigator.clipboard.writeText(text); toast('Referral code copy ho gaya 📋 Dost ko bhej do'); }
  catch { toast('Tumhara code: ' + code); }
};
window.shareReferral = async () => {
  const code = account && account.referral_code; if (!code) return;
  const text = `Parcelwalaa par mera referral code ${code} lagao — hum dono ko ₹50 wallet bonus milega! 🍔`;
  if (navigator.share) { try { await navigator.share({ title: 'Parcelwalaa Referral', text, url: 'https://parcelwalaa.onrender.com' }); return; } catch {} }
  copyReferral();
};
window.applyReferral = async () => {
  const inp = $('#refIn'); const code = inp ? inp.value.trim().toUpperCase() : '';
  if (!code) return toast('Dost ka referral code daalo');
  try {
    const j = await api('/api/referral/apply', { method: 'POST', body: JSON.stringify({ code }) });
    toast(j.message || 'Referral lag gaya 🎉 ₹50 wallet me aa gaya');
    await loadAccount(); showProfile();
  } catch (e) { toast(e.message); }
};
window.showNotifications=async()=>{let notes=[]; if(token){try{notes=(await api('/api/notifications')).notifications||[]}catch{}} if(!notes.length){try{notes=((await api('/api/coupons')).coupons||[]).map(c=>({title:'🎟️ '+c.code,body:c.description+' · Min ₹'+c.min}))}catch{}}
 $('#view').innerHTML='<h2 class="sec">🔔 Notifications & Offers</h2>'+(notes.length?notes.map(n=>`<div class="coupon"><h3>${escHtml(n.title)}</h3><p>${escHtml(n.body)}</p>${n.order_id?`<button class="addbtn" onclick="trackOrder(${n.order_id})">Track Karo</button>`:''}</div>`).join(''):'<div class="empty">Abhi koi notification nahi</div>');scrollTo(0,0);animateView();};
window.showAddresses=()=>{const arr=savedAddresses();$('#view').innerHTML='<h2 class="sec">🏠 Saved Addresses</h2>'+(arr.length?arr.map((a,i)=>`<div class="coupon"><h3>${escHtml(a.label)}${a.city?' · '+escHtml((cityById(a.city)||{}).name||a.city):''}</h3><p>${escHtml(a.address)}</p><button class="ghost" onclick="deleteAddress(${i})">Hatao</button></div>`).join(''):'<div class="empty">Order karte hi address yaha save ho jayega</div>')+`<p class="meta">Naya address ${escHtml(selectedCity().name)} city ke naam par save hoga.</p><input id="newAddrLabel" placeholder="Naam — Ghar / Office"><textarea id="newAddr" rows="2" placeholder="Poora address, ${escHtml(selectedCity().name)}"></textarea><button class="cta" onclick="addAddress()">Address Save Karo</button>`;scrollTo(0,0);animateView();};
window.addAddress=()=>{const label=$('#newAddrLabel').value.trim()||'Ghar',address=$('#newAddr').value.trim();if(!address)return toast('Address likho');const arr=savedAddresses();arr.unshift({label,address,city:selectedCityId});try{localStorage.setItem('pw_addresses',JSON.stringify(arr.slice(0,5)))}catch{}toast('Address save ho gaya 🏠');showAddresses();};
window.deleteAddress=i=>{const arr=savedAddresses();arr.splice(i,1);try{localStorage.setItem('pw_addresses',JSON.stringify(arr))}catch{}showAddresses();};
window.showProfile = async () => {
  if (!token) return showLogin();
  try { const a = await api('/api/account'); account = a.user || a; favourites = new Set(a.favourites || []); } catch {}
  const walletBal = account ? Number(account.wallet || 0) : 0;
  const refCode = account ? (account.referral_code || '') : '';
  const referredBy = account ? account.referred_by : null;
  $('#view').innerHTML = `<div class="profilehead"><div class="avatar"><img class="avatarlogo" src="/logo.png" alt="Parcelwalaa logo"></div>
    <div><h3 style="color:var(--text)">Namaste!</h3><div class="meta">Mobile: ${phone}</div>
    <div class="meta">🏙️ ${escHtml(selectedCity().name)}${userLoc ? ' · 📍 ' + escHtml(userLoc.label || 'Meri Location') : (selectedCityId === 'indore' ? ' · 📍 Rau, Indore (default)' : '')}</div></div></div>
    <div class="walletcard">
      <div class="row"><span>👛 <b>Wallet balance</b></span><b class="walletamt">₹${walletBal}</b></div>
      <div class="meta">Checkout par wallet on karne se ye balance bill se kat jayega.</div>
      <div class="refcode"><span>Mera referral code</span><b>${refCode || '—'}</b></div>
      <div class="meta">Dost ye code lagayega to <b>hum dono ko ₹50</b> wallet bonus milega 🎁</div>
      <div class="refbtns"><button class="ghost" onclick="copyReferral()">📋 Copy Karo</button>
      <button class="ghost" onclick="shareReferral()">📤 Share Karo</button></div>
      ${referredBy
        ? `<div class="demo">✅ Referral bonus mil chuka hai (${referredBy}) — ₹50 wallet me add ho gaya tha.</div>`
        : `<input id="refIn" class="refin" placeholder="Dost ka referral code (jaise PW123456)" autocapitalize="characters">
           <button class="cta" onclick="applyReferral()">Referral Lagao · ₹50 Bonus Paao</button>`}
    </div>
    <button class="menurow" onclick="showOrders()"><span>🧾 Mere Orders</span><span>›</span></button>
    <button class="menurow" onclick="showFav()"><span>❤️ Favourites</span><span>›</span></button>
    <button class="menurow" onclick="showOffers()"><span>🎁 Offers & Coupons</span><span>›</span></button>
    <button class="menurow" onclick="showNotifications()"><span>🔔 Notifications</span><span>›</span></button>
    <button class="menurow" onclick="showAddresses()"><span>🏠 Saved Addresses</span><span>›</span></button>
    <button class="menurow" onclick="openCityPicker()"><span>🏙️ City badlo — ${escHtml(selectedCity().name)}</span><span>›</span></button>
    <a class="menurow" href="/franchise"><span>🏙️ Apni MP city me Parcelwalaa franchise lo</span><span>›</span></a>
    <a class="menurow" href="/website"><span>🌐 Parcelwalaa Website</span><span>›</span></a>
    <a class="menurow" href="/privacy"><span>🔒 Privacy Policy</span><span>›</span></a>
    <a class="menurow" href="/terms"><span>📜 Terms</span><span>›</span></a>
    <a class="menurow" href="/refund"><span>↩️ Refund Policy</span><span>›</span></a>
    <button class="menurow" onclick="logout()"><span>🚪 Logout</span><span>›</span></button>
    <button class="menurow" onclick="deleteAccount()"><span>🗑️ Account Delete Karo</span><span>›</span></button>`;
  scrollTo(0, 0); animateView();
};

// Login (OTP demo mode)
window.showLogin = () => sheet(`<div class="sheetbrand"><img class="brandlogo sheetlogo" src="/logo.png" alt="Parcelwalaa logo"><h2>OTP Login</h2></div>
  ${pendingCheckout ? '<div class="demo">🛒 Tumhara order ready hai — <b>login hote hi order apne aap place ho jayega</b>, dobara dabana nahi padega.</div>' : ''}
  <div class="demo"><b>Demo mode:</b> SMS provider abhi connected nahi hai, OTP screen par hi dikhega. Real launch par SMS aayega.</div>
  <input id="ph" inputmode="numeric" maxlength="10" placeholder="10 digit mobile number">
  <button class="cta" onclick="reqOtp()">OTP Bhejo</button><div id="otpBox"></div>
  ${pendingCheckout ? '<button class="ghost" onclick="cancelPendingLogin()">Abhi nahi — cart par wapas</button>' : ''}`);
window.cancelPendingLogin = () => { pendingCheckout = null; toast('Koi baat nahi, cart safe hai 🛒'); showCart(); };
window.reqOtp = async () => {
  try {
    const j = await api('/api/auth/request-otp', { method: 'POST', body: JSON.stringify({ phone: $('#ph').value }) });
    $('#otpBox').innerHTML = `<div class="demo">Demo OTP: <b style="font-size:20px">${j.demoOtp}</b></div>
      <input id="otp" inputmode="numeric" maxlength="6" placeholder="OTP daalo">
      <button class="cta" id="verifyBtn" onclick="verifyOtp()">Verify & Login</button>`;
  } catch (e) { toast(e.message); }
};
window.verifyOtp = async () => {
  const vb = $('#verifyBtn'); if (vb) { if (vb.disabled) return; vb.disabled = true; vb.textContent = 'Verify ho raha hai…'; }
  try {
    const j = await api('/api/auth/verify-otp', { method: 'POST', body: JSON.stringify({ phone: $('#ph').value, otp: $('#otp').value }) });
    token = j.token; phone = j.user.phone;
    localStorage.setItem('pw_token', token); localStorage.setItem('pw_phone', phone);
    updateLoginBtn(); loadAccount();
    if (pendingCheckout) { // checkout se login hua tha — wahi order abhi place karo
      toast('Login ho gaya ✅ Order place ho raha hai…');
      sheet('<h2>✅ Login ho gaya</h2><div class="demo">Tumhara order place ho raha hai… ⏳</div>');
      await placeOrder(true);
    } else { closeSheet(); toast('Welcome to Parcelwalaa 🎉'); }
  } catch (e) { toast(e.message); if (vb) { vb.disabled = false; vb.textContent = 'Verify & Login'; } }
};
function updateLoginBtn() { $('#loginBtn').innerHTML = token ? '👤 ' + phone.slice(-4) : '👤 Login'; }
$('#loginBtn').onclick = () => token ? showProfile() : showLogin();
window.deleteAccount = async () => {
  if (!confirm('Pakka account delete karna hai? Wallet, referral aur saved jaankari hat jayegi, login band ho jayega.')) return;
  if (!confirm('Aakhri baar confirm karo — account delete ho jayega aur wapas nahi aayega.')) return;
  try { const j = await api('/api/account/delete', { method: 'POST' }); toast(j.message || 'Account delete ho gaya'); logout(); }
  catch (e) { toast(e.message); }
};
window.logout = () => { token = ''; phone = ''; account = null; useWallet = false; viewingCityId = null; const _pwTheme = localStorage.getItem('pw_theme'), _pwCity = localStorage.getItem('pw_city'), _pwLoc = localStorage.getItem('pw_loc'), _pwVeg=localStorage.getItem('pw_veg_only'); localStorage.clear(); if (_pwTheme) localStorage.setItem('pw_theme', _pwTheme); if (_pwCity) localStorage.setItem('pw_city', _pwCity); if (_pwLoc) localStorage.setItem('pw_loc', _pwLoc); if(_pwVeg)localStorage.setItem('pw_veg_only',_pwVeg); recentOrders=[]; favourites.clear(); updateLoginBtn(); updateLocHeader(); closeSheet(); showHome(); };
async function loadAccount() { if (!token) return; try { const a = await api('/api/account'); favourites = new Set(a.favourites || []); account = a.user || a; } catch { token = ''; account = null; updateLoginBtn(); } }

// Parcel AI — FAB icon me bhi logo (index.html ka ✦ badal kar)
const aiIco = document.querySelector('#aiFab .ai-ico');
if (aiIco) aiIco.innerHTML = '<img class="ailogo" src="/logo.png" alt="Parcelwalaa logo">';
$('#aiFab').onclick = () => {
  sheet(`<div class="sheetbrand"><img class="brandlogo sheetlogo" src="/logo.png" alt="Parcelwalaa logo"><h2>Parcel AI</h2></div><div class="chat" id="chat">
    <div class="msg ai">Namaste! Main Parcel AI hu 🙏 Batao kya khana hai? Jaise: "300 me 2 logo ke liye veg khana" ya "best biryani batao"</div></div>
    <div class="ai-chips">${['300 me 2 logo ke liye veg khana', 'Best biryani batao', '200 ke andar pizza'].map(q => `<button onclick="document.querySelector('#aiIn').value='${q}';askAI()">${q}</button>`).join('')}</div>
    <input id="aiIn" placeholder="Parcel AI se poochho…" onkeydown="if(event.key==='Enter')askAI()">
    <button class="cta" onclick="askAI()">Bhejo</button>`);
};
window.askAI = async () => {
  const inp = $('#aiIn'), msg = inp.value.trim(); if (!msg) return;
  const chat = $('#chat');
  chat.innerHTML += `<div class="msg me">${msg.replace(/</g, '&lt;')}</div>`; inp.value = '';
  chat.innerHTML += '<div class="msg ai typing" id="aiTyping"><i></i><i></i><i></i></div>';
  chat.scrollTop = chat.scrollHeight;
  const j = await api('/api/parcel-ai', { method: 'POST', body: JSON.stringify({ message: msg, city: selectedCityId }) });
  document.querySelector('#aiTyping')?.remove();
  j.dishes.forEach(d => window._dishes[d.id] = d);
  chat.innerHTML += `<div class="msg ai">${j.reply}</div>` + j.dishes.map(d => `
    <div class="dish" style="margin:0 0 10px"><div class="dinfo"><h3>${d.name}</h3><p>${d.restaurant_name}</p>${d.rating ? `<div class="dishrating">★ ${Number(d.rating).toFixed(1)} <span>(${d.rating_count || 0})</span></div>` : ''}<span class="price">₹${d.price}</span></div>
    <div class="dside"><div class="dthumb">🍽️${imgTag(dishImg(d), d.name)}</div>
    <button class="addbtn" onclick="addDish(${d.id},1);toast('${d.name} cart me add ho gaya')">ADD +</button></div></div>`).join('');
  chat.scrollTop = chat.scrollHeight;
};

// Bottom tabs: Home / Search / Cart / Orders / Profile
document.querySelectorAll('.bottom button').forEach(b => b.onclick = () => {
  document.querySelectorAll('.bottom button').forEach(x => x.classList.remove('active')); b.classList.add('active');
  const tab = b.dataset.tab;
  if (tab === 'home') { searchQ = ''; activeCat = 'All'; showHome(); scrollTo(0, 0); }
  else if (tab === 'search') { if (viewingCityId) { toast(displayCity().name + ' me abhi search nahi — pehle live city chuno 🏙️'); openCityPicker(); } else { showHome(); setTimeout(() => { const s = $('#search'); if (s) { s.focus(); s.scrollIntoView({ block: 'center' }); } }, 60); } }
  else if (tab === 'cart') showCart();
  else if (tab === 'orders') showOrders();
  else if (tab === 'profile') showProfile();
});

(async () => {
  updateLocHeader(); // saved city + purani location header me turant dikhe, API/GPS ka wait nahi
  autoDetectLocation(); // app khulte hi GPS auto-fetch (data load ke saath-saath)
  const [cityChanged, , coupJ] = await Promise.all([
    loadCities(),
    loadRestaurants(),
    api('/api/coupons').catch(() => ({ coupons: [] })),
  ]);
  if (cityChanged) await loadRestaurants(); // saved city API me live nahi tha
  coupons = coupJ.coupons || [];
  await loadAccount(); if(token){try{recentOrders=(await api('/api/orders')).orders||[]}catch{}} updateLoginBtn(); updateLocHeader(); showHome(); renderCartBar();
  appReady = true;
  if (pendingAutoPos) { const pos = pendingAutoPos, po = pendingAutoOpts || { auto: true, silent: true }; pendingAutoPos = null; pendingAutoOpts = null; applyPosition(pos, po); }
  else if (locState === 'granted') startLocWatch();
})();
