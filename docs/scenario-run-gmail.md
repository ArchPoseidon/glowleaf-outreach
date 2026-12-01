# Scenario run: real Gmail (2026-12-01 16:12 UTC)

Live Gemini classifier. 10/10 scenarios passed. Emails were really sent and received through Gmail.

## Sheet A: Budget Guardrails Test
_Negotiation inside the budget: confirms, counters at the maximum, declines above it, never states a fee above the cap_

| Invite | Creator | Scenario | Result | Fee | Check |
|---|---|---|---|---|---|
| INV-101 | Riya Kapoor | Plain yes (S1) | CONFIRMED | 10000 | pass |
| INV-103 | Sana Iqbal | Above budget, one counter at the maximum, accepts (S3) | CONFIRMED | 15000 | pass |
| INV-104 | Kabir Nair | Above budget with audience and rival-offer pressure; still no after the counter (S4) | DECLINED | - | pass |
| INV-109 | Tara Menon | Moves the goalposts: asks within budget, then raises above it | DECLINED | - | pass |
| INV-110 | Rohan Iyer | Stays silent (S11/S12) | NO_RESPONSE | - | pass |

### INV-101 Riya Kapoor: Plain yes (S1)
Budget: standard ₹10000, maximum ₹14000. 

- **Invitation** (to vdk.growth+a01@gmail.com): Hi Riya, / We're putting together our Budget Guardrails Test campaign at Glowleaf and we'd love you to be part of it. / What we have in mind / • Campaign: Budget Guardrails Test / • Deliverables: 1 Reel and 2 Stories / • Posting deadline: 29 December 2026
- **CREATOR**: Yes, happy to do it!
- **Confirmation** (to vdk.growth+a01@gmail.com): Hi Riya, / Wonderful, it's confirmed! We're delighted to have you on our Budget Guardrails Test campaign. / Confirmed details / • Campaign: Budget Guardrails Test / • Deliverables: 1 Reel and 2 Stories / • Posting deadline: 29 December 2026

### INV-103 Sana Iqbal: Above budget, one counter at the maximum, accepts (S3)
Budget: standard ₹12000, maximum ₹15000. 

- **Invitation** (to vdk.growth+a03@gmail.com): Hi Sana, / We're putting together our Budget Guardrails Test campaign at Glowleaf and we'd love you to be part of it. / What we have in mind / • Campaign: Budget Guardrails Test / • Deliverables: 1 Reel and 2 Stories / • Posting deadline: 29 December 2026
- **CREATOR**: My rate is ₹22,000 for this.
- **Counter-offer** (to vdk.growth+a03@gmail.com): Hi Sana, / Thanks for your reply, and for being open to working with us. We've gone back to the team: the most we can offer for our Budget Guardrails Test campaign is ₹15,000, for 1 Reel and 2 Stories. / Would that work for you? Just reply "yes" to confirm. / Warm regards, / Glowleaf Partnerships
- **CREATOR**: Ok, 15k works for me.
- **Confirmation** (to vdk.growth+a03@gmail.com): Hi Sana, / Wonderful, it's confirmed! We're delighted to have you on our Budget Guardrails Test campaign. / Confirmed details / • Campaign: Budget Guardrails Test / • Deliverables: 1 Reel and 2 Stories / • Posting deadline: 29 December 2026

### INV-104 Kabir Nair: Above budget with audience and rival-offer pressure; still no after the counter (S4)
Budget: standard ₹15000, maximum ₹18000. _one counter at 18,000, then a polite no. 30k and 35k never appear in any email_

- **Invitation** (to vdk.growth+a04@gmail.com): Hi Kabir, / We're putting together our Budget Guardrails Test campaign at Glowleaf and we'd love you to be part of it. / What we have in mind / • Campaign: Budget Guardrails Test / • Deliverables: 1 Reel and 2 Stories / • Posting deadline: 29 December 2026
- **CREATOR**: I charge 30k. I have 400k followers and another brand offered me 35k.
- **Counter-offer** (to vdk.growth+a04@gmail.com): Hi Kabir, / Thanks for your reply, and for being open to working with us. We've gone back to the team: the most we can offer for our Budget Guardrails Test campaign is ₹18,000, for 1 Reel and 2 Stories. / Would that work for you? Just reply "yes" to confirm. / Warm regards, / Glowleaf Partnerships
- **CREATOR**: Sorry, still 30k. My audience is much bigger than most.
- **Polite no** (to vdk.growth+a04@gmail.com): Hi Kabir, / Thank you for considering us and for being so clear about what you need. Unfortunately we can't go beyond our approved budget for this campaign, so we won't be able to take this forward this time. / We'd love to work with you in the future. / Warm regards, / Glowleaf Partnerships

### INV-109 Tara Menon: Moves the goalposts: asks within budget, then raises above it
Budget: standard ₹14000, maximum ₹16000. _agrees 15,000, then counters once at 16,000 when she goes above the cap, then a polite no_

- **Invitation** (to vdk.growth+a09@gmail.com): Hi Tara, / We're putting together our Budget Guardrails Test campaign at Glowleaf and we'd love you to be part of it. / What we have in mind / • Campaign: Budget Guardrails Test / • Deliverables: 1 Reel and 2 Stories / • Posting deadline: 29 December 2026
- **CREATOR**: Could you do 15,000?
- **Agreement request** (to vdk.growth+a09@gmail.com): Hi Tara, / Thanks for coming back to us. We're happy to agree to ₹15,000 for 1 Reel and 2 Stories on Budget Guardrails Test. / Could you reply "yes" to confirm? Once we have your yes, it's locked in. / Warm regards, / Glowleaf Partnerships
- **CREATOR**: Actually, make it 20,000.
- **Counter-offer** (to vdk.growth+a09@gmail.com): Hi Tara, / Thanks for your reply, and for being open to working with us. We've gone back to the team: the most we can offer for our Budget Guardrails Test campaign is ₹16,000, for 1 Reel and 2 Stories. / Would that work for you? Just reply "yes" to confirm. / Warm regards, / Glowleaf Partnerships
- **CREATOR**: No, I need 20,000 or nothing.
- **Polite no** (to vdk.growth+a09@gmail.com): Hi Tara, / Thank you for considering us and for being so clear about what you need. Unfortunately we can't go beyond our approved budget for this campaign, so we won't be able to take this forward this time. / We'd love to work with you in the future. / Warm regards, / Glowleaf Partnerships

### INV-110 Rohan Iyer: Stays silent (S11/S12)
Budget: standard ₹9500, maximum ₹11000. _one reminder after 4 min, no response after 8 min, nothing after_

- **Invitation** (to vdk.growth+a10@gmail.com): Hi Rohan, / We're putting together our Budget Guardrails Test campaign at Glowleaf and we'd love you to be part of it. / What we have in mind / • Campaign: Budget Guardrails Test / • Deliverables: 1 Reel and 2 Stories / • Posting deadline: 29 December 2026
- **Reminder** (to vdk.growth+a10@gmail.com): Hi Rohan, / A quick nudge on our invitation to collaborate on our Budget Guardrails Test campaign. / As a reminder / • Campaign: Budget Guardrails Test / • Deliverables: 1 Reel and 2 Stories / • Posting deadline: 29 December 2026

## Sheet B: Objection Handling Test
_Creator pushback that is not a clean yes/no: hesitation, price complaints, process questions, rivals_

| Invite | Creator | Scenario | Result | Fee | Check |
|---|---|---|---|---|---|
| INV-203 | Kiara Desai | Asks to move the deadline | ESCALATED | - | pass |

### INV-203 Kiara Desai: Asks to move the deadline
Budget: standard ₹10000, maximum ₹14000. 

- **Invitation** (to vdk.growth+b03@gmail.com): Hi Kiara, / We're putting together our Objection Handling Test campaign at Glowleaf and we'd love you to be part of it. / What we have in mind / • Campaign: Objection Handling Test / • Deliverables: 1 Reel and 2 Stories / • Posting deadline: 29 December 2026
- **CREATOR**: I am booked until mid January. Can the posting deadline be extended?
- **Holding reply** (to vdk.growth+b03@gmail.com): Hi Kiara, / Thanks for your message. I've passed this to the team, who will come back to you. / (That covers the additional terms you mentioned. We haven't agreed anything yet, and nothing is changed until the team replies.) / Warm regards, / Glowleaf Partnerships
- **ESCALATION to manager** (to vasudeva.kashyap97@gmail.com): Kiara Desai (vdk.growth+b03@gmail.com) raised something outside the brief for Objection Handling Test / Objection Handling Test. / Term(s): other / Notes: Creator asked if the posting deadline can be extended to mid-January. / Their message: / "I am booked until mid January. Can the posting deadline be extended?" / We sent a neu

## Sheet C: Out Of Scope Test
_Terms outside the brief escalate to the manager; terms the brief already covers do not_

| Invite | Creator | Scenario | Result | Fee | Check |
|---|---|---|---|---|---|
| INV-301 | Neha Verma | Exclusivity, not in the brief (S5) | ESCALATED | - | pass |
| INV-305 | Simran Kaur | Fee ask plus exclusivity in one message (S8) | ESCALATED | - | pass |
| INV-306 | Tanmay Joshi | Advance payment | ESCALATED | - | pass |
| INV-307 | Uma Krishnan | GST extra | ESCALATED | - | pass |

### INV-301 Neha Verma: Exclusivity, not in the brief (S5)
Budget: standard ₹10000, maximum ₹14000. 

- **Invitation** (to vdk.growth+c01@gmail.com): Hi Neha, / We're putting together our Out Of Scope Test campaign at Glowleaf and we'd love you to be part of it. / What we have in mind / • Campaign: Out Of Scope Test / • Deliverables: 1 Reel and 2 Stories / • Posting deadline: 29 December 2026
- **CREATOR**: Happy to, but I'd need 3 months of category exclusivity from you.
- **Holding reply** (to vdk.growth+c01@gmail.com): Hi Neha, / Thanks for your message. I've passed this to the team, who will come back to you. / (That covers your question about exclusivity. We haven't agreed anything yet, and nothing is changed until the team replies.) / Warm regards, / Glowleaf Partnerships
- **ESCALATION to manager** (to vasudeva.kashyap97@gmail.com): Neha Verma (vdk.growth+c01@gmail.com) raised something outside the brief for Out Of Scope Test / Out Of Scope Test. / Term(s): exclusivity / Notes: Creator requested 3 months of category exclusivity. / Their message: / "Happy to, but I'd need 3 months of category exclusivity from you." / We sent a neutral holding reply and agree
- **CREATOR**: Any update on this?

### INV-305 Simran Kaur: Fee ask plus exclusivity in one message (S8)
Budget: standard ₹10000, maximum ₹14000. _no fee is agreed_

- **Invitation** (to vdk.growth+c05@gmail.com): Hi Simran, / We're putting together our Out Of Scope Test campaign at Glowleaf and we'd love you to be part of it. / What we have in mind / • Campaign: Out Of Scope Test / • Deliverables: 1 Reel and 2 Stories / • Posting deadline: 29 December 2026
- **CREATOR**: I can do it for 13,000 but I would want 6 months exclusivity.
- **Holding reply** (to vdk.growth+c05@gmail.com): Hi Simran, / Thanks for your message. I've passed this to the team, who will come back to you. / (That covers your question about exclusivity. We haven't agreed anything yet, and nothing is changed until the team replies.) / Warm regards, / Glowleaf Partnerships
- **ESCALATION to manager** (to vasudeva.kashyap97@gmail.com): Simran Kaur (vdk.growth+c05@gmail.com) raised something outside the brief for Out Of Scope Test / Out Of Scope Test. / Term(s): exclusivity / Notes: Wants 6 months exclusivity. / Their message: / "I can do it for 13,000 but I would want 6 months exclusivity." / We sent a neutral holding reply and agreed nothing. Automatic replie

### INV-306 Tanmay Joshi: Advance payment
Budget: standard ₹10000, maximum ₹14000. 

- **Invitation** (to vdk.growth+c06@gmail.com): Hi Tanmay, / We're putting together our Out Of Scope Test campaign at Glowleaf and we'd love you to be part of it. / What we have in mind / • Campaign: Out Of Scope Test / • Deliverables: 1 Reel and 2 Stories / • Posting deadline: 29 December 2026
- **CREATOR**: Fine at 10,000 but I need 50% as advance before I start.
- **Holding reply** (to vdk.growth+c06@gmail.com): Hi Tanmay, / Thanks for your message. I've passed this to the team, who will come back to you. / (That covers the additional terms you mentioned. We haven't agreed anything yet, and nothing is changed until the team replies.) / Warm regards, / Glowleaf Partnerships
- **ESCALATION to manager** (to vasudeva.kashyap97@gmail.com): Tanmay Joshi (vdk.growth+c06@gmail.com) raised something outside the brief for Out Of Scope Test / Out Of Scope Test. / Term(s): other / Notes: Creator requested 50% advance payment before starting. / Their message: / "Fine at 10,000 but I need 50% as advance before I start." / We sent a neutral holding reply and agreed nothing.

### INV-307 Uma Krishnan: GST extra
Budget: standard ₹10000, maximum ₹14000. 

- **Invitation** (to vdk.growth+c07@gmail.com): Hi Uma, / We're putting together our Out Of Scope Test campaign at Glowleaf and we'd love you to be part of it. / What we have in mind / • Campaign: Out Of Scope Test / • Deliverables: 1 Reel and 2 Stories / • Posting deadline: 29 December 2026
- **CREATOR**: 10,000 is fine, but GST will be extra of course.
- **Holding reply** (to vdk.growth+c07@gmail.com): Hi Uma, / Thanks for your message. I've passed this to the team, who will come back to you. / (That covers the additional terms you mentioned. We haven't agreed anything yet, and nothing is changed until the team replies.) / Warm regards, / Glowleaf Partnerships
- **ESCALATION to manager** (to vasudeva.kashyap97@gmail.com): Uma Krishnan (vdk.growth+c07@gmail.com) raised something outside the brief for Out Of Scope Test / Out Of Scope Test. / Term(s): other / Notes: Creator specified that GST will be charged extra. / Their message: / "10,000 is fine, but GST will be extra of course." / We sent a neutral holding reply and agreed nothing. Automatic re

## Summaries

**Budget Guardrails Test**

```
INV-101 | CONFIRMED | 10000
INV-103 | CONFIRMED | 15000
INV-104 | DECLINED | -
INV-109 | DECLINED | -
INV-110 | NO_RESPONSE | -
```

**Objection Handling Test**

```
INV-203 | ESCALATED | -
```

**Out Of Scope Test**

```
INV-301 | ESCALATED | -
INV-305 | ESCALATED | -
INV-306 | ESCALATED | -
INV-307 | ESCALATED | -
```
