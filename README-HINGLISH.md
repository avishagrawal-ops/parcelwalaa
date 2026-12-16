# Parcelwalaa — Launch Package 🚀
**Smart Food. Fast Delivery.**

Ye ek hi app hai: website (frontend) + API (backend) ek saath. Render / Railway jaise third-party par
free me live ho jayega. Database setup ki zaroorat nahi — bina DATABASE_URL ke app seeded data par
pura chalta hai (10 restaurants, 36 dishes, coupons, OTP login demo, cart, order, tracking, Parcel AI).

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
  orders/users reset ho jayenge. Demo/test ke liye perfect hai.
- Permanent data chahiye to: Render dashboard → **New + → PostgreSQL (Free)** banao,
  uska **Internal Database URL** copy karke Web Service ke Environment me
  `DATABASE_URL` naam se daal do. App khud tables bana lega, users/orders save rahenge.
  (Render free Postgres ki bhi expiry/limit hoti hai — dashboard me dikh jayegi.)

## Real launch ke liye abhi kya baki hai
1. **SMS OTP provider** (MSG91 / Twilio) — abhi OTP demo mode me screen par dikhta hai.
   Real launch se pehle ye zaroor badalna hai, warna koi bhi kisi ke number se login kar sakta hai.
2. **Payment gateway** (Razorpay) — abhi UPI/Card app ke andar hi "paid" ho jata hai.
3. **Custom domain** (jaise parcelwalaa.in) + HTTPS — Render par domain jod sakte ho.
4. **Restaurant panel + Rider app** — abhi order sirf customer side par hai.
5. Real restaurants, menu, photos, prices aur delivery area ki setting.
6. Paid plan (Render Starter ~$7/month) taaki app soye nahi aur fast rahe.

## Local test (apne computer par)
```
npm install
npm start
```
Phir browser me: http://localhost:3100
