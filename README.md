# SHWE · Myanmar ride demo

[**Open web demo**](https://pitshaw8-byte.github.io/naypyitaw-bite/) · [Download current source](https://github.com/pitshaw8-byte/naypyitaw-bite/archive/refs/heads/main.zip) · [Classic demo](https://pitshaw8-byte.github.io/naypyitaw-bite/classic.html)

**SHWE** သည် ဆိုင်ကယ်၊ သုံးဘီးနှင့် EV သုံးဘီး ခရီးစဉ်များအတွက် မြန်မာဘာသာဖြင့် စမ်းသပ်နိုင်သော ဝဘ်အက်ပ်ဖြစ်ပါတယ်။ မူလ Naypyitaw Bite demo မှ ဆက်လက်တည်ဆောက်ထားပါတယ်။

| စမ်းသပ်လိုသည့်အပိုင်း | ဖွင့်ရန် |
| --- | --- |
| User နမူနာ Profile | [User demo](https://pitshaw8-byte.github.io/naypyitaw-bite/outputs/SHWE.html#demo-rider) |
| Owner နမူနာ Profile | [Owner demo](https://pitshaw8-byte.github.io/naypyitaw-bite/outputs/SHWE.html#demo-driver) |
| မူလခရီးခေါ်ယူမှု စမ်းသပ်ရန် | [Classic ride](https://pitshaw8-byte.github.io/naypyitaw-bite/classic.html) |
| လမ်းကြောင်း၊ အကောင့်၊ Admin နှင့် Live Booking | [Local setup](#local-setup) |

**စမ်းသပ်ရန်သာ** — အများသုံး demo တွင် နမူနာအချက်အလက်သာ သုံးပါ။ ယာဉ်အစစ်ခေါ်ခြင်း၊ ငွေလွှဲခြင်းနှင့် အရေးပေါ်ဝန်ဆောင်မှုသို့ ဆက်သွယ်ခြင်း မရှိပါ။ မြေပုံအတွက် တည်နေရာခွင့်ပြုချက်ကို ငြင်းနိုင်ပါတယ်။

## Choose your ride

<img src="docs/ride-choice.png" width="302" alt="SHWE mobile ride picker with three illustrated vehicle cards">

| Vehicle | Minimum fare | Road profile |
| --- | ---: | --- |
| ဆိုင်ကယ် · Motorcycle | 1,500 MMK | Motorcycle |
| သုံးဘီး · Three-wheeler | 2,500 MMK | Three-wheeler |
| EV သုံးဘီး · Electric three-wheeler | 2,500 MMK | Three-wheeler |

Owners choose their vehicle during registration. EV bookings only match approved EV Owners. The two three-wheeler categories share road rules and initial fares. Admins can adjust their commissions separately.

<img src="docs/owner-vehicles.png" width="332" alt="Owner registration with EV selected">

## Screens

<p>
<img src="docs/clean-login.png" width="30%" alt="SHWE local sign in">
<img src="docs/clean-signup.png" width="30%" alt="SHWE local sign up">
<img src="docs/team-list.png" width="30%" alt="Admin team demo">
</p>

## Latest changes through Phase 16

အကြိုက်ဆုံး Owner၊ ကြိုတင်ခရီး၊ Rewards၊ မိတ်ဆက်ဆုကြေး၊ Chat၊ အသိပေးချက်နဲ့ Support Center ကို [SHWE Local](#local-setup) မှာ စမ်းနိုင်ပါတယ်။

- **Booking** gives a favourite Owner the first offer, then searches nearby by road. Schedule a pickup from 15 minutes to 30 days ahead. Keep the local server running for dispatch.
- **Rewards and referrals** track ride points, discounts and Owner commission credits on qualifying Live bookings.
- **Chat** is available to the assigned participants during an accepted trip. Messages stay in memory and disappear when the trip ends or the server restarts.
- **Notifications** retain up to 200 notices per profile. Select Support Center separately in [Push settings](outputs/SHWE-Local/PUSH.md) to receive generic reply and status alerts.
- **Support Center** accepts requests from Profile or trip history. Authorized Admins can reply, resolve and reopen requests.
- **Login** survives server restarts with a valid browser cookie. Ordinary sessions renew during use with an eight-hour activity window and a 30-day maximum. Remember Me sets a persistent cookie for 30 days.

## Core features

- **User** — motorcycle, three-wheeler or electric three-wheeler selection, GPS pickup, destination pins, favorites, trip history and a road-based quote before booking.
- **Owner** — profiles, approval, incoming offers, optional phone calls during accepted trips, ride PIN and earnings CSV.
- **Finance** — select a month, Week 1–4 (1–7, 8–14, 15–21, 22–28) or custom dates. Month includes every date through month-end, including the 29th–31st. Local device time is used.
- **Admin** — commission on Home, User and Owner management, team permissions, SHWE password recovery and activity logs.
- **Safety** — optional family sharing during an active trip, SOS workflow and optional Maps traffic. Demo movement and demo payments are simulated.
- **Layout** — Android-style 378 × 840 portrait preview on desktop and a responsive phone layout. This release is a browser project.

## Local setup

GitHub Pages serves the static previews. Run the Node service on a Windows laptop for the SHWE booking and authentication APIs. Use Node.js 24 with npm and Edge. Run these commands in PowerShell from the project folder.

~~~powershell
npm ci
npm test
npm start
~~~

Open [SHWE Local](http://localhost:43127/) or [Admin](http://localhost:43127/admin). Choose **Demo** to try example accounts. Open separate browser profiles for separate signed-in sessions. Stop the local server with Ctrl+C.

### Road routing

Install Java 17, set JAVA_HOME or put java on PATH, then run the following once before starting the server.

~~~powershell
npm run routing
npm start
~~~

The installer downloads GraphHopper 10.2 and the Myanmar OpenStreetMap extract. Allow several GB of disk space and memory. Wait for [routing health](http://localhost:43127/routing-health) to return ready=true before requesting quotes. Check %LOCALAPPDATA%\SHWE\Routing\service.log if import fails. Quotes use road distance. No straight-line fallback is billed.

### Optional services

| Setting | Configuration |
| --- | --- |
| Google sign-in | Set SHWE_GOOGLE_CLIENT_ID to your web OAuth client ID and authorize http://localhost:43127 as a JavaScript origin. |
| Phone verification | Configure your own Twilio Verify account through outputs/SHWE-Local/Setup-SMS.ps1 or TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_VERIFY_SERVICE_SID. SMS charges may apply. New accounts require phone verification. |
| Maps and traffic | Set SHWE_MAPS_BROWSER_KEY to a Maps JavaScript API browser key restricted to your exact approved origins. |
| Admin | Use a provisioned Google Admin or assigned Admin/Editor account. There is no default live administrator or shared login code. Fresh installs can use the isolated Admin demo. |
| Family sharing | Local links stay on the laptop by default. The optional Start-Family-HTTPS.cmd uses a temporary external SSH tunnel for family viewing. Use test data and keep share links private. |

Set environment variables before starting the server. Never commit credentials, database files or real customer data. SHWE password recovery does not change a Google password. The primary Google Admin requires Google sign-in.

### Verification

The test command runs the portrait sizing, GPS, earnings, team access and safety suites. To test routing, start the local graph first and run these in another PowerShell window.

~~~powershell
node work/mm-test.mjs
node work/mm-clients.cjs
node work/session-edge.mjs
node work/phase15-test.mjs
~~~

Browser tests require Edge and Playwright. Run `npm install --no-save playwright` before running the browser checks. The session and Support Center tests use isolated fixture accounts. Push tests simulate delivery.

## Project files

- [SHWE source](outputs/SHWE.html) and [local server](outputs/SHWE-Local/server.mjs)
- [Admin dashboard](outputs/SHWE-Local/admin.html) and [access rules](outputs/SHWE-Local/admin.mjs)
- [Map providers and attribution](docs/MAPS.md) — review usage terms before any commercial use.
- [Original v1.0.0](https://github.com/pitshaw8-byte/naypyitaw-bite/tree/v1.0.0)

This repository contains a development pilot. Review privacy, identity verification, payment integration, data licensing and deployment controls before operating a public ride service.
