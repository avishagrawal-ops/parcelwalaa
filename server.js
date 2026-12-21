// Parcelwalaa Launch — single deployable app (frontend + API)
// DATABASE_URL diya to PostgreSQL me users/orders save honge.
// DATABASE_URL nahi diya to seeded in-memory data par pura app chalega (free demo, zero setup).
const express = require('express');
const cors = require('cors');
const path = require('path');
const crypto = require('crypto');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const PORT = process.env.PORT || 3100;

// ---------- Email notifications (har order ka mail) ----------
// Har naya order / delivered / cancelled / rejected par ORDER_NOTIFY_EMAIL par mail jayega.
// Transport priority: 1) Brevo API (BREVO_API_KEY, HTTPS — Render free tier SMTP
// ports block karta hai, isliye ye sabse upar hai)  2) Resend (RESEND_API_KEY)
// 3) SMTP (SMTP_HOST/USER/PASS)  4) FormSubmit zero-setup fallback.
// Mail fail ho jaye to bhi order kabhi nahi rukega — sirf log hoga.
const ORDER_NOTIFY_EMAIL = process.env.ORDER_NOTIFY_EMAIL || 'parcelwalaa@gmail.com';
const APP_BASE_URL = (process.env.APP_BASE_URL || 'https://parcelwalaa.onrender.com').replace(/\/+$/, '');
const MAIL_FROM = process.env.MAIL_FROM || 'Parcelwalaa <onboarding@resend.dev>';

function mailTransportName() {
  if (process.env.BREVO_API_KEY) return 'brevo-api';
  if (process.env.RESEND_API_KEY) return 'resend';
  if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) return 'smtp';
  return 'formsubmit';
}
// Brevo sender: MAIL_FROM / SMTP_FROM se plain email nikalo ("Naam <email>" format bhi chalega).
// Resend wala default onboarding address Brevo par verified nahi hota, isliye use skip karo.
function brevoSenderEmail() {
  for (const v of [process.env.MAIL_FROM, process.env.SMTP_FROM]) {
    if (!v) continue;
    const m = String(v).match(/<([^>]+)>/) || String(v).match(/[\w.+-]+@[\w-]+\.[\w.]+/);
    const email = m && (m[1] || m[0]);
    if (email && !email.includes('onboarding@resend.dev')) return email;
  }
  return 'avish.agrawal@medicaps.ac.in';
}
async function fetchWithTimeout(url, options, ms = 10000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try { return await fetch(url, { ...options, signal: ctrl.signal }); }
  finally { clearTimeout(t); }
}
// Kabhi throw nahi karta — hamesha {ok, transport, to, detail} return karta hai.
async function sendMail(subject, text) {
  const transport = mailTransportName();
  const to = ORDER_NOTIFY_EMAIL;
  try {
    if (transport === 'brevo-api') {
      const html = '<pre style="font-family:monospace;white-space:pre-wrap">' +
        text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') + '</pre>';
      const r = await fetchWithTimeout('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'api-key': process.env.BREVO_API_KEY, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          sender: { email: brevoSenderEmail(), name: 'Parcelwalaa' },
          to: [{ email: to }],
          subject, textContent: text, htmlContent: html,
        }),
      }, 15000);
      const body = await r.text();
      if (!r.ok) throw new Error('Brevo HTTP ' + r.status + ': ' + body.slice(0, 200));
      console.log(`[mail] transport=brevo-api to=${to} subject="${subject}" ok`);
      return { ok: true, transport, to, detail: body.slice(0, 200) };
    }
    if (transport === 'resend') {
      const r = await fetchWithTimeout('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: MAIL_FROM, to: [to], subject, text }),
      });
      const body = await r.text();
      if (!r.ok) throw new Error('Resend HTTP ' + r.status + ': ' + body.slice(0, 200));
      console.log(`[mail] transport=resend to=${to} subject="${subject}" ok`);
      return { ok: true, transport, to, detail: body.slice(0, 200) };
    }
    if (transport === 'smtp') {
      const nodemailer = require('nodemailer');
      const transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT) || 587,
        secure: String(process.env.SMTP_SECURE || '').toLowerCase() === 'true' || Number(process.env.SMTP_PORT) === 465,
        auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
        connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 10000,
      });
      const info = await transporter.sendMail({
        from: process.env.SMTP_FROM || MAIL_FROM, to, subject, text,
      });
      console.log(`[mail] transport=smtp to=${to} subject="${subject}" ok id=${info.messageId || ''}`);
      return { ok: true, transport, to, detail: 'messageId: ' + (info.messageId || '') };
    }
    // FormSubmit zero-setup fallback — pehle mail par inbox me activation link aayega,
    // use ek baar click karne ke baad hi aage ke mail aayenge.
    const r = await fetchWithTimeout('https://formsubmit.co/ajax/' + encodeURIComponent(to), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ _subject: subject, _template: 'table', message: text }),
    });
    const body = await r.text();
    if (!r.ok) throw new Error('FormSubmit HTTP ' + r.status + ': ' + body.slice(0, 200));
    console.log(`[mail] transport=formsubmit to=${to} subject="${subject}" ok response=${body.slice(0, 200)}`);
    return { ok: true, transport, to, detail: body.slice(0, 200) };
  } catch (e) {
    const detail = e.name === 'AbortError' ? 'Mail server ne time par jawab nahi diya (timeout)' : e.message;
    console.error(`[mail] transport=${transport} to=${to} subject="${subject}" FAILED: ${detail}`);
    return { ok: false, transport, to, detail };
  }
}
function orderMailText(order) {
  let items = order.items;
  if (typeof items === 'string') { try { items = JSON.parse(items); } catch { items = []; } }
  const lines = (items || []).map(i => `  - ${i.name} x${i.quantity} @ ₹${i.price} = ₹${i.price * i.quantity}`);
  const when = new Date(order.updated_at || order.created_at || Date.now())
    .toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
  return [
    `Order #${order.id} — ${order.restaurant_name || ('Restaurant ' + order.restaurant_id)}`,
    `Status: ${order.status}`,
    `City: ${(cityById(orderCity(order)) || {}).name || orderCity(order)}`,
    `Time: ${when} (IST)`,
    '',
    'Items:',
    ...(lines.length ? lines : ['  - (items nahi mile)']),
    '',
    `Subtotal: ₹${order.subtotal}`,
    `Delivery fee: ₹${order.delivery_fee}`,
    `Taxes: ₹${order.taxes}`,
    `Discount: -₹${order.discount}${order.coupon ? ' (coupon: ' + order.coupon + ')' : ''}`,
    Number(order.wallet_used) > 0 ? `Wallet used: -₹${order.wallet_used}${order.wallet_refunded ? ' (cancel par refund ho gaya)' : ''}` : null,
    `TOTAL: ₹${order.total}`,
    '',
    `Payment: ${order.payment}`,
    `Customer phone: ${order.phone}`,
    `Address: ${order.address || '(address nahi diya)'}`,
    (order.customer_lat && order.customer_lng) ? `Customer location (map): https://www.google.com/maps?q=${order.customer_lat},${order.customer_lng}` : null,
    order.rider_name ? `Rider: ${order.rider_name}` : null,
    order.external_courier ? `External courier: ${order.external_courier}${order.courier_ref ? ' · Ref: ' + order.courier_ref : ''}${Number(order.courier_fee) > 0 ? ' · Fee: ₹' + order.courier_fee : ''}` : null,
    '',
    `Restaurant panel: ${APP_BASE_URL}/restaurant`,
    `Admin panel: ${APP_BASE_URL}/admin`,
  ].filter(x => x !== null).join('\n');
}
// Fire-and-forget: order flow kabhi mail ka wait nahi karega, fail ho to sirf log.
function notifyOrder(order, event) {
  const subjects = {
    placed: `🍔 Naya Order #${order.id} — ₹${order.total} — ${order.restaurant_name || ''}`,
    delivered: `✅ Order #${order.id} Delivered — ₹${order.total} — ${order.restaurant_name || ''}`,
    cancelled: `❌ Order #${order.id} Cancelled — ₹${order.total} — ${order.restaurant_name || ''}`,
    rejected: `🚫 Order #${order.id} Rejected — ₹${order.total} — ${order.restaurant_name || ''}`,
  };
  const subject = subjects[event];
  if (!subject) return;
  sendMail(subject, orderMailText(order)).catch(e =>
    console.error('[mail] notifyOrder unexpected error:', e.message));
}

// ---------- Seed data (existing lab seed se expand kiya) ----------
// City-wise franchise model: har city ka apna franchise partner + city admin.
// status 'live' = order chalu hai, 'coming_soon' = franchise available hai, jald live hoga.
const CITIES = [
  { id: 'indore', name: 'Indore', state: 'MP', status: 'live', lat: 22.7196, lng: 75.8577, franchise_available: false },
  { id: 'bhopal', name: 'Bhopal', state: 'MP', status: 'live', lat: 23.2599, lng: 77.4126, franchise_available: false },
  { id: 'gwalior', name: 'Gwalior', state: 'MP', status: 'coming_soon', lat: 26.2183, lng: 78.1828, franchise_available: true },
  { id: 'jabalpur', name: 'Jabalpur', state: 'MP', status: 'coming_soon', lat: 23.1815, lng: 79.9864, franchise_available: true },
  { id: 'ujjain', name: 'Ujjain', state: 'MP', status: 'coming_soon', lat: 23.1765, lng: 75.7885, franchise_available: true },
  { id: 'dewas', name: 'Dewas', state: 'MP', status: 'coming_soon', lat: 22.9676, lng: 76.0534, franchise_available: true },
];
const cityById = id => CITIES.find(c => c.id === String(id || '').trim().toLowerCase()) || null;
// City id ya naam dono chalega ('bhopal' / 'Bhopal') — hamesha id return karega, na mile to null.
function normalizeCity(v) {
  const q = String(v || '').trim().toLowerCase();
  if (!q) return null;
  const c = CITIES.find(x => x.id === q || x.name.toLowerCase() === q);
  return c ? c.id : null;
}
const validIndianMobile = phone => /^[6-9]\d{9}$/.test(String(phone||'')) && !/^(\d)\1{9}$/.test(String(phone||''));
function detectAddressCity(address) {
  const t = ' ' + String(address || '').toLowerCase() + ' ';
  if (/\brau\b|pigdamber|medicaps/.test(t)) return 'indore';
  for (const c of CITIES) if (new RegExp('\\b' + c.name.toLowerCase() + '\\b').test(t)) return c.id;
  return null;
}
const ONE_TIME_COUPONS = new Set(['WELCOME60','FIRSTORDER']);
async function usedOneTimeCoupons(phone) {
  const used = new Set();
  if (!phone) return used;
  for (const o of orders) if (o.phone === phone && o.coupon && ONE_TIME_COUPONS.has(String(o.coupon).toUpperCase())
    && !['cancelled','rejected'].includes(o.status)) used.add(String(o.coupon).toUpperCase());
  if (pool) { try {
    const r = await pool.query("SELECT DISTINCT UPPER(coupon) AS coupon FROM pw_orders WHERE phone=$1 AND coupon IS NOT NULL AND status NOT IN ('cancelled','rejected')", [phone]);
    for (const row of r.rows) if (ONE_TIME_COUPONS.has(row.coupon)) used.add(row.coupon);
  } catch(e) { console.error('coupon usage check failed:', e.message); } }
  return used;
}
function validateOrderCity({ restaurant, selectedCity, addressCity, address }) {
  const restCity = (restaurant && restaurant.city) || 'indore';
  const restCityObj = cityById(restCity);
  if (!restCityObj || restCityObj.status !== 'live')
    throw new Error((restCityObj ? restCityObj.name : restCity) + ' me Parcelwalaa abhi live nahi hai — waha se order nahi ho sakta');
  const sel = normalizeCity(selectedCity);
  if (selectedCity && !sel) throw new Error('City sahi chuno');
  if (sel) {
    const selObj = cityById(sel);
    if (selObj.status !== 'live') throw new Error(selObj.name + ' me Parcelwalaa jald aa raha hai — abhi waha checkout band hai');
    if (sel !== restCity) throw new Error('Ye restaurant ' + restCityObj.name + ' ka hai, tumne ' + selObj.name + ' chuna hai. Pehle ' + restCityObj.name + ' city select karo, phir order karo');
  }
  const addrCity = normalizeCity(addressCity) || detectAddressCity(address);
  if (addrCity && addrCity !== restCity) {
    const aObj = cityById(addrCity);
    throw new Error('Delivery address ' + (aObj ? aObj.name : addrCity) + ' ka lag raha hai, restaurant ' + restCityObj.name + ' ka hai — doosri city me delivery nahi hogi. Sahi city/address chuno');
  }
  return restCity;
}
const newDeliveryOtp = () => String(Math.floor(1000 + Math.random() * 9000));
function ensureDeliveryOtp(o) { if (o && !o.delivery_otp) o.delivery_otp = newDeliveryOtp(); return o && o.delivery_otp; }
function verifyDeliveryProof(o, body = {}) {
  ensureDeliveryOtp(o);
  const given = String(body.deliveryOtp ?? body.delivery_otp ?? body.otp ?? '').trim();
  if (!given || given !== String(o.delivery_otp))
    throw new Error('Delivery OTP galat hai — customer ke tracking page par dikh raha 4-digit OTP maango');
  const cod = String(o.payment || 'cod').toLowerCase() === 'cod';
  const collected = body.codCollected === true || body.cod_collected === true || body.codCollected === 'true';
  if (cod && !collected) throw new Error('COD order hai — pehle customer se ₹' + o.total + ' lene ki confirmation do');
  if (cod) { o.cod_collected = true; o.cod_collected_at = new Date().toISOString();
    if (pool) pool.query('UPDATE pw_orders SET cod_collected=true WHERE id=$1',[o.id]).catch(()=>{}); }
}
// ---------- Franchise city catalog (sirf Madhya Pradesh ki launch-worthy cities) ----------
// 128 MP cities: badi/medium cities + saare district HQ + Tier-3 kasbe (25k+ / nagar palika).
// Ordering cities upar wale CITIES (sirf 6) hi hain — ye catalog sirf franchise
// pitch/enquiry ke liye hai. Tier ke hisaab se investment + royalty badalta hai:
// metro ₹2-5 Lakh/5%, medium ₹1-2 Lakh/4%, small ₹50k-1 Lakh/3%.
const FRANCHISE_TIERS = {
  metro:  { tier_label: 'Metro / Badi City', royalty_percent: 5, investment: { min: 200000, max: 500000, label: '₹2 – ₹5 Lakh' } },
  medium: { tier_label: 'Medium City',       royalty_percent: 4, investment: { min: 100000, max: 200000, label: '₹1 – ₹2 Lakh' } },
  small:  { tier_label: 'Chhoti City',       royalty_percent: 3, investment: { min: 50000,  max: 100000, label: '₹50,000 – ₹1 Lakh' } },
};
// [state, { metro: [...], medium: [...], small: [...] }] — naam se slug id banta hai.
// Sirf MP hai (Avish: "city sirf mp ki or sari jo launch hone lyak h" + Tier-3 bhi).
// Tier size par hai: metro = Indore/Bhopal/Jabalpur/Gwalior, medium = 2 lakh+ wali,
// small/Tier-3 = district HQ aur 25k+ kasbe (₹50k–1 Lakh pricing).
const FRANCHISE_CITY_DATA = [
  ['Madhya Pradesh', {
    metro: ['Indore', 'Bhopal', 'Jabalpur', 'Gwalior'],
    medium: ['Ujjain', 'Sagar', 'Dewas', 'Satna', 'Ratlam', 'Rewa', 'Singrauli', 'Katni', 'Burhanpur', 'Khandwa', 'Morena', 'Bhind', 'Chhindwara', 'Guna'],
    small: [
    'Shivpuri', 'Vidisha', 'Chhatarpur', 'Damoh', 'Mandsaur', 'Khargone',
    'Neemuch', 'Pithampur', 'Narmadapuram', 'Itarsi', 'Betul', 'Seoni',
    'Datia', 'Nagda', 'Dhar', 'Sidhi', 'Balaghat', 'Ashoknagar',
    'Tikamgarh', 'Shahdol', 'Sehore', 'Rajgarh', 'Shajapur', 'Raisen',
    'Harda', 'Narsinghpur', 'Mandla', 'Panna', 'Barwani', 'Sendhwa',
    'Jaora', 'Shujalpur', 'Biaora', 'Ganj Basoda', 'Bina', 'Khurai',
    'Pipariya', 'Gadarwara', 'Ashta', 'Sarangpur', 'Raghogarh', 'Mungaoli',
    'Chanderi', 'Sheopur', 'Ambah', 'Sabalgarh', 'Dabra', 'Maihar',
    'Anuppur', 'Burhar', 'Umaria', 'Khajuraho', 'Hatta', 'Sironj',
    'Obedullaganj', 'Budhni', 'Dr. Ambedkar Nagar (Mhow)', 'Sanawad', 'Alirajpur', 'Jhabua',
    'Agar Malwa', 'Dindori', 'Mauganj', 'Niwari', 'Pandhurna', 'Tarana',
    'Badnagar', 'Khachrod', 'Sanwer', 'Berasia', 'Bareli', 'Begumganj',
    'Ichhawar', 'Sohagpur', 'Pachmarhi', 'Multai', 'Sarni', 'Waraseoni',
    'Lakhnadon', 'Sausar', 'Parasia', 'Sihora', 'Kareli', 'Nagod',
    'Kotma', 'Dhanpuri', 'Nowgong', 'Jatara', 'Orchha', 'Rehli',
    'Isagarh', 'Karera', 'Joura', 'Mehgaon', 'Lahar', 'Gohad',
    'Sailana', 'Manasa', 'Kukshi', 'Manawar', 'Petlawad', 'Rajpur',
    'Kasrawad', 'Barwaha', 'Maheshwar', 'Nepanagar', 'Khilchipur', 'Narsinghgarh',
    'Pachore', 'Susner',
    ],
  }],
];
const franchiseSlug = v => String(v || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
// Sirf ye 6 ordering cities catalog me alag status rakhti hain; baki sab franchise ke liye khuli hain.
const FRANCHISE_STATUS_OVERRIDE = { indore: 'live', bhopal: 'live', gwalior: 'coming_soon', jabalpur: 'coming_soon', ujjain: 'coming_soon', dewas: 'coming_soon' };
const FRANCHISE_STATES = FRANCHISE_CITY_DATA.map(([state, tiers]) => ({
  state,
  cities: ['metro', 'medium', 'small'].flatMap(tier => (tiers[tier] || []).map(name => {
    const id = franchiseSlug(name);
    const status = FRANCHISE_STATUS_OVERRIDE[id] || 'franchise_available';
    const t = FRANCHISE_TIERS[tier];
    return { id, name, state, tier, tier_label: t.tier_label, status,
      franchise_available: status !== 'live',
      investment: { ...t.investment }, royalty_percent: t.royalty_percent };
  })),
}));
const FRANCHISE_CITIES = FRANCHISE_STATES.flatMap(g => g.cities);
// id ('gwalior'), slug ('ganj-basoda') ya pura naam ('Ganj Basoda') — teeno chalega.
function franchiseCityByIdOrName(v) {
  const q = franchiseSlug(v);
  if (!q) return null;
  return FRANCHISE_CITIES.find(c => c.id === q || franchiseSlug(c.name) === q) || null;
}
const RESTAURANTS = [
  { id: 1, name: 'Pizza Junction', cuisines: 'Pizza, Italian, Fast Food', rating: 4.6, delivery_mins: 25, distance_km: 2.1, cost_for_two: 299, offer_text: '50% OFF up to ₹120', emoji: '🍕', color: '#ff7a1a', is_open: true, is_busy: false, area: 'Vijay Nagar', lat: 22.7533, lng: 75.8937, pin: '1234' },
  { id: 2, name: 'Biryani House', cuisines: 'Biryani, North Indian, Mughlai', rating: 4.8, delivery_mins: 22, distance_km: 1.8, cost_for_two: 349, offer_text: '40% OFF + Free Delivery', emoji: '🍛', color: '#e65100', is_open: true, is_busy: false, area: 'Palasia', lat: 22.7244, lng: 75.8839, pin: '1234' },
  { id: 3, name: 'Burger Walaa', cuisines: 'Burger, Shakes, Fries', rating: 4.4, delivery_mins: 18, distance_km: 1.2, cost_for_two: 249, offer_text: 'Buy 1 Get 1 Free', emoji: '🍔', color: '#f9a825', is_open: true, is_busy: false, area: 'Scheme 54, Vijay Nagar', lat: 22.7469, lng: 75.887, pin: '1234' },
  { id: 4, name: 'Dragon Wok', cuisines: 'Chinese, Momos, Noodles', rating: 4.5, delivery_mins: 28, distance_km: 3.0, cost_for_two: 399, offer_text: '₹100 OFF above ₹399', emoji: '🥡', color: '#c62828', is_open: true, is_busy: false, area: 'Khajrana', lat: 22.729, lng: 75.911, pin: '1234' },
  { id: 5, name: 'Dosa Plaza', cuisines: 'South Indian, Dosa, Idli', rating: 4.7, delivery_mins: 20, distance_km: 1.5, cost_for_two: 199, offer_text: 'Free Delivery', emoji: '🫓', color: '#2e7d32', is_open: true, is_busy: false, area: 'Bhawarkuan', lat: 22.6942, lng: 75.8686, pin: '1234' },
  { id: 6, name: 'Thali Darbar', cuisines: 'North Indian, Thali, Roti', rating: 4.5, delivery_mins: 30, distance_km: 2.6, cost_for_two: 279, offer_text: '30% OFF up to ₹90', emoji: '🍱', color: '#6a1b9a', is_open: true, is_busy: false, area: 'Rajwada', lat: 22.7179, lng: 75.8545, pin: '1234' },
  { id: 7, name: 'Rolls & Wraps Co.', cuisines: 'Rolls, Kathi, Snacks', rating: 4.3, delivery_mins: 16, distance_km: 0.9, cost_for_two: 179, offer_text: '₹60 OFF above ₹199', emoji: '🌯', color: '#00838f', is_open: true, is_busy: false, area: 'Bengali Square', lat: 22.735, lng: 75.913, pin: '1234' },
  { id: 8, name: 'Sweet Tooth Bakery', cuisines: 'Desserts, Cake, Ice Cream', rating: 4.9, delivery_mins: 24, distance_km: 2.3, cost_for_two: 329, offer_text: 'Free Delivery above ₹249', emoji: '🍰', color: '#ad1457', is_open: true, is_busy: false, area: 'Geeta Bhawan', lat: 22.721, lng: 75.879, pin: '1234' },
  { id: 9, name: 'Healthy Bowl', cuisines: 'Healthy, Salads, Juices', rating: 4.6, delivery_mins: 21, distance_km: 1.9, cost_for_two: 359, offer_text: '20% OFF up to ₹80', emoji: '🥗', color: '#33691e', is_open: true, is_busy: false, area: 'AB Road, LIG', lat: 22.7355, lng: 75.8845, pin: '1234' },
  { id: 10, name: 'Chai Sutta Point', cuisines: 'Chai, Maggi, Snacks', rating: 4.2, delivery_mins: 14, distance_km: 0.7, cost_for_two: 129, offer_text: 'Buy 2 Get 1 Free', emoji: '☕', color: '#4e342e', is_open: true, is_busy: false, area: 'Vijay Nagar', lat: 22.751, lng: 75.8955, pin: '1234' },
  // Bhopal demo restaurants (franchise demo city) — real launch par asli restaurants se badlo
  { id: 11, name: 'Lakeview Biryani Co.', cuisines: 'Biryani, North Indian, Mughlai', rating: 4.7, delivery_mins: 24, distance_km: 2.0, cost_for_two: 349, offer_text: '40% OFF up to ₹100', emoji: '🍛', color: '#e65100', is_open: true, is_busy: false, area: 'MP Nagar', city: 'bhopal', lat: 23.2336, lng: 77.4305, pin: '1234' },
  { id: 12, name: 'Arera Pizza Point', cuisines: 'Pizza, Italian, Fast Food', rating: 4.5, delivery_mins: 26, distance_km: 2.4, cost_for_two: 299, offer_text: '50% OFF up to ₹120', emoji: '🍕', color: '#ff7a1a', is_open: true, is_busy: false, area: 'Arera Colony', city: 'bhopal', lat: 23.2075, lng: 77.4325, pin: '1234' },
  { id: 13, name: 'Kolar Burger Adda', cuisines: 'Burger, Momos, Shakes', rating: 4.4, delivery_mins: 20, distance_km: 1.6, cost_for_two: 229, offer_text: 'Buy 1 Get 1 Free', emoji: '🍔', color: '#f9a825', is_open: true, is_busy: false, area: 'Kolar Road', city: 'bhopal', lat: 23.1835, lng: 77.4185, pin: '1234' },
  // Rau (Indore) REAL restaurants (public sources: restaurant Instagram/Google/Justdial/official sites).
  // Zomato/Swiggy se menu/photo/description copy NAHI. Kuch rates public-confirmed, baki ANDAAZ —
  // README me per-restaurant basis hai; owner se pakka karke admin se badlo.
  { id: 14, name: 'Thaade Gopal Savours', cuisines: 'North Indian, Chinese, Pure Veg', rating: 4.5, delivery_mins: 25, distance_km: 1.2, cost_for_two: 600, offer_text: 'Pure Veg Family Restaurant', emoji: '🍛', color: '#2e7d32', is_open: true, is_busy: false, area: 'AB Road Pigdamber, near Medi-Caps, Rau', city: 'indore', lat: 22.627, lng: 75.798, delivery_fee: 30, min_order: 149, pin: '1234' },
  { id: 15, name: 'Rajput Dhaba & Family Restaurant', cuisines: 'North Indian, Dhaba, Pure Veg', rating: 4.0, delivery_mins: 25, distance_km: 1.5, cost_for_two: 450, offer_text: 'Open 24 Hours', emoji: '🍱', color: '#6a1b9a', is_open: true, is_busy: false, area: 'AB Road Pigdamber, near Medi-Caps, Rau', city: 'indore', lat: 22.622248, lng: 75.802344, delivery_fee: 25, min_order: 149, pin: '1234' },
  { id: 16, name: 'Wanna Puff?', cuisines: 'Cafe, Fast Food, Coffee, Pure Veg', rating: 4.4, delivery_mins: 22, distance_km: 1.4, cost_for_two: 550, offer_text: 'Rooftop Cafe, Jhoomar Ghat', emoji: '☕', color: '#4e342e', is_open: true, is_busy: false, area: 'Jhoomar Ghat, near Hotel Mashal, Rau', city: 'indore', lat: 22.640, lng: 75.812, delivery_fee: 30, min_order: 149, pin: '1234' },
  { id: 17, name: 'Satvik Hotel Restaurant', cuisines: 'North Indian, Indo-Chinese, Pure Veg', rating: 4.3, delivery_mins: 24, distance_km: 1.3, cost_for_two: 400, offer_text: 'Pure Veg + Rooftop', emoji: '🌿', color: '#33691e', is_open: true, is_busy: false, area: 'Pigdamber Nagar, AB Road, Rau', city: 'indore', lat: 22.624, lng: 75.800, delivery_fee: 25, min_order: 149, pin: '1234' },
  { id: 18, name: 'Shree Kripa Midway Restaurant', cuisines: 'Pure Veg, North Indian, Chinese, Fast Food', rating: 4.4, delivery_mins: 26, distance_km: 2.0, cost_for_two: 500, offer_text: 'Highway Pure Veg Stop', emoji: '🍽️', color: '#00838f', is_open: true, is_busy: false, area: 'AB Road Rau Bypass, near Pigdamber Toll Plaza', city: 'indore', lat: 22.618, lng: 75.795, delivery_fee: 30, min_order: 149, pin: '1234' },
  { id: 19, name: 'BBM Sandwiches', cuisines: 'Sandwich, Burger, Momos, Fast Food', rating: 4.4, delivery_mins: 20, distance_km: 1.0, cost_for_two: 299, offer_text: 'Combo ₹249 se shuru', emoji: '🥪', color: '#c62828', is_open: true, is_busy: false, area: 'AB Road Rau, opp. Karnawath Bhojan Prashadi', city: 'indore', lat: 22.6315, lng: 75.805, delivery_fee: 25, min_order: 99, pin: '1234' },
  { id: 20, name: 'The Crush Coffee', cuisines: 'Coffee, Cafe, Sandwich, Pizza', rating: 4.3, delivery_mins: 22, distance_km: 1.6, cost_for_two: 500, offer_text: 'Coffee + Cafe Food', emoji: '☕', color: '#5d4037', is_open: true, is_busy: false, area: 'AB Road Rau, near IPS College', city: 'indore', lat: 22.635, lng: 75.808, delivery_fee: 30, min_order: 149, pin: '1234' },
  { id: 21, name: 'White Crown Cafe', cuisines: 'North Indian, Continental, Asian, Mexican', rating: 4.4, delivery_mins: 28, distance_km: 1.8, cost_for_two: 1000, offer_text: 'Family Cafe, Jhoomar Ghat', emoji: '👑', color: '#37474f', is_open: true, is_busy: false, area: 'Jhoomar Ghat, AB Road, opp. Red Maple Mashal, Rau', city: 'indore', lat: 22.641, lng: 75.814, delivery_fee: 35, min_order: 199, pin: '1234' },
  { id: 22, name: 'Karnawath Bhojan Prashadi', cuisines: 'Thali, North Indian, Pure Veg', rating: 4.4, delivery_mins: 20, distance_km: 1.0, cost_for_two: 250, offer_text: 'Sasti Student Thali', emoji: '🍱', color: '#33691e', is_open: true, is_busy: false, area: 'AB Road, Rau', city: 'indore', lat: 22.631, lng: 75.8045, delivery_fee: 20, min_order: 99, pin: '1234' },
  { id: 23, name: 'Rau Circle Poha Jalebi', cuisines: 'Poha, Jalebi, Nashta, Chai', rating: 4.6, delivery_mins: 15, distance_km: 0.8, cost_for_two: 149, offer_text: 'Free Delivery above ₹149', emoji: '🍽️', color: '#f9a825', is_open: true, is_busy: false, area: 'Rau Circle, Rau', city: 'indore', lat: 22.631, lng: 75.803, delivery_fee: 20, min_order: 79, pin: '1234' },
  // Indore ke mashhoor restaurants — menu/rates humare andaaz hain, Zomato/Swiggy se copy nahi.
  // Asli rates restaurant se pakka karke admin panel se badalne hain.
  { id: 24, name: 'Gurukripa', cuisines: 'North Indian, South Indian, Snacks', rating: 4.6, delivery_mins: 28, distance_km: 3.2, cost_for_two: 349, offer_text: '₹75 OFF above ₹349', emoji: '🍛', color: '#e65100', is_open: true, is_busy: false, area: 'MG Road', city: 'indore', lat: 22.7205, lng: 75.866, delivery_fee: 30, min_order: 149, pin: '1234' },
  { id: 25, name: 'Shree Krishna Gujarati Kadi Fafda', cuisines: 'Gujarati, Fafda, Snacks', rating: 4.7, delivery_mins: 24, distance_km: 2.8, cost_for_two: 199, offer_text: 'Free Delivery above ₹199', emoji: '🍽️', color: '#f9a825', is_open: true, is_busy: false, area: 'Chiman Bagh', city: 'indore', lat: 22.715, lng: 75.856, delivery_fee: 25, min_order: 99, pin: '1234' },
  { id: 26, name: 'Little Monk', cuisines: 'Chinese, Thai, Pan Asian', rating: 4.5, delivery_mins: 30, distance_km: 2.4, cost_for_two: 499, offer_text: '₹100 OFF above ₹499', emoji: '🥡', color: '#c62828', is_open: true, is_busy: false, area: 'Vijay Nagar', city: 'indore', lat: 22.7535, lng: 75.892, delivery_fee: 35, min_order: 199, pin: '1234' },
  { id: 27, name: 'Food Fantasy', cuisines: 'North Indian, Chinese, Continental', rating: 4.4, delivery_mins: 28, distance_km: 2.2, cost_for_two: 449, offer_text: '30% OFF up to ₹120', emoji: '🍽️', color: '#6a1b9a', is_open: true, is_busy: false, area: 'Vijay Nagar', city: 'indore', lat: 22.7515, lng: 75.889, delivery_fee: 30, min_order: 199, pin: '1234' },
  { id: 28, name: 'Noor\'s Kitchen', cuisines: 'North Indian, Mughlai, Biryani', rating: 4.5, delivery_mins: 27, distance_km: 2.3, cost_for_two: 399, offer_text: '40% OFF up to ₹120', emoji: '🍛', color: '#ad1457', is_open: true, is_busy: false, area: 'Vijay Nagar', city: 'indore', lat: 22.7545, lng: 75.8945, delivery_fee: 30, min_order: 149, pin: '1234' },
  { id: 29, name: '54 Praangan', cuisines: 'North Indian, Continental, Cafe', rating: 4.6, delivery_mins: 30, distance_km: 2.6, cost_for_two: 549, offer_text: '₹125 OFF above ₹599', emoji: '🌿', color: '#2e7d32', is_open: true, is_busy: false, area: 'Scheme 54', city: 'indore', lat: 22.746, lng: 75.8875, delivery_fee: 35, min_order: 249, pin: '1234' },
  { id: 30, name: 'Kebabsville', cuisines: 'Kebab, Mughlai, North Indian', rating: 4.6, delivery_mins: 32, distance_km: 2.5, cost_for_two: 599, offer_text: '₹150 OFF above ₹699', emoji: '🍢', color: '#4e342e', is_open: true, is_busy: false, area: 'Vijay Nagar', city: 'indore', lat: 22.7555, lng: 75.896, delivery_fee: 40, min_order: 249, pin: '1234' },
  { id: 31, name: 'Johnny Hot Dog', cuisines: 'Hot Dog, Fast Food, Snacks', rating: 4.7, delivery_mins: 20, distance_km: 2.9, cost_for_two: 199, offer_text: 'Free Delivery above ₹199', emoji: '🌭', color: '#ff7a1a', is_open: true, is_busy: false, area: 'Chappan Dukan', city: 'indore', lat: 22.724, lng: 75.883, delivery_fee: 25, min_order: 99, pin: '1234' },
  { id: 32, name: 'Vijay Chaat House', cuisines: 'Chaat, Snacks, Street Food', rating: 4.6, delivery_mins: 20, distance_km: 2.9, cost_for_two: 179, offer_text: '₹40 OFF above ₹179', emoji: '🍽️', color: '#00838f', is_open: true, is_busy: false, area: 'Chappan Dukan', city: 'indore', lat: 22.7245, lng: 75.8835, delivery_fee: 25, min_order: 79, pin: '1234' },
  { id: 33, name: 'Joshi Dahi Bada House', cuisines: 'Dahi Bada, Chaat, Snacks', rating: 4.8, delivery_mins: 20, distance_km: 2.9, cost_for_two: 149, offer_text: 'Free Delivery above ₹149', emoji: '🥣', color: '#33691e', is_open: true, is_busy: false, area: 'Chappan Dukan', city: 'indore', lat: 22.7235, lng: 75.8825, delivery_fee: 25, min_order: 79, pin: '1234' },
  // Indore restaurants — Avish ki bheji list (naam/rating/cuisine/cost/time usi se);
  // menu dishes cuisine-template se, rates cost ke hisaab se ANDAAZ — owner se pakka karke admin se badlo.
  // Bade chains (McDonald's/Domino's/KFC/Burger King/Pizza Hut/Subway/Starbucks) franchise permission ke karan NAHI jode.
  { id: 34, name: 'Biryani By Kilo', cuisines: 'Biryani, Hyderabadi, Kebab, North Indian', rating: 4.3, delivery_mins: 55, distance_km: 1.2, cost_for_two: 500, offer_text: 'Free Delivery above ₹299', emoji: '🍛', color: '#e65100', is_open: true, is_busy: false, area: 'Vijay Nagar', city: 'indore', lat: 22.7466, lng: 75.8866, delivery_fee: 30, min_order: 149, pin: '1234' },
  { id: 35, name: 'Apna Sweets', cuisines: 'North Indian, Street Food, South Indian, Mithai', rating: 4.5, delivery_mins: 20, distance_km: 2.5, cost_for_two: 300, offer_text: '₹50 OFF above ₹299', emoji: '🍬', color: '#ad1457', is_open: true, is_busy: false, area: 'Vijay Nagar', city: 'indore', lat: 22.7578, lng: 75.8898, delivery_fee: 25, min_order: 99, pin: '1234' },
  { id: 36, name: 'Suffa Restaurant', cuisines: 'North Indian, Chinese, Kebab, Mughlai', rating: 4.2, delivery_mins: 25, distance_km: 3.8, cost_for_two: 400, offer_text: '30% OFF up to ₹100', emoji: '🍢', color: '#4e342e', is_open: true, is_busy: false, area: 'Khajrana', city: 'indore', lat: 22.7306, lng: 75.9110, delivery_fee: 25, min_order: 149, pin: '1234' },
  { id: 37, name: 'Hummus And Chips', cuisines: 'Lebanese, Healthy, Wraps', rating: 4.3, delivery_mins: 35, distance_km: 1.6, cost_for_two: 400, offer_text: 'Parcelwalaa Special Offer', emoji: '🥙', color: '#33691e', is_open: true, is_busy: false, area: 'Palasia', city: 'indore', lat: 22.7224, lng: 75.8872, delivery_fee: 25, min_order: 149, pin: '1234' },
  { id: 38, name: 'Dutt Guru Kripa', cuisines: 'North Indian, Chinese, Fast Food', rating: 4.4, delivery_mins: 30, distance_km: 2.9, cost_for_two: 700, offer_text: 'Free Delivery above ₹299', emoji: '🍛', color: '#6a1b9a', is_open: true, is_busy: false, area: 'Geeta Bhawan', city: 'indore', lat: 22.7162, lng: 75.8854, delivery_fee: 40, min_order: 199, pin: '1234' },
  { id: 39, name: 'Saju Chef\'s Biryani', cuisines: 'Biryani, North Indian, Mughlai', rating: 4.3, delivery_mins: 30, distance_km: 4.2, cost_for_two: 300, offer_text: '₹50 OFF above ₹299', emoji: '🍛', color: '#e65100', is_open: true, is_busy: false, area: 'Bhawarkuan', city: 'indore', lat: 22.7004, lng: 75.8642, delivery_fee: 25, min_order: 99, pin: '1234' },
  { id: 40, name: 'Shree Nakoda Dham Bhojnalay', cuisines: 'North Indian, Thali, Pure Veg', rating: 4.5, delivery_mins: 20, distance_km: 2.0, cost_for_two: 200, offer_text: '30% OFF up to ₹100', emoji: '🍱', color: '#2e7d32', is_open: true, is_busy: false, area: 'Rajwada', city: 'indore', lat: 22.7212, lng: 75.8534, delivery_fee: 20, min_order: 79, pin: '1234' },
  { id: 41, name: 'Tik Tik Tikka', cuisines: 'North Indian, Rolls, Chinese', rating: 4.1, delivery_mins: 30, distance_km: 3.3, cost_for_two: 400, offer_text: 'Parcelwalaa Special Offer', emoji: '🌯', color: '#00838f', is_open: true, is_busy: false, area: 'Vijay Nagar', city: 'indore', lat: 22.7530, lng: 75.8946, delivery_fee: 25, min_order: 149, pin: '1234' },
  { id: 42, name: 'Hotel Apna Avenue', cuisines: 'North Indian, South Indian, Chinese, Fast Food', rating: 4.4, delivery_mins: 25, distance_km: 4.6, cost_for_two: 800, offer_text: 'Free Delivery above ₹299', emoji: '🍛', color: '#6a1b9a', is_open: true, is_busy: false, area: 'AB Road, LIG', city: 'indore', lat: 22.7328, lng: 75.8898, delivery_fee: 40, min_order: 199, pin: '1234' },
  { id: 43, name: '99 Rotiwala', cuisines: 'North Indian, Chinese, Kebab, Biryani', rating: 4.1, delivery_mins: 35, distance_km: 2.4, cost_for_two: 300, offer_text: '₹50 OFF above ₹299', emoji: '🍛', color: '#6a1b9a', is_open: true, is_busy: false, area: 'Bengali Square', city: 'indore', lat: 22.7286, lng: 75.9066, delivery_fee: 25, min_order: 99, pin: '1234' },
  { id: 44, name: 'Rajhans Dal Bafle', cuisines: 'Dal Bafle, North Indian, Malwa Special', rating: 4.5, delivery_mins: 20, distance_km: 3.7, cost_for_two: 400, offer_text: '30% OFF up to ₹100', emoji: '🍽️', color: '#f9a825', is_open: true, is_busy: false, area: 'Rajwada', city: 'indore', lat: 22.7228, lng: 75.8518, delivery_fee: 25, min_order: 149, pin: '1234' },
  { id: 45, name: 'JMB', cuisines: 'Mithai, North Indian, Chinese, Street Food', rating: 4.6, delivery_mins: 25, distance_km: 1.5, cost_for_two: 300, offer_text: 'Parcelwalaa Special Offer', emoji: '🍬', color: '#ad1457', is_open: true, is_busy: false, area: 'Chappan Dukan', city: 'indore', lat: 22.7256, lng: 75.8830, delivery_fee: 25, min_order: 99, pin: '1234' },
  { id: 46, name: 'MBA Thaliwalaa', cuisines: 'Thali, North Indian, Chinese, Waffle', rating: 4.1, delivery_mins: 30, distance_km: 2.8, cost_for_two: 300, offer_text: 'Free Delivery above ₹299', emoji: '🍱', color: '#2e7d32', is_open: true, is_busy: false, area: 'Vijay Nagar', city: 'indore', lat: 22.7514, lng: 75.8962, delivery_fee: 25, min_order: 99, pin: '1234' },
  { id: 47, name: 'Nafees Restaurant', cuisines: 'North Indian, Mughlai, Chinese, Kebab, Biryani', rating: 4.4, delivery_mins: 35, distance_km: 4.1, cost_for_two: 800, offer_text: '₹50 OFF above ₹299', emoji: '🍢', color: '#4e342e', is_open: true, is_busy: false, area: 'Palasia', city: 'indore', lat: 22.7192, lng: 75.8904, delivery_fee: 40, min_order: 199, pin: '1234' },
  { id: 48, name: 'Shreemaya Celebration', cuisines: 'North Indian, South Indian, Chinese, Continental', rating: 4.5, delivery_mins: 40, distance_km: 1.9, cost_for_two: 700, offer_text: '30% OFF up to ₹100', emoji: '🍛', color: '#6a1b9a', is_open: true, is_busy: false, area: 'AB Road, LIG', city: 'indore', lat: 22.7424, lng: 75.8802, delivery_fee: 40, min_order: 199, pin: '1234' },
  { id: 49, name: 'Burger Farm', cuisines: 'Burger, Fast Food, Beverages', rating: 4.4, delivery_mins: 25, distance_km: 3.2, cost_for_two: 300, offer_text: 'Parcelwalaa Special Offer', emoji: '🍔', color: '#ff7a1a', is_open: true, is_busy: false, area: 'Vijay Nagar', city: 'indore', lat: 22.7562, lng: 75.8914, delivery_fee: 25, min_order: 99, pin: '1234' },
  { id: 50, name: 'Pishori Restaurant', cuisines: 'North Indian, Mughlai, Kebab, Biryani, Chinese', rating: 4.3, delivery_mins: 25, distance_km: 4.5, cost_for_two: 800, offer_text: 'Free Delivery above ₹299', emoji: '🍢', color: '#4e342e', is_open: true, is_busy: false, area: 'Geeta Bhawan', city: 'indore', lat: 22.7210, lng: 75.8806, delivery_fee: 40, min_order: 199, pin: '1234' },
  { id: 51, name: 'Om Namkeen', cuisines: 'Namkeen, Street Food, Snacks', rating: 4.6, delivery_mins: 20, distance_km: 2.3, cost_for_two: 200, offer_text: '₹50 OFF above ₹299', emoji: '🍽️', color: '#c62828', is_open: true, is_busy: false, area: 'Chappan Dukan', city: 'indore', lat: 22.7208, lng: 75.8878, delivery_fee: 20, min_order: 79, pin: '1234' },
  { id: 52, name: 'Ravi Alpahar', cuisines: 'Street Food, Fast Food, Mithai', rating: 4.4, delivery_mins: 15, distance_km: 3.6, cost_for_two: 300, offer_text: '30% OFF up to ₹100', emoji: '🍽️', color: '#c62828', is_open: true, is_busy: false, area: 'Rajwada', city: 'indore', lat: 22.7116, lng: 75.8486, delivery_fee: 25, min_order: 99, pin: '1234' },
  { id: 53, name: 'Tea Bar Pocket Cafe', cuisines: 'Tea, Cafe, Burger, Sandwich, Momos', rating: 4.3, delivery_mins: 30, distance_km: 1.4, cost_for_two: 300, offer_text: 'Parcelwalaa Special Offer', emoji: '☕', color: '#5d4037', is_open: true, is_busy: false, area: 'Palasia', city: 'indore', lat: 22.7288, lng: 75.8808, delivery_fee: 25, min_order: 99, pin: '1234' },
  { id: 54, name: 'Mahadev Restaurant', cuisines: 'North Indian, Chinese, Street Food', rating: 4.4, delivery_mins: 15, distance_km: 2.7, cost_for_two: 300, offer_text: 'Free Delivery above ₹299', emoji: '🍛', color: '#6a1b9a', is_open: true, is_busy: false, area: 'Bhawarkuan', city: 'indore', lat: 22.6956, lng: 75.8690, delivery_fee: 25, min_order: 99, pin: '1234' },
  { id: 55, name: 'Bapu Ki Kutia', cuisines: 'North Indian, Street Food, Thali', rating: 4.2, delivery_mins: 30, distance_km: 4.0, cost_for_two: 800, offer_text: '₹50 OFF above ₹299', emoji: '🍛', color: '#6a1b9a', is_open: true, is_busy: false, area: 'Geeta Bhawan', city: 'indore', lat: 22.7194, lng: 75.8822, delivery_fee: 40, min_order: 199, pin: '1234' },
  { id: 56, name: 'Rasgulla House', cuisines: 'Mithai, Bengali Sweets', rating: 4.6, delivery_mins: 25, distance_km: 1.8, cost_for_two: 80, offer_text: '30% OFF up to ₹100', emoji: '🍬', color: '#ad1457', is_open: true, is_busy: false, area: 'Rajwada', city: 'indore', lat: 22.7132, lng: 75.8614, delivery_fee: 20, min_order: 79, pin: '1234' },
  { id: 57, name: 'RollsKing', cuisines: 'Rolls, Wraps, Fast Food', rating: 4.4, delivery_mins: 25, distance_km: 3.1, cost_for_two: 300, offer_text: 'Parcelwalaa Special Offer', emoji: '🌯', color: '#00838f', is_open: true, is_busy: false, area: 'Vijay Nagar', city: 'indore', lat: 22.7594, lng: 75.8882, delivery_fee: 25, min_order: 99, pin: '1234' },
  { id: 58, name: 'Rajkamal Dal Bafle', cuisines: 'Dal Bafle, North Indian', rating: 4.3, delivery_mins: 20, distance_km: 4.4, cost_for_two: 200, offer_text: 'Free Delivery above ₹299', emoji: '🍽️', color: '#f9a825', is_open: true, is_busy: false, area: 'Rajwada', city: 'indore', lat: 22.7212, lng: 75.8534, delivery_fee: 20, min_order: 79, pin: '1234' },
  { id: 59, name: 'Maharaja Kachori Corner', cuisines: 'Kachori, Street Food, Snacks', rating: 4.3, delivery_mins: 20, distance_km: 2.2, cost_for_two: 80, offer_text: '₹50 OFF above ₹299', emoji: '🍽️', color: '#c62828', is_open: true, is_busy: false, area: 'Chappan Dukan', city: 'indore', lat: 22.7240, lng: 75.8846, delivery_fee: 20, min_order: 79, pin: '1234' },
  { id: 60, name: 'Chai Thikana', cuisines: 'Tea, Coffee, Sandwich, Fast Food', rating: 4.5, delivery_mins: 20, distance_km: 3.5, cost_for_two: 200, offer_text: '30% OFF up to ₹100', emoji: '☕', color: '#5d4037', is_open: true, is_busy: false, area: 'Palasia', city: 'indore', lat: 22.7208, lng: 75.8888, delivery_fee: 20, min_order: 79, pin: '1234' },
  { id: 61, name: 'Agrawal Sweets', cuisines: 'Mithai, Desserts, Namkeen', rating: 4.4, delivery_mins: 15, distance_km: 1.3, cost_for_two: 200, offer_text: 'Parcelwalaa Special Offer', emoji: '🍬', color: '#ad1457', is_open: true, is_busy: false, area: 'Rajwada', city: 'indore', lat: 22.7116, lng: 75.8486, delivery_fee: 20, min_order: 79, pin: '1234' },
  { id: 62, name: 'Guru Ji Khalsa Dhaba', cuisines: 'North Indian, Chinese, Dhaba', rating: 4.1, delivery_mins: 25, distance_km: 2.6, cost_for_two: 200, offer_text: 'Free Delivery above ₹299', emoji: '🍛', color: '#6a1b9a', is_open: true, is_busy: false, area: 'Bhawarkuan', city: 'indore', lat: 22.6988, lng: 75.8658, delivery_fee: 20, min_order: 79, pin: '1234' },
  { id: 63, name: 'DB Chinese', cuisines: 'Chinese, South Indian, Fast Food', rating: 4.2, delivery_mins: 25, distance_km: 3.9, cost_for_two: 200, offer_text: '₹50 OFF above ₹299', emoji: '🥡', color: '#c62828', is_open: true, is_busy: false, area: 'Bengali Square', city: 'indore', lat: 22.7366, lng: 75.9130, delivery_fee: 20, min_order: 79, pin: '1234' },
  { id: 64, name: 'Hatims Kebabs And Biryani Corner', cuisines: 'Kebab, Biryani, Shawarma, North Indian', rating: 4.2, delivery_mins: 25, distance_km: 1.7, cost_for_two: 300, offer_text: '30% OFF up to ₹100', emoji: '🍢', color: '#4e342e', is_open: true, is_busy: false, area: 'Khajrana', city: 'indore', lat: 22.7274, lng: 75.9142, delivery_fee: 25, min_order: 99, pin: '1234' },
  { id: 65, name: 'Behrouz Biryani', cuisines: 'Biryani, Kebab, North Indian', rating: 4.4, delivery_mins: 30, distance_km: 3.0, cost_for_two: 600, offer_text: 'Parcelwalaa Special Offer', emoji: '🍛', color: '#e65100', is_open: true, is_busy: false, area: 'Vijay Nagar', city: 'indore', lat: 22.7482, lng: 75.8994, delivery_fee: 30, min_order: 199, pin: '1234' },
  { id: 66, name: 'Indian Coffee House', cuisines: 'South Indian, North Indian, Chinese, Coffee', rating: 4.4, delivery_mins: 20, distance_km: 4.3, cost_for_two: 400, offer_text: 'Free Delivery above ₹299', emoji: '🫓', color: '#2e7d32', is_open: true, is_busy: false, area: 'MG Road', city: 'indore', lat: 22.7274, lng: 75.8612, delivery_fee: 25, min_order: 149, pin: '1234' },
  { id: 67, name: 'Chai Sutta Bar', cuisines: 'Tea, Coffee, Pizza, Fast Food, Snacks', rating: 4.0, delivery_mins: 20, distance_km: 2.1, cost_for_two: 300, offer_text: '₹50 OFF above ₹299', emoji: '☕', color: '#5d4037', is_open: true, is_busy: false, area: 'Vijay Nagar', city: 'indore', lat: 22.7562, lng: 75.8914, delivery_fee: 25, min_order: 99, pin: '1234' },
  { id: 68, name: 'Shreemaya Restaurant', cuisines: 'North Indian, Mughlai, Chinese, Continental', rating: 4.6, delivery_mins: 40, distance_km: 3.4, cost_for_two: 1000, offer_text: '30% OFF up to ₹100', emoji: '🍛', color: '#6a1b9a', is_open: true, is_busy: false, area: 'AB Road, LIG', city: 'indore', lat: 22.7360, lng: 75.8866, delivery_fee: 40, min_order: 199, pin: '1234' },
  { id: 69, name: 'Natural Ice Cream', cuisines: 'Ice Cream, Desserts', rating: 4.6, delivery_mins: 15, distance_km: 1.2, cost_for_two: 200, offer_text: 'Parcelwalaa Special Offer', emoji: '🍨', color: '#00838f', is_open: true, is_busy: false, area: 'Palasia', city: 'indore', lat: 22.7208, lng: 75.8888, delivery_fee: 20, min_order: 79, pin: '1234' },
  { id: 70, name: 'Martino\'z Pizza', cuisines: 'Pizza, Fast Food, Mexican', rating: 4.3, delivery_mins: 25, distance_km: 2.5, cost_for_two: 400, offer_text: 'Free Delivery above ₹299', emoji: '🍕', color: '#ff7a1a', is_open: true, is_busy: false, area: 'Vijay Nagar', city: 'indore', lat: 22.7466, lng: 75.8866, delivery_fee: 25, min_order: 149, pin: '1234' },
  { id: 71, name: 'Nafees Bakers', cuisines: 'Bakery, Cake, Pizza, Sandwich, Burger', rating: 4.6, delivery_mins: 25, distance_km: 3.8, cost_for_two: 400, offer_text: '₹50 OFF above ₹299', emoji: '🎂', color: '#ad1457', is_open: true, is_busy: false, area: 'Palasia', city: 'indore', lat: 22.7288, lng: 75.8808, delivery_fee: 25, min_order: 149, pin: '1234' },
  { id: 72, name: 'Cafe Udipi', cuisines: 'South Indian, Dosa, Idli, Coffee', rating: 4.4, delivery_mins: 25, distance_km: 1.6, cost_for_two: 400, offer_text: '30% OFF up to ₹100', emoji: '🫓', color: '#2e7d32', is_open: true, is_busy: false, area: 'Geeta Bhawan', city: 'indore', lat: 22.7226, lng: 75.8790, delivery_fee: 25, min_order: 149, pin: '1234' },
  { id: 73, name: 'Dal Bati Surma', cuisines: 'Dal Bati, Rajasthani, North Indian', rating: 4.2, delivery_mins: 25, distance_km: 2.9, cost_for_two: 500, offer_text: 'Parcelwalaa Special Offer', emoji: '🍽️', color: '#f9a825', is_open: true, is_busy: false, area: 'Rajwada', city: 'indore', lat: 22.7164, lng: 75.8582, delivery_fee: 30, min_order: 149, pin: '1234' },
];
// Purane (Indore) restaurants ko city field do — naye wale apni city khud laate hain.
for (const r of RESTAURANTS) { if (!r.city) r.city = 'indore';
  if (r.delivery_fee === undefined) r.delivery_fee = 25;
  if (r.min_order === undefined) r.min_order = 0;
  if (r.disabled === undefined) r.disabled = false; }
const DISHES = [
  [1,1,'Margherita Pizza','Cheesy classic pizza, fresh basil','Pizza',199,1,1],[2,1,'Paneer Tikka Pizza','Smoky paneer, capsicum, onion','Pizza',299,1,1],
  [3,1,'Garlic Breadsticks','Buttery, herbed, cheesy dip','Pizza',149,1,0],[4,1,'Farmhouse Pizza','Loaded veggies, mozzarella','Pizza',349,1,0],
  [5,2,'Chicken Biryani','Dum biryani with raita','Biryani',249,0,1],[6,2,'Veg Biryani','Subz dum biryani, mirchi salan','Biryani',179,1,0],
  [7,2,'Mutton Biryani','Slow-cooked mutton, saffron rice','Biryani',349,0,1],[8,2,'Paneer Butter Masala','Creamy tomato gravy','North Indian',229,1,0],
  [9,3,'Cheese Burger','Crispy patty, cheese, secret sauce','Burger',129,1,1],[10,3,'Chicken Burger','Grilled chicken, garlic mayo','Burger',159,0,0],
  [11,3,'Peri Peri Fries','Spicy fries, cheese dip','Burger',99,1,0],[12,3,'KitKat Shake','Thick chocolate shake','Burger',149,1,1],
  [13,4,'Hakka Noodles','Wok tossed noodles, veggies','Chinese',169,1,0],[14,4,'Steamed Momos','8 pc, spicy chutney','Chinese',119,1,1],
  [15,4,'Chilli Chicken','Dry, spicy, capsicum','Chinese',259,0,1],[16,4,'Fried Rice','Smoky wok rice','Chinese',159,1,0],
  [17,5,'Masala Dosa','Crispy dosa, sambar, chutney','South Indian',109,1,1],[18,5,'Idli Sambar','Soft idli, hot sambar','South Indian',79,1,0],
  [19,5,'Onion Uttapam','Thick, crispy edges','South Indian',129,1,0],[20,5,'Filter Coffee','Strong, frothy','South Indian',49,1,1],
  [21,6,'Special Thali','Dal, 2 sabzi, roti, rice, sweet','North Indian',249,1,1],[22,6,'Dal Tadka + Jeera Rice','Ghee tadka','North Indian',179,1,0],
  [23,6,'Butter Chicken','Old Delhi style','North Indian',299,0,1],[24,6,'Tandoori Roti (2)','Clay oven fresh','North Indian',49,1,0],
  [25,7,'Paneer Kathi Roll','Mint chutney, onion','Rolls',139,1,1],[26,7,'Chicken Tikka Roll','Smoky, juicy','Rolls',169,0,1],
  [27,7,'Egg Roll','Double egg, tangy sauce','Rolls',99,0,0],
  [28,8,'Choco Truffle Cake','500g, eggless option','Desserts',449,1,1],[29,8,'Gulab Jamun (4)','Warm, soft','Desserts',99,1,0],
  [30,8,'Brownie + Ice Cream','Sizzling style','Desserts',179,1,1],
  [31,9,'Quinoa Buddha Bowl','Veggies, tahini','Healthy',279,1,1],[32,9,'Grilled Chicken Salad','Protein loaded','Healthy',249,0,0],
  [33,9,'ABC Juice','Apple beetroot carrot','Healthy',119,1,0],
  [34,10,'Masala Chai','Kadak, adrak wali','Chai',39,1,1],[35,10,'Cheese Maggi','Cheesy, masaledar','Snacks',89,1,1],
  [36,10,'Veg Sandwich','Grilled, mint mayo','Snacks',79,1,0],
  [37,11,'Bhopal Chicken Biryani','Dum biryani, raita ke saath','Biryani',259,0,1],[38,11,'Veg Dum Biryani','Subz biryani, mirchi salan','Biryani',189,1,0],
  [39,11,'Paneer Butter Masala','Creamy tomato gravy','North Indian',239,1,1],[40,11,'Butter Naan (2)','Tandoor fresh, butter laga','North Indian',69,1,0],
  [41,12,'Margherita Pizza','Cheesy classic, fresh basil','Pizza',199,1,1],[42,12,'Farmhouse Pizza','Loaded veggies, mozzarella','Pizza',349,1,0],
  [43,12,'Garlic Breadsticks','Buttery, cheesy dip','Pizza',149,1,0],[44,12,'White Sauce Pasta','Creamy, herbs wala','Pizza',219,1,1],
  [45,13,'Cheese Burger','Crispy patty, secret sauce','Burger',129,1,1],[46,13,'Chicken Burger','Grilled chicken, garlic mayo','Burger',169,0,0],
  [47,13,'Steamed Momos','8 pc, spicy chutney','Chinese',119,1,1],[48,13,'Cold Coffee','Thick, chocolate drizzle','Burger',129,1,0],
  // Rau + Indore mashhoor restaurants ke dishes — rates ANDAAZ hain, owner se pakka karke admin se badlo
  [49,14,'Paneer Butter Masala','Creamy tomato gravy, pure veg','North Indian',280,1,1], [50,14,'Dal Makhani','Slow cooked makkhan dal','North Indian',240,1,1], [51,14,'Hakka Noodles','Wok tossed veg noodles','Chinese',190,1,0], [52,14,'Veg Biryani','Dum style, raita ke saath','Biryani',210,1,0], [53,14,'Butter Naan (2)','Tandoor fresh','North Indian',80,1,0],
  [54,15,'Paneer Butter Masala','Dhaba style creamy gravy','North Indian',170,1,1], [55,15,'Chole Paneer','Chole-paneer masala','North Indian',140,1,1], [56,15,'Paneer Tikka Masala','Smoky paneer, masala gravy','North Indian',180,1,1], [57,15,'Paneer Tikka','Tandoori starter','Starters',200,1,1], [58,15,'Crunchy Veg','Crispy Chinese starter','Chinese',140,1,0],
  [59,16,'Bombay Kaccha Sandwich','Mumbai style sandwich','Sandwich',155,1,1], [60,16,'Chilli Cheese Paneer Sandwich','Teekha cheese-paneer','Sandwich',155,1,1], [61,16,'Margherita Pizza (12 inch)','Cheesy classic pizza','Pizza',375,1,1], [62,16,'Four Cheese Pizza (12 inch)','Cheese loaded pizza','Pizza',600,1,0], [63,16,'Spicy Malai Maggi','Malai masala maggi','Maggi',155,1,1],
  [64,17,'Satvik Special Thali','Dal, sabzi, roti, rice, sweet','Thali',220,1,1], [65,17,'Paneer Butter Masala','Pure veg creamy gravy','North Indian',240,1,1], [66,17,'Dal Tadka','Ghee tadka','North Indian',180,1,0], [67,17,'Hakka Noodles','Indo-Chinese noodles','Chinese',170,1,0], [68,17,'Veg Fried Rice','Wok tossed rice','Chinese',170,1,0],
  [69,18,'Pure Veg Thali','Dal, sabzi, roti, rice','Thali',220,1,1], [70,18,'Veg Biryani','Raita salad ke saath','Biryani',210,1,1], [71,18,'Paneer Curry','Paneer masala gravy','North Indian',260,1,1], [72,18,'Veg Hakka Noodles','Chinese noodles','Chinese',180,1,0], [73,18,'Gulab Jamun with Ice Cream','Garam gulab jamun, vanilla scoop','Desserts',140,1,1],
  [74,19,'BBM Four Treats Combo','Indori Masala Sandwich + Veg Fry Momos + Aloo Tikki Burger + Cold Coffee','Combo',249,1,1], [75,19,'Indori Masala Sandwich + Aloo Tikki Burger Combo','Do item combo','Combo',109,1,1], [76,19,'Sandwich + Aloo Tikki Burger + Cold Drink Combo','Teen item combo','Combo',139,1,1], [77,19,'Tandoori Sandwich + Cold Coffee','Sandwich ke saath cold coffee','Combo',111,1,1], [78,19,'Jumbo Loaded Sandwich','Bada loaded sandwich','Sandwich',139,1,1],
  [79,20,'Veg Burger','Cafe style burger','Burger',69,1,1], [80,20,'Cold Coffee','Thandi cold coffee','Coffee',99,1,1], [81,20,'Hakka Noodles','Wok noodles','Chinese',99,1,0], [82,20,'Double Cheese Pizza','Cheese loaded pizza','Pizza',149,1,1], [83,20,'Cheese Chutney Sandwich','Cheese mint chutney','Sandwich',99,1,1],
  [84,21,'Paneer Lababdar','Rich tomato-cashew gravy','North Indian',320,1,1], [85,21,'Butter Garlic Naan (2)','Garlic butter naan','North Indian',110,1,1], [86,21,'Dal Makhani','Creamy slow dal','North Indian',280,1,0], [87,21,'White Sauce Pasta','Continental pasta','Continental',320,1,0], [88,21,'Veg Hakka Noodles','Asian style noodles','Asian',260,1,0],
  [89,22,'Bhojan Thali','2 sabzi, dal, kadhi, 5 roti, rice, sweet, salad, achar','Thali',154,1,1], [90,22,'Mini Thali','Chhoti thali','Thali',65,1,1], [91,22,'Kadhi with Rice','Kadhi chawal','Thali',45,1,0], [92,22,'Dal with Rice','Dal chawal','Thali',60,1,0], [93,22,'Dal Fry','Tadka dal','North Indian',25,1,0],
  [94,23,'Indori Poha','Halka, sev-anaar upar','Nashta',50,1,1], [95,23,'Jalebi (100g)','Garam, kurkuri','Nashta',60,1,1], [96,23,'Poha Jalebi Combo','Indore wala nashta','Nashta',99,1,1], [97,23,'Sabudana Khichdi','Moongfali wali','Nashta',70,1,0], [98,23,'Masala Chai','Kadak adrak chai','Chai',30,1,0],
  [99,24,'Paneer Butter Masala','Creamy gravy','North Indian',280,1,1], [100,24,'Dal Makhani','Makkhan wali dal','North Indian',240,1,1], [101,24,'Masala Dosa','Crispy dosa','South Indian',140,1,0], [102,24,'Chole Bhature','Fule bhature','North Indian',160,1,1], [103,24,'Butter Naan (2)','Tandoor fresh','North Indian',80,1,0],
  [104,25,'Kadi Fafda','Gujarati special','Gujarati',90,1,1], [105,25,'Fafda Jalebi','Subah ka nashta','Gujarati',120,1,1], [106,25,'Khaman Dhokla','Halka, soft','Gujarati',70,1,0], [107,25,'Gujarati Thali','Puri, sabzi, dal, chaas','Gujarati',220,1,1], [108,25,'Masala Chai','Kadak chai','Chai',40,1,0],
  [109,26,'Hakka Noodles','Wok tossed noodles','Chinese',220,1,1], [110,26,'Chilli Paneer','Dry spicy','Chinese',280,1,1], [111,26,'Steamed Momos (8)','Spicy chutney','Chinese',160,1,0], [112,26,'Thai Green Curry','Coconut curry, rice','Thai',320,1,1], [113,26,'Veg Fried Rice','Smoky wok rice','Chinese',210,1,0],
  [114,27,'Paneer Tikka','Tandoori starter','North Indian',260,1,1], [115,27,'Dal Makhani','Creamy dal','North Indian',230,1,0], [116,27,'Veg Hakka Noodles','Wok noodles','Chinese',190,1,0], [117,27,'White Sauce Pasta','Creamy pasta','Continental',250,1,1], [118,27,'Butter Naan (2)','Tandoor fresh','North Indian',80,1,0],
  [119,28,'Chicken Biryani','Dum biryani, raita','Biryani',280,0,1], [120,28,'Butter Chicken','Creamy masala','North Indian',340,0,1], [121,28,'Paneer Butter Masala','Creamy gravy','North Indian',270,1,0], [122,28,'Chicken Tikka','Smoky starter','Mughlai',300,0,1], [123,28,'Roomali Roti (2)','Patli roti','North Indian',60,1,0],
  [124,29,'Paneer Butter Masala','Creamy gravy','North Indian',320,1,1], [125,29,'Dal Makhani','Slow cooked dal','North Indian',280,1,1], [126,29,'Alfredo Pasta','White sauce pasta','Continental',320,1,0], [127,29,'Veg Biryani','Dum biryani','Biryani',260,1,0], [128,29,'Butter Naan (2)','Tandoor fresh','North Indian',90,1,0],
  [129,30,'Chicken Seekh Kebab','Tandoori kebab','Kebab',320,0,1], [130,30,'Paneer Tikka Kebab','Smoky paneer','Kebab',300,1,1], [131,30,'Mutton Galouti Kebab','Munh me ghulne wala','Kebab',420,0,1], [132,30,'Butter Chicken','Creamy masala','North Indian',360,0,0], [133,30,'Roomali Roti (2)','Patli roti','North Indian',70,1,0],
  [134,31,'Veg Hot Dog','Chappan style hot dog','Fast Food',90,1,1], [135,31,'Cheese Hot Dog','Cheese loaded','Fast Food',120,1,1], [136,31,'Egg Hot Dog','Anda wala hot dog','Fast Food',100,0,0], [137,31,'Masala Fries','Chatpate fries','Fast Food',80,1,0], [138,31,'Cold Drink (250ml)','Thandi','Fast Food',40,1,0],
  [139,32,'Pani Puri (6)','Teekha-meetha pani','Chaat',60,1,1], [140,32,'Aloo Tikki Chaat','Dahi, chutney, sev','Chaat',80,1,1], [141,32,'Samosa Chaat','Samosa, chole, dahi','Chaat',90,1,0], [142,32,'Bhel Puri','Chatpati bhel','Chaat',70,1,0], [143,32,'Dahi Puri (6)','Dahi sev puri','Chaat',80,1,1],
  [144,33,'Dahi Bada','Naram bada, meethi dahi','Chaat',60,1,1], [145,33,'Dahi Bada Special','Sev-anaar upar','Chaat',80,1,1], [146,33,'Aloo Tikki','Kurkuri tikki','Chaat',70,1,0], [147,33,'Pani Puri (6)','Teekha pani','Chaat',60,1,0], [148,33,'Sweet Lassi','Gadhi lassi','Chaat',70,1,0],
  // Indore 40 restaurants ke dishes (cuisine template, rates andaaz)
  [149,34,'Chicken Dum Biryani','Dum biryani, raita ke saath','Biryani',260,0,1], [150,34,'Veg Biryani','Subz dum biryani','Biryani',200,1,0], [151,34,'Paneer Butter Masala','Creamy gravy','North Indian',240,1,1], [152,34,'Chicken Seekh Kebab','Tandoori kebab','Kebab',275,0,1],
  [153,35,'Special Thali','Dal, sabzi, roti, rice, sweet','North Indian',165,1,1], [154,35,'Paneer Butter Masala','Creamy gravy','North Indian',150,1,1], [155,35,'Masala Dosa','Crispy dosa, sambar','South Indian',110,1,0], [156,35,'Gulab Jamun (4)','Garam, naram','Mithai',70,1,1],
  [157,36,'Butter Chicken','Creamy Mughlai masala','North Indian',230,0,1], [158,36,'Chicken Biryani','Dum biryani, raita','Biryani',200,0,1], [159,36,'Paneer Tikka','Smoky tandoori starter','Kebab',190,1,1], [160,36,'Roomali Roti (2)','Patli roti','North Indian',60,1,0],
  [161,37,'Hummus with Pita','Classic hummus, pita bread','Lebanese',180,1,1], [162,37,'Falafel Wrap','Falafel, tahini, salad','Lebanese',170,1,1], [163,37,'Peri Peri Chips','Crispy masala chips','Lebanese',100,1,0], [164,37,'Greek Salad Bowl','Fresh salad, feta','Healthy',160,1,0],
  [165,38,'Paneer Butter Masala','Creamy tomato gravy','North Indian',350,1,1], [166,38,'Dal Makhani','Makkhan wali slow dal','North Indian',300,1,1], [167,38,'Veg Biryani','Dum biryani, raita','Biryani',300,1,0], [168,38,'Butter Naan (2)','Tandoor fresh','North Indian',120,1,0],
  [169,39,'Chicken Dum Biryani','Dum biryani, raita ke saath','Biryani',160,0,1], [170,39,'Veg Biryani','Subz dum biryani','Biryani',120,1,0], [171,39,'Paneer Butter Masala','Creamy gravy','North Indian',140,1,1], [172,39,'Chicken Seekh Kebab','Tandoori kebab','Kebab',165,0,1],
  [173,40,'Special Thali','Dal, 2 sabzi, roti, rice, sweet','Thali',115,1,1], [174,40,'Regular Thali','Dal, sabzi, roti, rice','Thali',90,1,1], [175,40,'Dal Tadka + Jeera Rice','Ghee tadka','North Indian',80,1,0], [176,40,'Butter Roti (4)','Tawa fresh','Thali',35,1,0],
  [177,41,'Paneer Tikka Roll','Mint chutney, onion','Rolls',170,1,1], [178,41,'Chicken Tikka Roll','Smoky juicy roll','Rolls',190,0,1], [179,41,'Egg Roll','Double egg roll','Rolls',130,0,0], [180,41,'Hakka Noodles','Wok tossed noodles','Chinese',160,1,0],
  [181,42,'Paneer Butter Masala','Creamy tomato gravy','North Indian',400,1,1], [182,42,'Dal Makhani','Makkhan wali slow dal','North Indian',340,1,1], [183,42,'Veg Biryani','Dum biryani, raita','Biryani',340,1,0], [184,42,'Butter Naan (2)','Tandoor fresh','North Indian',140,1,0],
  [185,43,'Paneer Butter Masala','Creamy tomato gravy','North Indian',150,1,1], [186,43,'Dal Makhani','Makkhan wali slow dal','North Indian',130,1,1], [187,43,'Veg Biryani','Dum biryani, raita','Biryani',130,1,0], [188,43,'Butter Naan (2)','Tandoor fresh','North Indian',50,1,0],
  [189,44,'Dal Bafle Thali','Dal, bafle, ladoo, chaas','Malwa Special',220,1,1], [190,44,'Dal Bati Thali','Dal, bati, churma','Rajasthani',200,1,1], [191,44,'Masala Bafle (2)','Ghee me doobe bafle','Malwa Special',120,1,0], [192,44,'Sweet Lassi','Gadhi lassi','Beverages',90,1,0],
  [193,45,'Special Thali','Dal, sabzi, roti, rice, sweet','North Indian',165,1,1], [194,45,'Paneer Butter Masala','Creamy gravy','North Indian',150,1,1], [195,45,'Masala Dosa','Crispy dosa, sambar','South Indian',110,1,0], [196,45,'Gulab Jamun (4)','Garam, naram','Mithai',70,1,1],
  [197,46,'Special Thali','Dal, 2 sabzi, roti, rice, sweet','Thali',170,1,1], [198,46,'Regular Thali','Dal, sabzi, roti, rice','Thali',135,1,1], [199,46,'Dal Tadka + Jeera Rice','Ghee tadka','North Indian',120,1,0], [200,46,'Butter Roti (4)','Tawa fresh','Thali',50,1,0],
  [201,47,'Butter Chicken','Creamy Mughlai masala','North Indian',460,0,1], [202,47,'Chicken Biryani','Dum biryani, raita','Biryani',400,0,1], [203,47,'Paneer Tikka','Smoky tandoori starter','Kebab',380,1,1], [204,47,'Roomali Roti (2)','Patli roti','North Indian',120,1,0],
  [205,48,'Paneer Butter Masala','Creamy tomato gravy','North Indian',350,1,1], [206,48,'Dal Makhani','Makkhan wali slow dal','North Indian',300,1,1], [207,48,'Veg Biryani','Dum biryani, raita','Biryani',300,1,0], [208,48,'Butter Naan (2)','Tandoor fresh','North Indian',120,1,0],
  [209,49,'Cheese Burger','Crispy patty, cheese sauce','Burger',120,1,1], [210,49,'Veg Crunch Burger','Crunchy veg patty','Burger',100,1,1], [211,49,'Peri Peri Fries','Masala fries','Burger',80,1,0], [212,49,'Cold Coffee','Thick cold coffee','Beverages',100,1,0],
  [213,50,'Butter Chicken','Creamy Mughlai masala','North Indian',460,0,1], [214,50,'Chicken Biryani','Dum biryani, raita','Biryani',400,0,1], [215,50,'Paneer Tikka','Smoky tandoori starter','Kebab',380,1,1], [216,50,'Roomali Roti (2)','Patli roti','North Indian',120,1,0],
  [217,51,'Pani Puri (6)','Teekha-meetha pani','Street Food',55,1,1], [218,51,'Aloo Tikki Chaat','Dahi chutney sev','Street Food',70,1,1], [219,51,'Samosa Chaat','Samosa chole dahi','Street Food',70,1,0], [220,51,'Bhel Puri','Chatpati bhel','Street Food',55,1,0],
  [221,52,'Pani Puri (6)','Teekha-meetha pani','Street Food',80,1,1], [222,52,'Aloo Tikki Chaat','Dahi chutney sev','Street Food',105,1,1], [223,52,'Samosa Chaat','Samosa chole dahi','Street Food',105,1,0], [224,52,'Bhel Puri','Chatpati bhel','Street Food',80,1,0],
  [225,53,'Masala Chai','Kadak adrak chai','Tea',50,1,1], [226,53,'Cold Coffee','Thick cold coffee','Coffee',110,1,1], [227,53,'Veg Sandwich','Grilled mint sandwich','Sandwich',105,1,1], [228,53,'Cheese Maggi','Cheesy masala maggi','Snacks',100,1,0],
  [229,54,'Paneer Butter Masala','Creamy tomato gravy','North Indian',150,1,1], [230,54,'Dal Makhani','Makkhan wali slow dal','North Indian',130,1,1], [231,54,'Veg Biryani','Dum biryani, raita','Biryani',130,1,0], [232,54,'Butter Naan (2)','Tandoor fresh','North Indian',50,1,0],
  [233,55,'Paneer Butter Masala','Creamy tomato gravy','North Indian',400,1,1], [234,55,'Dal Makhani','Makkhan wali slow dal','North Indian',340,1,1], [235,55,'Veg Biryani','Dum biryani, raita','Biryani',340,1,0], [236,55,'Butter Naan (2)','Tandoor fresh','North Indian',140,1,0],
  [237,56,'Rasgulla (4)','Naram Bengali rasgulla','Mithai',35,1,1], [238,56,'Gulab Jamun (4)','Garam gulab jamun','Mithai',35,1,1], [239,56,'Kaju Katli (250g)','Premium kaju katli','Mithai',90,1,1], [240,56,'Namkeen Mix (250g)','Chatpata namkeen','Namkeen',35,1,0],
  [241,57,'Paneer Tikka Roll','Mint chutney, onion','Rolls',130,1,1], [242,57,'Chicken Tikka Roll','Smoky juicy roll','Rolls',140,0,1], [243,57,'Egg Roll','Double egg roll','Rolls',100,0,0], [244,57,'Hakka Noodles','Wok tossed noodles','Chinese',120,1,0],
  [245,58,'Dal Bafle Thali','Dal, bafle, ladoo, chaas','Malwa Special',110,1,1], [246,58,'Dal Bati Thali','Dal, bati, churma','Rajasthani',100,1,1], [247,58,'Masala Bafle (2)','Ghee me doobe bafle','Malwa Special',60,1,0], [248,58,'Sweet Lassi','Gadhi lassi','Beverages',45,1,0],
  [249,59,'Pani Puri (6)','Teekha-meetha pani','Street Food',30,1,1], [250,59,'Aloo Tikki Chaat','Dahi chutney sev','Street Food',30,1,1], [251,59,'Samosa Chaat','Samosa chole dahi','Street Food',30,1,0], [252,59,'Bhel Puri','Chatpati bhel','Street Food',30,1,0],
  [253,60,'Masala Chai','Kadak adrak chai','Tea',35,1,1], [254,60,'Cold Coffee','Thick cold coffee','Coffee',75,1,1], [255,60,'Veg Sandwich','Grilled mint sandwich','Sandwich',70,1,1], [256,60,'Cheese Maggi','Cheesy masala maggi','Snacks',65,1,0],
  [257,61,'Rasgulla (4)','Naram Bengali rasgulla','Mithai',90,1,1], [258,61,'Gulab Jamun (4)','Garam gulab jamun','Mithai',85,1,1], [259,61,'Kaju Katli (250g)','Premium kaju katli','Mithai',220,1,1], [260,61,'Namkeen Mix (250g)','Chatpata namkeen','Namkeen',90,1,0],
  [261,62,'Paneer Butter Masala','Creamy tomato gravy','North Indian',100,1,1], [262,62,'Dal Makhani','Makkhan wali slow dal','North Indian',85,1,1], [263,62,'Veg Biryani','Dum biryani, raita','Biryani',85,1,0], [264,62,'Butter Naan (2)','Tandoor fresh','North Indian',35,1,0],
  [265,63,'Hakka Noodles','Wok tossed noodles','Chinese',85,1,1], [266,63,'Steamed Momos (8)','Spicy chutney','Chinese',75,1,1], [267,63,'Chilli Paneer','Dry spicy paneer','Chinese',105,1,1], [268,63,'Veg Fried Rice','Smoky wok rice','Chinese',80,1,0],
  [269,64,'Chicken Seekh Kebab','Tandoori kebab','Kebab',160,0,1], [270,64,'Chicken Biryani','Dum biryani raita','Biryani',150,0,1], [271,64,'Chicken Shawarma Roll','Garlic sauce roll','Rolls',120,0,1], [272,64,'Paneer Tikka','Smoky paneer starter','Kebab',140,1,0],
  [273,65,'Chicken Dum Biryani','Dum biryani, raita ke saath','Biryani',315,0,1], [274,65,'Veg Biryani','Subz dum biryani','Biryani',240,1,0], [275,65,'Paneer Butter Masala','Creamy gravy','North Indian',285,1,1], [276,65,'Chicken Seekh Kebab','Tandoori kebab','Kebab',330,0,1],
  [277,66,'Masala Dosa','Crispy dosa sambar chutney','South Indian',150,1,1], [278,66,'Idli Sambar','Soft idli hot sambar','South Indian',110,1,1], [279,66,'Onion Uttapam','Thick crispy uttapam','South Indian',140,1,0], [280,66,'Filter Coffee','Strong frothy coffee','South Indian',70,1,1],
  [281,67,'Masala Chai','Kadak adrak chai','Tea',50,1,1], [282,67,'Cold Coffee','Thick cold coffee','Coffee',110,1,1], [283,67,'Veg Sandwich','Grilled mint sandwich','Sandwich',105,1,1], [284,67,'Cheese Maggi','Cheesy masala maggi','Snacks',100,1,0],
  [285,68,'Paneer Butter Masala','Creamy tomato gravy','North Indian',500,1,1], [286,68,'Dal Makhani','Makkhan wali slow dal','North Indian',425,1,1], [287,68,'Veg Biryani','Dum biryani, raita','Biryani',425,1,0], [288,68,'Butter Naan (2)','Tandoor fresh','North Indian',175,1,0],
  [289,69,'Tender Coconut Ice Cream','Natural flavour scoop','Ice Cream',90,1,1], [290,69,'Sitaphal Ice Cream','Seasonal sitaphal','Ice Cream',90,1,1], [291,69,'Mango Ice Cream','Alphonso mango','Ice Cream',90,1,0], [292,69,'Chikoo Ice Cream','Natural chikoo','Ice Cream',85,1,0],
  [293,70,'Margherita Pizza','Cheesy classic pizza','Pizza',190,1,1], [294,70,'Farmhouse Pizza','Loaded veggies','Pizza',270,1,1], [295,70,'Garlic Breadsticks','Buttery cheesy dip','Pizza',140,1,0], [296,70,'White Sauce Pasta','Creamy pasta','Pizza',190,1,0],
  [297,71,'Choco Truffle Cake (500g)','Eggless option available','Bakery',400,1,1], [298,71,'Veg Burger','Bakery fresh burger','Fast Food',120,1,1], [299,71,'Grilled Sandwich','Cheese veg sandwich','Sandwich',130,1,1], [300,71,'Chocolate Pastry','Fresh pastry','Bakery',100,1,0],
  [301,72,'Masala Dosa','Crispy dosa sambar chutney','South Indian',150,1,1], [302,72,'Idli Sambar','Soft idli hot sambar','South Indian',110,1,1], [303,72,'Onion Uttapam','Thick crispy uttapam','South Indian',140,1,0], [304,72,'Filter Coffee','Strong frothy coffee','South Indian',70,1,1],
  [305,73,'Dal Bafle Thali','Dal, bafle, ladoo, chaas','Malwa Special',275,1,1], [306,73,'Dal Bati Thali','Dal, bati, churma','Rajasthani',250,1,1], [307,73,'Masala Bafle (2)','Ghee me doobe bafle','Malwa Special',150,1,0], [308,73,'Sweet Lassi','Gadhi lassi','Beverages',110,1,0],
].map(([id, restaurant_id, name, description, category, price, is_veg, is_bestseller]) =>
  ({ id, restaurant_id, name, description, category, price, is_veg: !!is_veg, is_bestseller: !!is_bestseller, available: true,
    rating: +(4.1 + ((id * 37) % 9) / 10).toFixed(1), rating_count: 40 + ((id * 53) % 460) }));

const RIDERS = [
  { id: 1, name: 'Ramesh Kumar', phone: '9811111111', vehicle: 'Bike · MP09 AB 1234', is_online: true, pin: '1111' },
  { id: 2, name: 'Suresh Yadav', phone: '9822222222', vehicle: 'Scooter · MP09 CD 5678', is_online: true, pin: '2222' },
  { id: 3, name: 'Amit Singh', phone: '9833333333', vehicle: 'Bike · MP09 EF 9012', is_online: true, pin: '3333' },
  { id: 4, name: 'Vikram Patel', phone: '9844444444', vehicle: 'Bike · MP04 GH 3456', is_online: true, city: 'bhopal', pin: '4444' },
];
for (const r of RIDERS) { if (!r.city) r.city = 'indore'; if (r.disabled === undefined) r.disabled = false; }
const RIDER_PAY_PER_ORDER = 30;
const COUPONS = {
  PARCEL50: { code: 'PARCEL50', description: '50% OFF up to ₹120', type: 'percent', value: 50, max: 120, min: 149, auto: true },
  FREEDEL: { code: 'FREEDEL', description: 'Free delivery', type: 'free_delivery', value: 0, max: null, min: 199, auto: true },
  FIRSTORDER: { code: 'FIRSTORDER', description: '₹100 OFF on first order', type: 'flat', value: 100, max: 100, min: 299, auto: true },
  WELCOME60: { code: 'WELCOME60', description: '60% OFF up to ₹150', type: 'percent', value: 60, max: 150, min: 199, auto: true },
};

for (const c of Object.values(COUPONS)) { if (c.active === undefined) c.active = true; if (c.auto === undefined) c.auto = true; }
// Generic customization add-ons (apne khud ke, kisi company se copy nahi)
const ADDONS = [
  { id:'extra_cheese', name:'Extra Cheese', price:40 }, { id:'extra_paneer', name:'Extra Paneer', price:60 },
  { id:'extra_butter', name:'Extra Butter', price:20 }, { id:'extra_sauce', name:'Extra Sauce / Chutney', price:20 },
  { id:'extra_onion', name:'Extra Pyaaz', price:15 }, { id:'jain', name:'Jain (bina pyaaz-lahsun)', price:0 },
  { id:'less_spicy', name:'Kam Teekha', price:0 }, { id:'more_spicy', name:'Zyada Teekha', price:0 },
];
const addonById = id => ADDONS.find(a=>a.id===id);
function dishAddons(d){ return ADDONS.filter(a=> a.id!=='extra_paneer' || d.is_veg).map(a=>({...a})); }
const pubDish = d => ({...d, addons:dishAddons(d)});
const supportTickets=[]; let supportSeq=0;

// ---------- Optional PostgreSQL persistence ----------
let pool = null, dbMode = 'in-memory (demo)';
if (process.env.DATABASE_URL) {
  try {
    const { Pool } = require('pg');
    pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: /localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL) ? false : { rejectUnauthorized: false } });
    pool.query(`CREATE TABLE IF NOT EXISTS pw_users(phone TEXT PRIMARY KEY, name TEXT, created_at TIMESTAMPTZ DEFAULT now());
      CREATE TABLE IF NOT EXISTS pw_orders(id SERIAL PRIMARY KEY, phone TEXT, restaurant_id INT, items JSONB, subtotal NUMERIC, delivery_fee NUMERIC, taxes NUMERIC, discount NUMERIC, total NUMERIC, coupon TEXT, payment TEXT, address TEXT, status TEXT, created_at TIMESTAMPTZ DEFAULT now()); ALTER TABLE pw_orders ADD COLUMN IF NOT EXISTS rider_id INT; ALTER TABLE pw_orders ADD COLUMN IF NOT EXISTS rider_name TEXT; ALTER TABLE pw_orders ADD COLUMN IF NOT EXISTS customer_lat DOUBLE PRECISION; ALTER TABLE pw_orders ADD COLUMN IF NOT EXISTS customer_lng DOUBLE PRECISION; ALTER TABLE pw_orders ADD COLUMN IF NOT EXISTS rider_lat DOUBLE PRECISION; ALTER TABLE pw_orders ADD COLUMN IF NOT EXISTS rider_lng DOUBLE PRECISION; ALTER TABLE pw_orders ADD COLUMN IF NOT EXISTS rider_loc_at TIMESTAMPTZ; ALTER TABLE pw_users ADD COLUMN IF NOT EXISTS wallet NUMERIC DEFAULT 0; ALTER TABLE pw_users ADD COLUMN IF NOT EXISTS referral_code TEXT; ALTER TABLE pw_users ADD COLUMN IF NOT EXISTS referred_by TEXT; ALTER TABLE pw_orders ADD COLUMN IF NOT EXISTS wallet_used NUMERIC DEFAULT 0; ALTER TABLE pw_orders ADD COLUMN IF NOT EXISTS city TEXT DEFAULT 'indore'; ALTER TABLE pw_orders ADD COLUMN IF NOT EXISTS external_courier TEXT; ALTER TABLE pw_orders ADD COLUMN IF NOT EXISTS courier_ref TEXT; ALTER TABLE pw_orders ADD COLUMN IF NOT EXISTS courier_fee NUMERIC; ALTER TABLE pw_orders ADD COLUMN IF NOT EXISTS external_courier_at TIMESTAMPTZ; ALTER TABLE pw_orders ADD COLUMN IF NOT EXISTS tip NUMERIC DEFAULT 0; ALTER TABLE pw_orders ADD COLUMN IF NOT EXISTS instructions TEXT; ALTER TABLE pw_orders ADD COLUMN IF NOT EXISTS delivery_otp TEXT; ALTER TABLE pw_orders ADD COLUMN IF NOT EXISTS cod_collected BOOLEAN DEFAULT false; ALTER TABLE pw_orders ADD COLUMN IF NOT EXISTS no_contact BOOLEAN DEFAULT false;
      CREATE TABLE IF NOT EXISTS pw_franchise_enquiries(id SERIAL PRIMARY KEY, name TEXT, phone TEXT, city TEXT, budget TEXT, message TEXT, city_tier TEXT, status TEXT DEFAULT 'new', created_at TIMESTAMPTZ DEFAULT now()); ALTER TABLE pw_franchise_enquiries ADD COLUMN IF NOT EXISTS city_tier TEXT; ALTER TABLE pw_franchise_enquiries ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'new'; CREATE TABLE IF NOT EXISTS pw_admin_state(key TEXT PRIMARY KEY, data JSONB, updated_at TIMESTAMPTZ DEFAULT now());`)
      .then(async () => { dbMode = 'PostgreSQL'; console.log('PostgreSQL connected'); await loadAdminState(); })
      .catch(e => { console.error('PG init failed, in-memory fallback:', e.message); pool = null; });
  } catch (e) { console.error('pg load failed:', e.message); pool = null; }
}

// ---------- In-memory state ----------
const otps = new Map();       // phone -> {code, expires, attempts}
const sessions = new Map();   // token -> phone
const users = new Map();      // phone -> {phone, name, favourites:Set}
let orders = []; let orderSeq = 0;
let franchiseEnquiries = []; let enquirySeq = 0; // memory copy; DATABASE_URL hai to pw_franchise_enquiries me bhi save hota hai
const cityAdminSessions = new Map(); // token -> cityId (city admin sirf apni city dekh sakta hai)
// ⚠️ DEMO PINs — franchise bechne se pehle har city ka PIN badalna hai!
// Env se bhi badal sakte ho: CITY_ADMIN_PIN_INDORE, CITY_ADMIN_PIN_BHOPAL, aise hi har city.
const CITY_ADMIN_PINS = { indore: '1234', bhopal: '2222', gwalior: '3333', ujjain: '4444', dewas: '5555', jabalpur: '6666' };
const cityAdminPin = cityId => process.env['CITY_ADMIN_PIN_' + String(cityId).toUpperCase()] || CITY_ADMIN_PINS[cityId];
// ---------- Wallet + referral helpers ----------
const REFERRAL_BONUS = 50;
const round2 = n => Math.round((Number(n) || 0) * 100) / 100;
const referralCodeFor = phone => 'PW' + String(phone || '').replace(/\D/g, '').slice(-6);
function ensureUser(phone, name) {
  if (!users.has(phone)) users.set(phone, { phone, name: name || 'Parcelwalaa User', favourites: new Set(), wallet: 0, referral_code: referralCodeFor(phone), referred_by: null });
  const u = users.get(phone);
  if (!u.favourites) u.favourites = new Set();
  if (u.wallet === undefined || u.wallet === null) u.wallet = 0;
  if (!u.referral_code) u.referral_code = referralCodeFor(phone);
  if (u.referred_by === undefined) u.referred_by = null;
  return u;
}
async function persistUserWallet(u) {
  if (!pool || !u) return;
  try {
    await pool.query(`INSERT INTO pw_users(phone,name,wallet,referral_code,referred_by) VALUES($1,$2,$3,$4,$5)
      ON CONFLICT(phone) DO UPDATE SET wallet=EXCLUDED.wallet, referral_code=EXCLUDED.referral_code, referred_by=EXCLUDED.referred_by`,
      [u.phone, u.name || 'Parcelwalaa User', round2(u.wallet), u.referral_code, u.referred_by || null]);
  } catch (e) { console.error('wallet persist failed:', e.message); }
}
// DB me user hai to wallet/referral wahi se sync karo (restart ke baad bhi balance sahi rahe);
// DB me nahi hai to current memory values ke saath row bana do. Kabhi throw nahi karta.
async function syncUserFromDb(u) {
  if (!pool || !u) return null;
  try {
    const r = await pool.query('SELECT phone,name,wallet,referral_code,referred_by FROM pw_users WHERE phone=$1', [u.phone]);
    if (r.rows.length) {
      const row = r.rows[0];
      u.wallet = round2(row.wallet);
      u.referral_code = row.referral_code || u.referral_code || referralCodeFor(u.phone);
      u.referred_by = row.referred_by || null;
      if (row.name && (!u.name || u.name === 'Parcelwalaa User')) u.name = row.name;
      if (!row.referral_code) await persistUserWallet(u);
      return row;
    }
    await persistUserWallet(u);
    return null;
  } catch (e) { console.error('wallet sync failed:', e.message); return null; }
}
function refundWalletIfNeeded(order) {
  const amt = round2(order.wallet_used);
  if (!(amt > 0) || order.wallet_refunded) return;
  order.wallet_refunded = true; // pehle flag — double refund kabhi nahi
  (async () => {
    let u = users.get(order.phone);
    if (!u) { u = ensureUser(order.phone); await syncUserFromDb(u); }
    u.wallet = round2((Number(u.wallet) || 0) + amt);
    await persistUserWallet(u);
  })().catch(e => console.error('wallet refund failed:', e.message));
}
// ---------- IST date helpers (earnings / stats) ----------
function istDateStr(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(d));
}
function istDayOffset(n) { // n din pehle ki IST date (YYYY-MM-DD); 0 = aaj
  const dt = new Date(istDateStr() + 'T12:00:00Z');
  dt.setUTCDate(dt.getUTCDate() - n);
  return dt.toISOString().slice(0, 10);
}
const last7IstDays = () => Array.from({ length: 7 }, (_, i) => istDayOffset(6 - i)); // purana -> aaj
function deliveredAt(o) {
  const h = (o.status_history || []).find(x => x.status === 'delivered');
  return (h && h.at) || o.created_at;
}
const restSessions = new Map();   // token -> restaurantId
const riderSessions = new Map();  // token -> riderId
const riderLocations = new Map(); // riderId -> {lat, lng, at} latest GPS (live tracking)
let dishSeq = Math.max(...DISHES.map(d => d.id));
let restSeq = Math.max(0, ...RESTAURANTS.map(r => r.id));
let riderSeq = Math.max(0, ...RIDERS.map(r => r.id));
// ---------- Admin state persistence (restaurants/dishes/riders/coupons/cities) ----------
// DATABASE_URL hai to admin ke changes pw_admin_state (JSON snapshot) me save hote hain,
// restart ke baad wahi load hota hai. Bina DB ke changes sirf runtime memory me rahenge.
let adminStateSaveTimer = null;
function adminStateSnapshot() {
  return { catalog_seed_version: 3, restaurants: RESTAURANTS, dishes: DISHES, riders: RIDERS, coupons: COUPONS,
    cities: CITIES, city_admin_pins: CITY_ADMIN_PINS };
}
function saveAdminState() {
  if (!pool) return;
  clearTimeout(adminStateSaveTimer);
  adminStateSaveTimer = setTimeout(() => {
    pool.query(`INSERT INTO pw_admin_state(key,data,updated_at) VALUES('catalog',$1,now())
      ON CONFLICT(key) DO UPDATE SET data=EXCLUDED.data, updated_at=now()`,
      [JSON.stringify(adminStateSnapshot())]).catch(e => console.error('admin state save failed:', e.message));
  }, 250);
}
async function loadAdminState() {
  if (!pool) return;
  try {
    const r = await pool.query("SELECT data FROM pw_admin_state WHERE key='catalog'");
    if (!r.rows.length || !r.rows[0].data) return;
    const d = typeof r.rows[0].data === 'string' ? JSON.parse(r.rows[0].data) : r.rows[0].data;
    const seedRestaurants = RESTAURANTS.slice(), seedDishes = DISHES.slice();
    if (Array.isArray(d.restaurants) && d.restaurants.length) { RESTAURANTS.splice(0, RESTAURANTS.length, ...d.restaurants); }
    if (Array.isArray(d.dishes)) { DISHES.splice(0, DISHES.length, ...d.dishes); }
    // Seed migration: snapshot purana ho to naye seed restaurants jodo, aur
    // catalog_seed_version < 2 ho to Rau id14-23 ke naam/menu seed se UPDATE karo
    // (placeholder naam live snapshot me atke na rahein). Admin ke is_open/is_busy/
    // disabled/pin bache rehte hain; dish available flag bhi.
    let seedMigrated = false;
    if (!RESTAURANTS.some(r => r.id >= 14)) {
      for (const r of seedRestaurants) if (r.id >= 14 && !RESTAURANTS.some(x => x.id === r.id)) RESTAURANTS.push(r);
      for (const dsh of seedDishes) if (dsh.restaurant_id >= 14 && !DISHES.some(x => x.id === dsh.id)) DISHES.push(dsh);
      seedMigrated = true;
    }
    if (Number(d.catalog_seed_version || 1) < 2) {
      for (const seed of seedRestaurants) {
        if (seed.id < 14 || seed.id > 23) continue;
        const cur = RESTAURANTS.find(x => x.id === seed.id);
        if (cur) Object.assign(cur, seed, { is_open: cur.is_open, is_busy: cur.is_busy,
          disabled: cur.disabled, pin: cur.pin || seed.pin });
        else RESTAURANTS.push({ ...seed });
      }
      for (const seed of seedDishes) {
        if (seed.restaurant_id < 14 || seed.restaurant_id > 23) continue;
        const cur = DISHES.find(x => x.id === seed.id);
        if (cur) Object.assign(cur, seed, { available: cur.available });
        else DISHES.push({ ...seed });
      }
      seedMigrated = true;
      console.log('Rau real restaurants seed migration (v2):', RESTAURANTS.length, 'restaurants,', DISHES.length, 'dishes');
    }
    if (Number(d.catalog_seed_version || 1) < 3) {
      // v3: Indore ke 40 naye restaurants (id 34+) live snapshot me jodo
      for (const seed of seedRestaurants) if (seed.id > 33 && !RESTAURANTS.some(x => x.id === seed.id)) RESTAURANTS.push({ ...seed });
      for (const seed of seedDishes) if (seed.restaurant_id > 33 && !DISHES.some(x => x.id === seed.id)) DISHES.push({ ...seed });
      seedMigrated = true;
      console.log('Indore 40 restaurants seed migration (v3):', RESTAURANTS.length, 'restaurants,', DISHES.length, 'dishes');
    }
    if (seedMigrated) setTimeout(saveAdminState, 500);
    if (Array.isArray(d.riders)) { RIDERS.splice(0, RIDERS.length, ...d.riders); }
    if (d.coupons && typeof d.coupons === 'object') { for (const k of Object.keys(COUPONS)) delete COUPONS[k]; Object.assign(COUPONS, d.coupons); for (const c of Object.values(COUPONS)) { if (c.active === undefined) c.active = true; if (c.auto === undefined) c.auto = true; } }
    if (Array.isArray(d.cities)) for (const saved of d.cities) {
      const c = CITIES.find(x => x.id === saved.id);
      if (c) { c.status = saved.status || c.status; c.franchise_available = !!saved.franchise_available; syncFranchiseCatalogCity(c); }
    }
    if (d.city_admin_pins && typeof d.city_admin_pins === 'object') Object.assign(CITY_ADMIN_PINS, d.city_admin_pins);
    restSeq = Math.max(0, ...RESTAURANTS.map(x => x.id));
    riderSeq = Math.max(0, ...RIDERS.map(x => x.id));
    dishSeq = Math.max(0, ...DISHES.map(x => x.id));
    console.log('Admin state loaded from PostgreSQL:', RESTAURANTS.length, 'restaurants,', DISHES.length, 'dishes');
  } catch (e) { console.error('admin state load failed (seed chalega):', e.message); }
}
function syncFranchiseCatalogCity(city) {
  const fc = FRANCHISE_CITIES.find(x => x.id === city.id);
  if (fc) { fc.status = city.status; fc.franchise_available = city.status === 'live' ? false : !!city.franchise_available; }
}


// Order lifecycle: placed -> accepted -> preparing -> ready -> picked_up -> delivered
const FLOW = { placed: ['accepted','rejected','cancelled'], accepted: ['preparing','cancelled'],
  preparing: ['ready','cancelled'], ready: ['picked_up','cancelled'], picked_up: ['delivered'],
  delivered: [], rejected: [], cancelled: [] };
function setStatus(order, status, force = false) {
  if (!Object.prototype.hasOwnProperty.call(FLOW, status)) throw new Error('Status galat hai: ' + status);
  if (force && ['delivered','cancelled','rejected'].includes(order.status) && !['delivered','cancelled','rejected'].includes(status))
    throw new Error(`Order #${order.id} '${order.status}' ho chuka hai, use dobara active nahi kar sakte`);
  if (!force && !(FLOW[order.status] || []).includes(status))
    throw new Error(`Order #${order.id} abhi '${order.status}' hai, seedha '${status}' nahi ho sakta`);
  order.status = status; order.updated_at = new Date().toISOString();
  (order.status_history = order.status_history || []).push({ status, at: order.updated_at });
  if (pool) pool.query('UPDATE pw_orders SET status=$1, rider_id=$2, rider_name=$3 WHERE id=$4',
    [status, order.rider_id || null, order.rider_name || null, order.id]).catch(() => {});
  if (['cancelled', 'rejected'].includes(status)) refundWalletIfNeeded(order);
  if (['delivered', 'cancelled', 'rejected'].includes(status)) notifyOrder(order, status);
  return order;
}
const pubRest = r => { const { pin, ...rest } = r; const ds=DISHES.filter(d=>d.restaurant_id===r.id); return {...rest, pure_veg: ds.length>0 && ds.every(d=>d.is_veg), veg_dish_count:ds.filter(d=>d.is_veg).length, dish_count:ds.length}; };
const pubRider = r => { const { pin, ...rest } = r; return rest; };
// Order response me restaurant + rider live location jodo (customer/rider/admin tracking map ke liye)
// Order ki city: order par saved city, warna uske restaurant ki city, warna Indore (purane orders).
function orderCity(o) {
  if (!o) return 'indore';
  if (o.city) return normalizeCity(o.city) || String(o.city).toLowerCase();
  const r = RESTAURANTS.find(x => x.id === Number(o.restaurant_id));
  return (r && r.city) || 'indore';
}
function pubOrder(o, audience) {
  if (!o) return o;
  const r = RESTAURANTS.find(x => x.id === Number(o.restaurant_id));
  const loc = o.rider_id ? riderLocations.get(Number(o.rider_id)) : null;
  const cityObj = cityById(orderCity(o));
  const out = { ...o, city: orderCity(o), wallet_used: round2(o.wallet_used), rating: o.rating || null, review: o.review || null,
    subtotal: round2(o.subtotal), delivery_fee: round2(o.delivery_fee), taxes: round2(o.taxes),
    discount: round2(o.discount), total: round2(o.total),
    restaurant_name: o.restaurant_name || (r ? r.name : ('Restaurant ' + o.restaurant_id)),
    customer_name: (users.get(o.phone) || {}).name || null,
    external_courier: o.external_courier || null, courier_ref: o.courier_ref || null,
    courier_fee: (o.courier_fee === null || o.courier_fee === undefined || o.courier_fee === '') ? null : round2(o.courier_fee),
    external_courier_at: o.external_courier_at || null,
    restaurant_lat: r ? r.lat : null, restaurant_lng: r ? r.lng : null,
    restaurant_area: r ? r.area : null, restaurant_city_name: cityObj ? cityObj.name : orderCity(o),
    restaurant_emoji: r ? r.emoji : '🍽️',
    rider_lat: loc ? loc.lat : (o.rider_lat != null ? Number(o.rider_lat) : null),
    rider_lng: loc ? loc.lng : (o.rider_lng != null ? Number(o.rider_lng) : null),
    rider_loc_at: loc ? loc.at : (o.rider_loc_at || null), tip: round2(o.tip), instructions:o.instructions||'',
    no_contact: !!o.no_contact, cod_collected: !!o.cod_collected, cod_collected_at: o.cod_collected_at || null,
    eta_at: o.eta_at || (o.created_at ? new Date(new Date(o.created_at).getTime()+(Number(o.eta_mins)||30)*60000).toISOString() : null) };
  out.eta_remaining_mins = ['delivered','cancelled','rejected'].includes(o.status) ? 0 : Math.max(0, Math.ceil((new Date(out.eta_at)-Date.now())/60000));
  // Customer/rider ko bahar ke courier (Rapido/Porter) ki jaankari kabhi nahi —
  // unke liye ye sirf Parcelwalaa delivery hai. Admin/restaurant/city-admin internal hai.
  if (audience === 'customer' || audience === 'rider') {
    delete out.external_courier; delete out.courier_ref;
    delete out.courier_fee; delete out.external_courier_at;
  }
  // Delivery OTP sirf customer ko (ready/picked_up par tracking me); rider/restaurant/admin ko kabhi nahi
  if (audience === 'customer' && ['ready','picked_up'].includes(o.status)) out.delivery_otp = ensureDeliveryOtp(o);
  else delete out.delivery_otp;
  return out;
}
const pubOrders = (list, audience) => list.map(o => pubOrder(o, audience));
// ---------- External courier (Rapido/Porter manual booking helper) ----------
// Rapido/Porter auto-book API nahi hai — panel se details copy karke unke app me
// Parcel book hota hai, phir yaha mark karne par order picked_up ho jata hai.
const EXTERNAL_COURIERS = ['Rapido', 'Porter', 'Other'];
function markExternalCourier(order, body = {}) {
  if (!['ready', 'picked_up'].includes(order.status))
    throw new Error(`Order #${order.id} abhi '${order.status}' hai — khana Ready hone par hi Rapido/Porter se bhej sakte ho`);
  const raw = String(body.courier || body.external_courier || 'Rapido').trim().toLowerCase();
  const courier = EXTERNAL_COURIERS.find(c => c.toLowerCase() === raw);
  if (!courier) throw new Error('Courier Rapido, Porter ya Other chuno');
  const ref = String(body.courier_ref || body.ref || '').trim().slice(0, 80);
  let fee = null;
  if (body.courier_fee !== undefined && body.courier_fee !== null && body.courier_fee !== '') {
    fee = Number(body.courier_fee);
    if (!Number.isFinite(fee) || fee < 0 || fee > 10000) throw new Error('Courier fee sahi daalo (₹0–₹10,000)');
    fee = round2(fee);
  }
  order.external_courier = courier;
  if (ref) order.courier_ref = ref;
  if (fee !== null) order.courier_fee = fee;
  order.external_courier_at = new Date().toISOString();
  order.rider_id = null; order.rider_name = null; // bahar ka rider hai, apna rider hatao
  order.updated_at = order.external_courier_at;
  if (order.status === 'ready') setStatus(order, 'picked_up');
  if (pool) pool.query(`UPDATE pw_orders SET external_courier=$1, courier_ref=$2, courier_fee=$3,
      external_courier_at=now(), rider_id=NULL, rider_name=NULL, status=$4 WHERE id=$5`,
    [order.external_courier, order.courier_ref || null, order.courier_fee ?? null, order.status, order.id])
    .catch(e => console.error('external courier DB save failed:', e.message));
  return order;
}

function auth(req, res, next) {
  const t = (req.headers.authorization || '').replace('Bearer ', '');
  req.phone = sessions.get(t) || null;
  next();
}
function needAuth(req, res, next) { if (!req.phone) return res.status(401).json({ ok: false, error: 'Pehle OTP login karo' }); next(); }
app.use(auth);

function bill(items, couponCode, opts = {}) {
  let subtotal = 0; const lines = [];
  for (const it of items || []) {
    const d = DISHES.find(x => x.id === Number(it.dishId));
    if (!d) throw new Error('Dish nahi mili: ' + it.dishId);
    if (!d.available) throw new Error(d.name + ' abhi available nahi hai');
    const rest = RESTAURANTS.find(r => r.id === d.restaurant_id);
    if (rest && (rest.disabled || !rest.is_open)) throw new Error(rest.name + ' abhi band hai, doosra restaurant try karo');
    if (lines.length && lines[0].restaurant_id !== d.restaurant_id)
      throw new Error('Ek order me ek hi restaurant ki dishes rakho');
    const qty = Math.max(1, Math.min(20, Number(it.quantity) || 1));
    const addonIds=[...new Set(Array.isArray(it.addons)?it.addons:[])];
    if (addonIds.includes('jain') && addonIds.includes('extra_onion'))
      throw new Error('Jain (bina pyaaz-lahsun) ke saath Extra Pyaaz nahi ho sakta — ek hi chuno');
    if (addonIds.includes('less_spicy') && addonIds.includes('more_spicy'))
      throw new Error('Kam Teekha aur Zyada Teekha dono nahi ho sakte — ek hi chuno');
    const addons=addonIds.map(id=>{const a=addonById(String(id)); if(!a) throw new Error('Add-on galat hai: '+id); return {...a};});
    const addonTotal=addons.reduce((x,a)=>x+a.price,0);
    const unit=d.price+addonTotal;
    subtotal += unit * qty;
    lines.push({ dishId: d.id, name: d.name, price: unit, base_price:d.price, addons, addon_total:addonTotal, quantity: qty, restaurant_id: d.restaurant_id });
  }
  if (!lines.length) throw new Error('Cart khali hai');
  const billRest = RESTAURANTS.find(r => r.id === lines[0].restaurant_id);
  if (billRest && Number(billRest.min_order) > 0 && subtotal < Number(billRest.min_order))
    throw new Error(`${billRest.name} ka min order ₹${billRest.min_order} hai`);
  const deliveryBase = subtotal >= 499 ? 0 : (billRest && Number.isFinite(Number(billRest.delivery_fee)) ? Number(billRest.delivery_fee) : 25);
  let delivery = deliveryBase, discount = 0, coupon = null, couponAuto = false;
  // Ek coupon se kitni bachat hogi (free delivery ki value bhi ginti hai)
  const savingOf = c => {
    let d = 0, del = deliveryBase;
    if (c.type === 'percent') d = Math.round(subtotal * c.value / 100);
    else if (c.type === 'flat') d = c.value;
    else if (c.type === 'free_delivery') del = 0;
    if (c.max !== null && c.max !== undefined && c.type !== 'free_delivery') d = Math.min(d, c.max);
    d = Math.max(0, Math.min(d, subtotal));
    return { discount: d, delivery_fee: del, saving: d + (deliveryBase - del) };
  };
  // Best automatic coupon: active + auto=true + min order pura + sabse zyada bachat
  const best = Object.values(COUPONS)
    .filter(c => c.active !== false && c.auto !== false && subtotal >= (c.min || 0) && !(opts.usedCoupons && opts.usedCoupons.has(c.code)))
    .map(c => ({ c, ...savingOf(c) }))
    .filter(x => x.saving > 0)
    .sort((a, b) => b.saving - a.saving || (a.c.min || 0) - (b.c.min || 0))[0] || null;
  const bestCoupon = best ? { code: best.c.code, description: best.c.description, saving: best.saving,
    discount: best.discount, delivery_fee: best.delivery_fee, min: best.c.min || 0 } : null;
  if (couponCode) {
    const c = COUPONS[String(couponCode).toUpperCase()];
    if (!c || c.active === false) throw new Error('Coupon galat hai ya band hai');
    if (opts.usedCoupons && opts.usedCoupons.has(c.code))
      throw new Error(c.code + ' sirf pehle order par ek baar milta hai — tum ye pehle use kar chuke ho');
    if (subtotal < c.min) throw new Error(`${c.code} ke liye min order ₹${c.min} hai`);
    coupon = c.code;
    ({ discount, delivery_fee: delivery } = savingOf(c));
  } else if (opts.autoCoupon && best) {
    coupon = best.c.code; couponAuto = true;
    discount = best.discount; delivery = best.delivery_fee;
  }
  const taxes = Math.round(subtotal * 0.05);
  let tip = Number(opts.tip)||0;
  if (!Number.isFinite(tip) || tip<0 || tip>200) throw new Error('Rider tip ₹0–₹200 ke beech rakho');
  tip = Math.round(tip);
  const FREE_DELIVERY_ABOVE=499;
  const out = { lines, subtotal, delivery_fee: delivery, delivery_base:deliveryBase, taxes, discount, tip,
    total: subtotal + delivery + taxes - discount + tip, coupon,
    coupon_saving: discount + (deliveryBase - delivery), coupon_auto: couponAuto,
    savings: discount + (deliveryBase - delivery),
    free_delivery_above:FREE_DELIVERY_ABOVE,
    amount_to_free_delivery: Math.max(0,FREE_DELIVERY_ABOVE-subtotal),
    free_delivery_progress: Math.min(100, Math.round(subtotal/FREE_DELIVERY_ABOVE*100)) };
  if (opts.autoCoupon || opts.suggestBest) out.best_coupon = bestCoupon;
  return out;
}

// ---------- API ----------
app.get('/health', (req, res) => res.json({ ok: true, app: 'Parcelwalaa', database: dbMode, mail_transport: mailTransportName(), restaurants: RESTAURANTS.length, dishes: DISHES.length, cities: CITIES.length }));
app.get('/api/cities', (req, res) => res.json({ ok: true, cities: CITIES }));
// Franchise catalog: sirf MP ki 128 launch-worthy cities (Tier-3 samet), tier ke hisaab se investment/royalty.
app.get('/api/franchise-cities', (req, res) => res.json({ ok: true, total: FRANCHISE_CITIES.length, state: 'Madhya Pradesh', states: FRANCHISE_STATES }));
app.get('/api/restaurants', (req, res) => {
  const city = normalizeCity(req.query.city); // ?city=bhopal -> sirf Bhopal; city nahi diya -> saare (back-compat)
  const list = (city ? RESTAURANTS.filter(r => r.city === city) : RESTAURANTS).filter(r => !r.disabled);
  res.json({ ok: true, city: city || null, restaurants: list.map(pubRest) });
});
app.get('/api/restaurants/:id', (req, res) => {
  const r = RESTAURANTS.find(x => x.id === Number(req.params.id));
  if (!r || r.disabled) return res.status(404).json({ ok: false, error: 'Restaurant nahi mila' });
  res.json({ ok: true, restaurant: pubRest(r), dishes: DISHES.filter(d => d.restaurant_id === r.id).map(pubDish) });
});
app.get('/api/search', (req, res) => {
  const q = String(req.query.q || '').toLowerCase();
  const city = normalizeCity(req.query.city); // ?city= diya to search sirf usi city me
  const restCity = id => (RESTAURANTS.find(r => r.id === id) || {}).city || 'indore';
  res.json({ ok: true, city: city || null,
    restaurants: RESTAURANTS.filter(r => !r.disabled && (!city || r.city === city) && (r.name + r.cuisines).toLowerCase().includes(q)).map(pubRest),
    dishes: DISHES.filter(d => { const rr = RESTAURANTS.find(r => r.id === d.restaurant_id); return rr && !rr.disabled; }).filter(d => (!city || restCity(d.restaurant_id) === city) && (d.name + d.category + d.description).toLowerCase().includes(q))
      .map(d => ({ ...pubDish(d), city: restCity(d.restaurant_id), restaurant_name: RESTAURANTS.find(r => r.id === d.restaurant_id).name })) });
});
app.get('/api/coupons', (req, res) => res.json({ ok: true, coupons: Object.values(COUPONS).filter(c => c.active !== false) }));
app.post('/api/coupons/apply', async (req, res) => {
  try {
    const usedCoupons = req.phone ? await usedOneTimeCoupons(req.phone) : new Set();
    const b = bill(req.body.items, req.body.couponCode, { autoCoupon: !!req.body.autoCoupon, suggestBest: true, tip:req.body.tip, usedCoupons });
    validateOrderCity({ restaurant: RESTAURANTS.find(r => r.id === b.lines[0].restaurant_id),
      selectedCity: req.body.city || req.body.selectedCity, addressCity: req.body.addressCity, address: req.body.address });
    if (req.phone) { // login hai to wallet preview bhi (additive — purane fields waise ke waise)
      const u = ensureUser(req.phone);
      if (pool) await syncUserFromDb(u);
      b.wallet_balance = round2(u.wallet);
      if (req.body.useWallet || Number(req.body.walletAmount) > 0) {
        const requested = Number(req.body.walletAmount) > 0 ? Number(req.body.walletAmount) : b.total;
        b.wallet_used = round2(Math.max(0, Math.min(round2(u.wallet), requested, b.total)));
        b.payable_total = round2(Math.max(0, b.total - b.wallet_used));
      }
    }
    res.json({ ok: true, bill: b });
  } catch (e) { res.status(400).json({ ok: false, error: e.message }); }
});

app.post('/api/auth/request-otp', (req, res) => {
  const phone = String(req.body.phone || '').replace(/\D/g, '').slice(-10);
  if (!validIndianMobile(phone)) return res.status(400).json({ ok: false, error: 'Sahi Indian mobile number daalo — 10 digit, 6/7/8/9 se shuru' });
  const code = String(Math.floor(100000 + Math.random() * 900000));
  otps.set(phone, { code, expires: Date.now() + 10 * 60 * 1000, attempts: 0 });
  // DEMO MODE: SMS provider connected nahi hai, isliye OTP response me dikh raha hai.
  // Real launch par MSG91/Twilio jodkar ye demoOtp hatana hoga.
  res.json({ ok: true, demo: true, demoOtp: code, message: 'Demo mode: OTP yahi dikh raha hai (SMS provider abhi connected nahi)' });
});
app.post('/api/auth/verify-otp', async (req, res) => {
  const phone = String(req.body.phone || '').replace(/\D/g, '').slice(-10);
  if (!validIndianMobile(phone)) return res.status(400).json({ ok: false, error: 'Sahi Indian mobile number daalo — 10 digit, 6/7/8/9 se shuru' });
  const rec = otps.get(phone);
  if (!rec || rec.expires < Date.now()) return res.status(400).json({ ok: false, error: 'OTP expire ho gaya, dobara maango' });
  if (++rec.attempts > 5) { otps.delete(phone); return res.status(429).json({ ok: false, error: 'Bahut galat try, naya OTP maango' }); }
  if (String(req.body.otp) !== rec.code) return res.status(400).json({ ok: false, error: 'OTP galat hai' });
  otps.delete(phone);
  const u = ensureUser(phone, req.body.name || undefined);
  if (pool) await syncUserFromDb(u); // purana wallet/referral DB se, naya user to row ban jayegi
  const token = crypto.randomBytes(24).toString('hex');
  sessions.set(token, phone);
  res.json({ ok: true, token, user: { phone, name: u.name, wallet: round2(u.wallet), referral_code: u.referral_code, referred_by: u.referred_by } });
});
app.get('/api/account', needAuth, async (req, res) => {
  const u = ensureUser(req.phone);
  if (pool) await syncUserFromDb(u);
  res.json({ ok: true, wallet: round2(u.wallet), referral_code: u.referral_code, referred_by: u.referred_by,
    user: { phone: u.phone, name: u.name, wallet: round2(u.wallet), referral_code: u.referral_code, referred_by: u.referred_by },
    favourites: [...u.favourites] });
});
async function deleteAccount(req, res) {
  const phone = req.phone;
  users.delete(phone); otps.delete(phone);
  for (const [t, ph] of [...sessions.entries()]) if (ph === phone) sessions.delete(t);
  for (const o of orders) if (o.phone === phone) { o.phone = 'deleted'; o.address = ''; o.customer_lat = null; o.customer_lng = null; }
  if (pool) { try {
    await pool.query('DELETE FROM pw_users WHERE phone=$1', [phone]);
    await pool.query("UPDATE pw_orders SET phone='deleted', address='', customer_lat=NULL, customer_lng=NULL WHERE phone=$1", [phone]);
  } catch(e) { console.error('account delete DB failed:', e.message); } }
  res.json({ ok: true, message: 'Tumhara account delete ho gaya. Order records bina naam/number/address ke hisaab ke liye rakhe gaye hain.' });
}
app.delete('/api/account', needAuth, deleteAccount);
app.post('/api/account/delete', needAuth, deleteAccount);
app.post('/api/referral/apply', needAuth, async (req, res) => {
  try {
    const code = String((req.body || {}).code || '').trim().toUpperCase();
    if (!code) return res.status(400).json({ ok: false, error: 'Referral code daalo' });
    const u = ensureUser(req.phone);
    if (pool) await syncUserFromDb(u);
    if (code === String(u.referral_code || '').toUpperCase())
      return res.status(400).json({ ok: false, error: 'Apna khud ka referral code nahi laga sakte 😅 Dost ka code daalo' });
    if (u.referred_by)
      return res.status(400).json({ ok: false, error: 'Tum pehle hi referral code laga chuke ho — bonus sirf ek baar milta hai' });
    let referrer = [...users.values()].find(x => String(x.referral_code || '').toUpperCase() === code);
    if (!referrer && pool) {
      const r = await pool.query('SELECT phone,name,wallet,referral_code,referred_by FROM pw_users WHERE UPPER(referral_code)=$1', [code]);
      if (r.rows.length) {
        referrer = ensureUser(r.rows[0].phone, r.rows[0].name || undefined);
        referrer.wallet = round2(r.rows[0].wallet);
        referrer.referral_code = r.rows[0].referral_code;
        referrer.referred_by = r.rows[0].referred_by || null;
      }
    }
    if (!referrer) return res.status(400).json({ ok: false, error: 'Ye referral code galat hai — dost se sahi code poochh kar daalo' });
    if (referrer.phone === req.phone)
      return res.status(400).json({ ok: false, error: 'Apna khud ka referral code nahi laga sakte 😅 Dost ka code daalo' });
    if (pool) await syncUserFromDb(referrer);
    u.wallet = round2((Number(u.wallet) || 0) + REFERRAL_BONUS);
    referrer.wallet = round2((Number(referrer.wallet) || 0) + REFERRAL_BONUS);
    u.referred_by = code;
    await persistUserWallet(u);
    await persistUserWallet(referrer);
    res.json({ ok: true, bonus: REFERRAL_BONUS, wallet: round2(u.wallet), referral_code: u.referral_code, referred_by: u.referred_by,
      message: `Referral lag gaya 🎉 ₹${REFERRAL_BONUS} tumhare wallet me aur ₹${REFERRAL_BONUS} dost ke wallet me aa gaya` });
  } catch (e) { res.status(400).json({ ok: false, error: e.message }); }
});
app.post('/api/favourites/toggle', needAuth, (req, res) => {
  const u = users.get(req.phone); const id = Number(req.body.restaurantId);
  u.favourites.has(id) ? u.favourites.delete(id) : u.favourites.add(id);
  res.json({ ok: true, favourites: [...u.favourites] });
});

app.post('/api/orders', needAuth, async (req, res) => {
  try {
    const usedCoupons = await usedOneTimeCoupons(req.phone);
    const b = bill(req.body.items, req.body.couponCode, { autoCoupon: !!req.body.autoCoupon, tip:req.body.tip, usedCoupons });
    const restaurant_id = b.lines[0].restaurant_id;
    const restObj = RESTAURANTS.find(r => r.id === restaurant_id);
    validateOrderCity({ restaurant: restObj, selectedCity: req.body.city || req.body.selectedCity,
      addressCity: req.body.addressCity, address: req.body.address });
    const u = ensureUser(req.phone);
    let wallet_used = 0;
    if (req.body.useWallet || Number(req.body.walletAmount) > 0) {
      if (pool) await syncUserFromDb(u);
      const requested = Number(req.body.walletAmount) > 0 ? Number(req.body.walletAmount) : b.total;
      wallet_used = round2(Math.max(0, Math.min(round2(u.wallet), requested, b.total)));
    }
    const order = { id: ++orderSeq, phone: req.phone, restaurant_id, city: restObj.city || 'indore',
      restaurant_name: RESTAURANTS.find(r => r.id === restaurant_id).name,
      items: b.lines, subtotal: b.subtotal, delivery_fee: b.delivery_fee, taxes: b.taxes,
      discount: b.discount, tip:b.tip,
      instructions:String(req.body.instructions||'').replace(/\[No-contact delivery\]/gi,'').trim().slice(0,300),
      no_contact: !!(req.body.noContact || req.body.no_contact || /\[No-contact delivery\]/i.test(String(req.body.instructions||''))),
      delivery_otp: newDeliveryOtp(), cod_collected: false, total: round2(Math.max(0, b.total - wallet_used)), wallet_used, wallet_refunded: false, coupon: b.coupon,
      payment: req.body.paymentMethod || 'cod', address: req.body.address || '',
      customer_lat: (Number.isFinite(Number(req.body.customerLat)) && Math.abs(Number(req.body.customerLat)) <= 90 && req.body.customerLat !== undefined && req.body.customerLat !== null) ? Number(req.body.customerLat) : null,
      customer_lng: (Number.isFinite(Number(req.body.customerLng)) && Math.abs(Number(req.body.customerLng)) <= 180 && req.body.customerLng !== undefined && req.body.customerLng !== null) ? Number(req.body.customerLng) : null,
      status: 'placed', rider_id: null, rider_name: null, external_courier: null, courier_ref: null, courier_fee: null, external_courier_at: null, status_history: [{ status: 'placed', at: new Date().toISOString() }], eta_mins: restObj.delivery_mins + (restObj.is_busy ? 10 : 0), eta_at:new Date(Date.now()+(restObj.delivery_mins+(restObj.is_busy?10:0))*60000).toISOString(),
      created_at: new Date().toISOString() };
    if (pool) {
      const r = await pool.query('INSERT INTO pw_orders(phone,restaurant_id,items,subtotal,delivery_fee,taxes,discount,total,coupon,payment,address,status,customer_lat,customer_lng,wallet_used,city,tip,instructions,delivery_otp,cod_collected,no_contact) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21) RETURNING id',
        [order.phone, restaurant_id, JSON.stringify(b.lines), b.subtotal, b.delivery_fee, b.taxes, b.discount, order.total, b.coupon, order.payment, order.address, 'placed', order.customer_lat, order.customer_lng, wallet_used, order.city, b.tip, order.instructions, order.delivery_otp, false, order.no_contact]);
      order.id = r.rows[0].id;
    }
    orders.unshift(order);
    if (wallet_used > 0) { // order save ho gaya, ab wallet se kaato
      u.wallet = round2(Math.max(0, round2(u.wallet) - wallet_used));
      await persistUserWallet(u);
    }
    notifyOrder(order, 'placed'); // mail fire-and-forget hai, order iska wait nahi karega
    res.json({ ok: true, order: pubOrder(order, 'customer'), wallet: round2(u.wallet) });
  } catch (e) { res.status(400).json({ ok: false, error: e.message }); }
});
app.get('/api/orders', needAuth, (req, res) => res.json({ ok: true, orders: pubOrders(orders.filter(o => o.phone === req.phone), 'customer') }));
app.get('/api/orders/:id', needAuth, (req, res) => {
  const o = orders.find(x => x.id === Number(req.params.id) && x.phone === req.phone);
  if (!o) return res.status(404).json({ ok: false, error: 'Order nahi mila' });
  res.json({ ok: true, order: pubOrder(o, 'customer') });
});
app.post('/api/orders/:id/reorder', needAuth, (req,res)=>{
  const o=orders.find(x=>x.id===Number(req.params.id)&&x.phone===req.phone);
  if(!o) return res.status(404).json({ok:false,error:'Order nahi mila'});
  const items=[], unavailable=[];
  for(const it of o.items||[]){ const d=DISHES.find(x=>x.id===Number(it.dishId)); const r=d&&RESTAURANTS.find(x=>x.id===d.restaurant_id);
    if(!d||!d.available||!r||r.disabled||!r.is_open){unavailable.push(it.name);continue;}
    items.push({dish:{...pubDish(d),city:r.city||'indore',restaurant_name:r.name},quantity:it.quantity,addons:(it.addons||[]).map(a=>a.id).filter(id=>addonById(id))}); }
  const rObj = RESTAURANTS.find(x => x.id === o.restaurant_id);
  const orderCityId = (rObj && rObj.city) || orderCity(o);
  const curCity = normalizeCity((req.body||{}).city || (req.body||{}).selectedCity);
  const cityObj = cityById(orderCityId);
  res.json({ok:true,items,unavailable,restaurant_id:o.restaurant_id,city:orderCityId,
    city_name: cityObj ? cityObj.name : orderCityId, city_status: cityObj ? cityObj.status : null,
    switch_required: !!(curCity && curCity !== orderCityId),
    can_order: !!(cityObj && cityObj.status === 'live')});
});
app.post('/api/orders/:id/support', needAuth, (req,res)=>{
  const o=orders.find(x=>x.id===Number(req.params.id)&&x.phone===req.phone);
  if(!o) return res.status(404).json({ok:false,error:'Order nahi mila'});
  const issue=String(req.body.issue||'Help chahiye').slice(0,200), target=['restaurant','rider','parcelwalaa'].includes(req.body.target)?req.body.target:'parcelwalaa';
  const t={id:++supportSeq,order_id:o.id,phone:req.phone,target,issue,status:'open',created_at:new Date().toISOString()};
  supportTickets.unshift(t);
  res.json({ok:true,ticket:t,message:'Parcelwalaa support ko bhej diya ✅ Order #'+o.id+' par hum jald madad karenge. Number privacy ke liye chat se hi baat hogi.'});
});
app.get('/api/notifications', needAuth, (req,res)=>{
  const mine=orders.filter(o=>o.phone===req.phone).slice(0,10);
  const notes=mine.map(o=>({type:'order',title:'Order #'+o.id+' · '+o.status,body:o.restaurant_name+' · ₹'+o.total,at:o.updated_at||o.created_at,order_id:o.id}));
  Object.values(COUPONS).filter(c=>c.active!==false).forEach(c=>notes.push({type:'offer',title:'🎟️ '+c.code,body:c.description+' · Min ₹'+c.min,at:null}));
  res.json({ok:true,notifications:notes});
});
app.post('/api/orders/:id/cancel', needAuth, (req, res) => {
  const o = orders.find(x => x.id === Number(req.params.id) && x.phone === req.phone);
  if (!o) return res.status(404).json({ ok: false, error: 'Order nahi mila' });
  if (!['placed','accepted'].includes(o.status))
    return res.status(400).json({ ok: false, error: 'Khana banna shuru ho gaya hai, ab cancel nahi hoga' });
  try { setStatus(o, 'cancelled'); res.json({ ok: true, order: pubOrder(o, 'customer') }); }
  catch (e) { res.status(400).json({ ok: false, error: e.message }); }
});

app.post('/api/orders/:id/rate', needAuth, (req, res) => {
  const o = orders.find(x => x.id === Number(req.params.id) && x.phone === req.phone);
  if (!o) return res.status(404).json({ ok: false, error: 'Order nahi mila' });
  if (o.status !== 'delivered') return res.status(400).json({ ok: false, error: 'Order delivered hone ke baad hi rating de sakte ho ⭐' });
  const rating = Number((req.body || {}).rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5)
    return res.status(400).json({ ok: false, error: 'Rating 1 se 5 star ke beech daalo ⭐' });
  o.rating = rating;
  if ((req.body || {}).review !== undefined) o.review = String(req.body.review || '').trim().slice(0, 500);
  res.json({ ok: true, order: pubOrder(o, 'customer') });
});

// ---------- Restaurant panel ----------
function needRestaurant(req, res, next) {
  req.restaurantId = restSessions.get(req.headers['x-restaurant-token'] || '') || null;
  if (!req.restaurantId) return res.status(401).json({ ok: false, error: 'Restaurant login karo' });
  next();
}
app.post('/api/restaurant/login', (req, res) => {
  const r = RESTAURANTS.find(x => x.id === Number(req.body.restaurantId));
  if (!r || r.disabled || String(req.body.pin) !== r.pin) return res.status(401).json({ ok: false, error: 'Restaurant ID ya PIN galat hai' });
  const token = crypto.randomBytes(24).toString('hex');
  restSessions.set(token, r.id);
  res.json({ ok: true, token, restaurant: pubRest(r) });
});
app.get('/api/restaurant/me', needRestaurant, (req, res) =>
  res.json({ ok: true, restaurant: pubRest(RESTAURANTS.find(r => r.id === req.restaurantId)) }));
app.get('/api/restaurant/orders', needRestaurant, (req, res) =>
  res.json({ ok: true, orders: pubOrders(orders.filter(o => o.restaurant_id === req.restaurantId)) }));
app.post('/api/restaurant/orders/:id/status', needRestaurant, (req, res) => {
  const o = orders.find(x => x.id === Number(req.params.id) && x.restaurant_id === req.restaurantId);
  if (!o) return res.status(404).json({ ok: false, error: 'Order nahi mila' });
  const allowed = ['accepted','rejected','preparing','ready'];
  if (o.external_courier && o.status === 'picked_up') allowed.push('delivered'); // Rapido/Porter confirm kare to restaurant delivered mark kare
  if (!allowed.includes(req.body.status))
    return res.status(400).json({ ok: false, error: 'Restaurant ye status nahi de sakta' });
  try { if (req.body.status === 'delivered') verifyDeliveryProof(o, req.body || {});
    setStatus(o, req.body.status); res.json({ ok: true, order: pubOrder(o) }); }
  catch (e) { res.status(400).json({ ok: false, error: e.message }); }
});
app.post('/api/restaurant/orders/:id/external-courier', needRestaurant, (req, res) => {
  const o = orders.find(x => x.id === Number(req.params.id) && x.restaurant_id === req.restaurantId);
  if (!o) return res.status(404).json({ ok: false, error: 'Order nahi mila' });
  try { markExternalCourier(o, req.body || {});
    res.json({ ok: true, order: pubOrder(o),
      message: `Order #${o.id} ${o.external_courier} se bhej diya 🛵${o.courier_ref ? ' Ref: ' + o.courier_ref : ''} — customer ko sirf 'Parcelwalaa rider aa raha hai' dikhega` }); }
  catch (e) { res.status(400).json({ ok: false, error: e.message }); }
});
app.get('/api/restaurant/menu', needRestaurant, (req, res) =>
  res.json({ ok: true, dishes: DISHES.filter(d => d.restaurant_id === req.restaurantId) }));
app.post('/api/restaurant/dishes', needRestaurant, (req, res) => {
  const name = String(req.body.name || '').trim(), price = Number(req.body.price);
  if (!name || !(price > 0)) return res.status(400).json({ ok: false, error: 'Dish naam aur sahi price daalo' });
  const dish = { id: ++dishSeq, restaurant_id: req.restaurantId, name,
    description: String(req.body.description || ''), category: String(req.body.category || 'Special'),
    price, is_veg: !!req.body.is_veg, is_bestseller: false, available: true, rating: 4.5, rating_count: 0 };
  DISHES.push(dish); saveAdminState(); res.json({ ok: true, dish });
});
app.patch('/api/restaurant/dishes/:id', needRestaurant, (req, res) => {
  const d = DISHES.find(x => x.id === Number(req.params.id) && x.restaurant_id === req.restaurantId);
  if (!d) return res.status(404).json({ ok: false, error: 'Dish nahi mili' });
  if (req.body.name) d.name = String(req.body.name);
  if (req.body.description !== undefined) d.description = String(req.body.description);
  if (req.body.category) d.category = String(req.body.category);
  if (req.body.price !== undefined && Number(req.body.price) > 0) d.price = Number(req.body.price);
  if (req.body.is_veg !== undefined) d.is_veg = !!req.body.is_veg;
  if (req.body.available !== undefined) d.available = !!req.body.available;
  saveAdminState(); res.json({ ok: true, dish: d });
});
app.post('/api/restaurant/toggle-open', needRestaurant, (req, res) => {
  const r = RESTAURANTS.find(x => x.id === req.restaurantId);
  r.is_open = !r.is_open; saveAdminState(); res.json({ ok: true, restaurant: pubRest(r) });
});
app.post('/api/restaurant/toggle-busy', needRestaurant, (req, res) => {
  const r = RESTAURANTS.find(x => x.id === req.restaurantId);
  r.is_busy = !r.is_busy; saveAdminState(); res.json({ ok: true, restaurant: pubRest(r) });
});
app.get('/api/restaurant/earnings', needRestaurant, (req, res) => {
  const delivered = orders.filter(o => o.restaurant_id === req.restaurantId && o.status === 'delivered');
  const today = istDateStr(), week = new Set(last7IstDays());
  const COMMISSION_RATE = 0.10;
  const agg = list => { const sum = f => round2(list.reduce((a, o) => a + (Number(o[f]) || 0), 0));
    const revenue = sum('total'), food = sum('subtotal'), commission = round2(food * COMMISSION_RATE);
    return { revenue, gross_collected: revenue, food_subtotal: food, discount: sum('discount'),
      delivery_fee: sum('delivery_fee'), taxes: sum('taxes'), tip: sum('tip'),
      commission_rate: COMMISSION_RATE, commission_est: commission,
      net_payable_est: round2(food - commission),
      note: 'Net andaza hai: khana − 10% commission. Discount kisne diya, tax aur settlement final hisaab me pakka hoga.',
      orders: list.length, avg_order: list.length ? round2(revenue / list.length) : 0 }; };
  res.json({ ok: true,
    today: agg(delivered.filter(o => istDateStr(deliveredAt(o)) === today)),
    last7: agg(delivered.filter(o => week.has(istDateStr(deliveredAt(o))))) });
});

// ---------- Rider panel ----------
function needRider(req, res, next) {
  req.riderId = riderSessions.get(req.headers['x-rider-token'] || '') || null;
  if (!req.riderId) return res.status(401).json({ ok: false, error: 'Rider login karo' });
  next();
}
app.post('/api/rider/login', (req, res) => {
  const r = RIDERS.find(x => x.id === Number(req.body.riderId));
  if (!r || r.disabled || String(req.body.pin) !== r.pin) return res.status(401).json({ ok: false, error: 'Rider ID ya PIN galat hai' });
  const token = crypto.randomBytes(24).toString('hex');
  riderSessions.set(token, r.id);
  res.json({ ok: true, token, rider: pubRider(r) });
});
app.get('/api/rider/me', needRider, (req, res) =>
  res.json({ ok: true, rider: pubRider(RIDERS.find(r => r.id === req.riderId)), location: riderLocations.get(req.riderId) || null }));
app.post('/api/rider/toggle-online', needRider, (req, res) => {
  const r = RIDERS.find(x => x.id === req.riderId);
  const body = req.body || {};
  r.is_online = typeof body.online === 'boolean' ? body.online : !r.is_online;
  saveAdminState(); res.json({ ok: true, online: r.is_online, rider: pubRider(r) });
});
app.get('/api/rider/earnings', needRider, (req, res) => {
  const delivered = orders.filter(o => o.rider_id === req.riderId && o.status === 'delivered');
  const today = istDateStr(), week = new Set(last7IstDays());
  const agg = list => { const tips = round2(list.reduce((a,o)=>a+(Number(o.tip)||0),0));
    const base = list.length * RIDER_PAY_PER_ORDER;
    return { earnings: round2(base + tips), base_earnings: base, tip_earnings: tips, deliveries: list.length }; };
  res.json({ ok: true, pay_per_order: RIDER_PAY_PER_ORDER,
    today: agg(delivered.filter(o => istDateStr(deliveredAt(o)) === today)),
    last7: agg(delivered.filter(o => week.has(istDateStr(deliveredAt(o))))) });
});
// Rider live GPS: panel watchPosition se har ~10s yaha bhejta hai. GPS band/deny ho to
// delivery flow par koi asar nahi — customer ko bas rider dot nahi dikhega.
app.post('/api/rider/location', needRider, (req, res) => {
  const lat = Number(req.body.lat), lng = Number(req.body.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180)
    return res.status(400).json({ ok: false, error: 'Location sahi nahi hai' });
  const loc = { lat, lng, at: new Date().toISOString() };
  riderLocations.set(req.riderId, loc);
  // Chal rahe orders par bhi save karo (restart ke baad admin/customer ko last location mile)
  for (const o of orders) if (o.rider_id === req.riderId && ['ready','picked_up'].includes(o.status)) {
    o.rider_lat = lat; o.rider_lng = lng; o.rider_loc_at = loc.at;
  }
  if (pool) pool.query("UPDATE pw_orders SET rider_lat=$1, rider_lng=$2, rider_loc_at=now() WHERE rider_id=$3 AND status IN ('ready','picked_up')",
    [lat, lng, req.riderId]).catch(() => {});
  res.json({ ok: true, location: loc });
});
app.get('/api/rider/available', needRider, (req, res) => {
  const rider = RIDERS.find(r => r.id === req.riderId);
  if (rider && rider.is_online === false) return res.json({ ok: true, online: false, orders: [] });
  // Rider ko sirf apni city ki deliveries dikhengi (Bhopal rider ko Indore order nahi)
  const myCity = (rider && rider.city) || 'indore';
  res.json({ ok: true, online: true, city: myCity, orders: pubOrders(orders.filter(o => o.status === 'ready' && !o.rider_id && orderCity(o) === myCity), 'rider') });
});
app.post('/api/rider/orders/:id/accept', needRider, (req, res) => {
  const o = orders.find(x => x.id === Number(req.params.id));
  if (!o) return res.status(404).json({ ok: false, error: 'Order nahi mila' });
  const meRider = RIDERS.find(r => r.id === req.riderId);
  if (meRider && meRider.is_online === false)
    return res.status(403).json({ ok: false, error: 'Tum abhi offline ho 🛑 Pehle Online karo, phir delivery accept hogi' });
  if (meRider && orderCity(o) !== (meRider.city || 'indore'))
    return res.status(403).json({ ok: false, error: 'Ye order doosri city ka hai — tum sirf apni city ki delivery le sakte ho' });
  if (o.status !== 'ready') return res.status(400).json({ ok: false, error: 'Order abhi ready nahi hai' });
  if (o.rider_id) return res.status(409).json({ ok: false, error: 'Ye delivery ' + o.rider_name + ' pehle hi le chuka hai' });
  const rider = RIDERS.find(r => r.id === req.riderId);
  o.rider_id = rider.id; o.rider_name = rider.name; o.updated_at = new Date().toISOString();
  if (pool) pool.query('UPDATE pw_orders SET rider_id=$1, rider_name=$2 WHERE id=$3', [rider.id, rider.name, o.id]).catch(() => {});
  res.json({ ok: true, order: pubOrder(o, 'rider') });
});
app.get('/api/rider/orders', needRider, (req, res) => {
  const mine = orders.filter(o => o.rider_id === req.riderId);
  const delivered = mine.filter(o => o.status === 'delivered').length;
  const tipTotal = round2(mine.filter(o=>o.status==='delivered').reduce((a,o)=>a+(Number(o.tip)||0),0));
  res.json({ ok: true, orders: pubOrders(mine, 'rider'), delivered_count: delivered,
    earnings: round2(delivered * RIDER_PAY_PER_ORDER + tipTotal),
    base_earnings: delivered * RIDER_PAY_PER_ORDER, tip_earnings: tipTotal, pay_per_order: RIDER_PAY_PER_ORDER });
});
app.post('/api/rider/orders/:id/status', needRider, (req, res) => {
  const o = orders.find(x => x.id === Number(req.params.id) && x.rider_id === req.riderId);
  if (!o) return res.status(404).json({ ok: false, error: 'Ye order tumhara nahi hai' });
  if (!['picked_up','delivered'].includes(req.body.status))
    return res.status(400).json({ ok: false, error: 'Rider ye status nahi de sakta' });
  try { if (req.body.status === 'delivered') verifyDeliveryProof(o, req.body || {});
    setStatus(o, req.body.status); res.json({ ok: true, order: pubOrder(o, 'rider') }); }
  catch (e) { res.status(400).json({ ok: false, error: e.message }); }
});

// ---------- Franchise enquiry (public form /franchise se) ----------
app.post('/api/franchise-enquiry', async (req, res) => {
  try {
    const body = req.body || {};
    const name = String(body.name || '').trim().slice(0, 80);
    const phone = String(body.phone || '').replace(/\D/g, '').slice(-10);
    const cityRaw = String(body.city || '').trim();
    if (name.length < 2) return res.status(400).json({ ok: false, error: 'Apna naam daalo' });
    if (phone.length !== 10) return res.status(400).json({ ok: false, error: '10 digit mobile number daalo' });
    if (cityRaw.length < 2) return res.status(400).json({ ok: false, error: 'Kaunsi city ki franchise chahiye, wo chuno' });
    if (cityRaw.length > 80) return res.status(400).json({ ok: false, error: 'City ka naam bahut lamba hai — 80 character ke andar rakho' });
    const citySlug = franchiseSlug(cityRaw);
    if (!citySlug) return res.status(400).json({ ok: false, error: 'Kaunsi city ki franchise chahiye, wo chuno' });
    // Catalog wali city hai to usi ki id/tier/state/naam use karo (jo form ne nahi bheja wo catalog se bharo);
    // catalog ke bahar ki city bhi enquiry le lo — slug bana kar, tier sirf sahi value par.
    const catalogCity = franchiseCityByIdOrName(cityRaw);
    const sentTier = String(body.city_tier || '').trim().toLowerCase();
    const city_tier = FRANCHISE_TIERS[sentTier] ? sentTier : (catalogCity ? catalogCity.tier : null);
    const city = catalogCity ? catalogCity.id : (normalizeCity(cityRaw) || citySlug);
    const city_name = String(body.city_name || '').trim().slice(0, 80) || (catalogCity ? catalogCity.name : cityRaw);
    const state = (catalogCity ? catalogCity.state : String(body.state || '').trim().slice(0, 60)) || 'Madhya Pradesh'; // franchise sirf MP me hai
    const enquiry = { id: ++enquirySeq, name, phone, city, city_name, state, city_tier,
      budget: String(body.budget || '').trim().slice(0, 60),
      message: String(body.message || '').trim().slice(0, 1000),
      status: 'new', created_at: new Date().toISOString(), _db: false };
    franchiseEnquiries.unshift(enquiry);
    if (pool) {
      try {
        await pool.query(`CREATE TABLE IF NOT EXISTS pw_franchise_enquiries(id SERIAL PRIMARY KEY, name TEXT, phone TEXT, city TEXT, budget TEXT, message TEXT, city_tier TEXT, status TEXT DEFAULT 'new', created_at TIMESTAMPTZ DEFAULT now())`);
        await pool.query('ALTER TABLE pw_franchise_enquiries ADD COLUMN IF NOT EXISTS city_tier TEXT');
        await pool.query("ALTER TABLE pw_franchise_enquiries ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'new'");
        const r = await pool.query('INSERT INTO pw_franchise_enquiries(name,phone,city,budget,message,city_tier,status) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id, created_at',
          [enquiry.name, enquiry.phone, enquiry.city, enquiry.budget, enquiry.message, enquiry.city_tier, 'new']);
        enquiry.id = r.rows[0].id; enquiry.created_at = r.rows[0].created_at; enquiry._db = true;
        if (enquiry.id > enquirySeq) enquirySeq = enquiry.id;
      } catch (e) { console.error('franchise enquiry DB save failed (memory me hai):', e.message); }
    }
    const cityName = city_name || (cityById(city) || {}).name || cityRaw;
    const tierInfo = city_tier ? FRANCHISE_TIERS[city_tier] : null;
    // Mail fire-and-forget hai — enquiry mail ka wait nahi karegi, fail ho to sirf log.
    sendMail(`🤝 Nayi Franchise Enquiry — ${cityName} — ${name}`,
      [`Parcelwalaa franchise ki nayi enquiry aayi hai!`, '',
       `Naam: ${name}`, `Phone: ${phone}`,
       `City: ${cityName}${state ? ', ' + state : ''}`,
       tierInfo ? `City tier: ${tierInfo.tier_label} (${city_tier})` : null,
       tierInfo ? `Investment: ${tierInfo.investment.label} · Royalty: ${tierInfo.royalty_percent}%` : null,
       `Budget: ${enquiry.budget || '(nahi bataya)'}`,
       `Message: ${enquiry.message || '(kuch nahi likha)'}`, '',
       `Saari enquiries admin panel me dekho: ${APP_BASE_URL}/admin`,
       `Franchise page: ${APP_BASE_URL}/franchise`].filter(x => x !== null).join('\n'))
      .catch(e => console.error('[mail] franchise enquiry mail error:', e.message));
    const { _db, ...pub } = enquiry;
    res.json({ ok: true, id: enquiry.id, enquiry: pub,
      message: `Dhanyavaad ${name}! 🙏 Tumhari ${cityName} franchise enquiry mil gayi hai. Humari team jald hi ${phone} par call karegi.` });
  } catch (e) { res.status(400).json({ ok: false, error: e.message }); }
});

// ---------- City admin (franchise partner — sirf apni city) ----------
// Token login par city se bandh jata hai; dashboard me query se city badal nahi sakte (isolation).
function needCityAdmin(req, res, next) {
  req.cityAdminCity = cityAdminSessions.get(req.headers['x-city-admin-token'] || '') || null;
  if (!req.cityAdminCity) return res.status(401).json({ ok: false, error: 'City admin login karo' });
  next();
}
app.post('/api/city-admin/login', (req, res) => {
  const cityId = normalizeCity((req.body || {}).city);
  if (!cityId || String((req.body || {}).pin || '') !== String(cityAdminPin(cityId) || ''))
    return res.status(401).json({ ok: false, error: 'City ya PIN galat hai' });
  const token = crypto.randomBytes(24).toString('hex');
  cityAdminSessions.set(token, cityId);
  res.json({ ok: true, token, city: cityById(cityId),
    message: `${cityById(cityId).name} city admin panel me swagat hai! 🏙️` });
});
app.get('/api/city-admin/dashboard', needCityAdmin, (req, res) => {
  const cityId = req.cityAdminCity; // sirf token wali city — doosri city ka data kabhi nahi
  const cityOrders = orders.filter(o => orderCity(o) === cityId);
  const delivered = cityOrders.filter(o => o.status === 'delivered');
  const cityRestaurants = RESTAURANTS.filter(r => r.city === cityId);
  const cityRiders = RIDERS.filter(r => (r.city || 'indore') === cityId);
  const by_status = {};
  for (const o of cityOrders) by_status[o.status] = (by_status[o.status] || 0) + 1;
  res.json({ ok: true, city: cityById(cityId),
    stats: { orders: cityOrders.length,
      revenue: round2(delivered.reduce((a, o) => a + Number(o.total || 0), 0)),
      delivered_orders: delivered.length,
      orders_today: cityOrders.filter(o => istDateStr(o.created_at) === istDateStr()).length,
      restaurants: cityRestaurants.length, riders: cityRiders.length },
    by_status,
    orders: pubOrders(cityOrders),
    restaurants: cityRestaurants.map(pubRest),
    riders: cityRiders.map(r => { const dl = orders.filter(o => o.rider_id === r.id && o.status === 'delivered');
      const tips = round2(dl.reduce((a,o)=>a+(Number(o.tip)||0),0));
      return { ...pubRider(r), delivered_count: dl.length, base_earnings: dl.length * RIDER_PAY_PER_ORDER,
        tip_earnings: tips, earnings: round2(dl.length * RIDER_PAY_PER_ORDER + tips) }; }) });
});

// Admin — owner only. ADMIN_KEY env var se password badlo. Har API x-admin-key se protected hai.
function needAdmin(req, res, next) {
  const key = process.env.ADMIN_KEY || 'parcel-admin-change-me';
  if ((req.headers['x-admin-key'] || req.query.key) !== key) return res.status(401).json({ ok: false, error: 'Admin key galat hai' });
  next();
}
const aStr = (v, max = 120) => String(v == null ? '' : v).trim().slice(0, max);
const aNum = (v, fallback = null) => { const n = Number(v); return Number.isFinite(n) ? n : fallback; };
const aBool = v => v === true || v === 'true' || v === 1 || v === '1';
async function allOrdersMerged() {
  let dbOrders = [];
  if (pool) {
    try { dbOrders = (await pool.query('SELECT * FROM pw_orders ORDER BY id DESC LIMIT 1000')).rows;
      for (const o of dbOrders) if (typeof o.items === 'string') { try { o.items = JSON.parse(o.items); } catch (e) { o.items = []; } } }
    catch (e) { console.error('admin orders DB read failed:', e.message); }
  }
  const byId = new Map(dbOrders.map(o => [Number(o.id), o]));
  for (const o of orders) byId.set(Number(o.id), o); // memory wala latest status jeetega
  return [...byId.values()].sort((a, b) => Number(b.id) - Number(a.id));
}
async function findOrderForAdmin(id) {
  let o = orders.find(x => x.id === Number(id));
  if (o) return o;
  if (pool) {
    const r = await pool.query('SELECT * FROM pw_orders WHERE id=$1', [Number(id)]);
    if (r.rows.length) { o = r.rows[0]; o.items = typeof o.items === 'string' ? JSON.parse(o.items) : o.items;
      o.wallet_used = round2(o.wallet_used); orders.unshift(o); return o; }
  }
  return null;
}
const adminRest = r => ({ ...pubRest(r), pin: undefined, dish_count: DISHES.filter(d => d.restaurant_id === r.id).length,
  orders_count: orders.filter(o => o.restaurant_id === r.id).length });
const adminRider = r => { const dl = orders.filter(o => o.rider_id === r.id && o.status === 'delivered');
  const delivered = dl.length, tips = round2(dl.reduce((a,o)=>a+(Number(o.tip)||0),0));
  const loc = riderLocations.get(r.id);
  return { ...pubRider(r), delivered_count: delivered, base_earnings: delivered * RIDER_PAY_PER_ORDER,
    tip_earnings: tips, earnings: round2(delivered * RIDER_PAY_PER_ORDER + tips),
    lat: loc ? loc.lat : null, lng: loc ? loc.lng : null, loc_at: loc ? loc.at : null }; };

app.get('/api/admin/settings', needAdmin, (req, res) => res.json({ ok: true, database: dbMode,
  mail_transport: mailTransportName(), notify_email: ORDER_NOTIFY_EMAIL, app_base_url: APP_BASE_URL,
  uptime_seconds: Math.round(process.uptime()), persistence: pool ? 'PostgreSQL — admin changes save hote hain' : 'In-memory — restart par admin changes reset honge',
  counts: { restaurants: RESTAURANTS.length, dishes: DISHES.length, riders: RIDERS.length,
    coupons: Object.keys(COUPONS).length, cities: CITIES.length, users_memory: users.size, orders_memory: orders.length },
  warnings: ['Demo PINs (restaurant/rider/city-admin) real launch se pehle badlo',
    'ADMIN_KEY env var me strong key rakho', 'OTP abhi demo mode hai — real SMS provider jodna hai'] }));
app.post('/api/admin/test-mail', needAdmin, async (req, res) => {
  const result = await sendMail('📧 Parcelwalaa Test Mail — mail system chal raha hai!',
    ['Ye Parcelwalaa ka test mail hai. Agar ye mil gaya to har order ka mail isi inbox me aayega.',
     '', `Restaurant panel: ${APP_BASE_URL}/restaurant`, `Admin panel: ${APP_BASE_URL}/admin`].join('\n'));
  res.json({ ok: result.ok, transport: result.transport, to: result.to, detail: result.detail });
});

// ---------- Orders ----------
app.get('/api/admin/orders', needAdmin, async (req, res) => {
  try {
    let all = await allOrdersMerged();
    const q = aStr(req.query.q || req.query.search).toLowerCase();
    const status = aStr(req.query.status).toLowerCase();
    const city = normalizeCity(req.query.city);
    const phone = aStr(req.query.phone).replace(/\D/g, '');
    const date = aStr(req.query.date); // YYYY-MM-DD (IST)
    if (status === 'live' || status === 'active')
      all = all.filter(o => ['placed','accepted','preparing','ready','picked_up'].includes(o.status));
    else if (status) { const wanted = status.split(',').map(x => x.trim()).filter(Boolean);
      all = all.filter(o => wanted.includes(o.status)); }
    if (city) all = all.filter(o => orderCity(o) === city);
    if (phone) all = all.filter(o => String(o.phone || '').includes(phone));
    if (date) all = all.filter(o => istDateStr(o.created_at) === date);
    if (q) all = all.filter(o => [o.id, o.phone, o.restaurant_name, o.address, o.status, orderCity(o),
      (Array.isArray(o.items) ? o.items.map(i => i.name).join(' ') : '')].join(' ').toLowerCase().includes(q));
    res.json({ ok: true, database: dbMode, count: all.length, orders: pubOrders(all) });
  } catch (e) { res.status(500).json({ ok: false, error: e.message }); }
});
app.get('/api/admin/orders/export.csv', needAdmin, async (req, res) => {
  const all = await allOrdersMerged();
  const cell = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
  const rows = [['id','date_ist','city','restaurant','phone','items','subtotal','delivery_fee','taxes','discount','wallet_used','total','coupon','payment','status','rider','external_courier','courier_ref','courier_fee','address'].join(',')];
  for (const o of all) rows.push([o.id, istDateStr(o.created_at), orderCity(o), o.restaurant_name || '', o.phone || '',
    Array.isArray(o.items) ? o.items.map(i => `${i.name} x${i.quantity}`).join('; ') : '',
    o.subtotal, o.delivery_fee, o.taxes, o.discount, round2(o.wallet_used), o.total, o.coupon || '', o.payment || '',
    o.status, o.rider_name || '', o.external_courier || '', o.courier_ref || '', o.courier_fee ?? '', o.address || ''].map(cell).join(','));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="parcelwalaa-orders.csv"');
  res.send('\uFEFF' + rows.join('\n'));
});
app.get('/api/admin/orders/:id', needAdmin, async (req, res) => {
  const o = await findOrderForAdmin(req.params.id);
  if (!o) return res.status(404).json({ ok: false, error: 'Order nahi mila' });
  res.json({ ok: true, order: pubOrder(o) });
});
app.post('/api/admin/orders/:id/status', needAdmin, async (req, res) => {
  const o = await findOrderForAdmin(req.params.id);
  if (!o) return res.status(404).json({ ok: false, error: 'Order nahi mila' });
  try { setStatus(o, aStr(req.body.status).toLowerCase(), aBool(req.body.force));
    res.json({ ok: true, order: pubOrder(o), message: `Order #${o.id} ab '${o.status}' hai` }); }
  catch (e) { res.status(400).json({ ok: false, error: e.message }); }
});
app.post('/api/admin/orders/:id/cancel', needAdmin, async (req, res) => {
  const o = await findOrderForAdmin(req.params.id);
  if (!o) return res.status(404).json({ ok: false, error: 'Order nahi mila' });
  if (o.status === 'delivered') return res.status(400).json({ ok: false, error: 'Delivered order cancel nahi hoga' });
  try { setStatus(o, 'cancelled', true);
    res.json({ ok: true, order: pubOrder(o), message: `Order #${o.id} cancel ho gaya${round2(o.wallet_used) > 0 ? ' — wallet ₹' + round2(o.wallet_used) + ' refund ho jayega' : ''}` }); }
  catch (e) { res.status(400).json({ ok: false, error: e.message }); }
});
app.post('/api/admin/orders/:id/assign-rider', needAdmin, async (req, res) => {
  const o = await findOrderForAdmin(req.params.id);
  if (!o) return res.status(404).json({ ok: false, error: 'Order nahi mila' });
  if (o.external_courier) return res.status(400).json({ ok: false, error: 'Ye order ' + o.external_courier + ' se ja raha hai — apna rider assign nahi hoga' });
  const rider = RIDERS.find(r => r.id === Number(req.body.riderId));
  if (!rider || rider.disabled) return res.status(400).json({ ok: false, error: 'Rider nahi mila ya disabled hai' });
  if (orderCity(o) !== (rider.city || 'indore'))
    return res.status(400).json({ ok: false, error: 'Rider doosri city ka hai — order ki city ka rider chuno' });
  o.rider_id = rider.id; o.rider_name = rider.name; o.updated_at = new Date().toISOString();
  if (pool) pool.query('UPDATE pw_orders SET rider_id=$1, rider_name=$2 WHERE id=$3', [rider.id, rider.name, o.id]).catch(() => {});
  res.json({ ok: true, order: pubOrder(o), message: `${rider.name} ko Order #${o.id} assign ho gaya 🛵` });
});

app.post('/api/admin/orders/:id/external-courier', needAdmin, async (req, res) => {
  const o = await findOrderForAdmin(req.params.id);
  if (!o) return res.status(404).json({ ok: false, error: 'Order nahi mila' });
  try { markExternalCourier(o, req.body || {});
    res.json({ ok: true, order: pubOrder(o),
      message: `Order #${o.id} ${o.external_courier} se bhej diya 🛵${o.courier_ref ? ' Ref: ' + o.courier_ref : ''} — customer ko sirf 'Parcelwalaa rider aa raha hai' dikhega` }); }
  catch (e) { res.status(400).json({ ok: false, error: e.message }); }
});

// ---------- Franchise enquiries ----------
async function allEnquiries() {
  let dbRows = [];
  if (pool) {
    try {
      await pool.query(`CREATE TABLE IF NOT EXISTS pw_franchise_enquiries(id SERIAL PRIMARY KEY, name TEXT, phone TEXT, city TEXT, budget TEXT, message TEXT, city_tier TEXT, status TEXT DEFAULT 'new', created_at TIMESTAMPTZ DEFAULT now())`);
      await pool.query('ALTER TABLE pw_franchise_enquiries ADD COLUMN IF NOT EXISTS city_tier TEXT');
      await pool.query("ALTER TABLE pw_franchise_enquiries ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'new'");
      dbRows = (await pool.query('SELECT id,name,phone,city,budget,message,city_tier,status,created_at FROM pw_franchise_enquiries ORDER BY id DESC LIMIT 500')).rows
        .map(r => ({ ...r, city_tier: r.city_tier || null, status: r.status || 'new',
          city_name: (franchiseCityByIdOrName(r.city) || {}).name || r.city }));
    } catch (e) { console.error('franchise enquiries DB read failed:', e.message); }
  }
  const memoryOnly = franchiseEnquiries.filter(e => !e._db).map(({ _db, ...rest }) => ({ status: 'new', ...rest }));
  // Memory me status badla ho to DB row par bhi wahi dikhao (DB update fail hua ho tab bhi)
  const memById = new Map(franchiseEnquiries.map(e => [Number(e.id), e]));
  for (const r of dbRows) { const m = memById.get(Number(r.id)); if (m && m.status) r.status = m.status; }
  return [...memoryOnly, ...dbRows]
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at) || Number(b.id) - Number(a.id));
}
app.get('/api/admin/franchise-enquiries', needAdmin, async (req, res) => {
  try {
    let enquiries = await allEnquiries();
    const st = aStr(req.query.status).toLowerCase();
    if (st) enquiries = enquiries.filter(e => (e.status || 'new') === st);
    res.json({ ok: true, count: enquiries.length, enquiries });
  } catch (e) { res.status(500).json({ ok: false, error: e.message }); }
});
app.patch('/api/admin/franchise-enquiries/:id', needAdmin, async (req, res) => {
  const status = aStr(req.body.status).toLowerCase();
  if (!['new','contacted','converted','rejected'].includes(status))
    return res.status(400).json({ ok: false, error: 'Status new/contacted/converted/rejected me se chuno' });
  const mem = franchiseEnquiries.find(e => Number(e.id) === Number(req.params.id));
  if (mem) mem.status = status;
  let dbUpdated = false;
  if (pool) { try { const r = await pool.query('UPDATE pw_franchise_enquiries SET status=$1 WHERE id=$2', [status, Number(req.params.id)]);
    dbUpdated = r.rowCount > 0; } catch (e) { console.error('enquiry status DB update failed:', e.message); } }
  if (!mem && !dbUpdated) return res.status(404).json({ ok: false, error: 'Enquiry nahi mili' });
  res.json({ ok: true, id: Number(req.params.id), status, message: 'Enquiry status: ' + status });
});
app.delete('/api/admin/franchise-enquiries/:id', needAdmin, async (req, res) => {
  const before = franchiseEnquiries.length;
  franchiseEnquiries = franchiseEnquiries.filter(e => Number(e.id) !== Number(req.params.id));
  let dbDeleted = false;
  if (pool) { try { const r = await pool.query('DELETE FROM pw_franchise_enquiries WHERE id=$1', [Number(req.params.id)]);
    dbDeleted = r.rowCount > 0; } catch (e) { console.error('enquiry delete DB failed:', e.message); } }
  if (franchiseEnquiries.length === before && !dbDeleted)
    return res.status(404).json({ ok: false, error: 'Enquiry nahi mili' });
  res.json({ ok: true, message: 'Enquiry delete ho gayi 🗑️' });
});

// ---------- Dashboard stats ----------
app.get('/api/admin/stats', needAdmin, async (req, res) => {
  const all = await allOrdersMerged();
  const by_status = {};
  for (const o of all) by_status[o.status] = (by_status[o.status] || 0) + 1;
  const delivered = all.filter(o => o.status === 'delivered');
  const active = all.filter(o => ['placed','accepted','preparing','ready','picked_up'].includes(o.status));
  const rev = list => round2(list.reduce((a, o) => a + Number(o.total || 0), 0));
  const daysAgoSet = n => new Set(Array.from({ length: n }, (_, i) => istDayOffset(i)));
  const d7 = daysAgoSet(7), d30 = daysAgoSet(30), today = istDateStr();
  const by_day = last7IstDays().map(date => {
    const dayDelivered = delivered.filter(o => istDateStr(deliveredAt(o)) === date);
    return { date,
      label: new Date(date + 'T12:00:00Z').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }),
      orders: all.filter(o => istDateStr(o.created_at) === date).length, revenue: rev(dayDelivered) };
  });
  const restAgg = new Map(), dishAgg = new Map();
  for (const o of delivered) {
    const cur = restAgg.get(o.restaurant_id) || { id: o.restaurant_id,
      name: o.restaurant_name || (RESTAURANTS.find(r => r.id === o.restaurant_id) || {}).name || ('Restaurant ' + o.restaurant_id),
      city: orderCity(o), orders: 0, revenue: 0 };
    cur.orders += 1; cur.revenue = round2(cur.revenue + Number(o.total || 0)); restAgg.set(o.restaurant_id, cur);
  }
  for (const o of all) if (Array.isArray(o.items)) for (const i of o.items) {
    const cur = dishAgg.get(i.name) || { name: i.name, quantity: 0, revenue: 0 };
    cur.quantity += Number(i.quantity) || 0; cur.revenue = round2(cur.revenue + (Number(i.price) || 0) * (Number(i.quantity) || 0));
    dishAgg.set(i.name, cur);
  }
  const by_city = CITIES.map(c => {
    const co = all.filter(o => orderCity(o) === c.id);
    return { city: c.id, name: c.name, status: c.status, franchise_available: !!c.franchise_available, orders: co.length,
      revenue: rev(co.filter(o => o.status === 'delivered')),
      restaurants: RESTAURANTS.filter(r => r.city === c.id).length,
      riders: RIDERS.filter(r => (r.city || 'indore') === c.id).length };
  });
  const enquiries = await allEnquiries().catch(() => []);
  const enqByStatus = {}; for (const e of enquiries) enqByStatus[e.status || 'new'] = (enqByStatus[e.status || 'new'] || 0) + 1;
  let customerCount = Math.max(users.size, new Set(all.map(o => o.phone).filter(Boolean)).size);
  if (pool) { try { const r = await pool.query('SELECT COUNT(*)::int AS n FROM pw_users');
    customerCount = Math.max(customerCount, r.rows[0].n); } catch (e) {} }
  const revenueToday = rev(delivered.filter(o => istDateStr(deliveredAt(o)) === today));
  const revenue7 = rev(delivered.filter(o => d7.has(istDateStr(deliveredAt(o)))));
  const revenue30 = rev(delivered.filter(o => d30.has(istDateStr(deliveredAt(o)))));
  res.json({ ok: true, database: dbMode, total_orders: all.length,
    revenue: rev(delivered), revenue_today: revenueToday, revenue_7d: revenue7, revenue_30d: revenue30,
    orders_today: all.filter(o => istDateStr(o.created_at) === today).length,
    orders_7d: all.filter(o => d7.has(istDateStr(o.created_at))).length,
    orders_30d: all.filter(o => d30.has(istDateStr(o.created_at))).length,
    avg_order: delivered.length ? round2(rev(delivered) / delivered.length) : 0,
    avg_order_today: (() => { const t = delivered.filter(o => istDateStr(deliveredAt(o)) === today);
      return t.length ? round2(revenueToday / t.length) : 0; })(),
    active_orders: active.length, delivered_orders: delivered.length,
    by_day, top_restaurants: [...restAgg.values()].sort((a, b) => b.revenue - a.revenue || b.orders - a.orders).slice(0, 5),
    top_dishes: [...dishAgg.values()].sort((a, b) => b.quantity - a.quantity || b.revenue - a.revenue).slice(0, 5),
    recent_orders: pubOrders(all.slice(0, 5)),
    live_orders: pubOrders([...active].sort((a, b) => new Date(a.created_at) - new Date(b.created_at))),
    live_count: active.length,
    by_status, by_city, franchise_enquiries: enquiries.length, enquiries_count: enquiries.length,
    enquiries_by_status: enqByStatus,
    restaurants: RESTAURANTS.filter(r => !r.disabled).length, restaurants_total: RESTAURANTS.length,
    dishes: DISHES.length, riders: RIDERS.filter(r => !r.disabled).length,
    riders_online: RIDERS.filter(r => !r.disabled && r.is_online).length,
    coupons: Object.values(COUPONS).filter(c => c.active !== false).length,
    users: customerCount, customers: customerCount });
});

// ---------- Restaurants CRUD ----------
app.get('/api/admin/restaurants', needAdmin, (req, res) => {
  const city = normalizeCity(req.query.city);
  const list = city ? RESTAURANTS.filter(r => r.city === city) : RESTAURANTS;
  res.json({ ok: true, restaurants: list.map(adminRest) });
});
function applyRestaurantFields(r, body, isNew) {
  if (body.name !== undefined) r.name = aStr(body.name, 80);
  if (body.cuisines !== undefined) r.cuisines = aStr(body.cuisines, 120);
  if (body.area !== undefined) r.area = aStr(body.area, 80);
  if (body.city !== undefined) { const c = normalizeCity(body.city); if (!c) throw new Error('City sirf ordering cities me se chuno: ' + CITIES.map(x => x.name).join(', ')); r.city = c; }
  if (body.emoji !== undefined) r.emoji = aStr(body.emoji, 8) || '🍽️';
  if (body.offer_text !== undefined) r.offer_text = aStr(body.offer_text, 80);
  if (body.pin !== undefined && aStr(body.pin)) r.pin = aStr(body.pin, 12);
  for (const [field, min, max] of [['rating',0,5],['delivery_mins',1,180],['cost_for_two',0,100000],
      ['delivery_fee',0,500],['min_order',0,100000],['distance_km',0,100],['lat',-90,90],['lng',-180,180]]) {
    if (body[field] !== undefined && body[field] !== '') { const n = aNum(body[field]);
      if (n === null || n < min || n > max) throw new Error(field + ' sahi daalo (' + min + '–' + max + ')'); r[field] = n; }
  }
  if (body.is_open !== undefined) r.is_open = aBool(body.is_open);
  if (body.is_busy !== undefined) r.is_busy = aBool(body.is_busy);
  if (body.disabled !== undefined) r.disabled = aBool(body.disabled);
  if (!r.name || r.name.length < 2) throw new Error('Restaurant ka naam daalo');
  if (isNew && !r.pin) r.pin = '1234';
  return r;
}
app.post('/api/admin/restaurants', needAdmin, (req, res) => {
  try {
    const cityObj = cityById(normalizeCity(req.body.city) || 'indore');
    const r = applyRestaurantFields({ id: ++restSeq, name: '', cuisines: 'North Indian', rating: 4.5,
      delivery_mins: 25, distance_km: 2, cost_for_two: 299, offer_text: '', emoji: '🍽️', color: '#ffc400',
      is_open: true, is_busy: false, disabled: false, area: '', city: 'indore',
      lat: cityObj.lat, lng: cityObj.lng, delivery_fee: 25, min_order: 0, pin: '1234' }, req.body || {}, true);
    RESTAURANTS.push(r); saveAdminState();
    res.json({ ok: true, restaurant: adminRest(r), message: r.name + ' add ho gaya 🎉 (ID ' + r.id + ', PIN ' + r.pin + ')' });
  } catch (e) { res.status(400).json({ ok: false, error: e.message }); }
});
app.patch('/api/admin/restaurants/:id', needAdmin, (req, res) => {
  const r = RESTAURANTS.find(x => x.id === Number(req.params.id));
  if (!r) return res.status(404).json({ ok: false, error: 'Restaurant nahi mila' });
  try { applyRestaurantFields(r, req.body || {}, false); saveAdminState();
    res.json({ ok: true, restaurant: adminRest(r), message: r.name + ' update ho gaya ✅' }); }
  catch (e) { res.status(400).json({ ok: false, error: e.message }); }
});
app.post('/api/admin/restaurants/:id/toggle-open', needAdmin, (req, res) => {
  const r = RESTAURANTS.find(x => x.id === Number(req.params.id));
  if (!r) return res.status(404).json({ ok: false, error: 'Restaurant nahi mila' });
  r.is_open = req.body && req.body.is_open !== undefined ? aBool(req.body.is_open) : !r.is_open;
  saveAdminState(); res.json({ ok: true, restaurant: adminRest(r) });
});
app.post('/api/admin/restaurants/:id/toggle-busy', needAdmin, (req, res) => {
  const r = RESTAURANTS.find(x => x.id === Number(req.params.id));
  if (!r) return res.status(404).json({ ok: false, error: 'Restaurant nahi mila' });
  r.is_busy = req.body && req.body.is_busy !== undefined ? aBool(req.body.is_busy) : !r.is_busy;
  saveAdminState(); res.json({ ok: true, restaurant: adminRest(r) });
});
app.delete('/api/admin/restaurants/:id', needAdmin, (req, res) => {
  const idx = RESTAURANTS.findIndex(x => x.id === Number(req.params.id));
  if (idx < 0) return res.status(404).json({ ok: false, error: 'Restaurant nahi mila' });
  const r = RESTAURANTS[idx];
  if (aBool(req.query.hard) || aBool((req.body || {}).hard)) {
    RESTAURANTS.splice(idx, 1);
    for (let i = DISHES.length - 1; i >= 0; i--) if (DISHES[i].restaurant_id === r.id) DISHES.splice(i, 1);
    saveAdminState();
    return res.json({ ok: true, deleted: true, message: r.name + ' aur uski dishes delete ho gayi 🗑️' });
  }
  r.disabled = true; r.is_open = false; saveAdminState();
  res.json({ ok: true, disabled: true, restaurant: adminRest(r),
    message: r.name + ' disable ho gaya — customer ko nahi dikhega. Wapas chalu karne ke liye Edit me Enable karo' });
});

// ---------- Dishes / menu CRUD ----------
app.get('/api/admin/dishes', needAdmin, (req, res) => {
  const rid = Number(req.query.restaurant_id);
  const list = rid ? DISHES.filter(d => d.restaurant_id === rid) : DISHES;
  res.json({ ok: true, dishes: list.map(d => ({ ...d,
    restaurant_name: (RESTAURANTS.find(r => r.id === d.restaurant_id) || {}).name || '',
    city: (RESTAURANTS.find(r => r.id === d.restaurant_id) || {}).city || 'indore' })) });
});
function applyDishFields(d, body) {
  if (body.restaurant_id !== undefined) { const r = RESTAURANTS.find(x => x.id === Number(body.restaurant_id));
    if (!r) throw new Error('Restaurant chuno'); d.restaurant_id = r.id; }
  if (body.name !== undefined) d.name = aStr(body.name, 80);
  if (body.description !== undefined) d.description = aStr(body.description, 200);
  if (body.category !== undefined) d.category = aStr(body.category, 40) || 'Special';
  if (body.price !== undefined) { const n = aNum(body.price); if (n === null || n <= 0 || n > 100000) throw new Error('Dish price sahi daalo'); d.price = n; }
  if (body.is_veg !== undefined) d.is_veg = aBool(body.is_veg);
  if (body.is_bestseller !== undefined) d.is_bestseller = aBool(body.is_bestseller);
  if (body.available !== undefined) d.available = aBool(body.available);
  if (!d.name || d.name.length < 2) throw new Error('Dish ka naam daalo');
  if (!(d.price > 0)) throw new Error('Dish price sahi daalo');
  return d;
}
app.post('/api/admin/dishes', needAdmin, (req, res) => {
  try { const d = applyDishFields({ id: ++dishSeq, restaurant_id: 0, name: '', description: '', category: 'Special',
      price: 0, is_veg: true, is_bestseller: false, available: true, rating: 4.5, rating_count: 0 }, req.body || {});
    DISHES.push(d); saveAdminState(); res.json({ ok: true, dish: d, message: d.name + ' menu me add ho gayi 🍽️' }); }
  catch (e) { res.status(400).json({ ok: false, error: e.message }); }
});
app.patch('/api/admin/dishes/:id', needAdmin, (req, res) => {
  const d = DISHES.find(x => x.id === Number(req.params.id));
  if (!d) return res.status(404).json({ ok: false, error: 'Dish nahi mili' });
  try { applyDishFields(d, req.body || {}); saveAdminState();
    res.json({ ok: true, dish: d, message: d.name + ' update ho gayi ✅' }); }
  catch (e) { res.status(400).json({ ok: false, error: e.message }); }
});
app.post('/api/admin/dishes/:id/toggle-available', needAdmin, (req, res) => {
  const d = DISHES.find(x => x.id === Number(req.params.id));
  if (!d) return res.status(404).json({ ok: false, error: 'Dish nahi mili' });
  d.available = req.body && req.body.available !== undefined ? aBool(req.body.available) : !d.available;
  saveAdminState(); res.json({ ok: true, dish: d });
});
app.delete('/api/admin/dishes/:id', needAdmin, (req, res) => {
  const idx = DISHES.findIndex(x => x.id === Number(req.params.id));
  if (idx < 0) return res.status(404).json({ ok: false, error: 'Dish nahi mili' });
  const [d] = DISHES.splice(idx, 1); saveAdminState();
  res.json({ ok: true, message: d.name + ' delete ho gayi 🗑️' });
});

// ---------- Riders CRUD ----------
app.get('/api/admin/riders', needAdmin, (req, res) => res.json({ ok: true, riders: RIDERS.map(adminRider) }));
function applyRiderFields(r, body, isNew) {
  if (body.name !== undefined) r.name = aStr(body.name, 80);
  if (body.phone !== undefined) r.phone = aStr(body.phone, 15).replace(/\D/g, '').slice(-10);
  if (body.vehicle !== undefined) r.vehicle = aStr(body.vehicle, 60);
  if (body.city !== undefined) { const c = normalizeCity(body.city); if (!c) throw new Error('City sirf ordering cities me se chuno'); r.city = c; }
  if (body.pin !== undefined && aStr(body.pin)) r.pin = aStr(body.pin, 12);
  if (body.is_online !== undefined) r.is_online = aBool(body.is_online);
  if (body.disabled !== undefined) r.disabled = aBool(body.disabled);
  if (!r.name || r.name.length < 2) throw new Error('Rider ka naam daalo');
  if (r.phone && r.phone.length !== 10) throw new Error('Rider ka 10 digit phone daalo');
  if (isNew && !r.pin) throw new Error('Rider PIN daalo (jaise 5555)');
  return r;
}
app.post('/api/admin/riders', needAdmin, (req, res) => {
  try { const r = applyRiderFields({ id: ++riderSeq, name: '', phone: '', vehicle: 'Bike', is_online: true,
      disabled: false, city: 'indore', pin: '' }, req.body || {}, true);
    RIDERS.push(r); saveAdminState();
    res.json({ ok: true, rider: adminRider(r), message: r.name + ' rider add ho gaya 🛵 (ID ' + r.id + ', PIN ' + r.pin + ')' }); }
  catch (e) { res.status(400).json({ ok: false, error: e.message }); }
});
app.patch('/api/admin/riders/:id', needAdmin, (req, res) => {
  const r = RIDERS.find(x => x.id === Number(req.params.id));
  if (!r) return res.status(404).json({ ok: false, error: 'Rider nahi mila' });
  try { applyRiderFields(r, req.body || {}, false); saveAdminState();
    res.json({ ok: true, rider: adminRider(r), message: r.name + ' update ho gaya ✅' }); }
  catch (e) { res.status(400).json({ ok: false, error: e.message }); }
});
app.post('/api/admin/riders/:id/toggle-online', needAdmin, (req, res) => {
  const r = RIDERS.find(x => x.id === Number(req.params.id));
  if (!r) return res.status(404).json({ ok: false, error: 'Rider nahi mila' });
  r.is_online = req.body && req.body.online !== undefined ? aBool(req.body.online) : !r.is_online;
  saveAdminState(); res.json({ ok: true, rider: adminRider(r) });
});
app.delete('/api/admin/riders/:id', needAdmin, (req, res) => {
  const idx = RIDERS.findIndex(x => x.id === Number(req.params.id));
  if (idx < 0) return res.status(404).json({ ok: false, error: 'Rider nahi mila' });
  const r = RIDERS[idx];
  if (aBool(req.query.hard) || aBool((req.body || {}).hard)) {
    RIDERS.splice(idx, 1); saveAdminState();
    return res.json({ ok: true, deleted: true, message: r.name + ' delete ho gaya 🗑️' });
  }
  r.disabled = true; r.is_online = false; saveAdminState();
  res.json({ ok: true, disabled: true, rider: adminRider(r), message: r.name + ' disable ho gaya — login nahi kar payega' });
});

// ---------- Customers + wallet ----------
app.get('/api/admin/customers', needAdmin, async (req, res) => {
  const all = await allOrdersMerged();
  const map = new Map();
  const put = (phone, patch) => { if (!phone) return;
    map.set(phone, { phone, name: 'Parcelwalaa User', wallet: 0, referral_code: referralCodeFor(phone),
      referred_by: null, orders_count: 0, total_spent: 0, last_order_at: null, ...(map.get(phone) || {}), ...patch }); };
  if (pool) { try { const r = await pool.query('SELECT phone,name,wallet,referral_code,referred_by FROM pw_users LIMIT 1000');
    for (const row of r.rows) put(row.phone, { name: row.name || 'Parcelwalaa User', wallet: round2(row.wallet),
      referral_code: row.referral_code || referralCodeFor(row.phone), referred_by: row.referred_by || null }); } catch (e) {} }
  for (const u of users.values()) put(u.phone, { name: u.name, wallet: round2(u.wallet),
    referral_code: u.referral_code, referred_by: u.referred_by });
  for (const o of all) { put(o.phone, {}); const c = map.get(o.phone);
    c.orders_count += 1; if (o.status === 'delivered') c.total_spent = round2(c.total_spent + Number(o.total || 0));
    if (!c.last_order_at || new Date(o.created_at) > new Date(c.last_order_at)) c.last_order_at = o.created_at; }
  let list = [...map.values()].sort((a, b) => b.orders_count - a.orders_count);
  const q = aStr(req.query.q).toLowerCase();
  if (q) list = list.filter(c => (c.name + c.phone + (c.referral_code || '')).toLowerCase().includes(q));
  res.json({ ok: true, count: list.length, customers: list });
});
app.post('/api/admin/customers/:phone/wallet', needAdmin, async (req, res) => {
  const phone = aStr(req.params.phone).replace(/\D/g, '').slice(-10);
  const amount = aNum(req.body.amount);
  if (phone.length !== 10) return res.status(400).json({ ok: false, error: '10 digit phone daalo' });
  if (amount === null || amount === 0 || Math.abs(amount) > 100000)
    return res.status(400).json({ ok: false, error: 'Wallet amount sahi daalo (jaise 100 ya -50)' });
  const u = ensureUser(phone, aStr(req.body.name) || undefined);
  if (pool) await syncUserFromDb(u);
  u.wallet = round2(Math.max(0, round2(u.wallet) + amount));
  await persistUserWallet(u);
  res.json({ ok: true, phone, wallet: round2(u.wallet),
    message: amount > 0 ? `₹${amount} wallet me add ho gaya — ab balance ₹${round2(u.wallet)}` : `₹${Math.abs(amount)} wallet se kata — ab balance ₹${round2(u.wallet)}` });
});

// ---------- Coupons CRUD ----------
app.get('/api/admin/coupons', needAdmin, (req, res) =>
  res.json({ ok: true, coupons: Object.values(COUPONS) }));
function applyCouponFields(c, body) {
  if (body.code !== undefined) c.code = aStr(body.code, 24).toUpperCase().replace(/\s+/g, '');
  if (body.description !== undefined) c.description = aStr(body.description, 100);
  if (body.type !== undefined) { if (!['percent','flat','free_delivery'].includes(body.type)) throw new Error('Coupon type percent/flat/free_delivery chuno'); c.type = body.type; }
  if (body.value !== undefined) { const n = aNum(body.value); if (n === null || n < 0) throw new Error('Coupon value sahi daalo'); c.value = n; }
  if (body.max !== undefined) c.max = body.max === '' || body.max === null ? null : aNum(body.max);
  if (body.min !== undefined) { const n = aNum(body.min); if (n === null || n < 0) throw new Error('Min order sahi daalo'); c.min = n; }
  if (body.active !== undefined) c.active = aBool(body.active);
  if (body.auto !== undefined) c.auto = aBool(body.auto);
  if (!c.code || c.code.length < 3) throw new Error('Coupon code daalo (jaise WELCOME100)');
  if (c.type === 'percent' && (c.value <= 0 || c.value > 100)) throw new Error('Percent discount 1–100 rakho');
  if (c.type === 'flat' && c.value <= 0) throw new Error('Flat discount amount daalo');
  if (!c.description) c.description = c.type === 'percent' ? `${c.value}% OFF` : c.type === 'flat' ? `₹${c.value} OFF` : 'Free delivery';
  return c;
}
app.post('/api/admin/coupons', needAdmin, (req, res) => {
  try { const c = applyCouponFields({ code: '', description: '', type: 'percent', value: 0, max: null, min: 0, active: true, auto: true }, req.body || {});
    if (COUPONS[c.code]) return res.status(409).json({ ok: false, error: 'Ye coupon code pehle se hai — edit karo ya doosra code rakho' });
    COUPONS[c.code] = c; saveAdminState();
    res.json({ ok: true, coupon: c, message: 'Coupon ' + c.code + ' ban gaya 🎟️' }); }
  catch (e) { res.status(400).json({ ok: false, error: e.message }); }
});
app.patch('/api/admin/coupons/:code', needAdmin, (req, res) => {
  const oldCode = aStr(req.params.code).toUpperCase();
  const c = COUPONS[oldCode];
  if (!c) return res.status(404).json({ ok: false, error: 'Coupon nahi mila' });
  try { applyCouponFields(c, req.body || {});
    if (c.code !== oldCode) { if (COUPONS[c.code]) { c.code = oldCode; throw new Error('Ye coupon code pehle se hai'); }
      delete COUPONS[oldCode]; COUPONS[c.code] = c; }
    saveAdminState(); res.json({ ok: true, coupon: c, message: 'Coupon ' + c.code + ' update ho gaya ✅' }); }
  catch (e) { res.status(400).json({ ok: false, error: e.message }); }
});
app.post('/api/admin/coupons/:code/toggle', needAdmin, (req, res) => {
  const c = COUPONS[aStr(req.params.code).toUpperCase()];
  if (!c) return res.status(404).json({ ok: false, error: 'Coupon nahi mila' });
  c.active = req.body && req.body.active !== undefined ? aBool(req.body.active) : c.active === false;
  saveAdminState(); res.json({ ok: true, coupon: c });
});
app.post('/api/admin/coupons/:code/toggle-auto', needAdmin, (req, res) => {
  const c = COUPONS[aStr(req.params.code).toUpperCase()];
  if (!c) return res.status(404).json({ ok: false, error: 'Coupon nahi mila' });
  c.auto = req.body && req.body.auto !== undefined ? aBool(req.body.auto) : c.auto === false;
  saveAdminState(); res.json({ ok: true, coupon: c, message: c.code + (c.auto ? ' ab automatic lagega 🎟️' : ' ab automatic nahi lagega') });
});
app.delete('/api/admin/coupons/:code', needAdmin, (req, res) => {
  const code = aStr(req.params.code).toUpperCase();
  if (!COUPONS[code]) return res.status(404).json({ ok: false, error: 'Coupon nahi mila' });
  delete COUPONS[code]; saveAdminState();
  res.json({ ok: true, message: 'Coupon ' + code + ' delete ho gaya 🗑️' });
});

// ---------- Cities ----------
app.get('/api/admin/cities', needAdmin, (req, res) => res.json({ ok: true, cities: CITIES.map(c => ({ ...c,
  restaurants: RESTAURANTS.filter(r => r.city === c.id).length,
  riders: RIDERS.filter(r => (r.city || 'indore') === c.id).length,
  pin_source: process.env['CITY_ADMIN_PIN_' + c.id.toUpperCase()] ? 'env' : 'admin/default' })) }));
app.patch('/api/admin/cities/:id', needAdmin, (req, res) => {
  const c = cityById(req.params.id);
  if (!c) return res.status(404).json({ ok: false, error: 'City nahi mili' });
  if (req.body.status !== undefined) {
    if (!['live','coming_soon'].includes(req.body.status)) return res.status(400).json({ ok: false, error: 'Status live ya coming_soon chuno' });
    c.status = req.body.status;
    if (c.status === 'live') c.franchise_available = false;
  }
  if (req.body.franchise_available !== undefined) c.franchise_available = c.status === 'live' ? false : aBool(req.body.franchise_available);
  syncFranchiseCatalogCity(c); saveAdminState();
  res.json({ ok: true, city: c, message: c.name + ' ab ' + (c.status === 'live' ? 'LIVE hai 🟢' : 'jald aa raha hai 🟠') });
});
app.post('/api/admin/cities/:id/pin', needAdmin, (req, res) => {
  const c = cityById(req.params.id);
  if (!c) return res.status(404).json({ ok: false, error: 'City nahi mili' });
  const pin = aStr(req.body.pin, 12);
  if (!/^\d{4,8}$/.test(pin)) return res.status(400).json({ ok: false, error: 'PIN 4–8 digit ka rakho' });
  CITY_ADMIN_PINS[c.id] = pin; saveAdminState();
  const envSet = !!process.env['CITY_ADMIN_PIN_' + c.id.toUpperCase()];
  res.json({ ok: true, city: c.id, message: envSet
    ? c.name + ' ka PIN save ho gaya, lekin Render env var CITY_ADMIN_PIN_' + c.id.toUpperCase() + ' set hai — login par wahi chalega, use bhi badlo'
    : c.name + ' city-admin PIN badal gaya 🔐 Naya PIN partner ko batao' });
});


// Parcel AI — Hinglish rule-based recommendations (real dishes from menu)
app.post('/api/parcel-ai', (req, res) => {
  const raw = String(req.body.message || '');
  const msg = raw.toLowerCase();
  // Support/refund intent pehle — khana recommend nahi karna hai
  if (/refund|paisa wapas|paise wapas|cancel|order.*(status|kaha|late)|late ho|missing|galat item|complaint|help|support|payment.*(dikkat|fail|kat)/.test(msg)) {
    const idMatch = msg.match(/(?:order\s*#?\s*)(\d{1,6})/) || msg.match(/#\s*(\d{1,6})/);
    if (!req.phone) return res.json({ ok: true, support: true, dishes: [],
      reply: 'Ye support wala sawaal hai 🙏 Pehle login karo, phir apna order number batao (jaise "order 21 refund") — main tumhare hi order ka status bata dunga. Bina login kisi ka order nahi dikha sakta.' });
    if (!idMatch) return res.json({ ok: true, support: true, dishes: [],
      reply: 'Samajh gaya, support chahiye 🙏 Apna order number batao (jaise "order 21 ka refund status") ya Mere Orders me order kholkar Help dabao — waha se support ko message jayega.' });
    const o = orders.find(x => x.id === Number(idMatch[1]) && x.phone === req.phone);
    if (!o) return res.json({ ok: true, support: true, dishes: [],
      reply: 'Order #' + idMatch[1] + ' tumhare account me nahi mila 😅 Order number check karke batao, ya Mere Orders me dekho.' });
    let reply = 'Order #' + o.id + ' ka status: ' + o.status + ' · ' + (o.restaurant_name || '') + ' · ₹' + o.total + ' · ' + String(o.payment || '').toUpperCase() + '.';
    if (['cancelled','rejected'].includes(o.status)) {
      if (o.wallet_refunded) reply += ' Wallet se kata paisa wallet me wapas aa gaya hai 👛';
      else if (String(o.payment).toLowerCase() === 'cod') reply += ' COD tha, koi paisa kata hi nahi tha — refund ki zaroorat nahi.';
      else reply += ' UPI/Card abhi demo payment hai, asli paisa kata hi nahi tha — isliye bank refund nahi aayega. Real payment launch par refund status yahi dikhega.';
    } else if (o.status === 'delivered') reply += ' Khana pahunch gaya tha 🎉 Kuch dikkat hai to Mere Orders → Help se batao.';
    else reply += ' Order chal raha hai 🛵 Tracking page par live status dikhega.';
    return res.json({ ok: true, support: true, dishes: [], reply });
  }
  // Budget sirf tab jab paiso ke context me number ho (order number ko budget mat samjho)
  let budget = null;
  const bm = msg.match(/(?:₹|rs\.?|rupee[s]?)\s*(\d{2,4})/) || msg.match(/(\d{2,4})\s*(?:₹|rs\.?|rupee|ke andar|ke under|under|me\b|mein\b|tak\b)/)
    || msg.match(/budget[^0-9]{0,12}(\d{2,4})/);
  if (bm) budget = Number(bm[1]);
  const aiCity = normalizeCity(req.body.city);
  let poolD = DISHES.filter(d => d.available && (RESTAURANTS.find(r => r.id === d.restaurant_id) || {}).is_open
    && (!aiCity || (RESTAURANTS.find(r => r.id === d.restaurant_id) || {}).city === aiCity));
  if (/veg|shakahari/.test(msg) && !/non/.test(msg)) poolD = poolD.filter(d => d.is_veg);
  if (/non.?veg|chicken|mutton|egg/.test(msg)) poolD = poolD.filter(d => !d.is_veg);
  for (const cat of ['pizza','biryani','burger','chinese','momos','dosa','south','thali','roll','dessert','cake','healthy','salad','chai','maggi'])
    if (msg.includes(cat)) { const f = poolD.filter(d => (d.category + d.name).toLowerCase().includes(cat)); if (f.length) poolD = f; }
  if (budget) poolD = poolD.filter(d => d.price <= budget); // hard limit — upar wala kabhi nahi
  poolD.sort((a, b) => (b.is_bestseller - a.is_bestseller) || (budget ? b.price - a.price : a.price - b.price));
  const picks = poolD.slice(0, 3).map(d => ({ ...pubDish(d), restaurant_name: RESTAURANTS.find(r => r.id === d.restaurant_id).name }));
  const reply = picks.length
    ? `Bilkul! ${budget ? '₹' + budget + ' ke andar ' : ''}ye best options hain 👇 ${picks.map(p => `${p.name} ₹${p.price} (${p.restaurant_name})`).join(', ')}. Neeche ADD dabakar cart me daal lo, best coupon automatic lagega!`
    : (budget ? '₹' + budget + ' ke andar is type ka kuch nahi mila 😅 Budget thoda badhao ya doosra khana batao — pizza, biryani, dosa?'
              : 'Sorry, iske liye kuch nahi mila. Pizza, biryani, burger ya dosa try karo?');
  res.json({ ok: true, reply, dishes: picks });
});

app.get('/restaurant', (req, res) => res.sendFile(path.join(__dirname, 'public', 'restaurant.html')));
app.get('/rider', (req, res) => res.sendFile(path.join(__dirname, 'public', 'rider.html')));
app.get('/admin', (req, res) => res.sendFile(path.join(__dirname, 'public', 'admin.html')));
app.get('/website', (req, res) => res.sendFile(path.join(__dirname, 'public', 'website.html')));
app.get('/franchise', (req, res) => res.sendFile(path.join(__dirname, 'public', 'franchise.html')));
app.get('/city-admin', (req, res) => res.sendFile(path.join(__dirname, 'public', 'city-admin.html')));
app.get('/privacy', (req, res) => res.sendFile(path.join(__dirname, 'public', 'privacy.html')));
app.get('/terms', (req, res) => res.sendFile(path.join(__dirname, 'public', 'terms.html')));
app.get('/refund', (req, res) => res.sendFile(path.join(__dirname, 'public', 'refund.html')));
app.get('/delete-account', (req, res) => res.sendFile(path.join(__dirname, 'public', 'delete-account.html')));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.listen(PORT, () => console.log(`Parcelwalaa live on port ${PORT} | DB: ${dbMode}`));
