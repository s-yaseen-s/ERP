"""Generates DEMO_GUIDE.pdf from the demo guide content."""
from fpdf import FPDF
from fpdf.enums import XPos, YPos
import os

OUT = os.path.join(os.path.dirname(__file__), "..", "DEMO_GUIDE.pdf")


class PDF(FPDF):
    def header(self):
        self.set_font("Helvetica", "B", 9)
        self.set_text_color(120, 120, 120)
        self.cell(0, 8, "ERP System - Demo Guide", align="R")
        self.ln(4)
        self.set_draw_color(200, 200, 200)
        self.line(10, self.get_y(), 200, self.get_y())
        self.ln(4)

    def footer(self):
        self.set_y(-13)
        self.set_font("Helvetica", "", 8)
        self.set_text_color(150, 150, 150)
        self.cell(0, 8, f"Page {self.page_no()}", align="C")

    def h1(self, text):
        self.ln(4)
        self.set_font("Helvetica", "B", 16)
        self.set_text_color(30, 30, 30)
        self.cell(0, 10, text, new_x=XPos.LMARGIN, new_y=YPos.NEXT)
        self.set_draw_color(60, 100, 180)
        self.set_line_width(0.6)
        self.line(10, self.get_y(), 200, self.get_y())
        self.set_line_width(0.2)
        self.ln(4)

    def h2(self, text):
        self.ln(3)
        self.set_font("Helvetica", "B", 12)
        self.set_text_color(40, 80, 160)
        self.cell(0, 8, text, new_x=XPos.LMARGIN, new_y=YPos.NEXT)
        self.ln(1)

    def h3(self, text):
        self.ln(2)
        self.set_font("Helvetica", "B", 10)
        self.set_text_color(60, 60, 60)
        self.cell(0, 7, text, new_x=XPos.LMARGIN, new_y=YPos.NEXT)

    def body(self, text):
        self.set_font("Helvetica", "", 10)
        self.set_text_color(50, 50, 50)
        self.multi_cell(0, 6, text)
        self.ln(1)

    def em(self, text):
        self.set_font("Helvetica", "I", 10)
        self.set_text_color(80, 80, 80)
        self.multi_cell(0, 6, text)
        self.ln(1)

    def bullet(self, text):
        self.set_font("Helvetica", "", 10)
        self.set_text_color(50, 50, 50)
        self.set_x(10)
        self.cell(8, 6, "  -", new_x=XPos.RIGHT, new_y=YPos.TOP)
        self.multi_cell(self.epw - 8, 6, text)
        self.set_x(10)

    def code(self, text):
        self.set_font("Courier", "", 9)
        self.set_fill_color(240, 240, 245)
        self.set_text_color(40, 40, 40)
        self.set_x(15)
        self.multi_cell(0, 5.5, text, fill=True)
        self.ln(1)

    def table_header(self, cols, widths):
        self.set_font("Helvetica", "B", 9)
        self.set_fill_color(60, 100, 180)
        self.set_text_color(255, 255, 255)
        for text, w in zip(cols, widths):
            self.cell(w, 7, str(text), border=1, fill=True)
        self.ln()

    def table_row(self, cols, widths):
        self.set_font("Helvetica", "", 9)
        self.set_fill_color(248, 249, 252)
        self.set_text_color(40, 40, 40)
        for text, w in zip(cols, widths):
            self.cell(w, 7, str(text), border=1, fill=True)
        self.ln()


pdf = PDF()
pdf.set_auto_page_break(auto=True, margin=18)
pdf.add_page()

# Title
pdf.set_font("Helvetica", "B", 22)
pdf.set_text_color(30, 30, 30)
pdf.ln(6)
pdf.cell(0, 12, "ERP System", new_x=XPos.LMARGIN, new_y=YPos.NEXT, align="C")
pdf.set_font("Helvetica", "", 14)
pdf.set_text_color(80, 80, 80)
pdf.cell(0, 8, "Demo Guide", new_x=XPos.LMARGIN, new_y=YPos.NEXT, align="C")
pdf.ln(8)

# Section 1: Before the Demo
pdf.h1("Before the Demo (Setup)")

pdf.h2("1. Start the System")
pdf.body("Open two terminal windows and run the following commands:")
pdf.code("# Terminal 1 - Backend\ncd backend\npython run.py\n\n# Terminal 2 - Frontend\ncd frontend\nnpm run dev")
pdf.body("Then open http://localhost:5173 in your browser.")

pdf.h2("2. Create Demo Users")
pdf.body("Log in with your admin (TO) account, go to Admin -> Users & Roles, and create one user per department:")
pdf.ln(1)
pdf.table_header(["Full Name", "Username", "Role"], [70, 50, 70])
pdf.table_row(["Production Staff", "prod1", "Production"], [70, 50, 70])
pdf.table_row(["Inventory Staff", "inv1", "Inventory Management"], [70, 50, 70])
pdf.table_row(["Sales Staff", "sales1", "Sales"], [70, 50, 70])
pdf.table_row(["Accounting Staff", "acct1", "Accounting"], [70, 50, 70])
pdf.ln(3)
pdf.body("Give each user a simple password for the demo (e.g. Demo1234).")

pdf.h2("3. Add Demo Products")
pdf.body("Go to Inventory -> Products and create the following:")
pdf.h3("Finished goods (products you sell):")
pdf.bullet("Finished Product A - set a unit price")
pdf.bullet("Finished Product B - set a unit price")
pdf.h3("Components (raw materials):")
pdf.bullet("Component X - used in Product A")
pdf.bullet("Component Y - used in Product A and/or B")
pdf.h3("Set a Bill of Materials (BOM):")
pdf.body("Go to the BOM section for Finished Product A and add Component X and Component Y with quantities per unit.")

pdf.h2("4. Add a Client and a Sales Order")
pdf.bullet('Go to Sales -> Clients and create a client (e.g. "Demo Client Co.")')
pdf.bullet("Go to Sales -> Orders and create an order for that client with Finished Product A, status: Draft")

pdf.h2("5. Add Starting Stock")
pdf.body("Go to Inventory -> Stock Monitor, submit an adjustment request to add initial stock for Component X and Component Y. Approve and execute it as TO.")

# Section 2: The Demo
pdf.add_page()
pdf.h1("The Demo (What to Show)")

pdf.h2("Step 1 - Dashboard")
pdf.em("Logged in as TO (admin)")
pdf.body("Open the Dashboard. Point out:")
pdf.bullet("Live stock levels and which products are running low")
pdf.bullet("Pending production orders waiting for approval")
pdf.body('"The system gives you a real-time view of the whole operation."')

pdf.h2("Step 2 - Products & BOM")
pdf.body("Go to Inventory -> Products.")
pdf.bullet("Show the product list - finished goods vs. components are clearly separated")
pdf.bullet("Open Finished Product A and show its Bill of Materials")
pdf.em('"The system knows exactly what raw materials are needed to produce each product."')

pdf.h2("Step 3 - Try to Ship (it will fail)")
pdf.body("Go to Sales -> Orders, open the draft order, confirm it, then try to Ship it.")
pdf.body("If stock of Finished Product A is zero, the system will block the shipment and tell you exactly what is missing and how much.")
pdf.em('"The system prevents you from shipping goods you do not actually have."')

pdf.h2("Step 4 - Production Order")
pdf.em("Switch to the Production user account (prod1)")
pdf.body("Go to Production -> Orders and create a new production order for Finished Product A. The system automatically shows the BOM - which components are needed and in what quantities.")
pdf.em("Switch back to TO account")
pdf.body("Approve the production order.")
pdf.em("Switch back to Production account (prod1)")
pdf.body("Execute the order. The system automatically deducts the components from stock and adds the finished product.")

pdf.h2("Step 5 - Ship the Order (now it works)")
pdf.em("Back as TO or Sales user")
pdf.body("Go back to the sales order and ship it. This time it succeeds. Stock of Finished Product A decreases immediately.")
pdf.em('"The whole chain - raw materials in, production, finished goods out - is tracked automatically."')

pdf.h2("Step 6 - Audit Log")
pdf.body("Go to Admin -> Audit Log.")
pdf.body("Show the full history of everything that just happened - every stock movement, every status change, every approval - with the username and timestamp of who did it.")
pdf.em('"Nothing happens in the system without being recorded. You always know who did what and when."')

pdf.h2("Step 7 - Role-based Access")
pdf.body("Log in as the Inventory user (inv1). Show that they can see stock and submit adjustment requests, but cannot access Sales orders or Production approvals.")
pdf.body("Log in as the Production user (prod1). Show that they can request and execute production orders, but cannot approve their own requests - only TO can.")
pdf.em('"Each person only sees and can do what their job requires. No one can touch things outside their department."')

# Section 3: Key Points
pdf.add_page()
pdf.h1("Key Points to Emphasise")

pdf.h2("Stock Integrity")
pdf.body("The system never lets stock go negative. Every movement - receipt, production, sale, adjustment - is validated before it is applied.")

pdf.h2("Role Separation")
pdf.body("Production requests -> TO approves -> Production executes. Sales creates orders -> TO or Sales ships. No single person can complete a sensitive operation alone.")

pdf.h2("Full Audit Trail")
pdf.body("Every action is logged to a user and timestamp. If something goes wrong, you can always trace it back.")

pdf.h2("Runs on Your Network")
pdf.body("No internet required. No subscription. No data leaving the building. Runs on a single machine on your local network and is accessible from any computer in the office through a browser.")

pdf.h2("Automatic Notifications")
pdf.body("When a production order is created or stock drops below its minimum level, the system automatically emails the relevant people. No manual chasing required.")

# Section 4: Troubleshooting
pdf.h1("If Something Goes Wrong During the Demo")
pdf.ln(1)
pdf.table_header(["Problem", "Fix"], [90, 100])
pdf.table_row(["Backend won't start", "Check that .env exists in backend/ with SECRET_KEY set"], [90, 100])
pdf.table_row(["Frontend shows blank page", "Make sure npm run dev is running in frontend/"], [90, 100])
pdf.table_row(["Login fails", "Confirm the user is marked Active in Users & Roles"], [90, 100])
pdf.table_row(["Ship blocked unexpectedly", "Go to Stock Monitor and check current levels"], [90, 100])
pdf.table_row(["Email not sending", "Expected - SMTP is not configured in demo mode"], [90, 100])

pdf.output(OUT)
print(f"PDF written to: {os.path.abspath(OUT)}")
