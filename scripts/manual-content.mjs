// Content of the RMT user manual. Edit the text here, then run:  node scripts/build-manual.mjs
// Block types: p (paragraph), ul, ol, tip, warn, note, kv (table of label → meaning), video (name in video/)
const p = (t) => ({ t: 'p', v: t });
const ul = (...v) => ({ t: 'ul', v });
const ol = (...v) => ({ t: 'ol', v });
const tip = (v) => ({ t: 'tip', v });
const warn = (v) => ({ t: 'warn', v });
const kv = (rows) => ({ t: 'kv', v: rows });
const video = (name, title) => ({ t: 'video', v: name, title });
const h = (v) => ({ t: 'h', v });

export const ROLES = [
  { id: 'super_admin', name: 'Super Admin', tag: 'Organisation owner', color: '#7a2a86', blurb: 'Full control of your RMT workspace: renewals, quotations, people, departments, billing, email and integrations.' },
  { id: 'dept_admin', name: 'Department Admin', tag: 'Runs one department', color: '#2563eb', blurb: 'Manages the renewals, services and team of their own department.' },
  { id: 'user', name: 'Team User', tag: 'Day-to-day specialist', color: '#0f766e', blurb: 'Works on the renewals assigned to them: follow-ups, quotations and field visits.' },
  { id: 'ceo', name: 'CEO / Executive', tag: 'Read-only', color: '#b45309', blurb: 'A read-only executive cockpit: company health, forecasts, risks and reports.' },
  { id: 'infra_manager', name: 'Infra Manager', tag: 'Read-only', color: '#4338ca', blurb: 'A focused, read-only view of renewal facts for the departments shared with them.' },
];

export const INTRO = [
  {
    id: 'what-is-rmt', title: 'What is RMT?',
    blocks: [
      p('RMT (Renewal Management Tool) by MarsLab keeps every client contract, licence and subscription renewal in one place. It reminds your clients automatically by email, helps you send professional quotations, tracks payments, and shows managers where the business stands.'),
      ul('**One list of every renewal** with client, service, vendor, value, date and status.', '**Automatic reminders** to clients (and a copy to your own team) before each renewal date.', '**Quotations** you can build, send by email and track until the client agrees.', '**Dashboards and reports** for managers and executives.', '**Integrations**: WhatsApp, Microsoft Teams, Zoho Cliq and your finance application (Zoho Books, QuickBooks, Xero, ERPNext, Tally, SAP and others).'),
      tip('This manual uses a practice ("sandbox") workspace with sample data, so every screenshot and video shows exactly what you will see, without touching real client records.'),
    ],
  },
  {
    id: 'sign-in', title: 'Signing in',
    img: 'login.png',
    blocks: [
      p('Open your RMT web address. You will see the sign-in page.'),
      h('Sign in with your password'),
      ol('Type your **email address or username**.', 'Type your **password** (use the eye icon to check what you typed).', 'Click **Sign in**.'),
      h('Sign in with an authenticator code (no password)'),
      p('If you have set up an authenticator app (see "Two-step verification" below), click **Sign in with authenticator code**, type your email or username and the 6-digit code shown in the app.'),
      h('Your first sign-in'),
      p('When an administrator creates your account, you receive a temporary password. After you sign in with it, RMT asks you to choose your own permanent password. Choose something only you know.'),
      h('Forgot your password?'),
      ol('On the sign-in page click **Forgot password?**.', 'Follow the link sent to your email, **or** reset it using your authenticator code if you have set one up.', 'Choose a new password and sign in.'),
      tip('RMT remembers a device after a successful verification (for one year by default), so you will not be asked for the code on every visit from the same computer.'),
      h('Locked out?'),
      p('On the sign-in page click **Can\'t sign in? Contact support**, enter the email of your account and tell us what happened. The RMT support team sees it straight away. After confirming who you are, they can unlock your account, give you a temporary password, reset your authenticator app, or change your sign-in email. This also works if your organisation\'s Super Admin has left.'),
    ],
  },
  {
    id: 'two-step', title: 'Two-step verification (authenticator app)',
    img: 'super_admin-settings.png',
    blocks: [
      p('Two-step verification adds a 6-digit code from your phone to your password, so a stolen password alone cannot open your account. Your Super Admin decides which roles must use it (the Super Admin always must).'),
      h('Set it up once (about one minute)'),
      ol('Install an authenticator app on your phone: Google Authenticator, Microsoft Authenticator or Authy.', 'In RMT click the **gear (Settings)** icon next to your name at the bottom of the sidebar, then open **Security & Sign-in**.', 'Under **Two-step verification** click **Set up authenticator**.', 'In the app choose **Add account → Scan QR code** and scan the QR code shown by RMT.', 'Type the 6-digit code the app shows to confirm.', 'Save the **backup codes** RMT shows you somewhere safe. Each can be used once if you lose your phone.'),
      h('Lost your phone?'),
      p('Use one of your backup codes at sign-in, or ask your Super Admin to reset your two-step verification. You will then scan a new QR code.'),
    ],
  },
  {
    id: 'layout', title: 'Finding your way around',
    blocks: [
      ul('**Left sidebar**: every page you are allowed to open. The pin icon at the top keeps it open; unpinned, it collapses to icons. Your name, the light/dark switch and **Log out** are at the bottom.', '**Bell icon** (top right): quick view of notifications and tasks.', '**Settings** (gear icon) next to your name at the bottom of the sidebar: your profile, theme, security and **Support**.', '**AI Agent** button (bottom right): your assistant for questions about your renewals.', '**Search and filters** sit at the top of each list. Click the small funnel icon on a column heading to filter that column.', '**Settings (gear icon)** next to your name at the bottom of the sidebar: your profile picture, light / dark theme, password and two-step verification.'),
      tip('Pages you cannot see in your sidebar are simply not part of your role. See the role comparison below.'),
    ],
  },
  {
    id: 'support', title: 'Getting help (Support)',
    blocks: [
      p('Click the **gear (Settings)** icon next to your name at the bottom of the sidebar, then open the **Support** tab. Every role can use it.'),
      ol('Click **New ticket**.', 'Choose what it is about and how urgent it is, give it a short title, and describe what happened.', 'Click **Send to support**. You get a ticket number such as SUP-1009.', 'Support replies inside the same ticket and you get a notification. You can reply, and click **Mark resolved** when it is fixed.'),
      ul('Your tickets show their status: Open, Being worked on, Waiting for you, Resolved or Closed. A red dot means there is a new reply.', 'A Super Admin sees every ticket raised in the organisation; everyone else sees their own.', 'For common problems (locked account, forgotten password, lost authenticator phone) support can fix it directly from their console, so just say what is wrong.'),
      warn('Never write your password in a ticket.'),
    ],
  },
  {
    id: 'roles', title: 'Which role can do what',
    blocks: [
      kv([
        ['Super Admin', 'Everything: all departments, users, billing, email settings, integrations, pricing and audit. One per organisation.'],
        ['Department Admin', 'Manages their own department\'s renewals, services, team members and reminders. Can view costs and margins. Cannot change billing, templates or integrations.'],
        ['Team User', 'Works on assigned renewals, creates quotations, logs field visits. Sees costs only if the Super Admin allows it.'],
        ['CEO', 'Read-only access to executive dashboards and reports across all departments. Cannot change anything.'],
        ['Infra Manager', 'Read-only list of renewal facts for the departments the Super Admin ticked. No money figures, no editing. One per organisation.'],
      ]),
    ],
  },
  {
    id: 'glossary', title: 'Words used in RMT',
    blocks: [
      kv([
        ['RMT-ID / Unique ID', 'The reference RMT gives every renewal, for example DEMO-0042.'],
        ['Pending Renewal / Yet to renew', 'The renewal date is ahead (or passed) and the client has not renewed yet.'],
        ['Renewed', 'The client has renewed. A new cycle is tracked from the next renewal date.'],
        ['Expired', 'The renewal date passed without renewal.'],
        ['Cancelled', 'The client chose not to renew.'],
        ['Quotation No.', 'The number of the quotation sent for this renewal, for example QT-2026-0007. A revised quote ends in -R2, -R3…'],
        ['Invoice value / Balance', 'Amount invoiced for the renewal and what is still unpaid. These come from your finance application when it is connected.'],
        ['Payment status', 'Unpaid, Partially paid, Paid or Overdue.'],
        ['Department', 'A group of services and people, for example "Cloud Services".'],
        ['Entity', 'The legal entity or company the contract is with.'],
      ]),
    ],
  },
];

export const PAGES = {
  super_admin: [
    {
      id: 'sa-dashboard', title: 'Command Center', nav: 'Command Center', img: 'super_admin-dashboard.png',
      blocks: [
        p('Your home page. It answers "how is the business doing right now?" at a glance.'),
        kv([
          ['Organization Users', 'How many people have accounts and how they split by role.'],
          ['Platform Contracts', 'Total contract value, how many are active and how many are overdue.'],
          ['Audit Intelligence', 'Recent activity logged in the system. Click it to open Audit & Compliance.'],
          ['Quarantine Trash', 'Records waiting in the Recovery Center.'],
          ['Department Profit & Loss', 'Revenue, cost, profit and margin for each department, with overdue counts.'],
          ['Role & Access Governance', 'Everyone with an account, their role and department.'],
          ['Administrative Shortcuts', 'One-click jumps: add a user, inspect activity, open Vendor Pricing.'],
        ]),
        p('Use **Refresh** to reload the figures and **Manage Users** to go straight to Users & Access.'),
        video('tour', 'Video: sign in and tour the pages'),
      ],
    },
    {
      id: 'sa-renewals', title: 'Renewals', nav: 'Renewals', img: 'super_admin-renewals.png',
      blocks: [
        p('The heart of RMT: every contract that needs renewing. One row per renewal.'),
        h('Finding things'),
        ul('**Search box**: type a client name or reference.', '**All Services / All Statuses** drop-downs: narrow the list.', '**Funnel icons** on Client, Service, Renewal Date, Value, Status and other headings: tick the values you want to see.', '**Columns**: choose which columns are shown (Vendor, Entity, Purchase cost, Sales cost, Estimated profit, Contact person, Phone, Invoice No. and more) and **Reset to default**.', '**Normal View / Compact View**: switch row height.'),
        h('Adding, importing, exporting'),
        ul('**Add Renewal**: create one renewal (see below).', '**Import**: upload a CSV file of renewals.', '**Export All**: download the current list as CSV. Select rows with the checkboxes to export or move just those to the Recovery Center.'),
        h('On each row'),
        ul('**Client name**: click to see the client\'s details.', '**+ Quote**: start a quotation for that client. Once a quotation exists its number is shown; click it to view or revise the quote.', '**Edit** (pencil): change the record.', '**Renew**: record that the client renewed, enter the new renewal date, optional new value and service, and add follow-up remarks.', '**Stop / resume automated emails**: pause reminders for one client without touching the rest.', '**Delete**: moves the record to the Recovery Center. It is not lost.'),
        h('Add a renewal'),
        ol('Click **Add Renewal**.', 'Choose the **Department** and **Service**.', 'Fill **Invoice Number**, **Client Name**, **Renewal Date**, **Contract Value**, **Client Email**, **Renewal owner** and **Contact number**. Fields with a red star are required.', 'Optionally add the secondary email, contact person, address, product, vendor, quantity, purchase and sales cost (profit is calculated for you).', 'Click **Save & Lock Record**.'),
        tip('A client email is needed for automatic reminders to reach the client.'),
        video('add-renewal', 'Video: add a renewal'),
      ],
      extra: [{ img: 'super_admin-renewals-add.png', cap: 'The Add New Renewal form.' }, { img: 'super_admin-renewals-columns.png', cap: 'Choose which columns to show.' }],
    },
    {
      id: 'sa-quotations', title: 'Quotations', nav: 'Quotations', img: 'super_admin-quotations.png',
      blocks: [
        p('Build a professional quotation, preview exactly what the client will receive, email it, and follow it until the client answers.'),
        h('The three tabs'),
        kv([
          ['Pipeline & Quotations Ledger', 'Every quotation sent: number, who sent it, client, services, grand total, status and client feedback. Resend an email from here.'],
          ['Commercial Quotation Builder', 'Where you create a quote (step 1) and see the live client document and email preview (step 2).'],
          ['AI Counter-Negotiation Desk', 'When a client asks for changes, the AI suggests a counter-proposal you can review before sending.'],
        ]),
        h('Create and send a quotation'),
        ol('Click **Create New Quote**.', 'Choose **Existing Client** (their active renewals load automatically) or **New Client (Not Yet Onboarded)**.', 'Check the recipient email, contact person, payment terms, delivery SLA, client GSTIN and the applicable GST rate. Pick how long the quote is valid (7, 15, 30 or 45 days).', 'Tick the services to include. Adjust quantities and unit prices, or use **Add Add-on / Line Item** for extras. Totals update live.', 'Optionally click **Generate Pitch** to have the AI write a short covering note.', 'Open **Live Client Document & Email Preview** to see the final result, then send.'),
        p('The client receives an email with a secure link. They can **agree**, or **ask for a revision**. A revised quotation keeps the number with -R2, -R3 and the earlier one becomes "superseded".'),
        h('Quotation status'),
        ul('**Sent**: waiting for the client.', '**Agreed**: the client accepted (an invoice raised in your finance tool also marks it agreed).', '**Disagreed / Revision requested**: the client wants changes.', '**Expired**: validity ended.', '**Superseded**: replaced by a newer revision.'),
        video('quotation', 'Video: create a quotation'),
      ],
      extra: [{ img: 'super_admin-quotations-new.png', cap: 'The quotation builder.' }],
    },
    {
      id: 'sa-pricing', title: 'Vendor Pricing', nav: 'Vendor Pricing', img: 'super_admin-pricing.png',
      blocks: [
        p('Your catalogue of what you buy from vendors and what you sell for, with the margin on each product.'),
        ul('**Executive Margin & Profitability Summary**: net margin and net profit across the portfolio, with a plain-language takeaway.', '**Portfolio Revenue, Procurement Cost, Target Catalog Margin, Expired Churn Exposure**: the four numbers that matter.', '**Top margin producer / Volume anchor / Net profit driver**: which vendor earns you the most.', '**Visual Analytics**: compare revenue, cost and profit by vendor, or rank by margin %.'),
        ol('Click **Add Product Pricing** to add a product with its vendor cost and your selling price.', 'Edit the price in the catalogue table and click **Save Pricing**.'),
        tip('Team Users see this page without costs unless the Super Admin allows them to view cost and margin.'),
      ],
      extra: [{ img: 'super_admin-pricing-add.png', cap: 'Adding a product price.' }],
    },
    {
      id: 'sa-billing', title: 'Subscriptions & Billing', nav: 'Subscriptions & Billing', img: 'super_admin-billing.png',
      blocks: [
        p('Your own RMT subscription: plan, payment method, GST details and how much of your plan you are using.'),
        ul('**Active Tier**: your plan (Starter, Growth, Business, Enterprise), billing period and next renewal date.', '**Payment Method**: the card on file. **Update** changes it. **Auto-Renew** keeps the plan going; **Stop / Cancel Plan** ends it at the end of the period.', '**GST Compliance**: the details printed on your tax invoices.', '**Current Plan Usage Quotas**: active renewals, users and departments used out of your plan limits.', '**Subscription Plans**: compare plans and upgrade immediately (prorated) or schedule a downgrade for the next cycle. Switch between Monthly and Yearly.'),
        warn('Only the Super Admin can see or change billing.'),
      ],
    },
    {
      id: 'sa-users', title: 'Users & Access', nav: 'Users & Access', img: 'super_admin-users.png',
      blocks: [
        p('Add the people who use RMT and decide what each can do.'),
        h('Add a team member'),
        ol('Click **Add Team Member**.', 'Enter **Full Name** and **Email Address**.', 'Choose the **Organizational Role**: Team User, Department Admin, CEO or Infra Manager. (One Super Admin, one CEO and one Infra Manager per organisation.)', 'Choose the **Department**. Use **New Department** if it does not exist yet.', 'Leave the password empty to have one generated (**Auto-Generate**). The person must create their own password at first sign-in.', 'Click **Add Member** and share the temporary password securely.'),
        p('Each member consumes one seat on your plan; the counter at the top shows seats used and free.'),
        h('Infra Manager'),
        p('When you add an Infra Manager you tick which departments they may see. They get a read-only view without any money figures.'),
        h('Looking after existing users'),
        ul('Search by name, email or department and filter by role.', 'Use the pencil on a user\'s card to edit them (for example their department). The user menu also lets you reset their two-step verification when they lose their phone.'),
        video('add-user', 'Video: add a team member'),
      ],
      extra: [{ img: 'super_admin-users-add.png', cap: 'Register Team Member.' }],
    },
    {
      id: 'sa-departments', title: 'Departments', nav: 'Departments', img: 'super_admin-departments.png',
      blocks: [
        p('Departments organise your services and your people. Each department has its own services, a lead (Department Admin) and a team roster.'),
        ol('Click **Create Department** and give it a name.', 'Select it on the left to see **Services & Groups** and **Team Roster**.', 'Click **New Service** to add a service the team renews (for example Google Workspace). Users choose from these services when they add renewals.', 'Use **Create Renewal** to add a renewal straight into that department.', '**Merge into Group** combines related services into one group.'),
        p('The top strip shows how many departments, seats and services your plan allows. **Manage Plan** opens Subscriptions & Billing.'),
      ],
      extra: [{ img: 'super_admin-departments-create.png', cap: 'Create a department.' }],
    },
    {
      id: 'sa-audit', title: 'Audit & Compliance', nav: 'Audit & Compliance', img: 'super_admin-audit.png',
      blocks: [
        p('A permanent record of who did what and when: sign-ins, renewals changed, prices edited, records deleted.'),
        ul('Cards at the top count logged events, active operators, filtered records and risk signals (deletions and price changes).', 'Search by user, contract or action, and filter by department, person and time.', 'Category chips: Renewals & Contracts, Pricing & Margins, Vendor Intelligence, User Sessions, Deletions / Purges.', '**Export CSV** downloads the filtered log for your auditors.'),
      ],
    },
    {
      id: 'sa-recovery', title: 'Recovery Center', nav: 'Recovery Center', img: 'super_admin-recovery.png',
      blocks: [
        p('Deleted renewals are not gone; they wait here. You can **restore** a record to the Renewals list or **delete it permanently**.'),
        warn('Permanent deletion cannot be undone.'),
      ],
    },
    {
      id: 'sa-email', title: 'Email Center', nav: 'Email Center', img: 'super_admin-email-center.png',
      blocks: [
        p('Controls the automatic emails RMT sends to your clients and team.'),
        kv([
          ['Scheduler status (top right)', 'Start or Stop all automatic emails. Stopped means nothing is sent.'],
          ['Email Logs', 'Every email sent, to whom and whether it was delivered.'],
          ['Scheduler Actions Log', 'What the scheduler decided to do and why.'],
          ['Email Templates', 'The wording of reminder emails. Super Admin only. Click **Visual Editor** to change a template with a live Gmail-style preview.'],
          ['Outbound Sender & SMTP', 'The address your emails come from (see below).'],
          ['Renewal Timeline', 'When reminders go out (see below).'],
        ]),
        h('Outbound sender'),
        ol('Enter the **Sender Display Name** clients will see and the **Outbound From Email Address**.', 'Click **Send verification code**: a code is emailed to that address. Enter it to prove you own the address.', 'Choose where client replies go: to the **Renewal Owner** (recommended) or to the central address.', 'Click **Save Sender Settings** and use **Test Send** to check.'),
        p('Emails are only ever sent from a verified address.'),
        h('Renewal timeline'),
        ol('Open **Renewal Timeline**.', 'Under **Send time** choose the time of day reminders go out and your time zone, then **Save send time**. Reminders due that day are held until that time.', 'Start from a preset (Standard 5-step, Compact 3-step, Extended 4-step) or build your own. You can have up to five reminders.', 'For each milestone set **days before** the renewal date, a label, and the recipients: the **Client**, and/or the **Department** (as a copy).', 'Click **Save Timeline**.'),
        video('reminder-timeline', 'Video: set up the reminder timeline'),
      ],
      extra: [{ img: 'super_admin-email-templates.png', cap: 'Email templates and the Visual Editor.' }, { img: 'super_admin-email-sender.png', cap: 'Outbound sender and verification.' }, { img: 'super_admin-email-timeline.png', cap: 'Renewal reminder timeline and send time.' }],
    },
    {
      id: 'sa-channels', title: 'Channel Integrations', nav: 'Channel Integrations', img: 'super_admin-channels.png',
      blocks: [
        p('Connect RMT to the other tools your team lives in. Tabs: **WhatsApp Business**, **Team Notifications (Teams / Cliq)**, **Finance & Accounting**, **API Setup Guidelines & Manual** and **Sandbox Renewal Tester**.'),
        h('WhatsApp and team chat'),
        ul('**WhatsApp Business**: enter your business number and the Phone Number ID and access token from Meta, save, then send a sandbox test message.', '**Team Notifications**: paste the incoming-webhook URL of a Microsoft Teams or Zoho Cliq channel and click **Auto Connect & Test**.'),
        p('Step-by-step instructions with links for each tool are in **API Setup Guidelines & Manual**, with a **Download / Print Integration Manual (PDF)** button.'),
        h('Finance & Accounting'),
        p('Connect your accounting tool so quotations and invoices stay in step. **RMT never sends invoices**: you raise them in your finance tool and RMT reads the amounts.'),
        ol('Open **Finance & Accounting** and click **Add Application**.', 'Pick your tool: Zoho Books, QuickBooks Online, Xero, ERPNext, Tally, SAP or Custom REST API.', 'Enter the API details the form asks for (the manual tab explains where to find each one).', 'Click **Save & Activate**, then **Test connection**.', 'Press **Sync now** (RMT also syncs every 15 minutes and right after you send a quotation).'),
        ul('Quotations sent from RMT are created in the finance tool; quotations created there appear in RMT.', 'When the invoice is created **from that quotation** (or carries its QT number), RMT shows the invoice value, paid amount and balance on the renewal and marks the quotation as agreed.', 'The tab lists invoices read (invoiced, paid, outstanding) and a sync log. Invoices that cannot be matched show **Link**: type the quotation number to match by hand.'),
        tip('Tally and SAP do not have a built-in cloud API. Connect them through a REST bridge using the Custom REST option (instructions in the manual tab).'),
        video('finance-connect', 'Video: connect a finance application'),
      ],
      extra: [{ img: 'super_admin-channels-finance.png', cap: 'Finance & Accounting tab.' }, { img: 'super_admin-channels-team.png', cap: 'Team notifications.' }, { img: 'super_admin-channels-guides.png', cap: 'Setup guides and printable manual.' }],
    },
    {
      id: 'sa-notifications', title: 'Notifications', nav: 'Notifications', img: 'super_admin-notifications.png',
      blocks: [
        p('Your to-do list. Cards count what needs attention: renewals due today, overdue renewals, client responses, quotes pending approval and payments pending.'),
        ul('**Actionable Tasks**: each line is a renewal needing action. Click **Take Action** to open it and record what happened.', '**System Updates**: automatic messages from RMT.', 'Use the search box to find a client or service.'),
      ],
    },
    {
      id: 'sa-analytics', title: 'Analytics', nav: 'Analytics', img: 'super_admin-analytics.png',
      blocks: [
        p('Charts and totals for the whole company or one department.'),
        ul('Choose **All Departments** or pick one at the top.', 'Cards: active portfolio, pending reminders, email delivery rate, total contract value, total profit, expired-contract loss.', '**Client Services Breakdown** (doughnut) and **Volume & Revenue Analysis** (monthly bars and line).', '**Full Screen** enlarges any chart. Scroll down for portfolio profit and expired-loss curves and the renewal tables.'),
      ],
    },
    {
      id: 'sa-team', title: 'Team Performance', nav: 'Team Performance', img: 'super_admin-team-performance.png',
      blocks: [
        p('How each department, vendor and person is performing.'),
        ul('**All Overview**, **Cross-Department Comparison** (revenue, profit, margin, conversion, overdue), **Vendor Concentration** (how dependent you are on each vendor) and **Company Leaderboard** (top specialists by profit).', 'Click a department, vendor or person to open details.', '**Export Report** downloads the figures.'),
      ],
    },
    {
      id: 'sa-field', title: 'Field Operations', nav: 'Field Operations', img: 'super_admin-field-ops.png',
      blocks: [
        p('Follow your field executives\' client visits.'),
        ul('**Field Road Trajectory Tracking**: totals of visits started, completed and ongoing, a live panel of executives currently on a visit, and historical visit logs with start time, duration and status. Filter by executive, client, date or status and **Export CSV Report**.', '**User Login & Logout Geo-Tracking**: when and from where people signed in.'),
      ],
    },
    {
      id: 'sa-settings', title: 'Settings (your account)', nav: 'Settings', img: 'super_admin-settings.png',
      blocks: [
        p('Click the **gear icon** next to your name at the bottom of the sidebar. Every role has this page.'),
        kv([
          ['My Profile', 'Add, change or remove your **profile picture** (it is cropped to a square for you) and change your **full name**. Your email, username and role are managed by your Super Admin.'],
          ['Appearance', 'Choose **Light** or **Dark** theme, and whether the sidebar stays open.'],
          ['Support', 'Raise a ticket and follow replies from the RMT support team.'],
          ['Security & Sign-in', '**Change sign-in email** (a code is sent to the new address; support is told automatically), **Two-step verification** (authenticator app), **Change Password**, your signed-in devices, and **Hand over ownership** if the Super Admin is leaving: you name the new Super Admin, who receives a temporary password; your own account is then deactivated and the RMT support team is notified. For the Super Admin it also shows **Who must use the authenticator app**: tick the roles, choose how long a device is remembered, set an optional grace date, allow or disallow sign-in and password reset with the code only, then **Save policy**.'],
          ['System Utilities', 'Administrative tools for Super Admins and Department Admins.'],
        ]),
      ],
      extra: [{ img: 'super_admin-settings-profile.png', cap: 'My Profile: picture and name.' }, { img: 'super_admin-settings-appearance.png', cap: 'Appearance: light or dark theme.' }],
    },
  ],

  dept_admin: [
    {
      id: 'da-dashboard', title: 'Operations Hub', nav: 'Operations Hub', img: 'dept_admin-dashboard.png',
      blocks: [
        p('Your department\'s daily control room.'),
        kv([
          ['Today\'s Priorities', 'Overdue, Due Today, Follow-ups, Awaiting Approval and Quotes Sent counters. Click one to jump to those renewals.'],
          ['Department Revenue / Conversion Rate', 'Money earned, and the share of accounts already renewed.'],
          ['30-Day Expiry Horizon', 'Contracts that mature within 30 days.'],
          ['Pipeline at Stake', 'Value not yet closed.'],
          ['Immediate Action Required', 'The renewals needing action today, with the specialist responsible, the last follow-up and a suggested next step. Click **Review** to open one.'],
        ]),
        p('**New Renewal** adds a renewal to your department. **Refresh** reloads the page.'),
      ],
    },
    {
      id: 'da-renewals', title: 'Renewal Queue', nav: 'Renewal Queue', img: 'dept_admin-renewals.png',
      blocks: [
        p('The list of your department\'s renewals. It works exactly like the Super Admin\'s Renewals page (search, filters, columns, add, edit, renew, quote, export) but shows only your department.'),
        ul('Add a renewal with **Add Renewal**; your department is pre-selected.', 'Record a renewal with **Renew**, edit with the pencil, or stop reminders for one client.'),
      ],
      extra: [{ img: 'dept_admin-renewals-add.png', cap: 'Adding a renewal as a Department Admin.' }],
    },
    {
      id: 'da-quotations', title: 'Quotations', nav: 'Quotations', img: 'dept_admin-quotations.png',
      blocks: [p('Create, send and track quotations for your department\'s clients. The steps are the same as in the Super Admin chapter (Quotations).')],
    },
    {
      id: 'da-team', title: 'Team Management', nav: 'Team Management', img: 'dept_admin-team.png',
      blocks: [
        p('See the people in your department.'),
        ul('Cards show each member, role and department. Search by name or email, or filter by role.', 'Use the pencil on a card to edit a member.', 'The counter at the top shows seats used on your plan. New accounts are created by your Super Admin.'),
      ],
    },
    {
      id: 'da-services', title: 'Service Management', nav: 'Service Management', img: 'dept_admin-services.png',
      blocks: [p('Add and maintain the services your department renews (for example Google Workspace). Team members pick from these when creating renewals. Use **New Service** inside your department.')],
    },
    {
      id: 'da-performance', title: 'Performance', nav: 'Performance', img: 'dept_admin-performance.png',
      blocks: [p('Revenue, margin, conversion and overdue counts for your department and each specialist. Click a person to see their activity.')],
    },
    {
      id: 'da-visits', title: 'Field Visits', nav: 'Field Visits', img: 'dept_admin-visits.png',
      blocks: [p('Watch your team\'s client visits: who is on a visit, completed visits and travel logs. Filter and export as CSV.')],
    },
    {
      id: 'da-insights', title: 'Department Insights', nav: 'Department Insights', img: 'dept_admin-insights.png',
      blocks: [p('Charts and tables for your department: service breakdown, revenue over time, renewed and pending subscriptions.')],
    },
    {
      id: 'da-email', title: 'Email Center', nav: 'Email Center', img: 'dept_admin-email-center.png',
      blocks: [
        p('See which automatic emails went out for your department (**Email Logs**) and what the scheduler did.'),
        warn('Email templates, the sender address and the reminder timeline are managed by the Super Admin only.'),
      ],
    },
    {
      id: 'da-notifications', title: 'Alerts & Notifications', nav: 'Alerts & Notifications', img: 'dept_admin-notifications.png',
      blocks: [p('Tasks for your department: renewals due today, overdue, client responses and approvals. Click **Take Action** to deal with one.')],
    },
  ],

  user: [
    {
      id: 'u-dashboard', title: 'My Dashboard', nav: 'My Dashboard', img: 'user-dashboard.png',
      blocks: [
        p('Your personal workspace: only the renewals assigned to you.'),
        ul('**My Priorities Today**: Overdue, Due Today, Follow-ups and Quotes Sent.', '**My Total Assigned, My Renewed Accounts, Maturing in 30 Days**: your numbers.', '**Immediate Action Required**: the renewals to work on first. **Take Action** opens one.', '**Action Required** box (bottom right): for each expired renewal, write the **reason** (for example budget issue, migration, client request) and click **Submit Reason**. Use **Remind Me in 1 Hour** to postpone.'),
        p('**New Entry** adds a renewal.'),
      ],
    },
    {
      id: 'u-renewals', title: 'My Renewals', nav: 'My Renewals', img: 'user-renewals.png',
      blocks: [
        p('Your renewals in a table. Search, filter by the funnel icons, and use **Add Renewal** to add one.'),
        ol('Open **Renew** on a row when the client renews, enter the new date and any remarks.', 'Use **Edit** to correct details.', 'Use **+ Quote** to create a quotation for the client.'),
        tip('You can edit your own renewals. Costs and margins are hidden unless your Super Admin allows you to see them.'),
      ],
      extra: [{ img: 'user-renewals-add.png', cap: 'Adding a renewal.' }],
    },
    {
      id: 'u-quotations', title: 'Quotations', nav: 'Quotations', img: 'user-quotations.png',
      blocks: [p('Create and send a quotation for one of your clients and follow its status. The steps are the same as in the Super Admin chapter (Quotations).')],
    },
    {
      id: 'u-pricing', title: 'Vendor Pricing', nav: 'Vendor Pricing', img: 'user-pricing.png',
      blocks: [p('Look up product prices to use in quotations. Costs and margins are hidden unless you have been given permission.')],
    },
    {
      id: 'u-visits', title: 'Field Visits', nav: 'Field Visits', img: 'user-visits.png',
      blocks: [
        p('Log your visits to clients.'),
        ol('Start a visit and pick the client from your renewals.', 'RMT records the start time and location.', 'When you finish, complete the visit and upload a verification photo.'),
        p('Your visit history and the time spent are saved for your manager.'),
      ],
    },
    {
      id: 'u-notifications', title: 'Notifications', nav: 'Notifications', img: 'user-notifications.png',
      blocks: [p('Your tasks: renewals due today, overdue and client responses. **Take Action** opens the renewal.')],
    },
  ],

  ceo: [
    {
      id: 'ceo-review', title: 'Quarter Review (your home page)', nav: 'Quarter Review', img: 'ceo-quarter-review.jpg',
      blocks: [
        p('One calm page that answers "how did we do this quarter, compared with last year?". You land here after signing in.'),
        h('Top bar'),
        ul('**‹ Quarter ›** steps through quarters. It opens on the last quarter that has fully ended.', '**Year on year / Quarter by quarter / Year to date** change the comparison. **Renewal rate, Renewed value, Lost value, Contracts due, Cash collected** change the measure. The department box narrows everything to one department.', '**Board pack (PDF)** prints the whole review so you can save it as a PDF. The gear opens **Review settings**.', 'The address of the page keeps your choices, so you can send someone the exact view you are looking at.'),
        h('What you see'),
        kv([
          ['Six headline tiles', 'Renewal rate vs the same quarter last year, renewed value, lost value (with the top reason), overdue contracts nobody has followed up, the next 90 days, and cash collected. **Click any tile to see the exact contracts behind it** and export them to CSV.'],
          ['Health at a glance', 'Five labelled indicators: renewal rate, margin, overdue share, top-vendor share and collections. Green, amber or red follows the lines you set.'],
          ['What changed', 'Three to six plain sentences written from the numbers. Click one to open its contracts.'],
          ['Comparison chart', 'Bars for this year and last year. A quarter that is still running is marked "in progress" and shows no rate, so it never looks like 0% or 100%.'],
          ['Outcomes, Breakdown, Risk & cash, Forecast', 'Open one at a time. Outcomes: renewed, lost, overdue or still open, and why contracts were lost. Breakdown: rank departments, services, vendors, owners or clients. Risk & cash: vendor and client concentration, overdue by owner, invoiced vs collected, days to collect. Forecast: a low, expected and high range for the next 90 days, or "not enough data".'],
        ]),
        h('Can I trust it?'),
        ul('A yellow note appears if some data is missing (for example contracts with no value or vendor).', 'The footer shows when the data was last updated, and **How is this calculated?** explains every definition.', 'Renewed means someone pressed **Renew**; each finished cycle is kept permanently so it still counts in the quarter it was due.'),
        tip('In Review settings you can change the green/amber/red lines, the month your financial year starts, and switch on a monthly email of this review to yourself.'),
      ],
      extra: [{ img: 'ceo-quarter-review-qoq.jpg', cap: 'Quarter by quarter view. Running quarters are shown lighter.' }],
    },
    {
      id: 'ceo-dashboard', title: 'Executive Dashboard', nav: 'Executive Dashboard', img: 'ceo-dashboard.png',
      blocks: [
        p('A read-only cockpit for leadership. You can look at everything but change nothing.'),
        ul('**News flash bar**: the most important facts today. Click **What to know today** to expand.', '**Ask executive intelligence**: type a question ("How is the company doing?", "Which department is underperforming?") or click a suggestion.', '**Company Health Score**, **Products & Services**, **At-Risk Contracts**.', '**Company Outlook & Statistical Projections**: conservative, base and optimistic revenue forecasts for the quarter.', 'Switch the quarter at the top right.'),
      ],
    },
    { id: 'ceo-performance', title: 'Company Performance', nav: 'Company Performance', img: 'ceo-performance.png', blocks: [p('Revenue, profit and margin trends for the whole company, quarter by quarter.')] },
    { id: 'ceo-departments', title: 'Departments', nav: 'Departments', img: 'ceo-departments.png', blocks: [p('Compare departments side by side. Click one to open its detail drawer with its leaders and numbers.')] },
    { id: 'ceo-products', title: 'Products & Services', nav: 'Products & Services', img: 'ceo-products.png', blocks: [p('Which products and services earn the most and which are slipping.')] },
    { id: 'ceo-vendors', title: 'Vendors', nav: 'Vendors', img: 'ceo-vendors.png', blocks: [p('Your vendor relationships and how concentrated your revenue is on each.')] },
    { id: 'ceo-renewals', title: 'Renewals', nav: 'Renewals', img: 'ceo-renewals.png', blocks: [p('A read-only list of all renewals across the company.')] },
    { id: 'ceo-forecast', title: 'Forecast & Outlook', nav: 'Forecast & Outlook', img: 'ceo-forecast.png', blocks: [p('Projected revenue for coming periods in three scenarios, with the confidence of each model.')] },
    { id: 'ceo-attention', title: 'Risk & Attention', nav: 'Risk & Attention', img: 'ceo-attention.png', blocks: [p('Contracts and accounts that need leadership attention, such as large renewals about to lapse.')] },
    { id: 'ceo-reports', title: 'Reports', nav: 'Reports', img: 'ceo-reports.png', blocks: [p('Ready-made reports you can view and download.')] },
  ],

  infra_manager: [
    {
      id: 'im-dashboard', title: 'Dashboard', nav: 'Dashboard', img: 'infra_manager-dashboard.png',
      blocks: [
        p('A simple overview of the renewals in the departments your Super Admin shared with you.'),
        ul('Counters: Total, Renewed, Yet to renew, Cancelled, Due in 30 days and Past due.', 'The progress bar shows the split between renewed, open and cancelled.', 'Department cards: click one to open its renewals. **Coming up next** lists the nearest renewals.'),
        p('There are no prices, costs or invoice values anywhere in this profile.'),
      ],
    },
    {
      id: 'im-renewals', title: 'Renewals', nav: 'Renewals', img: 'infra_manager-renewals.png',
      blocks: [
        p('A read-only table of renewals with: RMT-ID, Client, Renewal Date, Quantity, Service, Vendor and Status (Renewed, Yet to renew or Cancelled).'),
        ul('A thin coloured bar on the left of each row shows the department; the department chips above filter the list.', '**Click a client name** to see who they are and how to reach them (contact person, phone, email, address) with **Call** and **Email** buttons.', 'Click the **funnel** on any column heading to filter it. On Renewal Date you can also pick a date range from the calendar.', 'Status tabs (All, Renewed, Yet to renew, Cancelled) and the search box narrow the list. Open renewals are shown first, cancelled last.', '**List / By department** switches between one list and department groups. The table scrolls inside its frame; the page itself does not.'),
      ],
    },
  ],
};

export const WORKFLOWS = [
  { id: 'wf-renewal-cycle', title: 'A renewal from start to finish', blocks: [
    ol('A renewal is added (by hand, by import or from a quotation).', 'RMT emails the client at each reminder milestone (for example 30, 15, 7 and 3 days before and on the due date), and copies the department if you ticked it.', 'You or the specialist follows up and records the outcome in **Renew** or in the follow-up remarks.', 'If a quotation is needed, create it with **+ Quote** and track the answer in Quotations.', 'Your finance tool raises the invoice from the quotation. RMT shows invoice value, paid amount and balance on the renewal.', 'When the client pays and renews, the status becomes **Renewed** and the next cycle begins.'),
  ] },
  { id: 'wf-import', title: 'Import many renewals at once (CSV)', blocks: [
    ol('Open **Renewals** and click **Export All** to download a CSV. It shows you the column layout RMT expects.', 'Fill your own rows in the same layout and save as CSV.', 'Click **Import** and choose the file.', 'Check the result message and the new rows in the list.'),
    tip('Only Super Admins and Department Admins can import.'),
  ] },
  { id: 'wf-stop-emails', title: 'Pause reminders for one client', blocks: [
    p('On the client\'s row in Renewals use the **stop automated emails** icon. Click it again to resume. Use **Stop** in Email Center to pause every automatic email for your organisation.'),
  ] },
  { id: 'wf-restore', title: 'Restore a deleted renewal', blocks: [
    ol('Open **Recovery Center**.', 'Find the record and click **Restore**.', 'It returns to the Renewals list exactly as it was.'),
  ] },
  { id: 'wf-payment', title: 'See who has paid', blocks: [
    p('Connect your finance application (Channel Integrations → Finance & Accounting). After each sync the renewal shows **Invoice No.**, **Invoice value**, **Balance** and **Payment** (Unpaid, Partially paid or Paid). The Finance tab shows totals for invoiced, paid and outstanding.'),
  ] },
];

export const FAQ = [
  ['I did not receive the temporary password.', 'Ask your Super Admin to open Users & Access and generate a new one for you.'],
  ['The 6-digit code is rejected.', 'Check the time on your phone is set to automatic. Codes change every 30 seconds. If it still fails, use a backup code or ask your Super Admin to reset your two-step verification.'],
  ['Clients are not receiving reminders.', 'Check that Email Center shows the scheduler as running, that the renewal has a client email, that automatic emails are not paused for that client, and that your outbound sender address is verified.'],
  ['I cannot see a page that my colleague can.', 'Pages depend on your role. See "Which role can do what".'],
  ['A quotation was sent to the wrong address.', 'Open the quotation in the ledger, correct the recipient email and use **Resend Email**.'],
  ['The finance sync shows an error.', 'Open Channel Integrations → Finance & Accounting. The card shows the last error and the Sync log shows details. Click **Test connection** after correcting the API details.'],
  ['I deleted a renewal by mistake.', 'Open Recovery Center and restore it.'],
  ['Where do I get help?', 'Contact your organisation\'s Super Admin first, or MarsLab support.'],
];

export const VIDEOS = [
  ['tour', 'Sign in and tour the application', 'Super Admin'],
  ['add-renewal', 'Add a renewal', 'All roles that manage renewals'],
  ['quotation', 'Create a quotation', 'Super Admin, Department Admin, Team User'],
  ['add-user', 'Add a team member', 'Super Admin'],
  ['reminder-timeline', 'Set the reminder timeline and send time', 'Super Admin'],
  ['finance-connect', 'Connect a finance application', 'Super Admin'],
];
