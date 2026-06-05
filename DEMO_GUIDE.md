# ERP System — Demo Guide

## Before the Demo (Setup)

### 1. Start the system
```
# Terminal 1 — Backend
cd backend
python run.py

# Terminal 2 — Frontend
cd frontend
npm run dev
```
Open **http://localhost:5173** in your browser.

---

### 2. Create the demo users
Log in with your admin (TO) account, go to **Admin → Users & Roles**, and create one user per department:

| Full Name         | Username    | Role                 |
|-------------------|-------------|----------------------|
| Production Staff  | prod1       | Production           |
| Inventory Staff   | inv1        | Inventory Management |
| Sales Staff       | sales1      | (assign Sales role)  |
| Accounting Staff  | acct1       | (assign Accounting role) |

Give each a simple password for the demo (e.g. `Demo1234`).

---

### 3. Add demo products
Go to **Inventory → Products** and create:

**Finished goods (products you sell):**
- Finished Product A — set a unit price
- Finished Product B — set a unit price

**Components (raw materials):**
- Component X — used in Product A
- Component Y — used in Product A and/or B

**Set a Bill of Materials (BOM):**
Go to the BOM section for Finished Product A and add Component X and Component Y with quantities per unit.

---

### 4. Add a client and a sales order
- Go to **Sales → Clients**, create a client (e.g. "Demo Client Co.")
- Go to **Sales → Orders**, create an order for that client with Finished Product A, status: Draft

---

### 5. Add some starting stock
Go to **Inventory → Stock Monitor**, submit an adjustment request to add initial stock for Component X and Component Y. Approve and execute it (as TO).

---

## The Demo (What to Show)

### Step 1 — Dashboard
*Logged in as TO (admin)*

Open the **Dashboard**. Point out:
- Live stock levels and which products are running low
- Pending production orders waiting for approval
- The system gives you a real-time view of the whole operation

---

### Step 2 — Products & BOM
Go to **Inventory → Products**.

- Show the product list — finished goods vs. components are clearly separated
- Open Finished Product A and show its Bill of Materials
- Point out: *"The system knows exactly what raw materials are needed to produce each product"*

---

### Step 3 — Try to ship (it will fail)
Go to **Sales → Orders**, open the draft order, confirm it, then try to **Ship** it.

If stock of Finished Product A is zero, the system will block the shipment and tell you exactly what's missing and how much. 

Point out: *"The system prevents you from shipping goods you don't actually have"*

---

### Step 4 — Production order
*Switch to the Production user account*

Go to **Production → Orders**, create a new production order for Finished Product A. The system automatically shows the BOM — which components are needed and in what quantities.

*Switch back to TO account*

Approve the production order.

*Switch back to Production account*

Execute the order. The system automatically deducts the components from stock and adds the finished product.

---

### Step 5 — Ship the order (now it works)
*Back as TO or Sales user*

Go back to the sales order and ship it. This time it succeeds. Stock of Finished Product A decreases immediately.

Point out: *"The whole chain — raw materials in, production, finished goods out — is tracked automatically"*

---

### Step 6 — Audit Log
Go to **Admin → Audit Log**.

Show the full history of everything that just happened — every stock movement, every status change, every approval — with the username and timestamp of who did it.

Point out: *"Nothing happens in the system without being recorded. You always know who did what and when."*

---

### Step 7 — Role-based access
Log in as the Inventory user (`inv1`). Show that they can see stock and submit adjustment requests, but cannot access Sales orders or Production approvals.

Log in as the Production user (`prod1`). Show that they can request and execute production orders, but cannot approve their own requests (only TO can).

Point out: *"Each person only sees and can do what their job requires. No one can touch things outside their department."*

---

## Key Points to Emphasise

**Stock integrity**
The system never lets stock go negative. Every movement — receipt, production, sale, adjustment — is validated before it's applied.

**Role separation**
Production requests → TO approves → Production executes. Sales creates orders → TO or Sales ships. No single person can complete a sensitive operation alone.

**Full audit trail**
Every action is logged to a user and timestamp. If something goes wrong, you can always trace it back.

**Runs on your network**
No internet required. No subscription. No data leaving the building. Runs on a single machine on your local network and is accessible from any computer in the office through a browser.

**Automatic notifications**
When a production order is created or stock drops below its minimum level, the system automatically emails the relevant people. No manual chasing required.

---

## If Something Goes Wrong During the Demo

| Problem | Fix |
|--------|-----|
| Backend won't start | Check that `.env` exists in `backend/` with `SECRET_KEY` set |
| Frontend shows blank page | Make sure `npm run dev` is running in the `frontend/` folder |
| Login fails | Confirm the user is marked Active in Users & Roles |
| Stock check blocks shipment unexpectedly | Go to Stock Monitor and check current levels for that product |
| Email not sending | Expected — SMTP is not configured in demo mode |
