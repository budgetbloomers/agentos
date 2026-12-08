# Contract: what the VT agent pages paint

| Where | What | From |
|-------|------|------|
| Today and Projected Commission, the agent head | two boxes: "#pos OF n IN TEAM · BY FITMENTS" and "#pos OF n ON FLOOR · BY FITMENTS" (VAS `.ac-box` layout) | `me.position` |
| Head, Scheduling agent | one line: "Schedulers book installs, so they are not ranked on fitments" | `me.positionWhy` |
| Today, "Where you stand" card | the VAS `.rankrow` boxes, the trend (this week against last), and "Others on your sheet are averaging N fitments — you are X ahead / behind" (omitted when n ≤ 1) | `me.position`, `me.weeks`, `sheetAvg[me.commPlan]` |
| Projected Commission, hero and figures | the chain: SPD → FPD (× fitment %) → projected fitments (× DD) → bracket → after modifiers. Fitments done, waiting, missed and cancelled are shown beside it as "not in the workbook projection". | `me.mtd`, `vtComm` |
| Projected Commission, bracket table | SPD · FPD · Fitments · Comm · after modifiers · gap (fitments, and sales a day) · status | `vtComm.brackets[plan]` |

The page computes nothing it does not show from these inputs: `commCalc` arithmetic only, and no literal.
