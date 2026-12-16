const $ = s => document.querySelector(s);
let restaurants = [], cart = new Map(), favourites = new Set(), token = localStorage.getItem('pw_token') || '', phone = localStorage.getItem('pw_phone') || '';
let currentRest = null, coupon = '', payment = 'cod';
const CATS = ['All','Pizza','Biryani','Burger','Chinese','South Indian','North Indian','Rolls','Desserts','Healthy','Chai'];

async function api(path, opts = {}) {
  const r = await fetch(path, { headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, ...opts });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Kuch gadbad hui');
  return j;
}
function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.remove('hidden'); setTimeout(() => t.classList.add('hidden'), 2600); }
function sheet(html) { $('#sheetCard').innerHTML = html; $('#sheet').classList.remove('hidden'); }
function closeSheet() { $('#sheet').classList.add('hidden'); }
$('#sheet').addEventListener('click', e => { if (e.target.id === 'sheet') closeSheet(); });

function cartCount() { return [...cart.values()].reduce((a, b) => a + b.qty, 0); }
function cartTotal() { return [...cart.values()].reduce((a, b) => a + b.qty * b.dish.price, 0); }
function renderCartBar() {
  const bar = $('#cartBar');
  if (!cartCount()) { bar.classList.add('hidden'); return; }
  bar.classList.remove('hidden');
  bar.innerHTML = `<span>${cartCount()} item · ₹${cartTotal()}</span><span>View Cart →</span>`;
}
$('#cartBar').onclick = () => showCart();

function stepper(d) {
  if (d.available === false) return '<span class="meta">Unavailable</span>';
  const q = cart.get(d.id)?.qty || 0;
  if (!q) return `<button class="addbtn" onclick="addDish(${d.id},1)">ADD +</button>`;
  return `<div class="stepper"><button onclick="addDish(${d.id},-1)">−</button><b>${q}</b><button onclick="addDish(${d.id},1)">+</button></div>`;
}
window._dishes = {};
window.addDish = (id, delta) => {
  const dish = window._dishes[id]; if (!dish) return;
  if (dish.available === false) return toast(dish.name + ' abhi available nahi hai');
  const cur = cart.get(id)?.qty || 0, next = cur + delta;
  if (next <= 0) cart.delete(id); else cart.set(id, { dish, qty: next });
  renderCartBar();
  if (currentRest) showRestaurant(currentRest, true);
};

function restCard(r) {
  return `<div class="card" onclick="showRestaurant(${r.id})">
    <button class="heart" onclick="event.stopPropagation();toggleFav(${r.id})">${favourites.has(r.id) ? '❤️' : '🤍'}</button>
    <div class="cover" style="background:${r.color}22">${r.emoji}</div>
    <h3>${r.name} ${r.is_open === false ? '<span class="offer">🔴 Band hai</span>' : ''}</h3>
    <div class="meta"><span class="rating">★ ${r.rating}</span> · ${r.delivery_mins} mins · ${r.distance_km} km · ₹${r.cost_for_two} for two</div>
    <div class="meta">${r.cuisines}</div><div class="offer">🏷️ ${r.offer_text}</div></div>`;
}
function showHome(list = restaurants) {
  currentRest = null;
  $('#view').innerHTML = `<h2 class="sec">Indore ke best restaurants 🍽️</h2>` +
    (list.length ? list.map(restCard).join('') : '<div class="empty">Kuch nahi mila 😅<br>Doosra naam try karo</div>');
}
window.showRestaurant = async (id, keepScroll) => {
  const y = scrollY;
  const { restaurant: r, dishes } = await api('/api/restaurants/' + id);
  currentRest = id;
  dishes.forEach(d => window._dishes[d.id] = d);
  $('#view').innerHTML = `<button class="ghost" style="width:auto" onclick="showHome()">← Back</button>
    <div class="cover" style="background:${r.color}22;margin-top:12px">${r.emoji}</div>
    <h2>${r.name} ${r.is_open === false ? '🔴 Band hai' : '🟢 Open hai'}</h2><div class="meta"><span class="rating">★ ${r.rating}</span> · ${r.delivery_mins} mins · ${r.distance_km} km</div>
    <div class="meta">${r.cuisines}</div><div class="offer">🏷️ ${r.offer_text}</div>
    <h2 class="sec">Menu</h2>` + dishes.map(d => `
    <div class="dish"><div><span class="${d.is_veg ? 'veg' : 'nonveg'}">${d.is_veg ? '🟢 VEG' : '🔴 NON-VEG'}</span>
      ${d.is_bestseller ? '<span class="best">⭐ BESTSELLER</span>' : ''}
      <h3>${d.name}</h3><p>${d.description}</p><span class="price">₹${d.price}</span></div>
      <div>${stepper(d)}</div></div>`).join('');
  if (keepScroll) scrollTo(0, y); else scrollTo(0, 0);
};
window.toggleFav = async id => {
  if (!token) return showLogin();
  const j = await api('/api/favourites/toggle', { method: 'POST', body: JSON.stringify({ restaurantId: id }) });
  favourites = new Set(j.favourites); toast(favourites.has(id) ? 'Favourite me add ho gaya ❤️' : 'Favourite se hataya');
  if (!currentRest) showHome();
};

async function showCart() {
  if (!cartCount()) return toast('Cart khali hai');
  const items = [...cart.values()].map(x => ({ dishId: x.dish.id, quantity: x.qty }));
  let bill;
  try { bill = (await api('/api/coupons/apply', { method: 'POST', body: JSON.stringify({ items, couponCode: coupon || undefined }) })).bill; }
  catch (e) { coupon = ''; bill = (await api('/api/coupons/apply', { method: 'POST', body: JSON.stringify({ items }) })).bill; toast(e.message); }
  sheet(`<h2>🛒 Tumhara Cart</h2>
    ${bill.lines.map(l => `<div class="row"><span>${l.name} × ${l.quantity}</span><b>₹${l.price * l.quantity}</b></div>`).join('')}
    <input id="couponIn" placeholder="Coupon code (PARCEL50 try karo)" value="${coupon}">
    <button class="ghost" onclick="applyCoupon()">Coupon Lagao</button>
    <div class="row"><span>Subtotal</span><span>₹${bill.subtotal}</span></div>
    <div class="row"><span>Delivery</span><span>${bill.delivery_fee ? '₹' + bill.delivery_fee : 'FREE 🎉'}</span></div>
    <div class="row"><span>Taxes (5%)</span><span>₹${bill.taxes}</span></div>
    ${bill.discount ? `<div class="row" style="color:#1b8a3c"><span>Discount (${bill.coupon})</span><span>−₹${bill.discount}</span></div>` : ''}
    <div class="row total"><span>Total</span><span>₹${bill.total}</span></div>
    <h3 style="margin-top:14px">Delivery address</h3>
    <textarea id="addr" rows="2" placeholder="Ghar ka address, Indore"></textarea>
    <h3 style="margin-top:10px">Payment</h3>
    <div class="pay">${[['cod','💵 COD'],['upi','📱 UPI'],['card','💳 Card']].map(([v, l]) =>
      `<button class="${payment === v ? 'active' : ''}" onclick="setPay('${v}')">${l}</button>`).join('')}</div>
    <div class="demo">Demo payment: UPI/Card abhi app ke andar hi complete hota hai. Real launch par Razorpay lagega.</div>
    <button class="cta" onclick="placeOrder()">Order Karo · ₹${bill.total}</button>`);
}
window.setPay = v => { payment = v; showCart(); };
window.applyCoupon = () => { coupon = $('#couponIn').value.trim().toUpperCase(); showCart(); };
window.placeOrder = async () => {
  if (!token) { closeSheet(); return showLogin(); }
  try {
    const items = [...cart.values()].map(x => ({ dishId: x.dish.id, quantity: x.qty }));
    const { order } = await api('/api/orders', { method: 'POST', body: JSON.stringify({ items, couponCode: coupon || undefined, paymentMethod: payment, address: $('#addr').value }) });
    cart.clear(); coupon = ''; renderCartBar();
    showTracking(order);
  } catch (e) { toast(e.message); }
};
const STATUS_LABEL = { placed:'Order placed ✅', accepted:'Restaurant ne accept kiya 👨‍🍳', preparing:'Khana ban raha hai 🍳',
  ready:'Ready hai, rider aa raha hai 📦', picked_up:'Rider nikal gaya 🛵', delivered:'Delivered 🎉',
  rejected:'Restaurant ne reject kar diya ❌', cancelled:'Order cancelled 🚫' };
const STAGE = { placed:0, accepted:1, preparing:2, ready:3, picked_up:4, delivered:5 };
function showTracking(o) {
  const steps = ['Order placed ✅','Restaurant ne accept kiya 👨‍🍳','Khana ban raha hai 🍳','Ready — rider pickup karega 📦','Rider nikal gaya 🛵','Delivered 🎉'];
  const draw = cur => {
    const stage = STAGE[cur.status] ?? -1;
    sheet(`<h2>🛵 Live Tracking</h2>
    <p><b>Order #${cur.id}</b> · ${cur.restaurant_name} · ₹${cur.total} · ${cur.payment.toUpperCase()}</p>
    <p class="meta">${STATUS_LABEL[cur.status] || cur.status}${cur.rider_name ? ' · Rider: <b>' + cur.rider_name + '</b> 🛵' : ''}</p>
    ${['rejected','cancelled'].includes(cur.status)
      ? '<div class="demo">Ye order aage nahi badhega. Doosra restaurant try karo.</div>'
      : `<div class="timeline">${steps.map((x, i) => `<div class="${i <= stage ? 'done' : ''}">${x}</div>`).join('')}</div>
         <p class="meta">Status restaurant/rider panel se live update hota hai.</p>`}
    <button class="cta" onclick="closeSheet();showOrders()">Orders Dekho</button>`);
  };
  draw(o);
  const iv = setInterval(async () => {
    if ($('#sheet').classList.contains('hidden')) return clearInterval(iv);
    try { const { order } = await api('/api/orders/' + o.id); draw(order);
      if (['delivered','rejected','cancelled'].includes(order.status)) clearInterval(iv);
    } catch { clearInterval(iv); }
  }, 4000);
}
window.trackOrder = async id => { const { order } = await api('/api/orders/' + id); showTracking(order); };
window.showOrders = async () => {
  if (!token) return showLogin();
  const { orders } = await api('/api/orders');
  $('#view').innerHTML = '<h2 class="sec">🧾 Mere Orders</h2><button class="ghost" style="margin-bottom:12px" onclick="showOrders()">↻ Status Refresh Karo</button>' + (orders.length ? orders.map(o => `
    <div class="card"><h3>${o.restaurant_name}</h3>
    <div class="meta">Order #${o.id} · ${new Date(o.created_at).toLocaleString('en-IN')} · <b>${STATUS_LABEL[o.status] || o.status}</b>${o.rider_name ? ' · Rider: ' + o.rider_name : ''}</div>
    <div class="meta">${o.items.map(i => `${i.name} × ${i.quantity}`).join(', ')}</div>
    <div class="row total"><span>Total (${o.payment.toUpperCase()})</span><span>₹${o.total}</span></div>
    <button class="ghost" onclick="trackOrder(${o.id})">🛵 Live Track Karo</button>
    ${['placed','accepted'].includes(o.status) ? `<button class="ghost" onclick="cancelOrder(${o.id})">Cancel Order</button>` : ''}</div>`).join('')
    : '<div class="empty">Abhi koi order nahi.<br>Home se kuch tasty order karo 😋</div>');
};
window.cancelOrder = async id => { await api(`/api/orders/${id}/cancel`, { method: 'POST' }); toast('Order cancel ho gaya'); showOrders(); };

async function showOffers() {
  const { coupons } = await api('/api/coupons');
  $('#view').innerHTML = '<h2 class="sec">🎁 Offers & Coupons</h2>' + coupons.map(c => `
    <div class="coupon"><h3>${c.code}</h3><p>${c.description} · Min order ₹${c.min}</p>
    <button class="addbtn" style="margin-top:8px" onclick="coupon='${c.code}';toast('${c.code} cart me lag jayega');showCart()">Use Karo</button></div>`).join('');
}
function showFav() {
  const list = restaurants.filter(r => favourites.has(r.id));
  $('#view').innerHTML = '<h2 class="sec">❤️ Favourites</h2>' + (list.length ? list.map(restCard).join('') : '<div class="empty">Koi favourite nahi.<br>Restaurant par 🤍 dabao</div>');
}

// Login (OTP demo mode)
window.showLogin = () => sheet(`<h2>📱 OTP Login</h2>
  <div class="demo"><b>Demo mode:</b> SMS provider abhi connected nahi hai, OTP screen par hi dikhega. Real launch par SMS aayega.</div>
  <input id="ph" inputmode="numeric" maxlength="10" placeholder="10 digit mobile number">
  <button class="cta" onclick="reqOtp()">OTP Bhejo</button><div id="otpBox"></div>`);
window.reqOtp = async () => {
  try {
    const j = await api('/api/auth/request-otp', { method: 'POST', body: JSON.stringify({ phone: $('#ph').value }) });
    $('#otpBox').innerHTML = `<div class="demo">Demo OTP: <b style="font-size:20px">${j.demoOtp}</b></div>
      <input id="otp" inputmode="numeric" maxlength="6" placeholder="OTP daalo">
      <button class="cta" onclick="verifyOtp()">Verify & Login</button>`;
  } catch (e) { toast(e.message); }
};
window.verifyOtp = async () => {
  try {
    const j = await api('/api/auth/verify-otp', { method: 'POST', body: JSON.stringify({ phone: $('#ph').value, otp: $('#otp').value }) });
    token = j.token; phone = j.user.phone;
    localStorage.setItem('pw_token', token); localStorage.setItem('pw_phone', phone);
    updateLoginBtn(); closeSheet(); toast('Welcome to Parcelwalaa 🎉'); loadAccount();
  } catch (e) { toast(e.message); }
};
function updateLoginBtn() { $('#loginBtn').textContent = token ? '👤 ' + phone.slice(-4) : 'Login'; }
$('#loginBtn').onclick = () => token ? sheet(`<h2>👤 Account</h2><p>Mobile: ${phone}</p>
  <button class="cta" onclick="closeSheet();showOrders()">Mere Orders</button>
  <button class="ghost" onclick="logout()">Logout</button>`) : showLogin();
window.logout = () => { token = ''; phone = ''; localStorage.clear(); favourites.clear(); updateLoginBtn(); closeSheet(); showHome(); };
async function loadAccount() { if (!token) return; try { favourites = new Set((await api('/api/account')).favourites); } catch { token = ''; updateLoginBtn(); } }

// Parcel AI
$('#aiFab').onclick = () => {
  sheet(`<h2>🤖 Parcel AI</h2><div class="chat" id="chat">
    <div class="msg ai">Namaste! Main Parcel AI hu 🙏 Batao kya khana hai? Jaise: "300 me 2 logo ke liye veg khana" ya "best biryani batao"</div></div>
    <input id="aiIn" placeholder="Parcel AI se poochho…" onkeydown="if(event.key==='Enter')askAI()">
    <button class="cta" onclick="askAI()">Bhejo</button>`);
};
window.askAI = async () => {
  const inp = $('#aiIn'), msg = inp.value.trim(); if (!msg) return;
  const chat = $('#chat');
  chat.innerHTML += `<div class="msg me">${msg.replace(/</g, '&lt;')}</div>`; inp.value = '';
  const j = await api('/api/parcel-ai', { method: 'POST', body: JSON.stringify({ message: msg }) });
  j.dishes.forEach(d => window._dishes[d.id] = d);
  chat.innerHTML += `<div class="msg ai">${j.reply}</div>` + j.dishes.map(d => `
    <div class="dish" style="margin:0"><div><h3>${d.name}</h3><p>${d.restaurant_name}</p><span class="price">₹${d.price}</span></div>
    <button class="addbtn" onclick="addDish(${d.id},1);toast('${d.name} cart me add ho gaya')">ADD +</button></div>`).join('');
  chat.scrollTop = chat.scrollHeight;
};

// Search + categories + tabs
let searchTimer;
$('#search').addEventListener('input', e => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(async () => {
    const q = e.target.value.trim();
    if (!q) return showHome();
    const j = await api('/api/search?q=' + encodeURIComponent(q));
    j.dishes.forEach(d => window._dishes[d.id] = d);
    $('#view').innerHTML = `<h2 class="sec">"${q}" ke results</h2>` + j.restaurants.map(restCard).join('') +
      j.dishes.map(d => `<div class="dish"><div><h3>${d.name}</h3><p>${d.restaurant_name} · ${d.category}</p><span class="price">₹${d.price}</span></div>
        ${d.available === false ? '<span class="meta">Unavailable</span>' : `<button class="addbtn" onclick="addDish(${d.id},1);toast('Cart me add ho gaya')">ADD +</button>`}</div>`).join('') ||
      '<div class="empty">Kuch nahi mila</div>';
  }, 300);
});
$('#cats').innerHTML = CATS.map((c, i) => `<button class="cat ${i === 0 ? 'active' : ''}" onclick="pickCat(this,'${c}')">${c}</button>`).join('');
window.pickCat = async (el, c) => {
  document.querySelectorAll('.cat').forEach(x => x.classList.remove('active')); el.classList.add('active');
  if (c === 'All') return showHome();
  const j = await api('/api/search?q=' + encodeURIComponent(c));
  showHome(j.restaurants.length ? j.restaurants : restaurants.filter(r => r.cuisines.includes(c)));
};
document.querySelectorAll('.bottom button').forEach(b => b.onclick = () => {
  document.querySelectorAll('.bottom button').forEach(x => x.classList.remove('active')); b.classList.add('active');
  ({ home: () => showHome(), offers: showOffers, orders: showOrders, fav: showFav })[b.dataset.tab]();
});

(async () => {
  restaurants = (await api('/api/restaurants')).restaurants;
  await loadAccount(); updateLoginBtn(); showHome(); renderCartBar();
})();
