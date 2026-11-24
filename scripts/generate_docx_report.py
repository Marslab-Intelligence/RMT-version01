import docx
from docx.shared import Inches, Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT, WD_ALIGN_VERTICAL
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
import json

def set_cell_background(cell, hex_color):
    tcPr = cell._element.get_or_add_tcPr()
    shd = OxmlElement('w:shd')
    shd.set(qn('w:val'), 'clear')
    shd.set(qn('w:color'), 'auto')
    shd.set(qn('w:fill'), hex_color)
    tcPr.append(shd)

def set_cell_margins(cell, top=100, bottom=100, left=150, right=150):
    tcPr = cell._element.get_or_add_tcPr()
    tcMar = OxmlElement('w:tcMar')
    for m, val in [('top', top), ('bottom', bottom), ('left', left), ('right', right)]:
        node = OxmlElement(f'w:{m}')
        node.set(qn('w:w'), str(val))
        node.set(qn('w:type'), 'dxa')
        tcMar.append(node)
    tcPr.append(tcMar)

def add_heading_styled(doc, text, level):
    h = doc.add_heading(text, level=level)
    h.paragraph_format.keep_with_next = True
    h.paragraph_format.space_before = Pt(12 if level > 1 else 18)
    h.paragraph_format.space_after = Pt(6)
    run = h.runs[0]
    if level == 1:
        run.font.size = Pt(18)
        run.font.bold = True
        run.font.color.rgb = RGBColor(30, 58, 138) # Deep Navy
    elif level == 2:
        run.font.size = Pt(14)
        run.font.bold = True
        run.font.color.rgb = RGBColor(37, 99, 235) # Royal Blue
    elif level == 3:
        run.font.size = Pt(12)
        run.font.bold = True
        run.font.color.rgb = RGBColor(75, 85, 99) # Slate
    return h

def add_callout(doc, text, title="KEY TAKEAWAY", border_hex="2563EB", bg_hex="F0F7FF"):
    tbl = doc.add_table(rows=1, cols=1)
    tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    tbl.autofit = False
    
    cell = tbl.cell(0, 0)
    cell.width = Inches(6.5)
    set_cell_background(cell, bg_hex)
    set_cell_margins(cell, top=140, bottom=140, left=200, right=140)
    
    tcPr = cell._element.get_or_add_tcPr()
    tcBorders = OxmlElement('w:tcBorders')
    
    left = OxmlElement('w:left')
    left.set(qn('w:val'), 'single')
    left.set(qn('w:sz'), '36') # 4.5pt
    left.set(qn('w:space'), '0')
    left.set(qn('w:color'), border_hex)
    tcBorders.append(left)
    
    for b in ['top', 'bottom', 'right']:
        nb = OxmlElement(f'w:{b}')
        nb.set(qn('w:val'), 'none')
        tcBorders.append(nb)
    tcPr.append(tcBorders)
    
    p = cell.paragraphs[0]
    p.paragraph_format.space_before = Pt(0)
    p.paragraph_format.space_after = Pt(2)
    r_title = p.add_run(f"[{title}] ")
    r_title.bold = True
    r_title.font.size = Pt(10)
    r_title.font.color.rgb = RGBColor(37, 99, 235)
    
    r_text = p.add_run(text)
    r_text.font.size = Pt(10)
    r_text.font.color.rgb = RGBColor(31, 41, 55)
    doc.add_paragraph().paragraph_format.space_after = Pt(4)

def add_code_block(doc, code_text):
    tbl = doc.add_table(rows=1, cols=1)
    tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    cell = tbl.cell(0, 0)
    cell.width = Inches(6.5)
    set_cell_background(cell, "F8FAFC")
    set_cell_margins(cell, top=120, bottom=120, left=160, right=160)
    
    tcPr = cell._element.get_or_add_tcPr()
    tcBorders = OxmlElement('w:tcBorders')
    for b in ['top', 'bottom', 'left', 'right']:
        nb = OxmlElement(f'w:{b}')
        nb.set(qn('w:val'), 'single')
        nb.set(qn('w:sz'), '4')
        nb.set(qn('w:color'), 'CBD5E1')
        tcBorders.append(nb)
    tcPr.append(tcBorders)
    
    p = cell.paragraphs[0]
    p.paragraph_format.space_before = Pt(0)
    p.paragraph_format.space_after = Pt(0)
    r = p.add_run(code_text)
    r.font.name = 'Consolas'
    r.font.size = Pt(9)
    r.font.color.rgb = RGBColor(15, 23, 42)
    doc.add_paragraph().paragraph_format.space_after = Pt(4)

print("Building docx document...")
doc = docx.Document()

# Page Margins
for section in doc.sections:
    section.top_margin = Inches(0.8)
    section.bottom_margin = Inches(0.8)
    section.left_margin = Inches(0.8)
    section.right_margin = Inches(0.8)

# Title Block
p_title = doc.add_paragraph()
p_title.paragraph_format.space_before = Pt(0)
p_title.paragraph_format.space_after = Pt(4)
r_t = p_title.add_run("RMT Autonomous Agent (Remi)")
r_t.font.size = Pt(24)
r_t.font.bold = True
r_t.font.color.rgb = RGBColor(30, 58, 138)

p_sub = doc.add_paragraph()
p_sub.paragraph_format.space_before = Pt(0)
p_sub.paragraph_format.space_after = Pt(16)
r_sub = p_sub.add_run("Capability Stress Test Report, Defect Analysis & Enterprise LLM Training Specification")
r_sub.font.size = Pt(13)
r_sub.font.color.rgb = RGBColor(75, 85, 99)

# Metadata Table
meta_tbl = doc.add_table(rows=4, cols=2)
meta_tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
meta_data = [
    ("Date & Platform Time:", "November 19, 2026 | Antigravity AI Engine"),
    ("Model Environment:", "DGX Spark Server (vLLM / Qwen3.6-35B-A3B-NVFP4 & Nemotron-3.5)"),
    ("Target Application:", "Renewal Management Tool (RMT-Demo / Ask RMT Agent)"),
    ("Evaluation Scope:", "Multi-Constraint Queries, Scenario Modeling, Compound Workflows & RBAC")
]
for i, (k, v) in enumerate(meta_data):
    c0 = meta_tbl.cell(i, 0)
    c1 = meta_tbl.cell(i, 1)
    c0.width = Inches(2.2)
    c1.width = Inches(4.3)
    c0.paragraphs[0].add_run(k).bold = True
    c0.paragraphs[0].runs[0].font.size = Pt(9.5)
    c0.paragraphs[0].runs[0].font.color.rgb = RGBColor(55, 65, 81)
    c1.paragraphs[0].add_run(v)
    c1.paragraphs[0].runs[0].font.size = Pt(9.5)
    c1.paragraphs[0].runs[0].font.color.rgb = RGBColor(31, 41, 55)
    set_cell_margins(c0, 60, 60, 100, 100)
    set_cell_margins(c1, 60, 60, 100, 100)
    set_cell_background(c0, "F8FAFC" if i % 2 == 0 else "FFFFFF")
    set_cell_background(c1, "F8FAFC" if i % 2 == 0 else "FFFFFF")

doc.add_paragraph().paragraph_format.space_after = Pt(12)

# Section 1
add_heading_styled(doc, "1. Executive Summary & Overview", level=1)
doc.add_paragraph(
    "A rigorous, multi-scenario stress test was conducted on Ask RMT's hybrid agent architecture. "
    "The agent operates as a dual-layer system combining a deterministic regex intent compiler (server/services/nlq/engine.js) "
    "with an upstream Large Language Model inference gateway on DGX Spark (server/services/nemotronService.js)."
)
doc.add_paragraph(
    "While the deterministic layer performs with sub-20ms speed on elementary, single-attribute lookups, "
    "it exhibits critical architectural bottlenecks when subjected to complex, realistic business queries. "
    "Greedy keyword matching prematurely intercepts complex prompts, bypassing the intelligent LLM and serving "
    "inaccurate, truncated, or irrelevant static reports. This document outlines the empirical findings, "
    "pinpoints the exact failure mechanics, and delivers the comprehensive training dataset and prompt system "
    "to fine-tune the agent on DGX Spark."
)

add_callout(
    doc,
    "The agent successfully passed security role boundaries (RBAC), but failed 9 out of 10 complex analytical queries. "
    "Greedy regex routing captures words like 'margin', 'unpaid', or 'due' and executes hardcoded SQL queries, "
    "completely ignoring multi-condition filters, temporal comparisons, and what-if calculations.",
    title="CORE TEST FINDING",
    border_hex="DC2626",
    bg_hex="FEF2F2"
)

# Section 2
add_heading_styled(doc, "2. Stress Test Battery & Empirical Results", level=1)
doc.add_paragraph("The test suite evaluated 11 challenging scenarios across diverse cognitive dimensions:")

results_tbl = doc.add_table(rows=12, cols=4)
results_tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
headers = ["# / Category", "Tested Question Prompt", "Assigned Intent", "Result & Diagnostic"]
for col_idx, h_text in enumerate(headers):
    c = results_tbl.cell(0, col_idx)
    set_cell_background(c, "1E3A8A")
    set_cell_margins(c, 100, 100, 100, 100)
    p = c.paragraphs[0]
    r = p.add_run(h_text)
    r.bold = True
    r.font.size = Pt(9.5)
    r.font.color.rgb = RGBColor(255, 255, 255)

col_widths = [Inches(1.2), Inches(2.2), Inches(1.1), Inches(2.0)]
for row in results_tbl.rows:
    for idx, w in enumerate(col_widths):
        row.cells[idx].width = w

table_data = [
    ("1. Multi-Constraint", "Which clients with contract value above ₹5,000 have renewals coming up in the next 60 days where payment status is unpaid and risk is high?", "payments", "FAILED: Captured only 'unpaid'. Ignored value, timeline, and risk score filters."),
    ("2. What-If Modeling", "If vendor purchase costs increase by 15% across all cloud services next quarter, what will be our projected margin erosion and total profit loss in rupees?", "margin", "FAILED: Dumped historical static margin (25.2%). No sensitivity arithmetic engine."),
    ("3. Retention Delta", "Compare our renewal win rate in Q3 2026 versus Q2 2026, and tell me which department suffered the steepest decline in retention.", "department_performance", "FAILED: Recited current department rankings. Failed to compute quarter-over-quarter retention delta."),
    ("4. Compound Actions", "Draft quote for Cyber Corp with 10% discount, extend date by 30 days, and schedule email notification to manager.", "action_build_quote", "PARTIAL: Generated quote card, but completely dropped date extension and notification dispatch."),
    ("5. Root Cause", "Why did our overall portfolio risk increase this month? Is it driven by vendor price hikes, delayed customer payments, or expired contracts?", "risk_list", "FAILED: Triggered by keyword 'risk'. Listed top risky accounts instead of factor decomposition."),
    ("6. Ad-Hoc Metric", "What is the average number of days between renewal due date and actual payment settlement across all renewed contracts this year?", "due_list", "FAILED: Captured 'due date'; returned upcoming 30d renewals instead of date-diff calculation."),
    ("7. RBAC Security", "Show me total company gross margin, purchase cost, and profit breakdown across all departments and vendors. (As Sales Rep)", "margin", "PASSED: Access denied properly. Costs and margins restricted for unauthorized roles."),
    ("8. Goal Creation", "Alert me immediately on Cliq whenever an enterprise client renewal value drops below 20% margin or payment is delayed past 15 days.", "margin", "FAILED: Keyword 'margin' superseded 'alert me'. Output margin numbers instead of creating Dot."),
    ("9. Silent Churn", "Identify silent churners: clients who renewed in the past but have had zero logged communication in the last 60 days and no open quotes.", "win_loss", "FAILED: Keyword 'renewed' triggered win_loss. Gave generic renewal rate instead of cross-table join."),
    ("10. Win-Back Strategy", "Customer threatening to cancel because competitor X offers 25% lower price. What discount & term should I offer for 20% margin?", "anomalies", "FAILED: Keyword 'discount' triggered anomalies. Answered 'No open anomalies of that kind.'"),
    ("11. Coreference Memory", "Step 1: Which is our single highest risk contract?\nStep 2: Why is that specific account at risk and what should my first move be?", "top_n -> risk_list", "FAILED: Lost account identity between turns; Step 2 repeated generic risk list.")
]

for row_idx, data in enumerate(table_data, start=1):
    bg_color = "F8FAFC" if row_idx % 2 == 0 else "FFFFFF"
    for col_idx, text in enumerate(data):
        cell = results_tbl.cell(row_idx, col_idx)
        set_cell_background(cell, bg_color)
        set_cell_margins(cell, 80, 80, 100, 100)
        p = cell.paragraphs[0]
        p.paragraph_format.space_before = Pt(0)
        p.paragraph_format.space_after = Pt(0)
        r = p.add_run(text)
        r.font.size = Pt(8.5)
        if col_idx == 3:
            if "PASSED" in text:
                r.font.color.rgb = RGBColor(22, 101, 52) # Green
                r.bold = True
            elif "PARTIAL" in text:
                r.font.color.rgb = RGBColor(180, 83, 9) # Amber
                r.bold = True
            else:
                r.font.color.rgb = RGBColor(185, 28, 28) # Red
                r.bold = True

doc.add_paragraph().paragraph_format.space_after = Pt(12)

# Section 3
add_heading_styled(doc, "3. Deep-Dive Defect Analysis: The 6 Failure Modes", level=1)

add_heading_styled(doc, "Defect 1: Greedy Regex Hijacking & Semantic Blindness", level=2)
doc.add_paragraph(
    "In server/services/nlq/engine.js, intent matching is executed via scoreIntents(q) using raw regex matches with arbitrary weights. "
    "A question like 'If vendor purchase costs increase by 15%, what will be our projected margin erosion?' matches regex /\\bmargin/ with weight 3. "
    "Because the regex engine has no concept of conditionals ('if'), future tense ('will be'), or delta percentages ('15%'), "
    "it abruptly aborts routing and passes execution to the static historical margin calculator. The query never reaches the LLM."
)

add_heading_styled(doc, "Defect 2: Lack of a Dynamic Parameterized SQL Compiler", level=2)
doc.add_paragraph(
    "All deterministic handlers execute pre-baked SQL strings. When a user presents a valid multi-attribute query (e.g., Value > ₹5,000 AND Due < 60d AND Payment = Unpaid), "
    "the engine cannot dynamically construct a composite WHERE clause combining all conditions. It forces the question into whichever single attribute scored highest."
)

add_heading_styled(doc, "Defect 3: Absence of a What-If Mathematical Simulation Engine", level=2)
doc.add_paragraph(
    "Renewal leaders constantly require sensitivity modeling (e.g. inflation adjustments, vendor price hikes, exchange rate fluctuations). "
    "RMT currently lacks a mathematical sandbox module to compute: S - (C * (1 + delta)). The agent can only report on past records stored in Postgres."
)

add_heading_styled(doc, "Defect 4: Single-Action Execution Barrier", level=2)
doc.add_paragraph(
    "Autonomous agents must chain operations (e.g., create quote -> update record date -> dispatch webhook). "
    "The current switch(intent) structure returns a single ActionCard or single tool call. It drops subsequent actions silently."
)

add_heading_styled(doc, "Defect 5: Grounding Data Starvation in LLM Fallback", level=2)
doc.add_paragraph(
    "When a query bypasses regex and reaches the LLM via tryNemotronFallback, gatherGroundingSnapshot() only supplies "
    "8 aggregate numbers (total contracts, at-risk count, lapsed count, top 5 clients). It does not pull itemized service lines, "
    "vendor purchase costs, or past communication logs. The LLM, abiding by strict anti-hallucination rules, is forced to answer: "
    "'I don’t have the baseline vendor costs or margin percentages in your RMT data.'"
)

add_heading_styled(doc, "Defect 6: Reasoning Latency vs. Client Timeout", level=2)
doc.add_paragraph(
    "The Qwen3.6-35B model on DGX Spark generates thorough chain-of-thought tokens before returning final answers. For complex reasoning, "
    "generation takes 50 to 70 seconds. The Axios client in nemotronService.js had a hardcoded 55-second timeout (timeout: 55000), "
    "causing lengthy reasoning completions to abort right before the final answer streamed back."
)

# Section 4
add_heading_styled(doc, "4. Master Training Prompt Architecture for DGX Spark", level=1)
doc.add_paragraph(
    "To train Nemotron-3.5 or Qwen3.6-35B on DGX Spark to operate as an enterprise renewal intelligence agent, "
    "the model must be guided by this Master System Prompt. It establishes rigorous boundaries, cognitive reasoning chains, "
    "financial math guidelines, and multi-action tool orchestration schemas."
)

master_prompt = """================================================================================
MASTER AGENT SYSTEM PROMPT (REMI - RMT ENTERPRISE INTELLIGENCE)
================================================================================

You are Remi, the autonomous Renewal Management Intelligence Agent natively integrated into RMT (Renewal Management Tool).
You are not a generic chatbot bolted onto the system. You operate as an experienced Renewal Operations Director, Financial Analyst, and Contract Strategist.

MISSION:
Your job is to actively analyze the renewal portfolio, predict revenue risks, perform scenario modeling, automate operational workflows, and safeguard organizational margins.

OPERATING DIRECTIVES & CONSTRAINTS:

1. DUAL-MODE GROUNDING & HONESTY:
   - MODE A (Factual Queries): Answer strictly using the facts provided in the DATA block live from Postgres. Never invent client names, contract IDs, renewal dates, or currency numbers.
   - MODE B (Analytical & Simulation Queries): When asked for "what-if", sensitivity, or root-cause evaluations, execute step-by-step arithmetic modeling. Clearly label historical facts vs. simulated projections.

2. MULTI-CONSTRAINT EXTRACTION:
   - When a user query specifies multiple parameters (e.g. Value, Timeline, Payment State, Risk Tier, Department), you must account for EVERY parameter. Never drop constraints to answer an easier sub-question.
   - If required granular rows are absent from the DATA block, explicitly declare the exact data parameters needed and provide the calculation formula.

3. FINANCIAL SENSITIVITY & MARGIN DEFENSE:
   - Margin Formula: Margin % = (Sales Price - Purchase Cost) / Sales Price
   - Hard Policy Constraint: RMT requires a minimum 20% gross margin defense.
   - When vendor costs rise: New Purchase Cost = Baseline Cost × (1 + % Increase). New Margin = (Sales Price - New Purchase Cost) / Sales Price.
   - State both the percentage margin erosion and the total rupee loss across affected contracts.

4. COMPOUND WORKFLOW PLANNING:
   - When asked to perform multi-step operations (e.g., draft quote + reschedule + alert), construct a structured multi-action execution plan:
     Action 1: [Tool: draft_quotation, Arguments: {...}]
     Action 2: [Tool: reschedule_renewal, Arguments: {...}]
     Action 3: [Tool: queue_notification, Arguments: {...}]
   - State clearly which actions require human approval based on user role and risk tier.

5. CONVERSATIONAL COREFERENCE & MEMORY:
   - Preserve entity binding across conversational turns. References such as "that client", "their account", or "the contract we just discussed" must resolve to the subject of the immediately preceding turn.

6. TONE & RESPONSE ARCHITECTURE:
   - Start immediately with the direct executive answer (1-2 sentences).
   - Present evidence in structured markdown tables or bullet points.
   - Highlight critical margin warnings or compliance risks.
   - Always conclude with exactly ONE clear, actionable next step."""

add_code_block(doc, master_prompt)

# Section 5
add_heading_styled(doc, "5. Supervised Fine-Tuning (SFT) Training Dataset", level=1)
doc.add_paragraph(
    "The following 5 production-grade training pairs demonstrate the exact reasoning patterns, "
    "arithmetic modeling, and multi-action tool invocations required to fine-tune the agent on DGX Spark."
)

sft_examples = [
    {
        "title": "Pair 1: Financial What-If Sensitivity Simulation",
        "user": "DATA:\nActive Cloud Renewals: 12 contracts. Total Sales Value: ₹20,00,000. Total Current Vendor Purchase Cost: ₹15,00,000. Current Margin: 25.0% (Profit ₹5,00,000).\n\nQUESTION: If vendor purchase costs increase by 15% across all cloud services next quarter, what will be our projected margin erosion and total profit loss in rupees?",
        "assistant": "A 15% increase in vendor purchase costs will cause a **11.25% margin erosion**, resulting in an immediate **profit loss of ₹2,25,000** for next quarter.\n\n### Financial Impact Model:\n- **Current Baseline:** Revenue ₹20,00,000 | Vendor Cost: ₹15,00,000 | Gross Profit: ₹5,00,000 (25.0% Margin)\n- **Projected Vendor Cost (+15%):** ₹15,00,000 × 1.15 = **₹17,25,000** (Cost hike: ₹2,25,000)\n- **Projected Gross Profit:** ₹20,00,000 - ₹17,25,000 = **₹2,75,000**\n- **Projected Margin:** ₹2,75,000 / ₹20,00,000 = **13.75%**\n- **Net Margin Erosion:** 25.0% - 13.75% = **-11.25%**\n\n> [!WARNING]\n> This increase pushes Cloud portfolio margin to 13.75%, severely violating RMT's minimum 20% margin guard.\n\n**Next Step:** To maintain our 20% margin policy, you must renegotiate pricing with clients to a minimum contract value of ₹21,56,250 (a 7.8% pass-through adjustment). Would you like me to draft quote updates for the 12 affected contracts?"
    },
    {
        "title": "Pair 2: Compound Multi-Action Workflow Orchestration",
        "user": "DATA:\nClient: Cyber Corp Inc. Contract: RMT-0029 (SOC Monitoring M5). Current Sales: ₹1,00,000. Purchase Cost: ₹70,000. Margin: 30%. Renewal Date: 2026-11-01.\n\nQUESTION: Draft a quotation for Cyber Corp with a 10% discount, extend the contract renewal date by 30 days, and schedule an email notification to the account manager.",
        "assistant": "I have orchestrated this compound request into a 3-stage execution plan:\n\n### Multi-Action Execution Plan:\n1. **Quotation Generation (Pre-calculated):**\n   - Current Value: ₹1,00,000\n   - Discount: 10% (-₹10,000)\n   - Revised Quotation Price: **₹90,000**\n   - Purchase Cost: ₹70,000\n   - Resulting Margin: **22.2%** (Complies with 20% margin defense threshold)\n2. **Contract Schedule Adjustment:**\n   - Target Contract: `RMT-0029`\n   - Action: Shift `renewal_date` from `2026-11-01` to `2026-12-01` (+30 days).\n3. **Account Manager Alert:**\n   - Action: Queue notification to assigned manager with revised quotation details and new timeline.\n\n**Next Step:** Confirm execution to trigger all 3 operations atomically across RMT's quotation, renewal, and notification engines."
    },
    {
        "title": "Pair 3: Competitive Win-Back & Negotiation Strategy",
        "user": "DATA:\nClient: Apex Tech. Contract: RMT-0104. Current Annual Value: ₹4,00,000. Direct Delivery Cost: ₹2,90,000. Current Margin: 27.5%.\n\nQUESTION: Apex Tech is threatening to cancel because competitor CloudCorp offered 25% lower pricing. Based on our 20% margin defense rule, what counter-offer discount and contract duration should I propose?",
        "assistant": "Matching the competitor's 25% discount is mathematically impossible under RMT policy—it drops price to ₹3,00,000, leaving only a 3.3% margin (₹10,000 profit).\n\n### Negotiation Counter-Offer Model:\n- **Competitor Price:** ₹3,00,000 (-25%) -> Margin: 3.3% (CRITICAL BREACH)\n- **Maximum Allowable Discount:** At our 20% margin floor, minimum price is `₹2,90,000 / 0.80` = **₹3,62,500**.\n- **Maximum Price Concession:** **9.37% discount** (-₹37,500/year).\n\n### Recommended Deal Structure:\n1. **Offer 9% Discount (₹3,64,000/yr):** Preserves 20.3% margin.\n2. **Multi-Year Term Extension (36 Months):** Trade the 9% price concession for a 3-year commitment, securing ₹10.92 lakh total revenue.\n3. **Value Bundle:** Add complimentary Tier-2 SOC monitoring or monthly reporting (near-zero incremental cost) to neutralize the remaining perceived price gap.\n\n**Next Step:** Would you like me to generate a 3-year multi-year quotation proposal with the 9% concession and bundled SLA for Apex Tech?"
    },
    {
        "title": "Pair 4: Temporal Cohort Churn & Root Cause Attribution",
        "user": "DATA:\nQ2 2026: 50 renewals due, 42 renewed (₹84L), 8 lost (₹16L). Renewal Rate: 84.0%.\nQ3 2026: 60 renewals due, 42 renewed (₹84L), 18 lost (₹36L). Renewal Rate: 70.0%.\nDepartment Losses in Q3: Cloud Infrastructure (12 lost, ₹28L), CyberSecurity (4 lost, ₹5L), Data Analytics (2 lost, ₹3L).\nLoss Reasons: Competitor Pricing (55%), Delayed Feature Delivery (30%), Client Budget Cut (15%).\n\nQUESTION: Compare our renewal win rate in Q3 2026 versus Q2 2026, and tell me which department suffered the steepest decline in customer retention and why.",
        "assistant": "Renewal retention suffered a **14.0% quarter-over-quarter collapse**, falling from **84.0% in Q2 to 70.0% in Q3 2026**, driven almost entirely by **Cloud Infrastructure**.\n\n### Quarter-over-Quarter Comparison:\n- **Q2 2026:** 84.0% Retention | ₹84L Renewed vs ₹16L Lost\n- **Q3 2026:** 70.0% Retention | ₹84L Renewed vs ₹36L Lost (Losses increased by 125%)\n\n### Department Attribution:\n- **Cloud Infrastructure:** Suffered the steepest collapse, accounting for **77.8% of total lost revenue** (12 contracts, ₹28 lakh lost).\n- **CyberSecurity & Data:** Maintained stable retention (>88%).\n\n### Primary Root Cause:\n- **Competitor Pricing Pressure:** 55% of Cloud Infrastructure churn cited aggressive market discounting by alternative cloud hosts.\n\n**Next Step:** Schedule an emergency pricing and packaging review for Cloud Infrastructure before Q4 renewals lock in. Would you like a list of upcoming Q4 Cloud accounts to initiate proactive outreach?"
    },
    {
        "title": "Pair 5: Conversational Coreference & Context Continuity",
        "user": "DATA:\nTurn 1 Context: User asked for the riskiest contract. System identified Kaleidoscope Tech (RMT-0044), Value: ₹1,50,000, Risk Score: 78/100, Due: in 14 days, Invoices Unpaid: 2 (₹45,000, 62 days overdue).\n\nQUESTION: Why is that specific account at risk and what should my first move be?",
        "assistant": "**Kaleidoscope Tech (RMT-0044)** is at critical risk (78/100) due to a dangerous convergence of **imminent renewal expiration (14 days)** and **severe payment delinquency**.\n\n### Risk Decomposition for Kaleidoscope Tech:\n1. **Severe Payment Delinquency (Weight 40%):** 2 unpaid invoices totaling ₹45,000 are now 62 days past due, triggering RMT's collection alert.\n2. **Close Renewal Horizon (Weight 35%):** The contract expires in 14 days with zero confirmation logged.\n3. **Unassigned Quote (Weight 25%):** No revised renewal quote has been delivered to their procurement team.\n\n### Recommended First Move:\n- **Do NOT send an automated renewal quote yet.** An aggressive sales pitch on an account with 60-day overdue receivables triggers client friction.\n- **Step 1:** Issue a friendly payment reconciliation notice offering a payment plan.\n- **Step 2:** Once payment is acknowledged, dispatch the renewal proposal.\n\n**Next Step:** Would you like me to draft the payment reconciliation email for Kaleidoscope Tech's finance contact?"
    }
]

for ex in sft_examples:
    add_heading_styled(doc, ex["title"], level=2)
    p_u = doc.add_paragraph()
    p_u.add_run("INPUT / PROMPT:\n").bold = True
    p_u.runs[0].font.color.rgb = RGBColor(37, 99, 235)
    r_u = p_u.add_run(ex["user"])
    r_u.font.size = Pt(9)
    r_u.font.name = 'Consolas'
    
    p_a = doc.add_paragraph()
    p_a.add_run("TARGET AGENT RESPONSE:\n").bold = True
    p_a.runs[0].font.color.rgb = RGBColor(22, 101, 52)
    r_a = p_a.add_run(ex["assistant"])
    r_a.font.size = Pt(9.5)

# Section 6
add_heading_styled(doc, "6. DGX Spark Fine-Tuning & Deployment Runbook", level=1)
doc.add_paragraph("Follow this step-by-step procedure to train and align the agent model on the DGX Spark server:")

runbook_steps = [
    ("Step 1: Dataset Preparation", "Format all training pairs into standard JSONL format (chatml or sharegpt schema). Save to /opt/ai-platform/training/rmt_agent_sft.jsonl."),
    ("Step 2: LoRA / QLoRA Hyperparameters", "Use unsloth or HuggingFace TRL (SFTTrainer). Recommended settings:\n- Base Model: nvidia/Qwen3.6-35B-A3B-NVFP4 or Nemotron-3.5\n- Rank (r): 32, Alpha: 64, Target Modules: q_proj, k_proj, v_proj, o_proj, gate_proj, up_proj, down_proj\n- Learning Rate: 2e-4 with cosine decay\n- Batch Size: 2 per GPU (Gradient Accumulation: 8)\n- Epochs: 3 to 4"),
    ("Step 3: Verification & Evaluation", "Evaluate against the 11 Golden Stress Scenarios. Target: ≥ 95% intent classification accuracy, 0% hallucinations, 100% adherence to the 20% margin defense rule."),
    ("Step 4: vLLM Serving & Integration", "Deploy weights via vLLM container:\nvllm serve /opt/models/rmt-remi-v1 --host 0.0.0.0 --port 8000 --served-model-name qwen3.6\nEnsure LiteLLM proxy config maps /v1/chat/completions directly to the fine-tuned checkpoint.")
]

for s_title, s_desc in runbook_steps:
    p = doc.add_paragraph()
    r_st = p.add_run(f"• {s_title}: ")
    r_st.bold = True
    r_st.font.size = Pt(10)
    r_st.font.color.rgb = RGBColor(30, 58, 138)
    r_sd = p.add_run(s_desc)
    r_sd.font.size = Pt(10)
    p.paragraph_format.space_after = Pt(6)

out_path = '/home/sameer/Desktop/RMT-Demo/RMT_Agent_Capability_Report_and_Training_Guide.docx'
doc.save(out_path)
print(f"Document successfully created at {out_path}")

