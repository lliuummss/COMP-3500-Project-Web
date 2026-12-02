# Same-City Courier System

This is our group project for **COMP 3500SEF**. We built a small web app for sending parcels within Hong Kong. A sender creates and pays for an order, a dispatcher assigns a rider, and the rider takes the parcel to a storage point. The recipient can then check its status with the tracking number and the last four digits of their phone number.

The payment is simulated. In this project, `DELIVERED` means the parcel has reached a storage point. Collection by the recipient is recorded separately.

## Run the project

Use Node.js 24 and npm for this ZIP. Extract it and open a terminal in the `Same-City-Courier` folder that contains `package.json`.

```bash
npm ci
cp .env.example .env
npm run db:seed
npm start
```

Change `SESSION_SECRET` and `PAYMENT_SECRET` in `.env` to two different long random strings before starting the app. On Windows, you can copy `.env.example` to `.env` in File Explorer instead of using `cp`.

Open **http://localhost:3100** in your browser. The SQLite database is created at `data/courier.sqlite`. You do not need to install a separate database server. Run `npm test` to run the tests.

If you already have a local database from an earlier version, restart the app and run `npm run db:seed` again to add the sample Sha Tin point and second Rider. Existing orders and accounts remain in place. Update any older custom storage points in **Admin** so they have a district and opening hours.

## Demo accounts

Run `npm run db:seed` first. All five accounts start with the password `Demo1234!`.

| Role | Email |
| --- | --- |
| Sender | `sender@example.com` |
| Dispatcher | `dispatcher@example.com` |
| Rider | `rider@example.com` |
| Rider (second account for reassignment) | `rider2@example.com` |
| Administrator | `admin@example.com` |

These accounts are only for trying the app locally. Please do not use them for a public deployment.

## Try one delivery

1. Log in as **Sender** and create an order. Fill in the Hong Kong districts, addresses, parcel details, estimated weight, and recipient details. You can use `98765432` as the recipient phone number. Save the tracking number, then click **Simulate payment**.
2. Log in as **Dispatcher**. Choose **Assign orders**, open the paid order, and select a Rider. **Change rider** and **Delivery issues** have their own pages.
3. Log in as **Rider**. Start pickup, confirm pickup, then choose an open storage point in the destination district. Enter the point's receipt reference to confirm delivery. The app saves the point, time, and reference as a delivery receipt.
4. Log out. On the home page, enter the tracking number and `5432` to check the parcel as a recipient. After delivery, the tracking page shows the storage point, arrival update, and a pickup code.
5. Log in as **Administrator** and open **Confirm parcel collection**. Enter the tracking number and pickup code to record collection. The code works once. The order stays `DELIVERED` because that status means arrival at the storage point.

The **Administrator** can add staff and storage points. Each storage point has a district, address, and daily opening hours. They can also give an existing Sender account Rider or Dispatcher access without changing that account's email or password. The user can then open each role page from the top navigation.

Accounts can hold more than one role, so dispatch has a conflict-of-interest rule. A Dispatcher cannot assign themselves, dispatch an order they placed, or manage an order assigned to them as a Rider. A Rider also cannot take an order they placed. The server applies these rules to initial assignment, reassignment, failed-order handling, and dispute decisions; the dispatch pages hide unavailable choices.

In **My orders**, the sender can filter orders by payment, delivery, issue, delivered, and cancelled status. The sender can cancel an order until pickup is confirmed. If it was already paid, the app records a **mock refund** and removes any active Rider assignment. No real money moves.

The Sender's **Delivery updates** page shows in-app messages for assignment, pickup, arrival, and collection. No SMS or email is sent. A Rider can report a pickup or delivery issue. For a pickup issue, the Dispatcher can assign a different Rider or cancel the order. After pickup, the Dispatcher can confirm delivery with a receipt or cancel; the app does not model a custody transfer to a new Rider. A cancelled failed order is marked for refund review.

For 48 hours after delivery to a storage point, the Sender can submit one dispute from the order page. The Dispatcher reviews it in **Customer disputes** and sends a written decision. This records the decision only; it does not issue compensation or a refund automatically.

## How we built it

We used Node.js, Express 5, EJS, Bootstrap 5, SQLite (`better-sqlite3`), and `express-session`. Pages are rendered on the server, with a little browser JavaScript for form checks and the price preview. Tests use Node's built-in test runner.

Lecture 6 describes layered architecture as grouping related functions into layers that serve the layer above. We used that idea like this:

| Layer | Files | Job |
| --- | --- | --- |
| Presentation | `src/views/`, `src/public/` | Show pages and collect form input. |
| Web interaction | `src/routes/`, `src/controllers/`, `src/app.js` | Map URLs, check the session and CSRF token, call services, and choose a response. |
| Application | `src/services/` | Run order workflows, role checks, page queries, and payment simulation. |
| Domain | `src/domain/` | Define validation, price, status, and storage-point rules without database access. |
| Data access | `src/repositories/` | Provide named operations for users, orders, payments, points, and other records. SQL is kept here. |
| Storage | `src/db/`, `data/courier.sqlite` | Create and store the SQLite database. |

For MVC, the **View** is the EJS template, the **Controller** is the Express handler in `src/controllers/web.js`, and the **Model** is the domain, service, and repository code that holds the data and operations. `src/routes/web.js` only connects URLs to controller actions. The service calls pure domain rules and repository methods; the domain code does not query SQLite.

For example, when a Sender submits **Create order**, the browser posts the form to `/sender/orders`. Express parses it and checks the session and CSRF token. The route calls the controller; the controller passes the input to the courier service. The service checks the Sender role, validates the form with domain rules, calculates the fee, and asks the repository to save the order, pending payment, and status event in one transaction. The controller redirects to the order page. That page's controller asks the page-data service for the saved details and renders the EJS View. A validation error instead renders the form with field messages.

This folder layout is our implementation of the lecture's patterns; the lecture does not prescribe these exact folder names.

The main order path is `CREATED → PAID → ASSIGNED → PICKING_UP → PICKED_UP → DELIVERED`. A Rider issue moves the order to `FAILED` until a Dispatcher resolves it. Orders in `CREATED` have a 15-minute payment window. The Rider task page shows pickup and destination addresses plus sender and recipient contact details.

We use the same opening hours every day, in Hong Kong time, without holiday schedules. Points with no district are not eligible for delivery until an Administrator updates them. This matters for databases created before districts were added. The seeded points include a Sha Tin point and have long demo hours. Delivery proof is a manually entered receipt reference, not a photo. A pickup code has no expiry in this local version but becomes invalid after collection. The code is visible only after the recipient passes the tracking check; the tracking number plus phone last four digits is still a weak check for a public website.

We chose a simple weight-based price for this version: HK$35 up to 1 kg, then HK$7 for each extra 0.5 kg up to 5 kg, and HK$12 for each extra 1 kg above 5 kg. Weight is rounded up to the next step. These are **our project prices**, not a courier company's official rates. The server calculates the price again when the order is created.

## What is not finished

There is no real payment, refund, SMS/email delivery, map, photo proof, or automatic compensation yet. We have not added volumetric-weight pricing or a background job for expired orders. Sessions are stored in memory, and the current SQLite setup is intended for local use. Before putting the app online, we would need persistent storage, stronger protection and rate limits for public tracking and pickup codes, and new passwords for the demo accounts.
