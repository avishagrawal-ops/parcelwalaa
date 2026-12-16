# Parcelwalaa — Launch Package 🚀
**Smart Food. Fast Delivery.**

Ye ek hi app hai: website (frontend) + API (backend) ek saath. Render / Railway jaise third-party par
free me live ho jayega. Database setup ki zaroorat nahi — bina DATABASE_URL ke app seeded data par
pura chalta hai (10 restaurants, 36 dishes, coupons, OTP login demo, cart, order, tracking, Parcel AI).

## Char panels — sab connected (Swiggy/Zomato style) 🧩
| Panel | URL | Kaun use karega |
|---|---|---|
| Customer app | `/` | Khana order karne wala |
| Restaurant panel | `/restaurant` | Restaurant owner — order accept/reject, khana ready, menu, open/close |
| Rider panel | `/rider` | Delivery rider — ready order uthana, pickup, delivered, kamai |
| Admin panel | `/admin` | Owner (Avish) — dashboard, saare orders, restaurants, riders |

**Order flow:**
```
Customer order kare → placed
Restaurant accept kare → accepted → preparing (ban raha hai) → ready
Rider delivery accept kare → rider assign → picked_up → delivered 🎉
Restaurant reject kar sakta hai (rejected) · Customer/Admin cancel kar sakte hain (cancelled)
```
Har status customer ki live tracking me apne aap dikhta hai, rider assign hote hi rider ka naam bhi.

**Demo logins (real launch par badalne hain!):**
- Restaurant: ID 1–10, sabka PIN `1234`
- Rider: ID 1 Ramesh Kumar PIN `1111` · ID 2 Suresh Yadav PIN `2222` · ID 3 Amit Singh PIN `3333`
  (Rider ko har delivered order par ₹30 kamai dikhti hai.)
- Admin: `ADMIN_KEY` environment variable. Agar set nahi kiya to default `parcel-admin-change-me` hai —
  **deploy par apna strong ADMIN_KEY zaroor set karna.**
- Customer OTP abhi demo mode me screen par dikhta hai.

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
  database me save rahenge. (Menu edits, dish availability aur restaurant open/close abhi memory me
  hain — restart par seed par wapas aa jayenge. Panels live orders memory se padhte hain, isliye
  restart ke baad purane orders admin list me database se dikhenge lekin unka status aage nahi badhega.)
  (Render free Postgres ki bhi expiry/limit hoti hai — dashboard me dikh jayegi.)

## Real launch ke liye abhi kya baki hai
1. **SMS OTP provider** (MSG91 / Twilio) — abhi OTP demo mode me screen par dikhta hai.
   Real launch se pehle ye zaroor badalna hai, warna koi bhi kisi ke number se login kar sakta hai.
2. **Payment gateway** (Razorpay) — abhi UPI/Card app ke andar hi "paid" ho jata hai.
3. **Custom domain** (jaise parcelwalaa.in) + HTTPS — Render par domain jod sakte ho.
4. **Panels ke real passwords** — restaurant/rider demo PIN aur default ADMIN_KEY badalna hai,
   har restaurant/rider ka alag account banana hai. (Panels ban gaye hain: /restaurant, /rider, /admin.)
5. Real restaurants, menu, photos, prices aur delivery area ki setting.
6. Paid plan (Render Starter ~$7/month) taaki app soye nahi aur fast rahe.

## Local test (apne computer par)
```
npm install
npm start
```
Phir browser me: http://localhost:3100
