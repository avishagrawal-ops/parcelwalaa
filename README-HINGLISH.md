# Parcelwalaa — Launch Package 🚀
**Smart Food. Fast Delivery.**

Ye ek hi app hai: website (frontend) + API (backend) ek saath. Render / Railway jaise third-party par
free me live ho jayega. Database setup ki zaroorat nahi — bina DATABASE_URL ke app seeded data par
pura chalta hai (73 restaurants — Indore 70 (10 demo + 10 Rau + 10 mashhoor + 40 Avish ki list wale) + 3 Bhopal demo, 308 dishes, coupons, OTP login demo, cart, order, tracking, Parcel AI).

## Panels — sab connected (Swiggy/Zomato style) 🧩
| Panel | URL | Kaun use karega |
|---|---|---|
| Customer app | `/` | Khana order karne wala (city chun kar — Indore/Bhopal live) |
| Restaurant panel | `/restaurant` | Restaurant owner — order accept/reject, khana ready, menu, open/close |
| Rider panel | `/rider` | Delivery rider — apni city ke ready order uthana, pickup, delivered, kamai |
| City admin panel | `/city-admin` | Franchise partner — sirf apni city ke orders/restaurants/riders |
| Franchise page | `/franchise` | Naya franchise partner — model, investment, enquiry form |
| Admin panel | `/admin` | Owner (Avish) — dashboard, saari cities, saare orders, franchise enquiries |

**Order flow:**
```
Customer order kare → placed
Restaurant accept kare → accepted → preparing (ban raha hai) → ready
Rider delivery accept kare → rider assign → picked_up → delivered 🎉
Restaurant reject kar sakta hai (rejected) · Customer/Admin cancel kar sakte hain (cancelled)
```
Har status customer ki live tracking me apne aap dikhta hai, rider assign hote hi rider ka naam bhi.

**Demo logins (real launch par badalne hain!):**
- Restaurant: ID 1–73, sabka PIN `1234`
- Rider: ID 1 Ramesh Kumar (Indore) PIN `1111` · ID 2 Suresh Yadav (Indore) PIN `2222` ·
  ID 3 Amit Singh (Indore) PIN `3333` · ID 4 Vikram Patel (Bhopal demo) PIN `4444`
  (Rider ko har delivered order par ₹30 kamai dikhti hai. Rider ko sirf apni city ki deliveries dikhti hain.)
- City admin (`/city-admin`): Indore PIN `1234` · Bhopal PIN `2222` · Gwalior PIN `3333` ·
  Ujjain PIN `4444` · Dewas PIN `5555` · Jabalpur PIN `6666` — **ye demo PIN hain, franchise dene se pehle badalne hain**
  (env var se badlo: `CITY_ADMIN_PIN_INDORE`, `CITY_ADMIN_PIN_BHOPAL`, aise hi har city).
- Admin: `ADMIN_KEY` environment variable. Agar set nahi kiya to default `parcel-admin-change-me` hai —
  **deploy par apna strong ADMIN_KEY zaroor set karna.**
- Customer OTP abhi demo mode me screen par dikhta hai.

---

## 🤝 City-wise Franchise (har city ka apna partner)
Parcelwalaa ab city-wise franchise model par hai — har city ka ek franchise partner hota hai jo
apni city ke restaurants, riders aur orders sambhalta hai.

**Cities (`GET /api/cities`):**
| City | Status | Franchise |
|---|---|---|
| Indore (MP) | 🟢 Live | — (70 restaurants: 10 demo + 10 Rau + 10 mashhoor + 40 list wale) |
| Bhopal (MP) | 🟢 Live (demo) | — (3 demo restaurants: MP Nagar, Arera Colony, Kolar Road) |
| Gwalior (MP) | 🟠 Jald aa raha hai | ✅ Available |
| Jabalpur (MP) | 🟠 Jald aa raha hai | ✅ Available |
| Ujjain (MP) | 🟠 Jald aa raha hai | ✅ Available |
| Dewas (MP) | 🟠 Jald aa raha hai | ✅ Available |

**Model (franchise page `/franchise` par public pitch hai):**
- Franchise form me **sirf Madhya Pradesh ki 128 launch-worthy cities** hain —
  badi/medium cities + saare 55 district HQ + Tier-3 kasbe (25k+ / nagar palika) —
  `GET /api/franchise-cities` se aati hain. Order sirf Indore/Bhopal (live) se hota hai,
  Gwalior/Jabalpur/Ujjain/Dewas jald aa rahe hain, baki MP cities franchise ke liye khuli
  hain (customer app ke city picker me bhi search karke apni MP city ki franchise
  enquiry bhej sakte ho). List me na ho to MP city ka naam khud likh sakte ho.
- **Dynamic pricing — city ke tier ke hisaab se investment + royalty badalta hai:**
  Metro / Badi City **₹2 – ₹5 Lakh** (royalty 5%) · Medium City **₹1 – ₹2 Lakh** (4%) ·
  Chhoti City **₹50,000 – ₹1 Lakh** (3%)
- Royalty **3–5%** per order — baki kamai city partner ki
- Partner ko milta hai: taiyaar app + saare panels, brand, training aur support
- Customer city chunta hai; restaurants/orders/riders sab apni city se jude hain
  (`/api/restaurants?city=bhopal` sirf Bhopal ke dega, bina city ke saare — purana flow bhi chalta hai)

**Franchise enquiry flow:**
1. Partner `/franchise` par form bharta hai → `POST /api/franchise-enquiry`
   (naam + 10 digit phone + city zaroori hai)
2. Enquiry save hoti hai (memory me, aur `DATABASE_URL` hai to Postgres table
   `pw_franchise_enquiries` me — table khud ban jati hai) aur
   **ORDER_NOTIFY_EMAIL par mail bhi jata hai** 📧
3. Owner saari enquiries `/admin` panel me "🤝 Franchise Enquiries" section me dekhta hai
   (call button ke saath), city-wise orders/revenue bhi wahi dikhta hai

**City admin panel (`/city-admin`):**
- Partner apni city + PIN se login karta hai, dashboard me **sirf apni city** ke
  orders, revenue, restaurants aur riders dikhte hain — doosri city ka data server par hi
  roka jata hai (token city se bandha hota hai, query se badal nahi sakte) 🔒
- Demo PINs upar "Demo logins" me diye hain

> ⚠️ **Franchise bechne se pehle zaroor karo:**
> 1. **Saare demo PIN badlo** — city admin PIN (env var `CITY_ADMIN_PIN_<CITY>`),
>    restaurant/rider PIN aur `ADMIN_KEY`. Demo PIN sabko pata hain!
> 2. **Proper written franchise agreement** banao (investment, royalty %, area, samay,
>    dono taraf ki zimmedari — sab likhit me). Bina agreement ke paisa mat lo/do.
> 3. Bhopal ke demo restaurants/rider asli partners se badlo, aur nayi city live karne se
>    pehle waha ke asli restaurants + riders jodo.


---

## 🍽️ Rau REAL restaurants + Indore mashhoor (menu basis)
**Rau ke real naam** (public sources — restaurant Instagram/Google/Justdial/official site;
**Zomato/Swiggy se menu/photo/description copy NAHI**):
Thaade Gopal Savours, Rajput Dhaba & Family Restaurant, Wanna Puff?, Satvik Hotel Restaurant,
Shree Kripa Midway Restaurant, BBM Sandwiches, The Crush Coffee, White Crown Cafe,
Karnawath Bhojan Prashadi + Rau Circle Poha Jalebi (generic nashta point).
**Public-confirmed rates:** Rajput Dhaba (Justdial menu: Paneer Butter Masala ₹170, Chole Paneer ₹140,
Paneer Tikka Masala ₹180, Paneer Tikka ₹200, Crunchy Veg ₹140); Wanna Puff (Justdial menu:
Bombay Kaccha/Chilli Cheese Paneer Sandwich ₹155, Margherita 12" ₹375, Four Cheese 12" ₹600,
Spicy Malai Maggi ₹155); BBM Sandwiches (apna Instagram: 4-item combo ₹249, sandwich+burger ₹109,
sandwich+burger+cold drink ₹139, tandoori sandwich+cold coffee ₹111, jumbo loaded sandwich ₹139);
The Crush Coffee (public posts: burger ₹69, cold coffee/noodles/cheese chutney sandwich ₹99,
double cheese pizza ₹149; Justdial masala chai ₹80); Karnawath (public menu: bhojan thali ₹154,
mini thali ₹65, kadhi-rice ₹45, dal-rice ₹60, dal fry ₹25).
**Dish real, rate andaaz:** Thaade Gopal, Satvik, Shree Kripa (apne Instagram par veg biryani/paneer/
noodles/gulab jamun-ice cream dikhe, rate nahi), White Crown (Paneer Lababdar + Butter Garlic Naan
mashhoor, rate andaaz), Rau Circle Poha Jalebi.
**Indore mashhoor:** Gurukripa, Shree Krishna Gujarati Kadi Fafda, Little Monk, Food Fantasy,
Noor's Kitchen, 54 Praangan, Kebabsville, Johnny Hot Dog, Vijay Chaat House, Joshi Dahi Bada House
— inke rates andaaz hain.
⚠️ **Asli order se pehle owner se rate pakka karke Admin → Menu se badlo**, PIN `1234` bhi badlo.
Purana PostgreSQL snapshot ho to catalog_seed_version v2 migration Rau id14–23 ke naam/menu
khud update kar deta hai (open/busy/disabled/PIN bache rehte hain).

**Indore ke 40 aur restaurants (id 34–73):** Avish ki bheji list se naam/rating/cuisine/
cost-for-one/delivery time liya — Biryani By Kilo, Apna Sweets, Suffa, Hummus And Chips,
Dutt Guru Kripa, Saju Chef's Biryani, Shree Nakoda Dham, Tik Tik Tikka, Hotel Apna Avenue,
99 Rotiwala, Rajhans Dal Bafle, JMB, MBA Thaliwalaa, Nafees, Shreemaya Celebration,
Burger Farm, Pishori, Om Namkeen, Ravi Alpahar, Tea Bar Pocket Cafe, Mahadev, Bapu Ki Kutia,
Rasgulla House, RollsKing, Rajkamal Dal Bafle, Maharaja Kachori, Chai Thikana, Agrawal Sweets,
Guru Ji Khalsa Dhaba, DB Chinese, Hatims Kebabs, Behrouz Biryani, Indian Coffee House,
Chai Sutta Bar, Shreemaya, Natural Ice Cream, Martino'z Pizza, Nafees Bakers, Cafe Udipi,
Dal Bati Surma. Har ek ke 4 dishes cuisine-template se hain, rates cost ke hisaab se
**ANDAAZ hain — asli order se pehle owner se pakka karke Admin → Menu se badlo.**
Offer humare generic hain (list wale offer copy nahi kiye).
⚠️ **Bade chains NAHI jode** — McDonald's, Domino's, KFC, Burger King, Pizza Hut, Subway,
Starbucks franchise permission ke bina nahi jod sakte; unse likhit permission mile tabhi jodo.
Purana snapshot ho to catalog_seed_version **v3 migration** id 34–73 khud jod deta hai.

## 👑 Strong Admin Panel (`/admin`) — sab kuch yahi se control hota hai
Admin key (`ADMIN_KEY`) se login karo. Tabs me pura business hai, har button chalta hai:

**🔴 LIVE Orders (Dashboard sabse upar):** login karte hi jo order abhi chal rahe hain
(Placed/Accepted/Preparing/Ready/Picked up) bade card me dikhte hain — restaurant, customer,
amount, kitni der pehle aaya, aur wahi se Accept/Ready/Rapido/Cancel/Detail button.
Har **15 second me apne aap refresh** hota hai, naya order aaye to **sound + laal banner**
aata hai (🔔 Sound button se band/chalu). Orders tab me bade chip hain:
**🔴 Live (default) · 🧾 Saare · 🎉 Delivered · 🚫 Cancelled**.

| Tab | Kya kar sakte ho |
|---|---|
| 📊 Dashboard | Aaj/7 din/30 din revenue, orders, avg order, active orders, customers, riders online, 7-din chart, top restaurants, top dishes, city-wise performance, recent orders |
| 🧾 Orders | Search + status/city/date filter, order detail (bill, address, location map), status update (force option ke saath), cancel (wallet refund auto), rider assign, CSV export |
| 🍽️ Restaurants | Naya restaurant add, edit (naam, city, area, cuisines, delivery fee, min order, PIN), open/band, busy mode, disable/enable, delete |
| 🍔 Menu | Dish add/edit/delete, price, veg/non-veg, bestseller, available/band toggle, restaurant-wise filter |
| 🛵 Riders | Naya rider add (city + PIN), edit, online/offline, earnings, disable/enable, delete, call |
| 👥 Customers | Saare customers, wallet balance, orders, kharch, referral code, wallet me paisa add/kaato |
| 🎟️ Coupons | Coupon banao (percent/flat/free delivery), edit, chalu/band, delete, **automatic flag** — auto wala coupon customer ke cart me best bachat par khud lagega |
| 🤝 Enquiries | Franchise enquiry status (new → contacted → converted/rejected), call, WhatsApp, delete |
| 🏙️ Cities | City LIVE/coming-soon karo, franchise available on/off, city-admin PIN badlo |
| ⚙️ Settings | System status, database/mail check, test mail, health check, panel links, logout |

**Automatic coupon:** Customer ke cart me "🎟️ Best coupon automatic lagao" toggle default ON hai
(choice phone me yaad rehti hai). System active + automatic coupons me se min order pura hone par
sabse zyada bachat wala (free delivery ki value samet) khud lagata hai. Customer chahe to apna
code khud laga sakta hai ya automatic hata sakta hai; best se kam bachat wala code lagaye to
cart me better coupon ka suggestion dikhta hai. Admin har coupon ko automatic/manual kar sakta hai.

**Data save hone ki sachchai:**
- `DATABASE_URL` (PostgreSQL) hai to orders/users/wallet/enquiries ke saath-saath admin ke
  restaurant/menu/rider/coupon/city changes bhi `pw_admin_state` table me save hote hain —
  restart/redeploy ke baad bhi wahi data load hota hai. ✅
- Bina DATABASE_URL ke sab memory me hai — restart par seed data par wapas aa jayega.
- City-admin PIN admin se badlo to save hota hai, lekin Render env var
  `CITY_ADMIN_PIN_<CITY>` set hai to login par env wala PIN hi chalega.

---

## 📧 Order email notifications (har order ka mail)
Har **naya order**, **delivered**, **cancelled** aur **rejected** par
**parcelwalaa@gmail.com** par mail aayega — order number, restaurant, items, total,
payment, customer phone, address aur restaurant/admin panel ke link ke saath.
Mail fail ho jaye to bhi order kabhi nahi rukta, sirf server log me dikhta hai.

Mail bhejne ka tareeka (jo pehle mile, wahi chalega):
1. **Brevo API (sabse best, Render ke liye yahi use karo)** — Render Environment me
   `BREVO_API_KEY` daal do (brevo.com free account → SMTP & API → API Keys).
   ⚠️ **Render free tier SMTP ports (587/465) block karta hai**, isliye SMTP wala
   tareeka Render par timeout hota hai — Brevo **API HTTPS par chalta hai**, isliye
   wahi sahi raasta hai. Sender email `MAIL_FROM`/`SMTP_FROM` se aayega
   (default verified sender `avish.agrawal@medicaps.ac.in`); Brevo me jo sender
   verify kiya ho wahi set karna.
2. **Resend** — `RESEND_API_KEY` daal do (resend.com par free account).
   `MAIL_FROM` optional hai (default `onboarding@resend.dev`).
3. **SMTP** — `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS` (aur chaaho to `SMTP_PORT`).
   Sirf apne server/VPS par chalega; Render free par port block hai.
4. **FormSubmit (bina setup wala fallback)** — kuch set nahi kiya to ye chalega,
   lekin aksar block/spam hota hai, bharosa mat karo.

Kis inbox me mail jayega ye badalna ho to `ORDER_NOTIFY_EMAIL` env var badal do.

**Mail test karna ho to** (admin key ke saath):
```
curl -X POST https://parcelwalaa.onrender.com/api/admin/test-mail -H "x-admin-key: TUMHARA_ADMIN_KEY"
```
Jawab me `transport` (brevo-api/resend/smtp/formsubmit) aur result dikhega.
`https://parcelwalaa.onrender.com/health` me bhi `mail_transport` dikhta hai.

> Lambe time ke liye **Brevo API** best hai (HTTPS, Render free par bhi chalta hai).
> SMTP Render free par port-block ki wajah se nahi chalega.

---

## Render par LIVE karne ke steps (free)

### Step 1 — GitHub par code daalo (5 minute)
1. github.com par free account banao (agar nahi hai).
2. **New repository** banao, naam: `parcelwalaa` (Public ya Private, dono chalega).
3. Is folder ki saari files us repo me upload karo
   (GitHub repo page par **Add file → Upload files** se drag-drop ho jata hai).
   `node_modules` upload mat karna (hai bhi nahi is package me).

### Step 2 — Render account
1. render.com par jao → **Get Started** → GitHub se sign up karo (sabse asaan).

### Step 3 — Web Service banao
1. Render dashboard me **New +** → **Web Service**.
2. Apna `parcelwalaa` GitHub repo select karo (**Connect**).
3. Settings ye rakho:
   - **Name:** `parcelwalaa`
   - **Runtime:** Node
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Instance Type / Plan:** **Free**
4. **Environment Variables** me kuch daalne ki zaroorat nahi.
   (PORT Render khud deta hai. DATABASE_URL khali chhodo = demo data mode.)
5. **Create Web Service** dabao.

### Step 4 — Public link milega 🎉
2-4 minute me deploy ho jayega aur upar link milega, jaise:
`https://parcelwalaa.onrender.com`
Ye link kisi ko bhi bhej sakte ho — phone par app khulega, order bhi hoga.
Check karne ke liye: `https://parcelwalaa.onrender.com/health`

> Repo me `render.yaml` bhi hai — chaaho to **New + → Blueprint** se ek-click deploy bhi ho sakta hai.

### Railway alternative
railway.app → New Project → Deploy from GitHub repo → repo select karo.
Start command `npm start` auto-detect ho jata hai. Railway free trial credit deta hai,
uske baad chhota paid plan lagta hai — lambe free ke liye Render better hai.

---

## ⚠️ Free tier ki sachchai (honest note)
- Render free service **15 minute bina use ke so jati hai**. Agla visitor aayega to
  pehli baar khulne me **30-60 second** lagenge, phir normal chalegi.
- Bina DATABASE_URL ke data **memory me** hai: service restart/redeploy par
  orders/users reset ho jayenge, menu changes aur restaurant open/close bhi reset honge.
  Demo/test ke liye perfect hai.
- Permanent data chahiye to: Render dashboard → **New + → PostgreSQL (Free)** banao,
  uska **Internal Database URL** copy karke Web Service ke Environment me
  `DATABASE_URL` naam se daal do. App khud tables bana lega; users/orders aur order status/rider
  database me save rahenge. (Admin ke restaurant/menu/rider/coupon/city changes bhi `pw_admin_state` me save hote hain —
  restart ke baad wahi load honge. Panels live orders memory se padhte hain, isliye
  restart ke baad purane orders admin list me database se dikhenge lekin unka status aage nahi badhega.)
  (Render free Postgres ki bhi expiry/limit hoti hai — dashboard me dikh jayegi.)

## Real launch ke liye abhi kya baki hai
1. **SMS OTP provider** (MSG91 / Twilio) — abhi OTP demo mode me screen par dikhta hai.
   Real launch se pehle ye zaroor badalna hai, warna koi bhi kisi ke number se login kar sakta hai.
2. **Payment gateway** (Razorpay) — abhi UPI/Card app ke andar hi "paid" ho jata hai.
3. **Custom domain** (jaise parcelwalaa.in) + HTTPS — Render par domain jod sakte ho.
4. **Panels ke real passwords** — restaurant/rider/city-admin demo PIN aur default ADMIN_KEY badalna hai,
   har restaurant/rider ka alag account banana hai. (Panels ban gaye hain: /restaurant, /rider, /admin.)
5. Real restaurants, menu, photos, prices aur delivery area ki setting.
6. Paid plan (Render Starter ~$7/month) taaki app soye nahi aur fast rahe.

## Local test (apne computer par)
```
npm install
npm start
```
Phir browser me: http://localhost:3100

## 🛵 Rapido / Porter se delivery (external courier)
Apna rider na ho to order Rapido/Porter se bhej sakte ho. Rapido auto-book
nahi hota — booking unke app me haath se hoti hai, panel bas kaam asaan karta hai:
1. Order **Ready** karo → Admin Orders ya Restaurant panel me **"🛵 Rapido se bhejo"** dabao.
2. **Copy pickup** Rapido app ke Parcel pickup me paste karo, **Copy drop** drop me paste karo.
   Note me COD amount likho (sheet me saaf likha aata hai), ya **Copy full details** paste kar do.
3. Rider book ho jaye to sheet me courier (Rapido/Porter/Other), booking ref aur fee
   likhkar **"External courier bheja — mark karo"** dabao.
4. Order `picked_up` ho jayega. Customer ko Rapido/Porter ka naam ya booking ref
   KABHI nahi dikhega — use sirf "Parcelwalaa rider aa raha hai" dikhega.
   Courier ki jaankari sirf Admin/Restaurant panel ke andar rehti hai.
5. Khana pahunch jaye to Restaurant panel / Admin se **Delivered** mark karo.
Database hai to courier naam/ref/fee `pw_orders` me save rehta hai.

## 📍 Auto location (customer app)
Web/app par aate hi location maangi jati hai: permission pehle se granted na ho
to friendly location sheet khulti hai — "📍 Apni location do, paas ke restaurant
dikhayenge" + bada "Location Allow Karo" button (dabane par browser ka permission
popup aata hai; ye browser ki suraksha hai, bypass nahi ho sakta) aur
"Baad me · Rau se dekho" skip. Sheet ek session me ek hi baar dikhti hai; skip
kare to usi visit me dobara nahi, agli visit par phir aayegi jab tak Allow na ho.
Permission pehle se granted ho to sheet bilkul nahi — chup-chaap GPS fetch hota
hai. Denied ho to sheet browser settings (lock icon → Site settings → Location →
Allow) samjhati hai aur retry button deti hai. Allow karte hi area ka naam
header me aata hai, paas ke
restaurant pehle dikhte hain, aur sabse paas wala live city (60 km ke andar)
apne aap select ho jata hai. Permission pehle se mili ho to har baar chup-chaap
fetch + halka watch update chalta hai. Location mana (deny) karne par app rukta
nahi — selected city se dikhata hai aur chhota "Location on karo" banner aata hai;
usi session me dobara auto nahi maangta. Aakhri location phone me yaad rehti hai,
isliye agli baar app khulte hi purani location turant dikhti hai jab tak fresh
GPS aaye. Checkout me GPS location order ke saath apne aap jati hai.
**Default location Rau, Indore hai** (22.630, 75.805): GPS na mile/cached location
na ho to header me "Rau, Indore" dikhta hai, Rau ke restaurant sabse pehle aate
hain aur checkout address me Rau prefill rehta hai. Asli GPS milte hi wahi
location default ko override kar deti hai; doosra city select karne par Rau
default nahi lagta. Order ke saath GPS coordinates sirf asli GPS se jate hain,
default Rau ke coordinates order me nahi bheje jate.

## Competitor compare improvements (2026-12-17)
Swiggy/Zomato/Blinkit ke public feature patterns se compare karke (design/text copy nahi): Veg Only + sort/filter chips (rating, jaldi, sasta, offers, Rating 4+, 30 min), trending search chips, Order Again strip + reorder, Pure Veg badge, dish Customize add-ons (extra cheese/paneer/butter/sauce, Jain, kam/zyada teekha), cart me free-delivery progress bar, kul bachat, rider tip, restaurant note + no-contact delivery, tracking me ETA countdown + help/support chat (number privacy ke liye chat), profile me Notifications aur Saved Addresses.

- Minimalistic UI: saaf spacing, sirf yellow accent, kam badge/animation — app + website dono.

- Admin tabs slide fix: phone par touch slide, desktop par drag/wheel/‹ › arrows, active tab apne aap beech me aata hai.


## User-friendly app
Bade tap button (48px), sticky search/filter, home par Top Rated + Jaldi Delivery sections, menu me sticky category nav + Sirf Veg, ek-screen checkout numbered steps ke saath, sahi size 360-430px phone aur desktop column par.

## Compact interface + attractive banners (2026-12-18)
Avish ko interface bada-bada lag raha tha, isliye customer app ko badi food
apps jaisi compact density par kiya (branding/design copy nahi): base font
14px, heading 16-18px, header 52px, search 44px, chips 32px, category 56px,
restaurant photo 148px, dish thumb 96px, ADD/stepper 38px, bottom nav 56px,
padding 12-16px (360/390/430px par check). Bada hero hata kar chhoti greeting
strip + search ke neeche 4 attractive banner carousel: PARCEL50 (50% OFF),
FREEDEL (Free Delivery), WELCOME60 (60% OFF), Referral ₹50 wallet bonus —
yellow-black gradient + food photo, auto-slide, swipe/drag, dots; banner tap
karne par coupon cart me lagta hai, referral banner profile kholta hai.

## Pre-launch audit fixes (2026-12-19)
Boss ke audit ke code-fixable defects fix kiye:
- Cross-city order backend par reject (selected city / address city / restaurant city match zaroori); reorder par city switch prompt; coming-soon city checkout har entry par band.
- Checkout draft (address, note, no-contact, coupon) payment/tip/coupon/wallet badalne par reset nahi hota.
- Galat Indian mobile (6-9 se shuru na ho / saare digit ek jaise) OTP nahi milega.
- Kitchen order me modifiers + add-on price + customer note + no-contact dikhta hai; Jain vs Extra Pyaaz aur Kam vs Zyada Teekha ek saath nahi (client + server).
- WELCOME60 / FIRSTORDER sirf ek baar per customer (server-enforced, auto coupon me bhi nahi aayega; cancel/reject par coupon wapas mil sakta hai).
- Delivery OTP: customer ko tracking me 4-digit OTP, rider (ya external courier par restaurant) bina sahi OTP delivered nahi kar sakta; COD par collected confirmation zaroori. OTP rider/restaurant ko API me nahi dikhta.
- Account deletion Profile me + /delete-account page; /privacy, /terms, /refund pages website footer + profile se linked.
- Restaurant/rider/city-admin login pages par demo PINs ab nahi dikhte (PINs waise hi chalte hain — real launch se pehle badlo).
- Rider tip earnings me judta hai (base + tip breakdown); no-contact rider ko dikhta hai; tip naye/khali cart par saaf; saved addresses city-tagged aur checkout me sirf usi city ke; delivered COD "mil gaya" dikhta hai.
- Restaurant earnings breakdown: khana, discount, delivery, tax, tip, 10% commission andaza, net payable andaza.
- Parcel AI: refund/support sawaal par khana recommend nahi karta, login ke baad apne order ka sachha status deta hai; budget hard limit (order number ko budget nahi samajhta).
- Pending (provider chahiye): real SMS OTP aur real UPI/Card payment (Razorpay) — dono abhi demo labeled hain.
